import { beforeAll, afterAll, describe, it, expect, vi } from 'vitest';
import { randomUUID, createHash } from 'node:crypto';
import { S3Client } from '@aws-sdk/client-s3';
import sharp from 'sharp';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../src/app.js';
import { pool } from '../../src/database/client.js';
import { env } from '../../src/config/env.js';
import { hashListenerToken, opaqueToken, csrfForToken } from '../../src/lib/listener-security.js';
import { setPromotionRules } from '../../src/services/promotion-service.js';
import { resolveSweepstakeBanners } from '../../src/modules/sweepstakes/banner-destination.js';
import { buildSnapshotContent, getSnapshotBanners } from '../../src/services/public-config-snapshot.js';
const suite = process.env.RUN_PLAN017_FULL_TESTS === 'true' ? describe : describe.skip;
suite('Plan017 complete editorial module - disposable PostgreSQL', () => {
    let app: FastifyInstance, a: Actor, b: Actor, asset: any, token: string, profile: string;
    type Actor = {
        id: string;
        sid: string;
        headers: Record<string, string>;
    };
    let ip = 0;
    const objects = new Map<string, Buffer>();
    const noNetwork = vi.fn(() => {
        throw Error('External provider forbidden');
    });
    const capabilities = ['sweepstake.page.read', 'sweepstake.page.edit', 'sweepstake.page.publish', 'sweepstake.entries.manage', 'sweepstake.archive', 'sweepstake.media.upload', 'sweepstake.adopt', 'campaign.read', 'campaign.create', 'campaign.update', 'campaign.publish', 'sweepstake.read', 'sweepstake.draw', 'sweepstake.redraw', 'listener.read', 'listener.phone.read', 'institutional_banner.read', 'institutional_banner.manage'];
    async function actor(keys = capabilities, scope = 'global'): Promise<Actor> {
        const id = randomUUID();
        await pool.query("INSERT INTO admin_user(id,name,username,password_hash,role) VALUES($1,'Synthetic',$2,'fixture','viewer')", [id, id]);
        for (const key of keys)
            await pool.query("INSERT INTO admin_permission_override(admin_user_id,permission_id,effect,scope_type,reason,created_by_admin_user_id) SELECT $1,id,'ALLOW',$3,'Synthetic full-module fixture',$1 FROM permission WHERE key=$2", [id, key, scope]);
        const sid = (await pool.query("INSERT INTO admin_session(admin_user_id,authz_version,expires_at) VALUES($1,1,clock_timestamp()+interval '1 hour') RETURNING id", [id])).rows[0].id;
        return {
            id, sid, headers: {
                authorization: 'Bearer ' + app.jwt.sign({
                    sub: id, sid, authzVersion: 1, role: 'viewer', name: 'Synthetic', username: id
                })
            }
        };
    }
    const call = (path: string, payload?: object, who = a, key = randomUUID(), method: 'GET' | 'POST' | 'PUT' = payload ? 'POST' : 'GET') => app.inject({
        method, url: '/api/admin/sweepstakes' + path, remoteAddress: '192.0.2.' + (++ip % 250 + 1), headers: {
            ...who.headers, 'idempotency-key': key
        }, ...(payload ? {
            payload
        } : {})
    });
    const draft = (patch = {}) => ({
        internalName: 'Synthetic draw', slug: 'synthetic-' + randomUUID(), title: 'Synthetic editorial title', summary: 'Synthetic summary', description: 'Existing accepted synthetic description.', prizeDescription: 'Existing accepted prize description.', startsAt: new Date(Date.now() - 3600000).toISOString(), endsAt: new Date(Date.now() + 86400000).toISOString(), privacyNoticeVersion: 'fixture', privacyNoticeUrl: '/privacidade', regulation: 'Accepted synthetic regulation for this test promotion.', externalRequirements: 'Manual verification by marketing.', winnerCount: 1, alternateCount: 1, cover: {
            assetId: asset.id, altText: 'Synthetic cover', focalX: .5, focalY: .5
        }, gallery: [], ...patch
    });
    async function create(patch = {}) {
        const r = await call('', draft(patch));
        expect(r.statusCode, r.body).toBe(201);
        return r.json().item;
    }
    async function command(item: any, action: string) {
        const r = await call('/' + item.id + '/' + action, {
            expectedVersion: item.version
        });
        expect(r.statusCode, r.body).toBe(200);
        return r.json().item;
    }
    async function open(item: any) {
        item = await command(item, 'publish');
        const r = await call('/' + item.id + '/entries', {
            expectedVersion: item.version, action: 'open'
        });
        expect(r.statusCode, r.body).toBe(200);
        return r.json().item;
    }
    async function enroll(item: any) {
        return app.inject({
            method: 'POST', url: '/api/public/listener-account/promotions/' + item.draft.slug + '/entries', headers: {
                'x-listener-client': 'native', authorization: 'Bearer ' + token
            }, payload: {
                ruleVersion: item.ruleVersion, accepted: true
            }
        });
    }
    async function legacyPolicy(withEntry = false, end = true) {
        const c = await pool.connect();
        let id: string;
        try {
            await c.query('BEGIN');
            await c.query("SELECT set_config('radio88.sweepstake_writer','1',true)");
            id = (await c.query(`INSERT INTO campaign(slug,name,title,description,type,status,starts_at,ends_at,privacy_notice_version,privacy_notice_url) VALUES($1,'Existing fixture','Existing fixture','Existing accepted prize text','sweepstake','draft',now()-interval '1 hour',${end ? "now()+interval '1 day'" : 'NULL'},'fixture','/privacy') RETURNING id`, ['old-' + randomUUID()])).rows[0].id;
            await c.query('COMMIT');
        }
        catch (e) {
            await c.query('ROLLBACK');
            throw e;
        }
        finally {
            c.release();
        }
        await setPromotionRules(id!, {
            expectedVersion: 0, regulation: 'Existing accepted regulation preserves identity and receipt.', externalRequirements: 'Manual', enrollmentEnabled: true, winnerCount: 1, alternateCount: 0
        }, a.id);
        if (withEntry) {
            const tx = await pool.connect();
            try {
                await tx.query('BEGIN');
                const cp = (await tx.query('INSERT INTO campaign_participation(campaign_id,listener_profile_id) VALUES($1,$2) RETURNING id', [id!, profile])).rows[0].id;
                await tx.query('INSERT INTO promotion_entry(campaign_id,listener_profile_id,participation_id,rule_version,registration_number) VALUES($1,$2,$3,1,321)', [id!, profile, cp]);
                await tx.query('COMMIT');
            }
            catch (e) {
                await tx.query('ROLLBACK');
                throw e;
            }
            finally {
                tx.release();
            }
        }
        return id!;
    }
    beforeAll(async () => {
        const u = new URL(process.env.DATABASE_URL!);
        if (u.hostname !== '127.0.0.1' || u.port !== '55479' || u.pathname !== '/plan017_full_test')
            throw Error('Dedicated Plan017 full DB required');
        vi.stubGlobal('fetch', noNetwork);
        app = await buildApp({
            sweepstakeStorage: {
                async put(i) {
                    objects.set(i.key, i.body);
                    return {
                        etag: 'synthetic'
                    };
                }, async get(k) {
                    const body = objects.get(k);
                    return body ? { body, contentType: 'image/webp' } : null;
                }, async delete(k) {
                    objects.delete(k);
                }, publicUrl: k => 'http://127.0.0.1:3017/__qa-media/' + k
            }
        });
        await app.ready();
        a = await actor();
        b = await actor();
        const image = await sharp({
            create: {
                width: 1280, height: 720, channels: 3, background: '#336699'
            }
        }).png().toBuffer();
        const boundary = 'test-' + randomUUID();
        const payload = Buffer.concat([Buffer.from('--' + boundary + '\r\nContent-Disposition: form-data; name="file"; filename="synthetic.png"\r\nContent-Type: image/png\r\n\r\n'), image, Buffer.from('\r\n--' + boundary + '--\r\n')]);
        const upload = await app.inject({
            method: 'POST', url: '/api/admin/sweepstakes/assets', headers: {
                ...a.headers, 'content-type': 'multipart/form-data; boundary=' + boundary
            }, payload
        });
        expect(upload.statusCode, upload.body).toBe(201);
        asset = upload.json();
        profile = (await pool.query("INSERT INTO listener_profile(name,neighborhood,city,phone) VALUES('Synthetic Listener Name','Fixture Area','Fixture City','00000000000') RETURNING id")).rows[0].id;
        const account = (await pool.query("INSERT INTO listener_account(listener_profile_id,email_normalized,password_hash,email_verified_at,cpf_lookup,cpf_ciphertext,cpf_last_two,origin,status) VALUES($1,$2,'fixture',now(),$3,'synthetic-ciphertext','99','web','active') RETURNING id", [profile, randomUUID() + '@example.test', randomUUID()])).rows[0].id;
        token = opaqueToken();
        await pool.query("INSERT INTO listener_account_session(account_id,token_hash,transport,expires_at) VALUES($1,$2,'native',clock_timestamp()+interval '1 hour')", [account, hashListenerToken(token)]);
    });
    afterAll(async () => {
        vi.unstubAllGlobals();
        await app?.close();
        await pool.end();
    });
    it('processes actual images into immutable WebP variants without provider IO', async () => {
        expect(asset.variants.length).toBeGreaterThan(1);
        for (const key of objects.keys()) expect(key.startsWith(env.R2_OBJECT_PREFIX.replace(/^\/+|\/+$/g, '') + '/sweepstakes/')).toBe(true);
        for (const buffer of objects.values()) {
            const meta = await sharp(buffer).metadata();
            expect(meta.format).toBe('webp');
            expect(meta.width).toBeLessThanOrEqual(1280);
        }
        expect(noNetwork).not.toHaveBeenCalled();
    });
    it('creates incomplete private marker without policy and blocks all legacy entry/draw paths', async () => {
        const item = await create({
            regulation: '', cover: null, startsAt: null, endsAt: null
        });
        const setup = await pool.connect();
        try {
            await setup.query('BEGIN');
            await setup.query("SELECT set_config('radio88.sweepstake_writer','1',true)");
            await setup.query("UPDATE campaign SET status='active' WHERE id=$1", [item.id]);
            await setup.query('COMMIT');
        }
        finally {
            setup.release();
        }
        expect(item.ruleVersion).toBeNull();
        expect((await pool.query('SELECT 1 FROM promotion_policy WHERE campaign_id=$1', [item.id])).rowCount).toBe(0);
        expect((await app.inject({
            url: '/api/public/sweepstakes/' + item.draft.slug
        })).statusCode).toBe(404);
        expect((await call('/' + item.id + '/publish', {
            expectedVersion: 1
        })).statusCode).toBe(422);
        for (const action of ['draw', 'redraw']) {
            const r = await app.inject({
                method: 'POST', url: '/api/admin/sweepstakes/' + item.id + '/' + action, headers: {
                    ...a.headers, 'idempotency-key': randomUUID()
                }, ...(action === 'redraw' ? {
                    payload: {
                        previousDrawId: randomUUID()
                    }
                } : {})
            });
            expect(r.statusCode, r.body).toBe(409);
        }
        await expect(pool.query("INSERT INTO listener_registration(campaign_id,name,neighborhood,city,submission_token,privacy_notice_version,privacy_acknowledged_at) VALUES($1,'Fixture','Area','City',$2,'fixture',now())", [item.id, randomUUID()])).rejects.toMatchObject({
            code: '23514'
        });
        await expect(pool.query('INSERT INTO campaign_participation(campaign_id,listener_profile_id) VALUES($1,$2)', [item.id, profile])).rejects.toMatchObject({
            code: '23514'
        });
        for (const [path, body] of [['/api/public/listener-registrations', {
                    campaignSlug: item.draft.slug, name: 'Fixture', neighborhood: 'Area', city: 'City', phone: '24999999999', submissionToken: randomUUID(), privacyNoticeVersion: 'fixture', privacyAcknowledged: true, marketingOptIn: false
                }], ['/api/public/listeners/register-and-participate', {
                    campaignId: item.id, name: 'Fixture', neighborhood: 'Area', city: 'City', phone: '24999999999', submissionToken: randomUUID(), privacyNoticeVersion: 'fixture', privacyAcknowledged: true, marketingOptIn: false, source: 'web'
                }], ['/api/public/campaigns/' + item.id + '/participations', {
                    source: 'web'
                }]] as const) {
            const r = await app.inject({
                method: 'POST', url: path, headers: {
                    'x-device-token': 'synthetic-device-token-longer-than-thirty-two-characters'
                }, payload: body
            });
            expect(r.statusCode, r.body).toBe(409);
            expect((await pool.query('SELECT 1 FROM campaign_participation WHERE campaign_id=$1', [item.id])).rowCount).toBe(0);
        }
    });
    it('serializes same-key create and optimistic updates and binds actor/input', async () => {
        const body = draft();
        const key = randomUUID();
        const responses = await Promise.all(Array.from({
            length: 4
        }, () => call('', body, a, key)));
        expect(responses.filter(r => r.statusCode === 201)).toHaveLength(1);
        expect(new Set(responses.map(r => r.json().item.id)).size).toBe(1);
        expect((await call('', body, b, key)).json().code).toBe('IDEMPOTENCY_CONFLICT');
        const item = responses[0]!.json().item;
        const edits = await Promise.all([1, 2].map(() => call('/' + item.id, {
            ...item.draft, title: 'Updated title', expectedVersion: 1
        }, a, randomUUID(), 'PUT')));
        expect(edits.map(r => r.statusCode).sort()).toEqual([200, 409]);
    });
    it('publication does not open and public path aliases are globally reserved', async () => {
        let item = await create();
        item = await command(item, 'publish');
        expect(item.campaignStatus).toBe('draft');
        const firstPath = item.publicPath;
        const detail = await app.inject({
            url: '/api/public/sweepstakes/' + item.draft.slug
        });
        expect(detail.statusCode).toBe(200);
        expect(detail.json().enrollmentEnabled).toBe(false);
        expect(detail.body).not.toContain('candidateHash');
        const oldSlug = item.draft.slug;
        const edit = await call('/' + item.id, {
            ...item.draft, slug: 'renamed-' + randomUUID(), expectedVersion: item.version
        }, a, randomUUID(), 'PUT');
        expect(edit.statusCode).toBe(200);
        item = await command(edit.json().item, 'publish');
        const alias = await app.inject({
            url: '/api/public/sweepstakes/' + oldSlug
        });
        expect(alias.json()).toMatchObject({
            publicPath: item.publicPath, redirectTo: item.publicPath
        });
        expect(item.publicPath).not.toBe(firstPath);
        const rival = await create();
        const updated = await call('/' + rival.id, {
            ...rival.draft, slug: oldSlug, expectedVersion: rival.version
        }, a, randomUUID(), 'PUT');
        expect(updated.statusCode).toBe(200);
        expect((await call('/' + rival.id + '/publish', {
            expectedVersion: updated.json().item.version
        })).json().code).toBe('SLUG_CONFLICT');
    });
    it('open/enroll freezes material while media remains editable; unpublish blocks legacy enrollment and detail', async () => {
        let item = await open(await create());
        const entry = await enroll(item);
        expect(entry.statusCode, entry.body).toBe(201);
        const receipt = entry.json().receipt;
        const material = await call('/' + item.id, {
            ...item.draft, prizeDescription: 'Changed accepted prize', expectedVersion: item.version
        }, a, randomUUID(), 'PUT');
        expect(material.json().code).toBe('SWEEPSTAKE_MATERIAL_FROZEN');
        const visual = await call('/' + item.id, {
            ...item.draft, cover: {
                ...item.draft.cover, focalX: .2
            }, expectedVersion: item.version
        }, a, randomUUID(), 'PUT');
        expect(visual.statusCode, visual.body).toBe(200);
        const saved = visual.json().item;
        const detail = await app.inject({url: '/api/public/sweepstakes/' + saved.draft.slug});
        expect(detail.json().enrollmentEnabled).toBe(false);
        const catalog = await app.inject({url: '/api/public/sweepstakes?pageSize=50'});
        expect(catalog.json().items.find((row: any) => row.slug === saved.draft.slug).enrollmentEnabled).toBe(false);
        expect((await enroll(saved)).statusCode).toBe(409);
        item = await command(saved, 'publish');
        item = await command(item, 'unpublish');
        expect((await enroll(item)).statusCode).toBe(409);
        expect((await app.inject({
            url: '/api/public/listener-account/promotions/' + item.draft.slug, headers: {
                'x-listener-client': 'native'
            }
        })).statusCode).toBe(404);
        const own = await app.inject({
            url: '/api/public/listener-account/promotion-entries', headers: {
                'x-listener-client': 'native', authorization: 'Bearer ' + token
            }
        });
        expect(own.statusCode).toBe(200);
        expect(own.json().data.some((e: any) => e.receipt === receipt)).toBe(true);
    });
    it('adopts policy with existing entry without changing IDs/numbers/window then publishes with only media changes', async () => {
        const id = await legacyPolicy(true);
        const original = (await pool.query('SELECT receipt,registration_number::text,accepted_at,rule_version FROM promotion_entry WHERE campaign_id=$1', [id])).rows;
        const inventory = (await call('/adoption')).json();
        expect(inventory.eligibleIds).toContain(id);
        const r = await call('/adoption', {
            campaignIds: [id], expectedFingerprint: inventory.fingerprint
        });
        expect(r.statusCode, r.body).toBe(201);
        let item = (await call('/' + id)).json().item;
        expect(item.frozen).toBe(true);
        expect(item.draft.prizeDescription).toBe('Existing accepted prize text');
        const edit = await call('/' + id, {
            ...item.draft, cover: {
                assetId: asset.id, altText: 'Imagem adotada'
            }, expectedVersion: item.version
        }, a, randomUUID(), 'PUT');
        expect(edit.statusCode, edit.body).toBe(200);
        item = await command(edit.json().item, 'publish');
        expect(item.publicPath).toBe('/sorteio-' + item.draft.slug);
        expect((await pool.query('SELECT receipt,registration_number::text,accepted_at,rule_version FROM promotion_entry WHERE campaign_id=$1', [id])).rows).toEqual(original);
    });
    it('dry-run fingerprints material/counts and reports unpublishable frozen windows without inventing dates', async () => {
        const id = await legacyPolicy();
        const blocked = await legacyPolicy(true, false);
        const before = (await call('/adoption')).json();
        expect(before.blockedIds.find((x: any) => x.id === blocked).reasons).toContain('ACCEPTED_WINDOW_HAS_NO_END');
        expect(before.eligibleIds).not.toContain(blocked);
        await pool.query("UPDATE campaign SET description='Accepted metadata changed before adoption' WHERE id=$1", [id]);
        expect((await call('/adoption', {
            campaignIds: [id], expectedFingerprint: before.fingerprint
        })).json().code).toBe('ADOPTION_INVENTORY_CHANGED');
    });
    it('typed banner resolves current canonical path and stale snapshot hides withdrawn target', async () => {
        let item = await command(await create(), 'publish');
        const r = await app.inject({
            method: 'POST', url: '/api/admin/institutional-banners', headers: a.headers, payload: {
                title: 'Fixture banner', altText: 'Fixture banner image', placementKey: 'home_hero', mediaAssetId: asset.id, active: true, actionType: 'sweepstake_page', sweepstakeId: item.id, scrollToEntry: true
            }
        });
        expect(r.statusCode, r.body).toBe(201);
        const direct = await app.inject({
            url: '/api/public/institutional-banners?placement=home_hero'
        });
        expect(direct.statusCode, direct.body).toBe(200);
        const banner = direct.json().items.find((x: any) => x.id === r.json().id);
        expect(banner.destinationUrl).toBe(item.publicPath + '#inscricao');
        const snapshotContent = await buildSnapshotContent();
        const snapshot = {
            ...snapshotContent, revision: createHash('sha256').update(JSON.stringify(snapshotContent)).digest('hex'), generatedAt: new Date().toISOString()
        };
        const snapItems = getSnapshotBanners(snapshot as any, 'home_hero').items;
        expect(snapItems.find(x => x.id === r.json().id)?.sweepstakeId).toBe(item.id);
        const prior = {
            mode: env.PUBLIC_CONFIG_READ_MODE, account: env.R2_ACCOUNT_ID, key: env.R2_ACCESS_KEY_ID, secret: env.R2_SECRET_ACCESS_KEY
        };
        const storage = vi.spyOn(S3Client.prototype, 'send').mockImplementation(async () => ({
            Body: {
                transformToString: async () => JSON.stringify(snapshot)
            }
        }) as any);
        try {
            env.PUBLIC_CONFIG_READ_MODE = 'r2';
            env.R2_ACCOUNT_ID = 'synthetic';
            env.R2_ACCESS_KEY_ID = 'synthetic';
            env.R2_SECRET_ACCESS_KEY = 'synthetic';
            const live = await app.inject({
                url: '/api/public/institutional-banners?placement=home_hero'
            });
            expect(live.statusCode, live.body).toBe(200);
            expect(live.json().items.some((x: any) => x.id === r.json().id)).toBe(true);
            item = await command(item, 'unpublish');
            const withdrawn = await app.inject({
                url: '/api/public/institutional-banners?placement=home_hero'
            });
            expect(withdrawn.statusCode, withdrawn.body).toBe(200);
            expect(withdrawn.json().items.some((x: any) => x.id === r.json().id)).toBe(false);
            expect(storage).toHaveBeenCalledTimes(1);
            expect((await resolveSweepstakeBanners(snapItems)).some(x => x.id === r.json().id)).toBe(false);
        }
        finally {
            storage.mockRestore();
            env.PUBLIC_CONFIG_READ_MODE = prior.mode;
            env.R2_ACCOUNT_ID = prior.account;
            env.R2_ACCESS_KEY_ID = prior.key;
            env.R2_SECRET_ACCESS_KEY = prior.secret;
        }
    });
    it('caps are independent/global, uploads and legacy generic edits cannot bypass module', async () => {
        const reader = await actor(['sweepstake.page.read']);
        const campaignOnly=await actor(['campaign.read']);
        const hidden=await create();
        expect((await app.inject({url:'/api/admin/campaigns/'+hidden.id+'/promotion-rules',headers:campaignOnly.headers})).statusCode).toBe(403);
        expect((await call('', draft(), reader)).statusCode).toBe(403);
        const scoped = await actor(['sweepstake.page.read'], 'participation');
        expect((await call('', undefined, scoped)).statusCode).toBe(403);
        let item = await create();
        expect((await app.inject({
            method: 'PUT', url: '/api/admin/campaigns/' + item.id, headers: a.headers, payload: {
                title: 'Legacy edit'
            }
        })).json().code).toBe('SWEEPSTAKE_MANAGED_SEPARATELY');
        expect((await app.inject({
            method: 'POST', url: '/api/admin/campaigns/' + item.id + '/publish', headers: a.headers, payload: {
                placementKey: 'institutional_modal'
            }
        })).json().code).toBe('SWEEPSTAKE_MANAGED_SEPARATELY');
        expect((await app.inject({
            url: '/api/admin/campaigns', headers: a.headers
        })).json().items.some((c: any) => c.id === item.id)).toBe(false);
        expect((await pool.query("SELECT 1 FROM role_permission rp JOIN role r ON r.id=rp.role_id JOIN permission p ON p.id=rp.permission_id WHERE p.key LIKE 'sweepstake.page.%' AND r.key='admin'")).rowCount).toBe(0);
    });
    it('editor cannot pause or change material of an active page without entry-manager action', async () => {
        const item=await open(await create());
        const editor=await actor(['sweepstake.page.edit']);
        const r=await call('/'+item.id,{...item.draft,description:'New material while open',expectedVersion:item.version},editor,randomUUID(),'PUT');
        expect(r.statusCode,r.body).toBe(409);
        expect(r.json().code).toBe('MATERIAL_EDIT_REQUIRES_PAUSE');
        expect((await pool.query('SELECT status FROM campaign WHERE id=$1',[item.id])).rows[0].status).toBe('active');
    });
    it('old-image SQL cannot mutate marker campaign/policy or enroll an unpublished marker', async () => {
        const item = await create();
        await expect(pool.query("UPDATE campaign SET title='Old image write' WHERE id=$1", [item.id])).rejects.toMatchObject({
            code: '23514'
        });
        await expect(pool.query('UPDATE promotion_policy SET enrollment_enabled=true WHERE campaign_id=$1', [item.id])).rejects.toMatchObject({
            code: '23514'
        });
        await expect(pool.query('INSERT INTO campaign_placement(placement_key,campaign_id) VALUES($1,$2)', ['test-' + randomUUID(), item.id])).rejects.toMatchObject({
            code: '23514'
        });
        const legacy = (await pool.query("INSERT INTO campaign(slug,name,title,description,status,starts_at,privacy_notice_version,privacy_notice_url) VALUES($1,'Legacy fixture','Legacy fixture','Legacy content','draft',now(),'fixture','/privacy') RETURNING id", ['legacy-type-' + randomUUID()])).rows[0].id;
        await expect(pool.query("UPDATE campaign SET type='sweepstake' WHERE id=$1", [legacy])).rejects.toMatchObject({code:'23514'});
    });
    it('database marker guard serializes against a waiting legacy registration', async () => {
        const legacy = (await pool.query("INSERT INTO campaign(slug,name,title,description,status,starts_at,privacy_notice_version,privacy_notice_url) VALUES($1,'Legacy fixture','Legacy fixture','Legacy description','draft',now(),'fixture','/privacy') RETURNING id", ['legacy-' + randomUUID()])).rows[0].id;
        const blocker = await pool.connect();
        let pending: Promise<any> | undefined;
        try {
            await blocker.query('BEGIN');
            await blocker.query('SELECT id FROM campaign WHERE id=$1 FOR UPDATE', [legacy]);
            pending = pool.query('INSERT INTO sweepstake_profile(campaign_id,created_by) VALUES($1,$2)', [legacy, a.id]);
            const rejected = expect(pending).rejects.toMatchObject({
                code: '23514'
            });
            await new Promise(r => setTimeout(r, 25));
            await blocker.query("INSERT INTO listener_registration(campaign_id,name,neighborhood,city,submission_token,privacy_notice_version,privacy_acknowledged_at) VALUES($1,'Fixture','Area','City',$2,'fixture',now())", [legacy, randomUUID()]);
            await blocker.query('COMMIT');
            await rejected;
            expect((await pool.query('SELECT 1 FROM sweepstake_profile WHERE campaign_id=$1', [legacy])).rowCount).toBe(0);
        }
        finally {
            await blocker.query('ROLLBACK');
            blocker.release();
            if (pending)
                await pending.catch(() => {
                });
        }
    });
    it('archived closed module rejects new authenticated draw even if legacy flags permit draws', async () => {
        let item = await command(await create(), 'publish');
        const closed = await call('/' + item.id + '/entries', {
            expectedVersion: item.version, action: 'close'
        });
        item = await command(closed.json().item, 'archive');
        const r = await app.inject({
            method: 'POST', url: '/api/admin/campaigns/' + item.id + '/promotion-draws', remoteAddress: '198.51.100.33', headers: {
                ...a.headers, 'idempotency-key': randomUUID()
            }, payload: {
                ruleVersion: item.ruleVersion
            }
        });
        expect(r.statusCode, r.body).toBe(409);
        expect(r.json().code).toBe('SWEEPSTAKE_UNAVAILABLE');
    });
    it('minimal summary supports native and web without contact/document/profile fields', async () => {
        const r = await app.inject({
            url: '/api/public/listener-account/session-summary', headers: {
                'x-listener-client': 'native', authorization: 'Bearer ' + token
            }
        });
        expect(r.statusCode, r.body).toBe(200);
        expect(Object.keys(r.json()).sort()).toEqual(['authenticated', 'displayName', 'expiresAt', 'subject']);
        expect(r.json().displayName).toBe('Synthetic');
        expect(r.body).not.toContain('cpf');
        expect(r.body).not.toContain('phone');
        expect(r.headers['cache-control']).toContain('private');
    });
    it('storage injection fails closed outside a test database and default upload remains disabled', async () => {
        const original = env.DATABASE_URL;
        try {
            env.DATABASE_URL = original.replace('/plan017_full_test','/operational');
            await expect(buildApp({sweepstakeStorage:{async put(){return {etag:null};},async get(){return null;},async delete(){},publicUrl:key=>key}})).rejects.toThrow('Storage injection requires isolated test runtime.');
        } finally { env.DATABASE_URL=original; }
        const plain=await buildApp();
        try {
            const boundary='test-default-'+randomUUID();
            const image=await sharp({create:{width:16,height:16,channels:3,background:'#336699'}}).png().toBuffer();
            const payload=Buffer.concat([Buffer.from('--'+boundary+'\r\nContent-Disposition: form-data; name="file"; filename="synthetic.png"\r\nContent-Type: image/png\r\n\r\n'),image,Buffer.from('\r\n--'+boundary+'--\r\n')]);
            const r=await plain.inject({method:'POST',url:'/api/admin/sweepstakes/assets',headers:{...a.headers,'content-type':'multipart/form-data; boundary='+boundary},payload});
            expect(r.statusCode,r.body).toBe(503);
        } finally { await plain.close(); }
    });
    it('rechecks authorization after campaign lock wait and keeps failed publish atomic', async () => {
        const item = await create();
        const actor2 = await actor();
        const blocker = await pool.connect();
        let pending: ReturnType<typeof call> | undefined;
        try {
            await blocker.query('BEGIN');
            await blocker.query('SELECT id FROM campaign WHERE id=$1 FOR UPDATE', [item.id]);
            pending = call('/' + item.id + '/publish', {
                expectedVersion: item.version
            }, actor2);
            for (let i = 0; i < 100; i++) {
                if ((await pool.query("SELECT 1 FROM pg_stat_activity WHERE datname=current_database() AND wait_event_type='Lock' AND query LIKE 'SELECT * FROM campaign WHERE id=%FOR UPDATE'")).rowCount)
                    break;
                await new Promise(r => setTimeout(r, 20));
            }
            await pool.query('UPDATE admin_user SET authz_version=authz_version+1 WHERE id=$1', [actor2.id]);
            await blocker.query('COMMIT');
            expect((await pending).statusCode).toBe(401);
            expect((await pool.query('SELECT 1 FROM sweepstake_publication WHERE campaign_id=$1', [item.id])).rowCount).toBe(0);
        }
        finally {
            await blocker.query('ROLLBACK');
            blocker.release();
            if (pending)
                await pending;
        }
    });
    it('public catalogue returns bounded coherent metadata for upcoming/paused/closed and no draft or private rows', async () => {
        const item = await command(await create({
            startsAt: new Date(Date.now() + 3600000).toISOString(), endsAt: new Date(Date.now() + 7200000).toISOString()
        }), 'publish');
        const page = await app.inject({
            url: '/api/public/sweepstakes?pageSize=2'
        });
        expect(page.statusCode, page.body).toBe(200);
        expect(page.json().items.length).toBeLessThanOrEqual(2);
        for (const x of page.json().items) {
            expect(x).not.toHaveProperty('regulation');
            expect(x).not.toHaveProperty('gallery');
            expect(x).not.toHaveProperty('id');
        }
        expect(page.body).not.toContain('Synthetic Listener');
        expect((await app.inject({
            url: '/api/public/sweepstakes?profileId=' + profile
        })).statusCode).toBe(400);
        const archived = await command(item, 'archive');
        expect(archived.state).toBe('archived');
        expect((await app.inject({
            url: '/api/public/sweepstakes/' + item.draft.slug
        })).statusCode).toBe(404);
        expect(noNetwork).not.toHaveBeenCalled();
    });
});
