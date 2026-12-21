import { createHash } from 'node:crypto';
import type { PoolClient } from 'pg';
import { pool } from '../../database/client.js';
import { env } from '../../config/env.js';
import { AppError } from '../../lib/errors.js';
import { sweepstakeDraft, type SweepstakeDraft } from '../../schemas/sweepstake-editorial.js';
import { assertMaterialUnchanged, assertPublishable, material } from './domain.js';
import { adminDTO, assetView, publishedDTO, pagePath } from './read-model.js';
import { transaction, authorize, lock, enabled, frozen, replay, remember, audit, conflict, type Actor } from './repository.js';
async function op(c: PoolClient, a: Actor, token: string, action: string, input: unknown) {
    await c.query('SELECT pg_advisory_xact_lock(hashtext($1))', ['sweepstake-op:' + token]);
    return replay(c, a, token, action, input);
}
async function saveRevision(c: PoolClient, a: Actor, id: string, version: number, d: SweepstakeDraft, ruleVersion: number | null) {
    if (d.programId && !(await c.query("SELECT 1 FROM radio_program WHERE id=$1 AND radio_key='radio-88'", [d.programId])).rowCount)
        throw new AppError(422, 'PROGRAM_NOT_FOUND', 'Programa indisponivel.');
    await assetView(c, d.cover);
    for (const ref of d.gallery)
        await assetView(c, ref);
    const revision = (await c.query('INSERT INTO sweepstake_page_revision(campaign_id,version,content,rule_version,created_by) VALUES($1,$2,$3::jsonb,$4,$5) RETURNING id', [id, version, JSON.stringify(d), ruleVersion, a.adminUserId])).rows[0].id;
    for (const [index, ref] of [d.cover, ...d.gallery].entries())
        if (ref)
            await c.query('INSERT INTO sweepstake_revision_asset(revision_id,campaign_id,asset_id,role,position) VALUES($1,$2,$3,$4,$5)', [revision, id, ref.assetId, index === 0 ? 'cover' : 'gallery', index === 0 ? 0 : index - 1]);
    await c.query('UPDATE sweepstake_profile SET current_revision_id=$2,version=$3,updated_at=clock_timestamp() WHERE campaign_id=$1', [id, revision, version]);
    return revision;
}
async function configureRules(c: PoolClient, a: Actor, id: string, d: SweepstakeDraft, before?: SweepstakeDraft) {
    const policy = (await c.query('SELECT current_version FROM promotion_policy WHERE campaign_id=$1', [id])).rows[0];
    const changed = !before || ['regulation', 'externalRequirements', 'winnerCount', 'alternateCount'].some(k => (before as any)[k] !== (d as any)[k]);
    if (d.regulation.length < 20)
        return policy?.current_version ?? null;
    if (policy && !changed)
        return policy.current_version;
    const version = (policy?.current_version ?? 0) + 1;
    await c.query('INSERT INTO promotion_policy(campaign_id,current_version,enrollment_enabled) VALUES($1,$2,false) ON CONFLICT(campaign_id) DO UPDATE SET current_version=$2', [id, version]);
    await c.query('INSERT INTO promotion_rule(campaign_id,version,regulation,external_requirements,created_by,winner_count,alternate_count) VALUES($1,$2,$3,$4,$5,$6,$7)', [id, version, d.regulation, d.externalRequirements, a.adminUserId, d.winnerCount, d.alternateCount]);
    return version;
}
export async function createEditorialSweepstake(a: Actor, token: string, d: SweepstakeDraft) {
    enabled();
    return transaction(a, 'sweepstake.page.edit', async (c) => {
        const previous = await op(c, a, token, 'sweepstake.create', d);
        if (previous.result)
            return {
                replayed: true, item: await adminDTO(c, previous.result.id)
            };
        const campaign = (await c.query(`INSERT INTO campaign(slug,name,title,description,type,status,starts_at,ends_at,privacy_notice_version,privacy_notice_url,terms_url)
 VALUES($1,$2,$3,$4,'sweepstake','draft',$5,$6,$7,$8,$9) RETURNING id`, [d.slug, d.internalName, d.title, d.description, d.startsAt ?? new Date().toISOString(), d.endsAt, d.privacyNoticeVersion, d.privacyNoticeUrl, d.termsUrl])).rows[0];
        await c.query('INSERT INTO sweepstake_profile(campaign_id,created_by) VALUES($1,$2)', [campaign.id, a.adminUserId]);
        const rule = await configureRules(c, a, campaign.id, d);
        await saveRevision(c, a, campaign.id, 1, d, rule);
        await audit(c, a, campaign.id, 1, 'sweepstake.create');
        await remember(c, a, token, 'sweepstake.create', previous.hash, {
            id: campaign.id
        });
        return {
            replayed: false, item: await adminDTO(c, campaign.id)
        };
    });
}
export async function updateEditorialSweepstake(a: Actor, id: string, token: string, d: SweepstakeDraft, expectedVersion: number) {
    enabled();
    return transaction(a, 'sweepstake.page.edit', async (c) => {
        const previous = await op(c, a, token, 'sweepstake.update', {
            id, d, expectedVersion
        });
        if (previous.result)
            return {
                replayed: true, item: await adminDTO(c, id)
            };
        const locked = await lock(c, id);
        await authorize(c, a, 'sweepstake.page.edit');
        if (locked.profile.version !== expectedVersion)
            throw conflict('VERSION_CONFLICT');
        if (locked.profile.archived)
            throw conflict('SWEEPSTAKE_ARCHIVED');
        const before = await adminDTO(c, id);
        assertMaterialUnchanged(before.draft, d, before.frozen);
        const changed = JSON.stringify(material(before.draft)) !== JSON.stringify(material(d));
        if (changed && locked.campaign.status === 'active')
            throw new AppError(409,'MATERIAL_EDIT_REQUIRES_PAUSE','Pause as inscricoes antes de alterar condicoes materiais.');
        const rule = await configureRules(c, a, id, d, before.draft);
        if (!before.frozen)
            await c.query(`UPDATE campaign SET name=$2,title=$3,description=$4,starts_at=$5,ends_at=$6,privacy_notice_version=$7,privacy_notice_url=$8,terms_url=$9,
 status=CASE WHEN $10 AND status='active' THEN 'paused' ELSE status END,updated_at=clock_timestamp() WHERE id=$1`, [id, d.internalName, d.title, d.description, d.startsAt ?? locked.campaign.starts_at, d.endsAt, d.privacyNoticeVersion, d.privacyNoticeUrl, d.termsUrl, changed]);
        await saveRevision(c, a, id, expectedVersion + 1, d, rule);
        await audit(c, a, id, expectedVersion + 1, 'sweepstake.update');
        await remember(c, a, token, 'sweepstake.update', previous.hash, {
            id
        });
        return {
            replayed: false, item: await adminDTO(c, id)
        };
    });
}
export async function editorialCommand(a: Actor, id: string, token: string, action: 'publish' | 'unpublish' | 'archive' | 'open' | 'pause' | 'close', expectedVersion: number) {
    enabled();
    const cap = action === 'archive' ? 'sweepstake.archive' : ['open', 'pause', 'close'].includes(action) ? 'sweepstake.entries.manage' : 'sweepstake.page.publish';
    return transaction(a, cap, async (c) => {
        const previous = await op(c, a, token, 'sweepstake.' + action, {
            id, expectedVersion
        });
        if (previous.result)
            return {
                replayed: true, item: await adminDTO(c, id)
            };
        const locked = await lock(c, id);
        await authorize(c, a, cap);
        if (locked.profile.version !== expectedVersion)
            throw conflict('VERSION_CONFLICT');
        if (locked.profile.archived)
            throw conflict('SWEEPSTAKE_ARCHIVED');
        const before = await adminDTO(c, id);
        if (action === 'publish') {
            assertPublishable(before.draft);
            if (!before.ruleVersion)
                throw conflict('REGULATION_REQUIRED');
            await c.query("SELECT pg_advisory_xact_lock(hashtext('sweepstake:routes'))");
            const path = pagePath(before.draft.slug);
            const route = (await c.query('SELECT campaign_id FROM sweepstake_route_alias WHERE path=$1', [path])).rows[0];
            if (route && route.campaign_id !== id)
                throw conflict('SLUG_CONFLICT');
            await c.query('UPDATE sweepstake_route_alias SET canonical=false WHERE campaign_id=$1', [id]);
            await c.query('INSERT INTO sweepstake_route_alias(path,campaign_id,canonical) VALUES($1,$2,true) ON CONFLICT(path) DO UPDATE SET canonical=true', [path, id]);
            await c.query('INSERT INTO sweepstake_publication(campaign_id,revision_id,published_by) VALUES($1,$2,$3) ON CONFLICT(campaign_id) DO UPDATE SET revision_id=$2,active=true,published_by=$3,published_at=clock_timestamp()', [id, locked.profile.current_revision_id, a.adminUserId]);
        }
        else if (action === 'unpublish')
            await c.query('UPDATE sweepstake_publication SET active=false WHERE campaign_id=$1', [id]);
        else if (action === 'archive') {
            await c.query('UPDATE sweepstake_profile SET archived=true WHERE campaign_id=$1', [id]);
            await c.query('UPDATE sweepstake_publication SET active=false WHERE campaign_id=$1', [id]);
            await c.query("UPDATE campaign SET status=CASE WHEN status='active' THEN 'paused' ELSE status END WHERE id=$1", [id]);
        }
        else if (action === 'open') {
            assertPublishable(before.draft);
            if (!env.LISTENER_PROMOTIONS_ENABLED || !env.LISTENER_ACCOUNTS_ENABLED)
                throw conflict('PROMOTION_ENROLLMENT_DISABLED');
            const pub = (await c.query('SELECT 1 FROM sweepstake_publication WHERE campaign_id=$1 AND active AND revision_id=$2', [id, locked.profile.current_revision_id])).rowCount;
            if (!pub || !before.ruleVersion || locked.campaign.status === 'closed' || new Date(before.draft.endsAt!).getTime() <= Date.now())
                throw conflict('SWEEPSTAKE_NOT_OPENABLE');
            await c.query('UPDATE promotion_policy SET enrollment_enabled=true WHERE campaign_id=$1', [id]);
            await c.query("UPDATE campaign SET status='active' WHERE id=$1", [id]);
        }
        else
            await c.query('UPDATE campaign SET status=$2 WHERE id=$1', [id, action === 'pause' ? 'paused' : 'closed']);
        await c.query('UPDATE sweepstake_profile SET version=version+1,updated_at=clock_timestamp() WHERE campaign_id=$1', [id]);
        await audit(c, a, id, expectedVersion + 1, 'sweepstake.' + action);
        await remember(c, a, token, 'sweepstake.' + action, previous.hash, {
            id
        });
        return {
            replayed: false, item: await adminDTO(c, id)
        };
    });
}
export async function getEditorialSweepstake(a: Actor, id: string) {
    return transaction(a, 'sweepstake.page.read', async (c) => ({
        item: await adminDTO(c, id)
    }));
}
export async function listEditorialSweepstakes(a: Actor, f: {
    page: number;
    pageSize: number;
    q?: string;
    state?: string;
}) {
    return transaction(a, 'sweepstake.page.read', async (c) => {
        const search = f.q ? '%' + f.q.replace(/[\\%_]/g, '\\$&') + '%' : null;
        const state = "CASE WHEN s.archived THEN 'archived' WHEN p.active THEN 'published' WHEN p.revision_id IS NOT NULL THEN 'unpublished' ELSE 'draft' END";
        const from = `FROM sweepstake_profile s JOIN sweepstake_page_revision r ON r.id=s.current_revision_id LEFT JOIN sweepstake_publication p ON p.campaign_id=s.campaign_id WHERE ($1::text IS NULL OR r.content->>'title' ILIKE $1 OR r.content->>'internalName' ILIKE $1) AND ($2::text IS NULL OR (${state})=$2)`;
        const total = Number((await c.query('SELECT count(*) ' + from, [search, f.state ?? null])).rows[0].count);
        const rows = (await c.query('SELECT s.campaign_id ' + from + ' ORDER BY s.created_at DESC,s.campaign_id DESC LIMIT $3 OFFSET $4', [search, f.state ?? null, f.pageSize, (f.page - 1) * f.pageSize])).rows;
        const items = [];
        for (const r of rows)
            items.push(await adminDTO(c, r.campaign_id));
        return {
            enabled: env.SWEEPSTAKES_ENABLED, items, pagination: {
                page: f.page, pageSize: f.pageSize, total, totalPages: Math.ceil(total / f.pageSize)
            }
        };
    });
}
export async function editorialHistory(a: Actor, id: string) {
    return transaction(a, 'sweepstake.page.read', async (c) => {
        await adminDTO(c, id);
        return {
            items: (await c.query('SELECT version,action,actor_id AS "actorId",created_at AS "createdAt" FROM sweepstake_history WHERE campaign_id=$1 ORDER BY created_at DESC,id DESC LIMIT 200', [id])).rows
        };
    });
}
export async function publicSweepstakes(f: {
    page: number;
    pageSize: number;
    state?: string;
}) {
    if (!env.SWEEPSTAKES_ENABLED)
        return {
            enabled: false, items: [], pagination: {
                page: f.page, pageSize: f.pageSize, total: 0, totalPages: 0
            }
        };
    const c = await pool.connect();
    try {
        await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
        const now = (await c.query('SELECT clock_timestamp() AS now')).rows[0].now;
        const state = "CASE WHEN c.status='closed' OR (r.content->>'endsAt')::timestamptz<=$2::timestamptz THEN 'closed' WHEN c.status IN ('draft','paused') THEN 'paused' WHEN (r.content->>'startsAt')::timestamptz>$2::timestamptz THEN 'upcoming' ELSE 'open' END";
        const from = `FROM sweepstake_publication p JOIN sweepstake_profile s ON s.campaign_id=p.campaign_id JOIN campaign c ON c.id=s.campaign_id JOIN sweepstake_page_revision r ON r.id=p.revision_id
 JOIN sweepstake_route_alias rt ON rt.campaign_id=s.campaign_id AND rt.canonical JOIN promotion_policy pol ON pol.campaign_id=s.campaign_id
 LEFT JOIN sweepstake_asset asset ON asset.asset_id=(r.content#>>'{cover,assetId}')::uuid LEFT JOIN media_asset media ON media.id=asset.asset_id
 WHERE p.active AND NOT s.archived AND c.archived_at IS NULL AND $2::timestamptz IS NOT NULL AND ($1::text IS NULL OR (${state})=$1)`;
        const total = Number((await c.query('SELECT count(*) ' + from, [f.state ?? null, now])).rows[0].count);
        const rows = (await c.query(`SELECT r.content,r.rule_version,rt.path,(pol.enrollment_enabled AND p.revision_id=s.current_revision_id AND r.rule_version=pol.current_version) AS enrollment_enabled,asset.renditions,media.id AS asset_id,media.width,media.height,(${state}) AS entries_state ${from} ORDER BY p.published_at DESC,s.campaign_id DESC LIMIT $3 OFFSET $4`, [f.state ?? null, now, f.pageSize, (f.page - 1) * f.pageSize])).rows;
        const items = rows.map(r => {
            const d = sweepstakeDraft.parse(r.content);
            return {
                slug: d.slug, title: d.title, summary: d.summary, publicPath: r.path,
                cover: r.asset_id ? {
                    id: r.asset_id, url: r.renditions.at(-1).url, width: r.width, height: r.height, variants: r.renditions, altText: d.cover!.altText, focalX: d.cover!.focalX, focalY: d.cover!.focalY
                } : null,
                startsAt: d.startsAt, endsAt: d.endsAt, entriesState: r.entries_state, enrollmentEnabled: env.LISTENER_PROMOTIONS_ENABLED && env.LISTENER_ACCOUNTS_ENABLED && r.enrollment_enabled && r.entries_state === 'open', winnerCount: d.winnerCount, alternateCount: d.alternateCount, ruleVersion: r.rule_version
            };
        });
        await c.query('COMMIT');
        return {
            enabled: true, items, pagination: {
                page: f.page, pageSize: f.pageSize, total, totalPages: Math.ceil(total / f.pageSize)
            }
        };
    }
    catch (e) {
        await c.query('ROLLBACK');
        throw e;
    }
    finally {
        c.release();
    }
}
export async function adoptionInventory(c: PoolClient) {
    const rows = (await c.query(`SELECT p.campaign_id,p.current_version,p.enrollment_enabled,p.next_number::text,c.updated_at,c.slug,c.name,c.title,c.description,c.starts_at,c.ends_at,c.status,c.privacy_notice_version,c.privacy_notice_url,c.terms_url,
 r.regulation,r.external_requirements,r.winner_count,r.alternate_count,
 (SELECT count(*)::text FROM promotion_entry e WHERE e.campaign_id=p.campaign_id) AS entry_count,
 (SELECT count(*)::text FROM promotion_draw d WHERE d.campaign_id=p.campaign_id) AS draw_count,
 (SELECT count(*)::text FROM promotion_award a WHERE a.campaign_id=p.campaign_id) AS award_count
 FROM promotion_policy p JOIN campaign c ON c.id=p.campaign_id JOIN promotion_rule r ON r.campaign_id=p.campaign_id AND r.version=p.current_version
 LEFT JOIN sweepstake_profile s ON s.campaign_id=p.campaign_id WHERE s.campaign_id IS NULL ORDER BY p.campaign_id`)).rows;
    const blockedIds = rows.flatMap(r => {
        const reasons: string[] = [];
        if (r.name.length > 160 || r.title.length > 160)
            reasons.push('EDITORIAL_TITLE_TOO_LONG');
        if (!r.description.trim() || r.description.length > 4000)
            reasons.push('PRIZE_PRESENTATION_REQUIRES_REVIEW');
        if (!sweepstakeDraft.safeParse({
            internalName: r.name, slug: r.slug ?? 'legacy-policy', title: r.title, description: r.description, prizeDescription: r.description, startsAt: r.starts_at.toISOString(), endsAt: r.ends_at?.toISOString() ?? null, privacyNoticeVersion: r.privacy_notice_version, privacyNoticeUrl: r.privacy_notice_url, termsUrl: r.terms_url, regulation: r.regulation, externalRequirements: r.external_requirements, winnerCount: r.winner_count, alternateCount: r.alternate_count
        }).success)
            reasons.push('LEGACY_FIELDS_REQUIRE_REVIEW');
        if (Number(r.entry_count) > 0 && !r.ends_at)
            reasons.push('ACCEPTED_WINDOW_HAS_NO_END');
        return reasons.length ? [{
                id: r.campaign_id, reasons
            }] : [];
    });
    return {
        eligibleIds: rows.filter(r => !blockedIds.some(b => b.id === r.campaign_id)).map(r => r.campaign_id), blockedIds, fingerprint: createHash('sha256').update(JSON.stringify(rows)).digest('hex'), legacyCount: Number((await c.query("SELECT count(*) FROM campaign c WHERE c.type='sweepstake' AND NOT EXISTS(SELECT 1 FROM promotion_policy p WHERE p.campaign_id=c.id) AND NOT EXISTS(SELECT 1 FROM sweepstake_profile s WHERE s.campaign_id=c.id)")).rows[0].count), alreadyAdopted: Number((await c.query('SELECT count(*) FROM sweepstake_profile')).rows[0].count)
    };
}
export async function dryRunAdoption(a: Actor) {
    return transaction(a, 'sweepstake.adopt', adoptionInventory);
}
export async function adoptSweepstakes(a: Actor, token: string, ids: string[], fingerprint: string) {
    enabled();
    return transaction(a, 'sweepstake.adopt', async (c) => {
        const previous = await op(c, a, token, 'sweepstake.adopt', {
            ids: [...ids].sort(), fingerprint
        });
        if (previous.result)
            return {
                replayed: true, adoptedIds: previous.result.ids
            };
        await c.query("SELECT pg_advisory_xact_lock(hashtext('sweepstake:adoption'))");
        for (const id of [...ids].sort())
            await c.query('SELECT id FROM campaign WHERE id=$1 FOR UPDATE', [id]);
        await authorize(c, a, 'sweepstake.adopt');
        const inventory = await adoptionInventory(c);
        if (inventory.fingerprint !== fingerprint || ids.some(id => !inventory.eligibleIds.includes(id)))
            throw conflict('ADOPTION_INVENTORY_CHANGED');
        for (const id of ids) {
            const r = (await c.query('SELECT c.*,r.version,r.regulation,r.external_requirements,r.winner_count,r.alternate_count FROM campaign c JOIN promotion_policy p ON p.campaign_id=c.id JOIN promotion_rule r ON r.campaign_id=c.id AND r.version=p.current_version WHERE c.id=$1', [id])).rows[0];
            const d = sweepstakeDraft.parse({
                internalName: r.name, slug: r.slug, title: r.title, description: r.description, prizeDescription: r.description, startsAt: r.starts_at.toISOString(), endsAt: r.ends_at?.toISOString() ?? null, privacyNoticeVersion: r.privacy_notice_version, privacyNoticeUrl: r.privacy_notice_url, termsUrl: r.terms_url, regulation: r.regulation, externalRequirements: r.external_requirements, winnerCount: r.winner_count, alternateCount: r.alternate_count
            });
            await c.query('INSERT INTO sweepstake_profile(campaign_id,created_by) VALUES($1,$2)', [id, a.adminUserId]);
            await saveRevision(c, a, id, 1, d, r.version);
            await audit(c, a, id, 1, 'sweepstake.adopt');
        }
        await remember(c, a, token, 'sweepstake.adopt', previous.hash, {
            ids
        });
        return {
            replayed: false, adoptedIds: ids
        };
    });
}
