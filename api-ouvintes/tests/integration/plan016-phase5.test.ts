import { insertHistoricalSweepstake } from '../helpers/historical-sweepstake.js';
import { beforeAll, beforeEach, afterAll, describe, it, expect, vi } from 'vitest';
import { randomUUID, randomInt } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { pool } from '../../src/database/client.js';
import { buildApp } from '../../src/app.js';
import { env } from '../../src/config/env.js';
import { cpfLookup, validCpf } from '../../src/lib/listener-security.js';
import { setPromotionRules } from '../../src/services/promotion-service.js';
const suite = process.env.RUN_PLAN016_PHASE5_TESTS === 'true' ? describe : describe.skip;
suite('Plan016 Phase5 PostgreSQL bounded prize operations', () => {
    let app: FastifyInstance, campaign: string, draw: any, prize: any, a: Op;
    let ip = 0;
    type Op = {
        id: string;
        sid: string;
        role: string;
        headers: Record<string, string>;
    };
    const all = {
        'campaign.read': 'global', 'listener.read': 'global', 'sweepstake.read': 'global', 'sweepstake.draw': 'global', 'sweepstake.redraw': 'global', 'promotion.prize.read': 'global', 'promotion.prize.manage': 'global', 'promotion.award.allocate': 'global', 'promotion.award.verify': 'global', 'promotion.award.contact': 'global', 'promotion.award.deliver': 'global', 'listener.phone.read': 'global'
    };
    const identities = new Map<string, {
        cpf: string;
        name: string;
    }>();
    const noNetwork = vi.fn(() => {
        throw Error('Network forbidden');
    });
    function cpf() {
        let base = String(randomInt(100000000, 999999999));
        for (let n = 9; n < 11; n++) {
            const sum = [...base].reduce((s, d, i) => s + Number(d) * (n + 1 - i), 0);
            const value = (sum * 10) % 11;
            base += String(value === 10 ? 0 : value);
        }
        if (!validCpf(base))
            throw Error('Fixture CPF generator');
        return base;
    }
    async function operator(grants: Record<string, string> = all): Promise<Op> {
        const id = randomUUID();
        await pool.query("INSERT INTO admin_user(id,name,username,password_hash,role) VALUES($1,'Fixture',$2,'fixture','viewer')", [id, id]);
        const role = (await pool.query("INSERT INTO role(key,name) VALUES($1,'Fixture') RETURNING id", [id])).rows[0].id;
        await pool.query('INSERT INTO admin_user_role(admin_user_id,role_id) VALUES($1,$2)', [id, role]);
        for (const [key, scope] of Object.entries(grants)) {
            await pool.query('INSERT INTO role_permission(role_id,permission_id) SELECT $1,id FROM permission WHERE key=$2', [role, key]);
            await pool.query('INSERT INTO role_permission_scope(role_id,permission_id,scope_type) SELECT $1,id,$3 FROM permission WHERE key=$2', [role, key, scope]);
        }
        const sid = (await pool.query("INSERT INTO admin_session(admin_user_id,authz_version,expires_at) VALUES($1,1,clock_timestamp()+interval '1 hour') RETURNING id", [id])).rows[0].id;
        return {
            id, sid, role, headers: {
                authorization: 'Bearer ' + app.jwt.sign({
                    sub: id, sid, authzVersion: 1, role: 'viewer', name: 'Fixture', username: id
                })
            }
        };
    }
    function call(path: string, payload?: object, method: 'GET' | 'POST' | 'PUT' = payload ? 'POST' : 'GET', who = a, key = randomUUID(), id = campaign) {
        return app.inject({
            method, url: '/api/admin/campaigns/' + id + path, remoteAddress: '192.0.2.' + (++ip % 250 + 1), headers: {
                ...who.headers, 'idempotency-key': key
            }, ...(payload ? {
                payload
            } : {})
        });
    }
    const prizeInput = (patch = {}) => ({
        title: 'Fixture kit', description: 'Synthetic prize', quantity: 1, pickupLocation: 'Radio fixture', pickupAddress: 'Fixture Street 100', pickupInstructions: 'Business pickup only', pickupDeadline: new Date(Date.now() + 86400000).toISOString(), allowThirdParty: false, ...patch
    });
    async function allocate(p = prize, selection = draw.selections[0]) {
        const r = await call('/promotion-awards', {
            prizeId: p.id, drawId: draw.drawId, receipt: selection.receipt
        });
        expect(r.statusCode, r.body).toBe(201);
        return r.json().award;
    }
    async function verify(award: any, externalStatus = 'approved', documentStatus = 'approved') {
        const r = await call('/promotion-awards/' + award.id + '/verification', {
            expectedVersion: award.version, externalStatus, documentStatus, reason: 'Synthetic manual verification completed.'
        }, 'PUT');
        expect(r.statusCode, r.body).toBe(200);
        return r.json().award;
    }
    const deliveryBody = (award: any, kind = 'self') => ({
        expectedVersion: award.version, recipientKind: kind, winnerName: identities.get(award.receipt)!.name, winnerCpf: identities.get(award.receipt)!.cpf
    });
    async function waitForLock(fragment: string) {
        for (let i = 0; i < 150; i++) {
            const r = await pool.query("SELECT 1 FROM pg_stat_activity WHERE datname=current_database() AND wait_event_type='Lock' AND query LIKE $1", ['%' + fragment + '%']);
            if (r.rowCount)
                return;
            await new Promise(resolve => setTimeout(resolve, 20));
        }
        throw Error('Expected blocking lock: ' + fragment);
    }
    beforeAll(async () => {
        const u = new URL(process.env.DATABASE_URL!);
        if (u.hostname !== '127.0.0.1' || u.port !== '55479' || u.pathname !== '/plan016_phase5_test')
            throw Error('Dedicated Phase5 DB required');
        vi.stubGlobal('fetch', noNetwork);
        app = await buildApp();
        await app.ready();
    });
    beforeEach(async () => {
        env.LISTENER_PROMOTION_AWARDS_ENABLED = true;
        a = await operator();
        campaign = (await insertHistoricalSweepstake("INSERT INTO campaign(slug,name,title,description,type,status,starts_at,privacy_notice_version,privacy_notice_url) VALUES($1,'Fixture','Fixture','Fixture','sweepstake','draft',now(),'fixture','/privacy') RETURNING id", [randomUUID()])).rows[0].id;
        await setPromotionRules(campaign, {
            expectedVersion: 0, regulation: 'Synthetic regulation for prize testing.', externalRequirements: 'Manual', enrollmentEnabled: true, winnerCount: 2, alternateCount: 4
        }, a.id);
        for (let n = 1; n <= 8; n++) {
            const name = 'José da Silva';
            const document = cpf();
            const profile = (await pool.query("INSERT INTO listener_profile(name,neighborhood,city,phone) VALUES($1,'Fixture Area','Fixture City','00000000000') RETURNING id", [name])).rows[0].id;
            await pool.query("INSERT INTO listener_account(listener_profile_id,email_normalized,password_hash,email_verified_at,cpf_lookup,cpf_ciphertext,cpf_last_two,origin,status) VALUES($1,$2,'FIXTURE_PASSWORD',now(),$3,'FIXTURE_CIPHER','99','web','active')", [profile, randomUUID() + '@example.test', cpfLookup(document)]);
            const c = await pool.connect();
            try {
                await c.query('BEGIN');
                const cp = (await c.query('INSERT INTO campaign_participation(campaign_id,listener_profile_id) VALUES($1,$2) RETURNING id', [campaign, profile])).rows[0].id;
                const receipt = (await c.query('INSERT INTO promotion_entry(campaign_id,listener_profile_id,participation_id,rule_version,registration_number) VALUES($1,$2,$3,1,$4) RETURNING receipt', [campaign, profile, cp, n])).rows[0].receipt;
                identities.set(receipt, {
                    cpf: document, name
                });
                await c.query('COMMIT');
            }
            catch (e) {
                await c.query('ROLLBACK');
                throw e;
            }
            finally {
                c.release();
            }
        }
        await pool.query("UPDATE campaign SET status='closed' WHERE id=$1", [campaign]);
        const d = await call('/promotion-draws', {
            ruleVersion: 1
        });
        expect(d.statusCode, d.body).toBe(201);
        draw = d.json().draw;
        const p = await call('/promotion-prizes', prizeInput());
        expect(p.statusCode, p.body).toBe(201);
        prize = p.json().prize;
    });
    afterAll(async () => {
        vi.unstubAllGlobals();
        await app?.close();
        await pool.end();
    });
    it('catalog defaults/versions/strict limits and freezes allocated prize', async () => {
        expect(prize).toMatchObject({
            allowThirdParty: false, version: 1, availableCount: 1, frozen: false
        });
        const p = await call('/promotion-prizes/' + prize.id, {
            ...prizeInput(), expectedVersion: 1
        }, 'PUT');
        expect(p.statusCode).toBe(200);
        expect(p.json().prize.version).toBe(2);
        expect((await call('/promotion-prizes/' + prize.id, {
            ...prizeInput(), expectedVersion: 1
        }, 'PUT')).json().code).toBe('VERSION_CONFLICT');
        await allocate();
        expect((await call('/promotion-prizes/' + prize.id, {
            ...prizeInput(), expectedVersion: 2
        }, 'PUT')).json().code).toBe('PRIZE_FROZEN');
        expect((await call('/promotion-prizes', prizeInput({
            quantity: 101
        }))).statusCode).toBe(400);
    });
    it('allocates only current winners, inventory is serialized and receipts never merge', async () => {
        const alt = draw.selections.find((s: any) => s.kind === 'alternate');
        expect((await call('/promotion-awards', {
            prizeId: prize.id, drawId: draw.drawId, receipt: alt.receipt
        })).json().code).toBe('CURRENT_WINNER_REQUIRED');
        const key = randomUUID(), payload = {
            prizeId: prize.id, drawId: draw.drawId, receipt: draw.selections[0].receipt
        };
        const results = await Promise.all(Array.from({
            length: 4
        }, () => call('/promotion-awards', payload, 'POST', a, key)));
        expect(results.filter(x => x.statusCode === 201)).toHaveLength(1);
        expect(results.filter(x => x.statusCode === 200)).toHaveLength(3);
        expect((await call('/promotion-awards', {
            ...payload, receipt: draw.selections[1].receipt
        })).json().code).toBe('PRIZE_EXHAUSTED');
        expect((await call('/promotion-awards', payload, 'POST', a, key)).json().replayed).toBe(true);
    });
    it('manual verification is optimistic/audited and contact requires both capabilities', async () => {
        let award = await allocate();
        expect(award.status).toBe('pending_verification');
        award = await verify(award);
        expect(award.status).toBe('ready_for_pickup');
        expect((await call('/promotion-awards/' + award.id + '/verification', {
            expectedVersion: 1, externalStatus: 'pending', documentStatus: 'pending', reason: 'Another synthetic manual review.'
        }, 'PUT')).json().code).toBe('VERSION_CONFLICT');
        const contact = await call('/promotion-awards/' + award.id + '/contact-attempts', {
            expectedVersion: award.version, channel: 'phone', outcome: 'no_answer', note: 'Retry during business hours.'
        });
        expect(contact.statusCode).toBe(201);
        const readOnly = await operator({
            'campaign.read': 'global', 'listener.read': 'global', 'promotion.prize.read': 'global', 'promotion.award.contact': 'global'
        });
        const detail = await call('/promotion-awards/' + award.id, undefined, 'GET', readOnly);
        expect(detail.json().award.listener).toMatchObject({
            name: 'José da Silva'
        });
        expect(detail.json().award.contact).toBeNull();
        expect(detail.json().contactAttempts).toBeNull();
        expect((await call('/promotion-awards/' + award.id + '/contact-attempts', {
            expectedVersion: 3, channel: 'phone', outcome: 'reached', note: ''
        }, 'POST', readOnly)).statusCode).toBe(403);
        const full = await call('/promotion-awards/' + award.id);
        expect(full.json().award.contact.phone).toBe('00000000000');
        expect(full.json().contactAttempts).toHaveLength(1);
        expect(full.json().verificationHistory).toHaveLength(1);
    });
    it('delivery requires verified exact canonical winner and is one-time/idempotent', async () => {
        let award = await allocate();
        expect((await call('/promotion-awards/' + award.id + '/delivery', deliveryBody(award))).json().code).toBe('VERIFICATION_REQUIRED');
        award = await verify(award);
        const path = '/promotion-awards/' + award.id + '/delivery';
        for (const patch of [{
                winnerName: 'Wrong Name'
            }, {
                winnerCpf: '11111111111'
            }])
            expect((await call(path, {
                ...deliveryBody(award), ...patch
            })).json().code).toBe('WINNER_IDENTITY_MISMATCH');
        const key = randomUUID(), body = {
            ...deliveryBody(award), winnerName: '  JOSE   DA SILVA '
        };
        const responses = await Promise.all(Array.from({
            length: 5
        }, () => call(path, body, 'POST', a, key)));
        expect(responses.filter(r => r.statusCode === 201)).toHaveLength(1);
        expect(responses.filter(r => r.statusCode === 200)).toHaveLength(4);
        const out = responses[0]!.json().delivery;
        expect(Object.keys(out).sort()).toEqual(['awardId', 'deliveredAt', 'deliveredBy', 'id', 'recipientKind', 'reference']);
        expect((await call(path, body)).json().code).toBe('AWARD_NOT_MUTABLE');
        const raw = identities.get(award.receipt)!.cpf;
        expect(JSON.stringify((await pool.query('SELECT * FROM promotion_award_operation WHERE campaign_id=$1', [campaign])).rows)).not.toContain(raw);
        expect(JSON.stringify((await pool.query("SELECT metadata FROM admin_audit_log WHERE metadata->>'campaignId'=$1", [campaign])).rows)).not.toContain(raw);
        await expect(pool.query('DELETE FROM promotion_award_delivery WHERE award_id=$1', [award.id])).rejects.toMatchObject({
            code: '23514'
        });
    });
    it('thirdparty is explicit prize opt-in but uses only the WINNER name/document', async () => {
        let award = await verify(await allocate());
        expect((await call('/promotion-awards/' + award.id + '/delivery', deliveryBody(award, 'third_party'))).json().code).toBe('THIRD_PARTY_PICKUP_DISABLED');
        const p = await call('/promotion-prizes', prizeInput({
            allowThirdParty: true
        }));
        award = await verify(await allocate(p.json().prize, draw.selections[1]));
        const result = await call('/promotion-awards/' + award.id + '/delivery', deliveryBody(award, 'third_party'));
        expect(result.statusCode, result.body).toBe(201);
        expect(result.json().delivery.recipientKind).toBe('third_party');
        expect(result.body).not.toContain('winnerCpf');
        expect(result.body).not.toContain('winnerName');
    });
    it('expired prize blocks pickup without silently extending deadline', async () => {
        const p = await call('/promotion-prizes', prizeInput({
            pickupDeadline: new Date(Date.now() + 2000).toISOString()
        }));
        let award = await verify(await allocate(p.json().prize));
        await pool.query('SELECT pg_sleep(2.1)');
        const r = await call('/promotion-awards/' + award.id + '/delivery', deliveryBody(award));
        expect(r.json().code).toBe('PRIZE_EXPIRED');
        expect((await pool.query('SELECT 1 FROM promotion_award_delivery WHERE award_id=$1', [award.id])).rowCount).toBe(0);
    });
    it('impeded explicit replacement picks next eligible ordered alternate and resets verification', async () => {
        let award = await verify(await allocate(), 'impeded', 'approved');
        const alts = draw.selections.filter((s: any) => s.kind === 'alternate');
        await pool.query("UPDATE campaign_participation SET status='withdrawn' WHERE id=(SELECT participation_id FROM promotion_entry WHERE receipt=$1)", [alts[0].receipt]);
        const key = randomUUID(), body = {
            expectedVersion: award.version, reason: 'Impedimento confirmado; convocar proximo suplente.'
        };
        const path = '/promotion-awards/' + award.id + '/replace-by-next-alternate';
        const r = await call(path, body, 'POST', a, key);
        expect(r.statusCode, r.body).toBe(201);
        expect(r.json().award.receipt).toBe(alts[1].receipt);
        expect(r.json().award.status).toBe('pending_verification');
        expect(r.json().previousAward.status).toBe('replaced');
        expect(r.json().previousAward.replacementAwardId).toBe(r.json().award.id);
        expect((await call(path, body, 'POST', a, key)).json().replayed).toBe(true);
        const catalog = await call('/promotion-prizes');
        expect(catalog.json().items[0]).toMatchObject({
            allocatedCount: 1, availableCount: 0
        });
        const detail = await call('/promotion-awards/' + award.id);
        expect(detail.json().replacementHistory).toHaveLength(1);
        await expect(pool.query('DELETE FROM promotion_award_replacement WHERE previous_award_id=$1', [award.id])).rejects.toMatchObject({
            code: '23514'
        });
    });
    it('delivery and replacement races cannot double-spend; nonimpeded cannot invoke alternate', async () => {
        const award = await verify(await allocate());
        expect((await call('/promotion-awards/' + award.id + '/replace-by-next-alternate', {
            expectedVersion: award.version, reason: 'Attempt requires manual impediment.'
        })).json().code).toBe('IMPEDED_AWARD_REQUIRED');
        const r = await call('/promotion-awards/' + award.id + '/delivery', deliveryBody(award));
        expect(r.statusCode).toBe(201);
        expect((await call('/promotion-awards/' + award.id + '/verification', {
            expectedVersion: 3, externalStatus: 'impeded', documentStatus: 'approved', reason: 'Cannot change delivered result.'
        }, 'PUT')).json().code).toBe('AWARD_NOT_MUTABLE');
    });
    it('allocated liability blocks initial draw/redraw request and approval', async () => {
        const req = await call('/promotion-redraw-requests', {
            previousDrawId: draw.drawId, reason: 'Synthetic redraw before allocation.'
        });
        expect(req.statusCode).toBe(201);
        await allocate();
        expect((await call('/promotion-draws', {
            ruleVersion: 1
        })).json().code).toBe('AWARDS_ALREADY_ALLOCATED');
        expect((await call('/promotion-redraw-requests', {
            previousDrawId: draw.drawId, reason: 'Synthetic redraw after allocation.'
        })).json().code).toBe('AWARDS_ALREADY_ALLOCATED');
        const b = await operator();
        expect((await call('/promotion-redraw-requests/' + req.json().request.requestId + '/approve', {}, 'POST', b)).json().code).toBe('AWARDS_ALREADY_ALLOCATED');
    });
    it('no default grants, scoped users denied, gate off, campaign isolation and strict PII bodies', async () => {
        const roleCounts = await pool.query("SELECT 1 FROM role_permission rp JOIN role r ON r.id=rp.role_id JOIN permission p ON p.id=rp.permission_id WHERE p.key LIKE 'promotion.%' AND r.key IN ('admin','marketing','super_admin')");
        expect(roleCounts.rowCount).toBe(0);
        const scoped = await operator({
            ...all, 'promotion.prize.read': 'own'
        });
        expect((await call('/promotion-prizes', undefined, 'GET', scoped)).statusCode).toBe(403);
        env.LISTENER_PROMOTION_AWARDS_ENABLED = false;
        expect((await call('/promotion-prizes', prizeInput())).json().code).toBe('PROMOTION_AWARDS_DISABLED');
        expect((await call('/promotion-prizes')).json().enabled).toBe(false);
        env.LISTENER_PROMOTION_AWARDS_ENABLED = true;
        const award = await allocate();
        expect((await call('/promotion-awards/' + award.id, undefined, 'GET', a, randomUUID(), randomUUID())).statusCode).toBe(404);
        expect((await call('/promotion-awards/' + award.id + '/delivery', {
            ...deliveryBody(award), recipientName: 'Third party'
        })).statusCode).toBe(400);
        expect((await call('/promotion-awards?pageSize=51')).statusCode).toBe(400);
        expect((await call('/promotion-awards')).headers['cache-control']).toContain('no-store');
    });
    it('rechecks deliver authorization after campaign lock wait', async () => {
        const award = await verify(await allocate());
        const blocker = await pool.connect();
        let pending: ReturnType<typeof call> | undefined;
        try {
            await blocker.query('BEGIN');
            await blocker.query('SELECT id FROM campaign WHERE id=$1 FOR UPDATE', [campaign]);
            pending = call('/promotion-awards/' + award.id + '/delivery', deliveryBody(award));
            await waitForLock('SELECT id,status,type,archived_at FROM campaign');
            await pool.query('UPDATE admin_user SET authz_version=authz_version+1 WHERE id=$1', [a.id]);
            await blocker.query('COMMIT');
            expect((await pending).statusCode).toBe(401);
            expect((await pool.query('SELECT 1 FROM promotion_award_delivery WHERE award_id=$1', [award.id])).rowCount).toBe(0);
        }
        finally {
            await blocker.query('ROLLBACK');
            blocker.release();
            if (pending)
                await pending;
        }
    });
    it('rechecks both contact permissions after a blocked read instead of leaking stale DTOs', async () => {
        const award = await allocate();
        const blocker = await pool.connect();
        let pending: ReturnType<typeof call> | undefined;
        try {
            await blocker.query('BEGIN');
            await blocker.query('LOCK TABLE promotion_award IN ACCESS EXCLUSIVE MODE');
            pending = call('/promotion-awards/' + award.id);
            await waitForLock('FROM promotion_award a JOIN promotion_entry');
            await pool.query("DELETE FROM role_permission_scope WHERE role_id=$1 AND permission_id=(SELECT id FROM permission WHERE key='listener.phone.read')", [a.role]);
            await blocker.query('COMMIT');
            const r = await pending;
            expect(r.statusCode, r.body).toBe(403);
            expect(r.body).not.toContain('00000000000');
        }
        finally {
            await blocker.query('ROLLBACK');
            blocker.release();
            if (pending)
                await pending;
        }
    });
});
