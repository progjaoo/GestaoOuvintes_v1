import { createHmac, randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import { pool } from '../database/client.js';
import { env } from '../config/env.js';
import { AppError } from '../lib/errors.js';
import { cpfLookup, normalizeCpf, validCpf, sameSecret } from '../lib/listener-security.js';
import { loadAuthorizationContext, hasGlobalPermission, type AuthorizationContext } from './authorization-service.js';
import type { DrawActor } from './promotion-draw-service.js';
import type { z } from 'zod';
import type { createPrizeInput, updatePrizeInput, verificationInput, contactAttemptInput, deliveryInput, allocateAwardInput, replacementInput } from '../schemas/promotion-award.js';
import { canReadAwards, hasLegacyAwardRead } from './reception-policy.js';
export const awardReadPermissions = ['campaign.read', 'listener.read', 'promotion.prize.read'];
const fail = (code: string) => new AppError(409, code, 'Operacao indisponivel; confira os dados e recarregue o premio.');
const iso = (v: Date | string) => new Date(v).toISOString();
export const canonicalWinnerName = (v: string) => v.normalize('NFKD').replace(/\p{M}/gu, '').trim().replace(/\s+/g, ' ').toLowerCase();
export const awardOperationHash = (value: unknown) => createHmac('sha256', env.IP_HASH_SECRET).update('promotion-award:v1:' + JSON.stringify(value)).digest('hex');
async function auth(c: PoolClient, actor: DrawActor, actions: string[] = []) {
    const ctx = await loadAuthorizationContext(actor, c);
    if (!ctx)
        throw new AppError(401, 'ADMIN_SESSION_INVALID', 'Sessao invalida ou revogada.');
    if (!canReadAwards(ctx) || !actions.every(k => hasGlobalPermission(ctx, k)))
        throw new AppError(403, 'INSUFFICIENT_PERMISSION', 'Permissao global insuficiente.');
    return ctx;
}
async function finalAuth(c: PoolClient, actor: DrawActor, actions: string[], ctx: AuthorizationContext) {
    return auth(c, actor, [...actions, ...(canContact(ctx) ? ['promotion.award.contact', 'listener.phone.read'] : [])]);
}
async function transaction<T>(fn: (c: PoolClient) => Promise<T>) {
    const c = await pool.connect();
    try {
        await c.query('BEGIN');
        const r = await fn(c);
        await c.query('COMMIT');
        return r;
    }
    catch (e) {
        await c.query('ROLLBACK');
        throw e;
    }
    finally {
        c.release();
    }
}
async function lockCampaign(c: PoolClient, id: string, mutation: boolean) {
    const r = (await c.query(`SELECT id,status,type,archived_at FROM campaign WHERE id=$1 ${mutation ? 'FOR UPDATE' : ''}`, [id])).rows[0];
    if (!r)
        throw new AppError(404, 'CAMPAIGN_NOT_FOUND', 'Campanha nao encontrada.');
    if (!(await c.query('SELECT 1 FROM promotion_policy WHERE campaign_id=$1', [id])).rowCount)
        throw fail('PROMOTION_REQUIRED');
    if (mutation) {
        if (!env.LISTENER_PROMOTION_AWARDS_ENABLED)
            throw fail('PROMOTION_AWARDS_DISABLED');
        if (r.archived_at || r.type !== 'sweepstake')
            throw fail('PROMOTION_UNAVAILABLE');
    }
    return r;
}
async function lockReadableCampaign(c: PoolClient, id: string, ctx: AuthorizationContext) {
    if (!hasLegacyAwardRead(ctx)) {
        const campaign = (await c.query('SELECT type FROM campaign WHERE id=$1', [id])).rows[0];
        if (!campaign || campaign.type !== 'sweepstake')
            throw new AppError(404, 'PROMOTION_UNAVAILABLE', 'Sorteio indisponivel.');
    }
    return lockCampaign(c, id, false);
}
async function audit(c: PoolClient, actor: DrawActor, action: string, id: string, metadata: object) {
    await c.query("INSERT INTO admin_audit_log(admin_user_id,action,resource_type,resource_id,metadata) VALUES($1,$2,'promotion_award',$3,$4::jsonb)", [actor.adminUserId, action, id, JSON.stringify(metadata)]);
}
function prizeDTO(p: any) {
    return {
        id: p.id, campaignId: p.campaign_id, title: p.title, description: p.description, quantity: p.quantity, pickupLocation: p.pickup_location, pickupAddress: p.pickup_address, pickupInstructions: p.pickup_instructions, pickupDeadline: iso(p.pickup_deadline), allowThirdParty: p.allow_third_party, version: p.version, allocatedCount: Number(p.allocated_count ?? 0), availableCount: p.quantity - Number(p.allocated_count ?? 0), frozen: Boolean(p.frozen), createdAt: iso(p.created_at), updatedAt: iso(p.updated_at)
    };
}
async function prize(c: PoolClient, id: string, campaignId: string, lock = false) {
    const row = (await c.query(`SELECT p.*,(SELECT count(*) FROM promotion_award a WHERE a.prize_id=p.id AND a.lifecycle='active') AS allocated_count,
 EXISTS(SELECT 1 FROM promotion_award a WHERE a.prize_id=p.id) AS frozen FROM promotion_prize p WHERE p.id=$1 AND p.campaign_id=$2 ${lock ? 'FOR UPDATE OF p' : ''}`, [id, campaignId])).rows[0];
    if (!row)
        throw new AppError(404, 'PRIZE_NOT_FOUND', 'Premio nao encontrado.');
    return row;
}
function deliveryDTO(r: any) {
    return r ? {
        id: r.id, awardId: r.award_id, recipientKind: r.recipient_kind, deliveredBy: r.delivered_by, deliveredAt: iso(r.delivered_at), reference: r.reference
    } : null;
}
function canContact(ctx: AuthorizationContext) {
    return hasGlobalPermission(ctx, 'promotion.award.contact') && hasGlobalPermission(ctx, 'listener.phone.read');
}
async function award(c: PoolClient, id: string, campaignId: string, ctx: AuthorizationContext, lock = false) {
    const r = (await c.query(`SELECT a.*,e.registration_number::text AS registration_number,p.name,p.neighborhood,p.city,p.deleted_at,
 ${canContact(ctx) ? 'p.phone,ac.email_normalized AS email' : 'NULL::text AS phone,NULL::text AS email'},
 (SELECT to_jsonb(d) FROM promotion_award_delivery d WHERE d.award_id=a.id) AS delivery,
 (SELECT x.new_award_id FROM promotion_award_replacement x WHERE x.previous_award_id=a.id) AS replacement_award_id
 FROM promotion_award a JOIN promotion_entry e ON e.receipt=a.receipt
 JOIN listener_profile p ON p.id=e.listener_profile_id LEFT JOIN listener_account ac ON ac.listener_profile_id=p.id
 WHERE a.id=$1 AND a.campaign_id=$2 ${lock ? 'FOR UPDATE OF a' : ''}`, [id, campaignId])).rows[0];
    if (!r)
        throw new AppError(404, 'AWARD_NOT_FOUND', 'Contemplacao nao encontrada.');
    const p = await prize(c, r.prize_id, campaignId);
    const status = r.lifecycle === 'cancelled' ? 'replaced' : r.delivery ? 'delivered' : new Date(p.pickup_deadline).getTime() <= Date.now() ? 'expired' : r.external_status === 'impeded' || r.document_status === 'impeded' ? 'impeded' : r.external_status === 'approved' && r.document_status === 'approved' ? 'ready_for_pickup' : 'pending_verification';
    const dto = {
        id: r.id, campaignId: r.campaign_id, prizeId: r.prize_id, drawId: r.draw_id, receipt: r.receipt, registrationNumber: r.registration_number, version: r.version, externalStatus: r.external_status, documentStatus: r.document_status, status, allocatedAt: iso(r.allocated_at), allocatedBy: r.allocated_by, prize: prizeDTO(p), delivery: deliveryDTO(r.delivery), replacementAwardId: r.replacement_award_id ?? null, listener: {
            name: r.deleted_at ? null : r.name, neighborhood: r.deleted_at ? null : r.neighborhood, city: r.deleted_at ? null : r.city
        }, contact: canContact(ctx) && !r.deleted_at ? {
            phone: r.phone, email: r.email
        } : null
    };
    return {
        row: r, prize: p, dto
    };
}
async function operation(c: PoolClient, id: string, actor: DrawActor, token: string, action: string, payload: unknown) {
    const hash = awardOperationHash(payload);
    const r = (await c.query('SELECT * FROM promotion_award_operation WHERE request_token=$1', [token])).rows[0];
    if (r && (r.campaign_id !== id || r.actor_id !== actor.adminUserId || r.action !== action || !sameSecret(r.payload_hash, hash)))
        throw fail('IDEMPOTENCY_CONFLICT');
    return {
        replay: r, hash
    };
}
async function record(c: PoolClient, id: string, actor: DrawActor, token: string, action: string, hash: string, resultId: string) {
    await c.query('INSERT INTO promotion_award_operation(request_token,campaign_id,actor_id,action,payload_hash,result_id) VALUES($1,$2,$3,$4,$5,$6)', [token, id, actor.adminUserId, action, hash, resultId]);
}
async function activeWinner(c: PoolClient, receipt: string) {
    return (await c.query(`SELECT p.name,a.cpf_lookup FROM promotion_entry e JOIN campaign_participation cp ON cp.id=e.participation_id AND cp.campaign_id=e.campaign_id AND cp.listener_profile_id=e.listener_profile_id
 JOIN listener_profile p ON p.id=e.listener_profile_id JOIN listener_account a ON a.listener_profile_id=p.id WHERE e.receipt=$1
 AND cp.status IN ('eligible','entered') AND p.status='active' AND p.deleted_at IS NULL AND a.status='active' AND a.email_verified_at IS NOT NULL`, [receipt])).rows[0];
}
function checkVersion(r: any, expected: number) {
    if (r.version !== expected)
        throw fail('VERSION_CONFLICT');
}
function checkMutable(r: any) {
    if (r.lifecycle !== 'active' || r.delivery)
        throw fail('AWARD_NOT_MUTABLE');
}
async function currentDraw(c: PoolClient, id: string) {
    return (await c.query('SELECT * FROM promotion_draw WHERE campaign_id=$1 ORDER BY sequence DESC LIMIT 1', [id])).rows[0];
}
export async function listPromotionPrizes(id: string, actor: DrawActor) {
    return transaction(async (c) => {
        const ctx = await auth(c, actor);
        await lockReadableCampaign(c, id, ctx);
        const rows = (await c.query('SELECT id FROM promotion_prize WHERE campaign_id=$1 ORDER BY created_at,id', [id])).rows;
        const items = [];
        for (const r of rows)
            items.push(prizeDTO(await prize(c, r.id, id)));
        await auth(c, actor);
        return {
            enabled: env.LISTENER_PROMOTION_AWARDS_ENABLED, items
        };
    });
}
export async function savePromotionPrize(id: string, actor: DrawActor, token: string, input: z.infer<typeof createPrizeInput> | z.infer<typeof updatePrizeInput>, prizeId?: string) {
    return transaction(async (c) => {
        await lockCampaign(c, id, true);
        await auth(c, actor, ['promotion.prize.manage']);
        const action = prizeId ? 'prize.update' : 'prize.create';
        const op = await operation(c, id, actor, token, action, {
            prizeId, ...input
        });
        if (op.replay) {
            const p = await prize(c, op.replay.result_id, id);
            await auth(c, actor, ['promotion.prize.manage']);
            return {
                replayed: true, prize: prizeDTO(p)
            };
        }
        if (new Date(input.pickupDeadline).getTime() <= Date.now())
            throw fail('PRIZE_EXPIRED');
        let saved: string;
        const fields = [input.title, input.description, input.quantity, input.pickupLocation, input.pickupAddress, input.pickupInstructions, input.pickupDeadline, input.allowThirdParty];
        if (prizeId) {
            const p = await prize(c, prizeId, id, true);
            checkVersion(p, (input as z.infer<typeof updatePrizeInput>).expectedVersion);
            if (p.frozen)
                throw fail('PRIZE_FROZEN');
            await c.query('UPDATE promotion_prize SET title=$3,description=$4,quantity=$5,pickup_location=$6,pickup_address=$7,pickup_instructions=$8,pickup_deadline=$9,allow_third_party=$10,version=version+1,updated_at=clock_timestamp() WHERE id=$1 AND campaign_id=$2', [prizeId, id, ...fields]);
            saved = prizeId;
        }
        else {
            if (Number((await c.query('SELECT count(*) FROM promotion_prize WHERE campaign_id=$1', [id])).rows[0].count) >= 100)
                throw fail('PRIZE_CATALOG_LIMIT');
            saved = (await c.query('INSERT INTO promotion_prize(campaign_id,title,description,quantity,pickup_location,pickup_address,pickup_instructions,pickup_deadline,allow_third_party,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id', [id, ...fields, actor.adminUserId])).rows[0].id;
        }
        await record(c, id, actor, token, action, op.hash, saved);
        await audit(c, actor, action, saved, {
            campaignId: id
        });
        const p = await prize(c, saved, id);
        await auth(c, actor, ['promotion.prize.manage']);
        return {
            replayed: false, prize: prizeDTO(p)
        };
    });
}
export async function listPromotionAwards(id: string, actor: DrawActor, filters = {
    page: 1, pageSize: 20
}) {
    return transaction(async (c) => {
        const ctx = await auth(c, actor);
        await lockReadableCampaign(c, id, ctx);
        const total = Number((await c.query('SELECT count(*) FROM promotion_award WHERE campaign_id=$1', [id])).rows[0].count);
        const rows = (await c.query('SELECT id FROM promotion_award WHERE campaign_id=$1 ORDER BY allocated_at DESC,id DESC LIMIT $2 OFFSET $3', [id, filters.pageSize, (filters.page - 1) * filters.pageSize])).rows;
        const data = [];
        for (const r of rows)
            data.push((await award(c, r.id, id, ctx)).dto);
        await finalAuth(c, actor, [], ctx);
        return {
            enabled: env.LISTENER_PROMOTION_AWARDS_ENABLED, data, pagination: {
                ...filters, total, totalPages: Math.ceil(total / filters.pageSize)
            }
        };
    });
}
function verificationDTO(v: any) {
    return {
        id: v.id, externalStatus: v.external_status, documentStatus: v.document_status, reason: v.reason, version: v.version, performedBy: v.performed_by, performedAt: iso(v.performed_at)
    };
}
function contactDTO(v: any) {
    return {
        id: v.id, awardId: v.award_id, channel: v.channel, outcome: v.outcome, note: v.note, version: v.version, performedBy: v.performed_by, performedAt: iso(v.performed_at)
    };
}
export async function getPromotionAward(id: string, awardId: string, actor: DrawActor) {
    return transaction(async (c) => {
        const ctx = await auth(c, actor);
        await lockReadableCampaign(c, id, ctx);
        const a = await award(c, awardId, id, ctx);
        const history = (await c.query('SELECT * FROM promotion_award_verification WHERE award_id=$1 ORDER BY version DESC', [awardId])).rows;
        const contacts = canContact(ctx) ? (await c.query('SELECT * FROM promotion_award_contact WHERE award_id=$1 ORDER BY version DESC', [awardId])).rows.map(contactDTO) : null;
        const replacement = (await c.query('SELECT id,previous_award_id,new_award_id,reason,performed_by,performed_at FROM promotion_award_replacement WHERE previous_award_id=$1 OR new_award_id=$1', [awardId])).rows.map(r => ({
            id: r.id, previousAwardId: r.previous_award_id, newAwardId: r.new_award_id, reason: r.reason, performedBy: r.performed_by, performedAt: iso(r.performed_at)
        }));
        await finalAuth(c, actor, [], ctx);
        return {
            enabled: env.LISTENER_PROMOTION_AWARDS_ENABLED, award: a.dto, verificationHistory: history.map(verificationDTO), contactAttempts: contacts, canReadContacts: canContact(ctx), replacementHistory: replacement
        };
    });
}
export async function allocatePromotionAward(id: string, actor: DrawActor, token: string, input: z.infer<typeof allocateAwardInput>) {
    return transaction(async (c) => {
        const camp = await lockCampaign(c, id, true);
        const ctx = await auth(c, actor, ['promotion.award.allocate']);
        const op = await operation(c, id, actor, token, 'award.allocate', input);
        if (op.replay) {
            const a = await award(c, op.replay.result_id, id, ctx);
            await finalAuth(c, actor, ['promotion.award.allocate'], ctx);
            return {
                replayed: true, award: a.dto
            };
        }
        if (camp.status !== 'closed')
            throw fail('PROMOTION_NOT_CLOSED');
        const p = await prize(c, input.prizeId, id, true);
        if (new Date(p.pickup_deadline).getTime() <= Date.now())
            throw fail('PRIZE_EXPIRED');
        if (Number(p.allocated_count) >= p.quantity)
            throw fail('PRIZE_EXHAUSTED');
        const d = await currentDraw(c, id);
        if (!d || d.id !== input.drawId || !d.selections.some((s: any) => s.receipt === input.receipt && s.kind === 'winner'))
            throw fail('CURRENT_WINNER_REQUIRED');
        if (!await activeWinner(c, input.receipt))
            throw fail('WINNER_UNAVAILABLE');
        if ((await c.query('SELECT 1 FROM promotion_award WHERE campaign_id=$1 AND receipt=$2', [id, input.receipt])).rowCount)
            throw fail('WINNER_ALREADY_AWARDED');
        const a = (await c.query('INSERT INTO promotion_award(campaign_id,prize_id,draw_id,receipt,allocated_by) VALUES($1,$2,$3,$4,$5) RETURNING id', [id, input.prizeId, input.drawId, input.receipt, actor.adminUserId])).rows[0];
        await record(c, id, actor, token, 'award.allocate', op.hash, a.id);
        await audit(c, actor, 'award.allocate', a.id, {
            campaignId: id, drawId: d.id, prizeId: p.id
        });
        const out = await award(c, a.id, id, ctx);
        await finalAuth(c, actor, ['promotion.award.allocate'], ctx);
        return {
            replayed: false, award: out.dto
        };
    });
}
export async function verifyPromotionAward(id: string, awardId: string, actor: DrawActor, token: string, input: z.infer<typeof verificationInput>) {
    return transaction(async (c) => {
        await lockCampaign(c, id, true);
        const ctx = await auth(c, actor, ['promotion.award.verify']);
        const a = await award(c, awardId, id, ctx, true);
        const op = await operation(c, id, actor, token, 'award.verify', {
            awardId, ...input
        });
        if (op.replay) {
            await finalAuth(c, actor, ['promotion.award.verify'], ctx);
            return {
                replayed: true, award: a.dto
            };
        }
        checkMutable(a.row);
        checkVersion(a.row, input.expectedVersion);
        await c.query('UPDATE promotion_award SET external_status=$2,document_status=$3,version=version+1 WHERE id=$1', [awardId, input.externalStatus, input.documentStatus]);
        await c.query('INSERT INTO promotion_award_verification(award_id,external_status,document_status,reason,version,performed_by) VALUES($1,$2,$3,$4,$5,$6)', [awardId, input.externalStatus, input.documentStatus, input.reason, a.row.version + 1, actor.adminUserId]);
        await record(c, id, actor, token, 'award.verify', op.hash, awardId);
        await audit(c, actor, 'award.verify', awardId, {
            campaignId: id, version: a.row.version + 1, externalStatus: input.externalStatus, documentStatus: input.documentStatus
        });
        const out = await award(c, awardId, id, ctx);
        await finalAuth(c, actor, ['promotion.award.verify'], ctx);
        return {
            replayed: false, award: out.dto
        };
    });
}
export async function logPromotionContact(id: string, awardId: string, actor: DrawActor, token: string, input: z.infer<typeof contactAttemptInput>) {
    return transaction(async (c) => {
        const perms = ['promotion.award.contact', 'listener.phone.read'];
        await lockCampaign(c, id, true);
        const ctx = await auth(c, actor, perms);
        const a = await award(c, awardId, id, ctx, true);
        const op = await operation(c, id, actor, token, 'award.contact', {
            awardId, ...input
        });
        if (op.replay) {
            const r = (await c.query('SELECT * FROM promotion_award_contact WHERE id=$1', [op.replay.result_id])).rows[0];
            await finalAuth(c, actor, perms, ctx);
            return {
                replayed: true, contactAttempt: contactDTO(r)
            };
        }
        checkMutable(a.row);
        checkVersion(a.row, input.expectedVersion);
        await c.query('UPDATE promotion_award SET version=version+1 WHERE id=$1', [awardId]);
        const r = (await c.query('INSERT INTO promotion_award_contact(award_id,channel,outcome,note,version,performed_by) VALUES($1,$2,$3,$4,$5,$6) RETURNING *', [awardId, input.channel, input.outcome, input.note, a.row.version + 1, actor.adminUserId])).rows[0];
        await record(c, id, actor, token, 'award.contact', op.hash, r.id);
        await audit(c, actor, 'award.contact', awardId, {
            campaignId: id, version: a.row.version + 1, channel: input.channel, outcome: input.outcome
        });
        await finalAuth(c, actor, perms, ctx);
        return {
            replayed: false, contactAttempt: contactDTO(r)
        };
    });
}
export async function deliverPromotionAward(id: string, awardId: string, actor: DrawActor, token: string, input: z.infer<typeof deliveryInput>) {
    return transaction(async (c) => {
        await lockCampaign(c, id, true);
        const ctx = await auth(c, actor, ['promotion.award.deliver']);
        const a = await award(c, awardId, id, ctx, true);
        const winner = await activeWinner(c, a.row.receipt);
        const canonicalCpf = normalizeCpf(input.winnerCpf);
        const givenHash = validCpf(canonicalCpf) ? cpfLookup(canonicalCpf) : 'invalid';
        if (!winner?.cpf_lookup || !sameSecret(winner.cpf_lookup, givenHash) || canonicalWinnerName(winner.name) !== canonicalWinnerName(input.winnerName))
            throw fail('WINNER_IDENTITY_MISMATCH');
        const op = await operation(c, id, actor, token, 'award.deliver', {
            awardId, ...input
        });
        if (op.replay) {
            const d = (await c.query('SELECT * FROM promotion_award_delivery WHERE id=$1', [op.replay.result_id])).rows[0];
            await finalAuth(c, actor, ['promotion.award.deliver'], ctx);
            return {
                replayed: true, delivery: deliveryDTO(d)
            };
        }
        checkMutable(a.row);
        checkVersion(a.row, input.expectedVersion);
        if (a.row.external_status !== 'approved' || a.row.document_status !== 'approved')
            throw fail('VERIFICATION_REQUIRED');
        if (new Date(a.prize.pickup_deadline).getTime() <= Date.now())
            throw fail('PRIZE_EXPIRED');
        if (input.recipientKind === 'third_party' && !a.prize.allow_third_party)
            throw fail('THIRD_PARTY_PICKUP_DISABLED');
        const d = (await c.query('INSERT INTO promotion_award_delivery(award_id,recipient_kind,delivered_by) VALUES($1,$2,$3) RETURNING *', [awardId, input.recipientKind, actor.adminUserId])).rows[0];
        await c.query('UPDATE promotion_award SET version=version+1 WHERE id=$1', [awardId]);
        await record(c, id, actor, token, 'award.deliver', op.hash, d.id);
        await audit(c, actor, 'award.deliver', awardId, {
            campaignId: id, deliveryId: d.id, recipientKind: input.recipientKind, version: a.row.version + 1
        });
        await finalAuth(c, actor, ['promotion.award.deliver'], ctx);
        return {
            replayed: false, delivery: deliveryDTO(d)
        };
    });
}
export async function replacePromotionAward(id: string, awardId: string, actor: DrawActor, token: string, input: z.infer<typeof replacementInput>) {
    return transaction(async (c) => {
        const perms = ['promotion.award.verify', 'promotion.award.allocate'];
        await lockCampaign(c, id, true);
        const ctx = await auth(c, actor, perms);
        const a = await award(c, awardId, id, ctx, true);
        const op = await operation(c, id, actor, token, 'award.replace', {
            awardId, ...input
        });
        if (op.replay) {
            const next = await award(c, op.replay.result_id, id, ctx);
            await finalAuth(c, actor, perms, ctx);
            return {
                replayed: true, award: next.dto, previousAward: a.dto
            };
        }
        checkMutable(a.row);
        checkVersion(a.row, input.expectedVersion);
        if (a.row.external_status !== 'impeded' && a.row.document_status !== 'impeded')
            throw fail('IMPEDED_AWARD_REQUIRED');
        if (new Date(a.prize.pickup_deadline).getTime() <= Date.now())
            throw fail('PRIZE_EXPIRED');
        const d = await currentDraw(c, id);
        if (d?.id !== a.row.draw_id)
            throw fail('DRAW_CONFLICT');
        const next = (await c.query(`SELECT e.receipt FROM jsonb_array_elements($2::jsonb) s JOIN promotion_entry e ON e.receipt=(s->>'receipt')::uuid
 JOIN campaign_participation cp ON cp.id=e.participation_id AND cp.campaign_id=e.campaign_id AND cp.listener_profile_id=e.listener_profile_id
 JOIN listener_profile p ON p.id=e.listener_profile_id JOIN listener_account ac ON ac.listener_profile_id=p.id
 WHERE s->>'kind'='alternate' AND e.campaign_id=$1 AND cp.status IN ('eligible','entered') AND p.status='active' AND p.deleted_at IS NULL
 AND ac.status='active' AND ac.email_verified_at IS NOT NULL AND NOT EXISTS(SELECT 1 FROM promotion_award x WHERE x.campaign_id=$1 AND x.receipt=e.receipt)
 ORDER BY (s->>'position')::integer LIMIT 1`, [id, JSON.stringify(d.selections)])).rows[0];
        if (!next)
            throw fail('NO_ELIGIBLE_ALTERNATE');
        const nextId = randomUUID();
        await c.query("UPDATE promotion_award SET lifecycle='cancelled',version=version+1 WHERE id=$1", [awardId]);
        await c.query('INSERT INTO promotion_award_replacement(previous_award_id,new_award_id,reason,performed_by) VALUES($1,$2,$3,$4)', [awardId, nextId, input.reason, actor.adminUserId]);
        await c.query('INSERT INTO promotion_award(id,campaign_id,prize_id,draw_id,receipt,allocated_by) VALUES($1,$2,$3,$4,$5,$6)', [nextId, id, a.row.prize_id, d.id, next.receipt, actor.adminUserId]);
        await record(c, id, actor, token, 'award.replace', op.hash, nextId);
        await audit(c, actor, 'award.replace', awardId, {
            campaignId: id, newAwardId: nextId, version: a.row.version + 1
        });
        const nextAward = await award(c, nextId, id, ctx);
        const previous = await award(c, awardId, id, ctx);
        await finalAuth(c, actor, perms, ctx);
        return {
            replayed: false, award: nextAward.dto, previousAward: previous.dto
        };
    });
}

// Shared, transaction-bound readers; HTTP callers must enforce global authorization.
export { award as loadPromotionAward, auth as authorizePromotionAwards, finalAuth as revalidatePromotionAwardRead };
