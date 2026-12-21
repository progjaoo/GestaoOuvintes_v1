import { insertHistoricalSweepstake } from '../helpers/historical-sweepstake.js';
import { beforeAll, afterAll, describe, it, expect, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { pool } from '../../src/database/client.js';
import { buildApp } from '../../src/app.js';
import { env } from '../../src/config/env.js';
import { setPromotionRules } from '../../src/services/promotion-service.js';
import { drawPromotion } from '../../src/services/promotion-draw-service.js';
import { opaqueToken, hashListenerToken } from '../../src/lib/listener-security.js';
const suite = process.env.RUN_PLAN016_STAGE6_TESTS === 'true' ? describe : describe.skip;
suite('Plan016 stage6 isolated PostgreSQL queries and private listener journey', () => {
    let app: FastifyInstance, admin: Operator, campaignA: string, campaignB: string, legacyProfile: string;
    const awards: any[] = [], listeners: any[] = [], publicSlugs: string[] = [];
    let ip = 0;
    type Operator = {
        id: string;
        sid: string;
        role: string;
        headers: Record<string, string>;
    };
    const all = {
        'campaign.read': 'global', 'listener.read': 'global', 'promotion.prize.read': 'global', 'promotion.award.contact': 'global', 'listener.phone.read': 'global', 'sweepstake.read': 'global', 'sweepstake.draw': 'global', 'promotion.award.verify': 'global', 'promotion.award.allocate': 'global'
    };
    const noNetwork = vi.fn(() => {
        throw Error('External network forbidden');
    });
    async function operator(grants: Record<string, string> = all): Promise<Operator> {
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
    function get(path: string, headers?: Record<string, string>) {
        return app.inject({
            url: path, remoteAddress: '192.0.2.' + (++ip % 250 + 1), ...(headers ? {
                headers
            } : {})
        });
    }
    async function newCampaign(status = 'closed', protectedPromotion = true) {
        const slug = 'fixture-' + randomUUID();
        const id = (await insertHistoricalSweepstake("INSERT INTO campaign(slug,name,title,description,type,status,starts_at,ends_at,privacy_notice_version,privacy_notice_url) VALUES($1,'Fixture','Fixture Promotion','Fixture','sweepstake','draft',now()-interval '1 day',now()+interval '2 days','fixture','/privacy') RETURNING id", [slug])).rows[0].id;
        if (protectedPromotion)
            await setPromotionRules(id, {
                expectedVersion: 0, regulation: 'PRIVATE_LONG_REGULATION available in detail only.', externalRequirements: 'PRIVATE_EXTERNAL_REQUIREMENTS', enrollmentEnabled: true, winnerCount: 6, alternateCount: 2
            }, admin.id);
        await pool.query('UPDATE campaign SET status=$2 WHERE id=$1', [id, status]);
        return {
            id, slug
        };
    }
    async function entry(id: string, listener: any, number: number) {
        const c = await pool.connect();
        try {
            await c.query('BEGIN');
            const cp = (await c.query('INSERT INTO campaign_participation(campaign_id,listener_profile_id) VALUES($1,$2) RETURNING id', [id, listener.profile])).rows[0].id;
            const e = (await c.query("INSERT INTO promotion_entry(campaign_id,listener_profile_id,participation_id,rule_version,registration_number,accepted_at) VALUES($1,$2,$3,1,$4,'2026-11-20T12:00:00Z') RETURNING receipt", [id, listener.profile, cp, number])).rows[0];
            await c.query('COMMIT');
            return e.receipt;
        }
        catch (e) {
            await c.query('ROLLBACK');
            throw e;
        }
        finally {
            c.release();
        }
    }
    async function campaignAwards(id: string, count: number) {
        for (let i = 0; i < 10; i++)
            await entry(id, listeners[i], i + 1);
        const result = await drawPromotion(id, {
            adminUserId: admin.id, sessionId: admin.sid, authzVersion: 1
        }, randomUUID(), 1);
        const selected = result.draw.selections as any[];
        const winners = selected.filter(s => s.kind === 'winner');
        for (let i = 0; i < count; i++) {
            const deadline = i === 4 ? "clock_timestamp()+interval '1 second'" : "clock_timestamp()+interval '30 days'";
            const p = (await pool.query(`INSERT INTO promotion_prize(campaign_id,title,description,quantity,pickup_location,pickup_address,pickup_instructions,pickup_deadline,created_by) VALUES($1,$2,'Fixture',1,'Radio fixture','Fixture Street','Business pickup',${deadline},$3) RETURNING id`, [id, 'Prize ' + i, admin.id])).rows[0].id;
            const status = i === 1 || i === 5 ? 'impeded' : i >= 2 ? 'approved' : 'pending';
            const a = (await pool.query("INSERT INTO promotion_award(campaign_id,prize_id,draw_id,receipt,external_status,document_status,version,allocated_by,allocated_at) VALUES($1,$2,$3,$4,$5,$5,2,$6,'2026-11-20T15:00:00Z') RETURNING id", [id, p, result.draw.drawId, winners[i].receipt, status, admin.id])).rows[0].id;
            await pool.query("INSERT INTO promotion_award_verification(award_id,external_status,document_status,reason,version,performed_by) VALUES($1,$2,$2,'PRIVATE_ADMIN_REASON synthetic review',2,$3)", [a, status, admin.id]);
            const listener = (await pool.query('SELECT listener_profile_id FROM promotion_entry WHERE receipt=$1', [winners[i].receipt])).rows[0].listener_profile_id;
            const item = {
                id: a, campaignId: id, prizeId: p, receipt: winners[i].receipt, profile: listener, index: i
            };
            awards.push(item);
            if (i === 3)
                await pool.query("INSERT INTO promotion_award_delivery(award_id,recipient_kind,delivered_by) VALUES($1,'self',$2)", [a, admin.id]);
            if (i === 5) {
                const r = await app.inject({
                    method: 'POST', url: '/api/admin/campaigns/' + id + '/promotion-awards/' + a + '/replace-by-next-alternate', remoteAddress: '198.51.100.1', headers: {
                        ...admin.headers, 'idempotency-key': randomUUID()
                    }, payload: {
                        expectedVersion: 2, reason: 'PRIVATE_REPLACEMENT_REASON synthetic next alternate.'
                    }
                });
                expect(r.statusCode, r.body).toBe(201);
                const next = r.json().award;
                const profile = (await pool.query('SELECT listener_profile_id FROM promotion_entry WHERE receipt=$1', [next.receipt])).rows[0].listener_profile_id;
                await pool.query("UPDATE promotion_award SET allocated_at='2026-11-20T15:00:00Z' WHERE id=$1", [next.id]);
                awards.push({
                    id: next.id, campaignId: id, prizeId: p, receipt: next.receipt, profile, index: 6
                });
            }
        }
        return result.draw;
    }
    const native = (listener: any) => ({
        'x-listener-client': 'native', authorization: 'Bearer ' + listener.native
    });
    const web = (listener: any) => ({
        'x-listener-client': 'web', 'x-listener-proxy-authorization': env.LISTENER_WEB_PROXY_SECRET!, 'x-listener-client-ip': '203.0.113.55', cookie: 'radio88_listener=' + listener.web
    });
    async function waitForLock(fragment: string) {
        for (let i = 0; i < 150; i++) {
            if ((await pool.query("SELECT 1 FROM pg_stat_activity WHERE datname=current_database() AND wait_event_type='Lock' AND query LIKE $1", ['%' + fragment + '%'])).rowCount)
                return;
            await new Promise(resolve => setTimeout(resolve, 20));
        }
        throw Error('Expected read wait: ' + fragment);
    }
    beforeAll(async () => {
        const u = new URL(process.env.DATABASE_URL!);
        if (u.hostname !== '127.0.0.1' || u.port !== '55479' || u.pathname !== '/plan016_stage6_test')
            throw Error('Dedicated stage6 test DB required');
        // Isolate the anonymous catalog on reruns without deleting historical fixtures.
        await pool.query("UPDATE campaign SET archived_at=clock_timestamp() WHERE slug LIKE 'fixture-%' AND status='active' AND archived_at IS NULL");
        vi.stubGlobal('fetch', noNetwork);
        app = await buildApp();
        await app.ready();
        admin = await operator();
        for (let i = 0; i < 10; i++) {
            const profile = (await pool.query("INSERT INTO listener_profile(name,neighborhood,city,phone) VALUES('Same Fixture Name','Fixture Area','Fixture City','00000000000') RETURNING id")).rows[0].id;
            const account = (await pool.query("INSERT INTO listener_account(listener_profile_id,email_normalized,password_hash,email_verified_at,cpf_lookup,cpf_ciphertext,cpf_last_two,origin,status) VALUES($1,$2,'PRIVATE_PASSWORD',now(),$3,'PRIVATE_CIPHER','99','web','active') RETURNING id", [profile, randomUUID() + '@example.test', randomUUID()])).rows[0].id;
            const webToken = opaqueToken(), nativeToken = opaqueToken();
            for (const [token, transport] of [[webToken, 'web'], [nativeToken, 'native']])
                await pool.query("INSERT INTO listener_account_session(account_id,token_hash,transport,expires_at) VALUES($1,$2,$3,clock_timestamp()+interval '2 hours')", [account, hashListenerToken(token!), transport]);
            listeners.push({
                profile, account, web: webToken, native: nativeToken
            });
        }
        legacyProfile = (await pool.query("INSERT INTO listener_profile(name,neighborhood,city,phone) VALUES('Same Fixture Name','Fixture Area','Fixture City','00000000000') RETURNING id")).rows[0].id;
        campaignA = (await newCampaign()).id;
        campaignB = (await newCampaign()).id;
        await campaignAwards(campaignA, 6);
        await campaignAwards(campaignB, 1);
        const bounds = ['2026-11-23T02:59:59Z', '2026-11-23T03:00:00Z', '2026-11-24T02:59:59Z', '2026-11-24T03:00:00Z'];
        for (let i = 0; i < bounds.length; i++)
            await pool.query('UPDATE promotion_award SET allocated_at=$2 WHERE id=$1', [awards[i].id, bounds[i]]);
        for (let i = 0; i < 3; i++) {
            const c = await newCampaign('active');
            publicSlugs.push(c.slug);
        }
        const draft = await newCampaign('draft');
        const paused = await newCampaign('paused');
        const future = await newCampaign('active');
        const expired = await newCampaign('active');
        const archived = await newCampaign('active');
        const legacy = await newCampaign('active', false);
        await pool.query("UPDATE campaign SET starts_at=clock_timestamp()+interval '2 days',ends_at=clock_timestamp()+interval '4 days' WHERE id=$1", [future.id]);
        await pool.query("UPDATE campaign SET ends_at=clock_timestamp()-interval '1 hour' WHERE id=$1", [expired.id]);
        await pool.query('UPDATE campaign SET archived_at=now() WHERE id=$1', [archived.id]);
        expect([draft, paused, legacy].length).toBe(3);
        await pool.query('SELECT pg_sleep(1.1)');
    });
    afterAll(async () => {
        vi.unstubAllGlobals();
        await app?.close();
        await pool.end();
    });
    it('filters inclusive civil Sao Paulo days using allocated_at, not UTC dates', async () => {
        const r = await get('/api/admin/promotion-operations?campaignId=' + campaignA + '&fromDate=2026-11-23&toDate=2026-11-23', admin.headers);
        expect(r.statusCode, r.body).toBe(200);
        expect(r.json().data.map((x: any) => x.id).sort()).toEqual([awards[1].id, awards[2].id].sort());
        expect(r.json().pagination.total).toBe(2);
        expect(r.headers['cache-control']).toContain('no-store');
    });
    it('filters statuses/queues and campaign/prize independently with stable pagination', async () => {
        const query = '/api/admin/promotion-operations?campaignId=' + campaignA;
        const expected: Record<string, number> = {
            pending_verification: 2, impeded: 1, ready_for_pickup: 1, delivered: 1, expired: 1, replaced: 1
        };
        for (const [status, total] of Object.entries(expected)) {
            const r = await get(query + '&status=' + status, admin.headers);
            expect(r.json().pagination.total, r.body).toBe(total);
            for (const row of r.json().data)
                expect(row.status).toBe(status);
        }
        expect((await get(query + '&queue=verification', admin.headers)).json().pagination.total).toBe(3);
        expect((await get(query + '&queue=delivery', admin.headers)).json().data.map((r: any) => r.id)).toEqual([awards[2].id]);
        expect((await get(query + '&prizeId=' + awards[1].prizeId, admin.headers)).json().pagination.total).toBe(1);
        const ids: string[] = [];
        for (let page = 1; page <= 4; page++) {
            const r = await get(query + '&pageSize=2&page=' + page, admin.headers);
            expect(r.json().pagination.total).toBe(7);
            ids.push(...r.json().data.map((x: any) => x.id));
        }
        expect(new Set(ids).size).toBe(7);
        expect((await get(query + '&page=99', admin.headers)).json().data).toEqual([]);
    });
    it('requires all global reads and protects contacts separately', async () => {
        for (const key of ['campaign.read', 'listener.read', 'promotion.prize.read']) {
            const scoped = await operator({
                ...all, [key]: 'own'
            });
            expect((await get('/api/admin/promotion-operations', scoped.headers)).statusCode).toBe(403);
        }
        const restricted = await operator({
            'campaign.read': 'global', 'listener.read': 'global', 'promotion.prize.read': 'global', 'listener.phone.read': 'global'
        });
        const r = await get('/api/admin/promotion-operations?campaignId=' + campaignA, restricted.headers);
        expect(r.statusCode).toBe(200);
        for (const row of r.json().data) {
            expect(row.listener.name).toBe('Same Fixture Name');
            expect(row.contact).toBeNull();
            expect(row.campaign).toMatchObject({
                id: campaignA, title: 'Fixture Promotion'
            });
        }
        expect((await get('/api/admin/promotion-operations', admin.headers)).json().data[0].contact.phone).toBe('00000000000');
        expect((await get('/api/admin/promotion-operations')).statusCode).toBe(401);
    });
    it('profile award history uses exact persisted identity, never shared name or phone', async () => {
        const profile = awards[0].profile;
        const r = await get('/api/admin/listeners/' + profile + '/promotion-awards', admin.headers);
        expect(r.statusCode, r.body).toBe(200);
        const expected = awards.filter(a => a.profile === profile).map(a => a.id).sort();
        expect(r.json().data.map((a: any) => a.id).sort()).toEqual(expected);
        const legacy = await get('/api/admin/listeners/' + legacyProfile + '/promotion-awards', admin.headers);
        expect(legacy.json().pagination.total).toBe(0);
        expect((await get('/api/admin/listeners/' + randomUUID() + '/promotion-awards', admin.headers)).statusCode).toBe(404);
    });
    it('validates strict pagination, identities, queues and real civil dates', async () => {
        for (const q of ['page=0', 'pageSize=51', 'page=1000001', 'fromDate=2026-02-29', 'fromDate=2026-11-24&toDate=2026-11-23', 'status=active', 'queue=all', 'profileId=' + legacyProfile, 'campaignId=invalid', 'q=Name', 'cpf=00000000000'])
            expect((await get('/api/admin/promotion-operations?' + q, admin.headers)).statusCode, q).toBe(400);
    });
    it('anonymous catalog is metadata-only, open protected nonarchived campaigns and bounded', async () => {
        const seen: string[] = [];
        for (let page = 1; page <= 2; page++) {
            const r = await get('/api/public/promotions?pageSize=2&page=' + page);
            expect(r.statusCode, r.body).toBe(200);
            expect(r.json().pagination.total).toBe(3);
            seen.push(...r.json().items.map((p: any) => p.slug));
            for (const p of r.json().items)
                expect(Object.keys(p).sort()).toEqual(['alternateCount', 'endsAt', 'enrollmentEnabled', 'ruleVersion', 'slug', 'startsAt', 'title', 'winnerCount']);
            expect(r.body).not.toContain('PRIVATE_');
            expect(r.body).not.toContain('cpf');
        }
        expect(seen.sort()).toEqual([...publicSlugs].sort());
        env.LISTENER_PROMOTIONS_ENABLED = false;
        try {
            expect((await get('/api/public/promotions')).json()).toMatchObject({
                enabled: false, items: [], pagination: {
                    total: 0
                }
            });
        }
        finally {
            env.LISTENER_PROMOTIONS_ENABLED = true;
        }
        expect((await get('/api/public/promotions?profileId=' + listeners[0].profile)).statusCode).toBe(400);
    });
    it('own web/native list is isolated, private, deterministic and has no admin data', async () => {
        const l = listeners[0];
        const path = '/api/public/listener-account/promotion-entries';
        const w = await get(path, web(l)), n = await get(path, native(l));
        expect(w.statusCode, w.body).toBe(200);
        expect(n.json()).toEqual(w.json());
        expect(w.json().data).toHaveLength(2);
        const expected = (await pool.query('SELECT receipt FROM promotion_entry WHERE listener_profile_id=$1 ORDER BY accepted_at DESC,receipt DESC', [l.profile])).rows.map(r => r.receipt);
        expect(w.json().data.map((e: any) => e.receipt)).toEqual(expected);
        expect(w.headers['cache-control']).toContain('private, no-store');
        for (const forbidden of ['PRIVATE_', 'candidateHash', 'executedBy', 'cpf', 'phone', 'email', 'allocatedBy', 'reason', 'Same Fixture Name'])
            expect(w.body).not.toContain(forbidden);
        for (const e of w.json().data) {
            expect(typeof e.registrationNumber).toBe('string');
            expect(Object.keys(e.campaign).sort()).toEqual(['endsAt', 'slug', 'startsAt', 'status', 'title']);
        }
        expect((await get(path + '?pageSize=1&page=2', native(l))).json().data[0].receipt).toBe(expected[1]);
    });
    it('own result status covers pending, impeded, ready, delivered, expired and replaced without reasons', async () => {
        for (const a of awards.filter(x => x.campaignId === campaignA)) {
            const l = listeners.find(x => x.profile === a.profile);
            const r = await get('/api/public/listener-account/promotion-entries', native(l));
            const row = r.json().data.find((e: any) => e.receipt === a.receipt);
            const expected: Record<number, string> = {
                0: 'verification', 1: 'impeded', 2: 'ready', 3: 'delivered', 4: 'expired', 5: 'replaced', 6: 'verification'
            };
            expect(row.result.status).toBe(expected[a.index]);
            expect(row.result.prize.title).toBe('Prize ' + (a.index === 6 ? 5 : a.index));
            if (a.index === 3)
                expect(Object.keys(row.result.delivery).sort()).toEqual(['deliveredAt', 'recipientKind']);
            for (const other of awards.filter(x => x.profile !== a.profile))
                expect(r.body).not.toContain(other.receipt);
        }
    });
    it('own route rejects impersonation, replay transports and foreign browser/native headers', async () => {
        const path = '/api/public/listener-account/promotion-entries', l = listeners[0];
        expect((await get(path, {
            'x-listener-client': 'native'
        })).statusCode).toBe(401);
        expect((await get(path + '?profileId=' + listeners[1].profile, native(l))).statusCode).toBe(400);
        expect((await get(path, {
            ...web(l), 'x-listener-proxy-authorization': 'invalid'
        })).statusCode).toBe(403);
        expect((await get(path, {
            ...native(l), authorization: 'Bearer ' + l.web
        })).statusCode).toBe(401);
        expect((await get(path, {
            ...native(l), origin: 'https://foreign.example'
        })).statusCode).toBe(403);
        expect((await get(path, {
            ...native(l), cookie: 'radio88_listener=' + l.web
        })).statusCode).toBe(400);
    });
    it('own unallocated selections are provisional and nonselected receipts have neutral null results', async () => {
        const d = (await pool.query('SELECT selections FROM promotion_draw WHERE campaign_id=$1 ORDER BY sequence DESC LIMIT 1', [campaignA])).rows[0].selections;
        const remaining = d.find((s: any) => !awards.some(a => a.receipt === s.receipt));
        const selected = (await pool.query('SELECT listener_profile_id FROM promotion_entry WHERE receipt=$1', [remaining.receipt])).rows[0].listener_profile_id;
        const selectedOwner = listeners.find(l => l.profile === selected);
        const chosen = await get('/api/public/listener-account/promotion-entries', native(selectedOwner));
        expect(chosen.json().data.find((e: any) => e.receipt === remaining.receipt).result.status).toBe('provisional');
        const unselected = (await pool.query('SELECT receipt,listener_profile_id FROM promotion_entry WHERE campaign_id=$1 AND NOT (receipt=ANY($2::uuid[])) LIMIT 1', [campaignA, d.map((s: any) => s.receipt)])).rows[0];
        const other = await get('/api/public/listener-account/promotion-entries', native(listeners.find(l => l.profile === unselected.listener_profile_id)));
        expect(other.json().data.find((e: any) => e.receipt === unselected.receipt).result).toBeNull();
    });
    it('final contact authorization observes revocation during a blocked operations read', async () => {
        const op = await operator();
        const blocker = await pool.connect();
        let pending: ReturnType<typeof get> | undefined;
        try {
            await blocker.query('BEGIN');
            await blocker.query('LOCK TABLE promotion_award IN ACCESS EXCLUSIVE MODE');
            pending = get('/api/admin/promotion-operations', op.headers);
            await waitForLock('FROM promotion_award a JOIN promotion_entry');
            await pool.query("DELETE FROM role_permission_scope WHERE role_id=$1 AND permission_id=(SELECT id FROM permission WHERE key='listener.phone.read')", [op.role]);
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
    it('own session revocation during query wait rejects all assembled results', async () => {
        const l = listeners[9];
        const blocker = await pool.connect();
        let pending: ReturnType<typeof get> | undefined;
        try {
            await blocker.query('BEGIN');
            await blocker.query('LOCK TABLE promotion_entry IN ACCESS EXCLUSIVE MODE');
            pending = get('/api/public/listener-account/promotion-entries', native(l));
            await waitForLock('SELECT count(*) FROM promotion_entry');
            await pool.query('UPDATE listener_account_session SET revoked_at=clock_timestamp() WHERE token_hash=$1', [hashListenerToken(l.native)]);
            await blocker.query('COMMIT');
            const r = await pending;
            expect(r.statusCode).toBe(401);
            expect(r.body).not.toContain('receipt');
        }
        finally {
            await blocker.query('ROLLBACK');
            blocker.release();
            if (pending)
                await pending;
        }
        expect(noNetwork).not.toHaveBeenCalled();
    });
});
