import { randomUUID } from 'node:crypto';
import { beforeAll, afterAll, describe, it, expect, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../src/app.js';
import { pool } from '../../src/database/client.js';
const suite = process.env.RUN_PLAN017_POLL_TESTS === 'true' ? describe : describe.skip;
suite('Plan017 poll metadata and participation order, disposable PostgreSQL', () => {
    type Actor = {
        id: string;
        sid: string;
        headers: Record<string, string>;
    };
    let app: FastifyInstance, admin: Actor, host: Actor, program: string, otherProgram: string, poll: string, otherPoll: string, foreignPoll: string;
    const messages: {
        id: string;
        at: string;
    }[] = [];
    const extraPolls: string[] = [];
    const noNetwork = vi.fn(() => {
        throw Error('External network forbidden');
    });
    async function actor(scopes: Record<string, string>) {
        const id = randomUUID();
        await pool.query("INSERT INTO admin_user(id,name,username,password_hash,role) VALUES($1,'Synthetic',$2,'fixture','viewer')", [id, id]);
        for (const [key, scope] of Object.entries(scopes))
            await pool.query("INSERT INTO admin_permission_override(admin_user_id,permission_id,effect,scope_type,reason,created_by_admin_user_id) SELECT $1,id,'ALLOW',$3,'Synthetic query fixture',$1 FROM permission WHERE key=$2", [id, key, scope]);
        const sid = (await pool.query("INSERT INTO admin_session(admin_user_id,authz_version,expires_at) VALUES($1,1,clock_timestamp()+interval '1 hour') RETURNING id", [id])).rows[0].id;
        return {
            id, sid, headers: {
                authorization: 'Bearer ' + app.jwt.sign({
                    sub: id, sid, authzVersion: 1, role: 'viewer', name: 'Synthetic', username: id
                })
            }
        };
    }
    async function programFixture(radio = 'radio-88', name = 'Synthetic program') {
        return (await pool.query('INSERT INTO radio_program(radio_key,name,slug) VALUES($1,$2,$3) RETURNING id', [radio, name, randomUUID()])).rows[0].id;
    }
    async function pollFixture(programId: string, start = '2026-11-23T03:00:00Z', question = 'Metadata question', radio = 'radio-88', context = 'Metadata context') {
        const end = new Date(Date.parse(start) + 3600000).toISOString();
        const edition = (await pool.query('INSERT INTO radio_program_edition(radio_key,program_id,starts_at,ends_at) VALUES($1,$2,$3,$4) ON CONFLICT(radio_key,program_id,starts_at,ends_at) DO UPDATE SET starts_at=EXCLUDED.starts_at RETURNING id', [radio, programId, start, end])).rows[0].id;
        const row = (await pool.query("INSERT INTO radio_poll(radio_key,program_id,edition_id,slug,question,context,identification_policy,allow_message,starts_at,ends_at) VALUES($1,$2,$3,$4,$5,$6,'optional',true,$7,$8) RETURNING id", [radio, programId, edition, randomUUID(), question, context, start, end])).rows[0];
        return row.id;
    }
    async function message(pollId: string, programId: string, at: string, state = 'received', radio = 'radio-88') {
        return (await pool.query(`INSERT INTO radio_program_participation(radio_key,program_id,edition_id,poll_id,message,display_name,created_at,state,moderated_at)
    SELECT $1,$2,edition_id,id,'PRIVATE_MESSAGE_NO_SEARCH','PRIVATE_DISPLAY_NAME',$4,$5::varchar,CASE WHEN $5::varchar='received' THEN NULL ELSE clock_timestamp() END FROM radio_poll WHERE id=$3 RETURNING id`, [radio, programId, pollId, at, state])).rows[0].id;
    }
    const get = (path: string, user = admin) => app.inject({
        url: '/api/admin' + path, headers: user.headers
    });
    beforeAll(async () => {
        const u = new URL(process.env.DATABASE_URL!);
        if (u.hostname !== '127.0.0.1' || u.port !== '55479' || u.pathname !== '/plan017_polls_test')
            throw Error('Dedicated isolated Plan017 DB required');
        vi.stubGlobal('fetch', noNetwork);
        app = await buildApp();
        await app.ready();
        admin = await actor({
            'poll.read': 'global', 'participation.read': 'global'
        });
        host = await actor({
            'poll.read': 'participation', 'participation.read': 'participation'
        });
        program = await programFixture();
        otherProgram = await programFixture();
        await pool.query("INSERT INTO radio_program_host(radio_key,program_id,admin_user_id,valid_from) VALUES('radio-88',$1,$2,clock_timestamp()-interval '1 day')", [program, host.id]);
        poll = await pollFixture(program);
        otherPoll = await pollFixture(otherProgram);
        for (let i = 0; i < 207; i++) {
            const at = new Date(Date.parse('2026-11-23T10:00:00Z') + Math.floor(i / 3) * 1000).toISOString();
            messages.push({
                id: await message(poll, program, at), at
            });
        }
        await message(otherPoll, otherProgram, '2026-11-23T10:00:00Z');
        for (const start of ['2026-11-23T02:59:59Z', '2026-11-24T02:59:59Z', '2026-11-24T03:00:00Z'])
            extraPolls.push(await pollFixture(program, start));
        await pool.query("INSERT INTO radio_programming_scope(key) VALUES('plan017-other') ON CONFLICT DO NOTHING");
        const foreignProgram = await programFixture('plan017-other');
        foreignPoll = await pollFixture(foreignProgram, '2026-11-23T03:00:00Z', 'Foreign metadata', 'plan017-other');
    });
    afterAll(async () => {
        vi.unstubAllGlobals();
        await app?.close();
        await pool.end();
    });
    it('filters metadata q and civil edition start without exposing message counts or text', async () => {
        const r = await get('/polls?programId=' + program + '&edition=2026-11-23&q=Metadata');
        expect(r.statusCode, r.body).toBe(200);
        expect(r.json().items.map((p: any) => p.id).sort()).toEqual([poll, extraPolls[1]].sort());
        expect(r.headers['cache-control']).toBe('no-store');
        for (const item of r.json().items) {
            expect(item).not.toHaveProperty('totalMessages');
            expect(item).not.toHaveProperty('total_messages');
        }
        expect(r.body).not.toContain('PRIVATE_MESSAGE');
        expect(r.body).not.toContain('PRIVATE_DISPLAY_NAME');
        expect((await get('/polls?programId=' + program + '&q=PRIVATE_MESSAGE')).json().items).toEqual([]);
        for (const q of ['%', '_', "' OR true --"])
            expect((await get('/polls?programId=' + program + '&q=' + encodeURIComponent(q))).json().items).toEqual([]);
    });
    it('retains state/program/cursor filters and searches program metadata', async () => {
        const ids = [poll, ...extraPolls].sort();
        const r = await get('/polls?programId=' + program + '&state=draft&after=' + ids[0]);
        expect(r.json().items.map((p: any) => p.id)).toEqual(ids.slice(1));
        expect((await get('/polls?programId=' + program + '&state=closed')).json().items).toEqual([]);
        expect((await get('/polls?programId=' + program + '&q=Synthetic%20program')).json().items).toHaveLength(4);
    });
    it('paginates newest/oldest by created_at then UUID without gaps at tied timestamps', async () => {
        const ascending = [...messages].sort((a, b) => a.at.localeCompare(b.at) || a.id.localeCompare(b.id));
        for (const order of ['oldest', 'newest']) {
            const seen: string[] = [];
            let after: string | null = null;
            for (let page = 0; page < 3; page++) {
                const r = await get('/participations?pollId=' + poll + '&order=' + order + (after ? '&after=' + after : ''));
                expect(r.statusCode, r.body).toBe(200);
                expect(r.headers['cache-control']).toBe('no-store');
                expect(r.json().items.length).toBe(page < 2 ? 100 : 7);
                seen.push(...r.json().items.map((p: any) => p.id));
                after = r.json().nextCursor;
            }
            expect(after).toBeNull();
            expect(seen).toEqual((order === 'oldest' ? ascending : [...ascending].reverse()).map(p => p.id));
            expect(new Set(seen).size).toBe(207);
        }
    });
    it('preserves legacy UUID-only order when order is omitted', async () => {
        const expected = messages.map(p => p.id).sort();
        const seen: string[] = [];
        let after: string | null = null;
        for (let page = 0; page < 3; page++) {
            const r = await get('/participations?pollId=' + poll + (after ? '&after=' + after : ''));
            seen.push(...r.json().items.map((p: any) => p.id));
            after = r.json().nextCursor;
        }
        expect(seen).toEqual(expected);
    });
    it('resolves explicit ordered cursors only inside the current program/poll/state and authorization', async () => {
        const outside = (await pool.query('SELECT id FROM radio_program_participation WHERE poll_id=$1', [otherPoll])).rows[0].id;
        for (const order of ['oldest', 'newest']) {
            for (const after of [outside, randomUUID()])
                expect((await get('/participations?pollId=' + poll + '&order=' + order + '&after=' + after)).json()).toEqual({
                    items: [], nextCursor: null
                });
            expect((await get('/participations?order=' + order + '&after=' + outside, host)).json()).toEqual({
                items: [], nextCursor: null
            });
        }
        const reviewed = await message(poll, program, '2026-11-23T10:30:00Z', 'reviewed');
        expect((await get('/participations?pollId=' + poll + '&state=received&order=newest&after=' + reviewed)).json()).toEqual({
            items: [], nextCursor: null
        });
    });
    it('preserves scoped links, explicit DENY, independent capabilities and radio isolation', async () => {
        const listed = await get('/polls?q=Metadata', host);
        expect(listed.json().items.every((p: any) => p.programId === program)).toBe(true);
        expect(listed.json().items).toHaveLength(4);
        expect((await get('/polls?programId=' + otherProgram, host)).json().items).toEqual([]);
        expect((await get('/polls')).json().items.some((p: any) => p.id === foreignPoll)).toBe(false);
        const pollOnly = await actor({
            'poll.read': 'global'
        });
        expect((await get('/participations?order=newest', pollOnly)).json().items).toEqual([]);
        const denied = await actor({
            'participation.read': 'global', 'poll.read': 'global'
        });
        for (const key of ['poll.read', 'participation.read'])
            await pool.query("UPDATE admin_permission_override SET effect='DENY',scope_type=NULL WHERE admin_user_id=$1 AND permission_id=(SELECT id FROM permission WHERE key=$2)", [denied.id, key]);
        expect((await get('/polls?q=Metadata', denied)).json().items).toEqual([]);
        expect((await get('/participations?pollId=' + poll + '&order=oldest', denied)).json().items).toEqual([]);
        await pool.query('UPDATE radio_program_host SET active=false WHERE admin_user_id=$1', [host.id]);
        expect((await get('/polls', host)).json().items).toEqual([]);
        expect((await get('/participations?order=newest&pollId=' + poll, host)).json().items).toEqual([]);
    });
    it('rejects invalid metadata/order/private-search requests without widening DTOs', async () => {
        for (const q of ['q=' + ('a'.repeat(201)), 'edition=2026-02-29', 'edition=2026-11-23T03:00:00Z', 'q=a&q=b', 'message=private'])
            expect((await get('/polls?' + q)).statusCode, q).toBe(400);
        for (const q of ['order=random', 'order=newest&order=oldest', 'after=bad', 'q=private', 'message=private'])
            expect((await get('/participations?' + q)).statusCode, q).toBe(400);
        expect((await app.inject({
            url: '/api/admin/polls?q=Metadata'
        })).statusCode).toBe(401);
        expect(noNetwork).not.toHaveBeenCalled();
    });
    it('keeps metadata listing bounded at100 with the existing UUID cursor', async () => {
        const pagedProgram = await programFixture();
        const expected: string[] = [];
        for (let i = 0; i < 103; i++)
            expected.push(await pollFixture(pagedProgram, '2026-11-23T03:00:00Z', 'Paged fixture question'));
        const first = await get('/polls?programId=' + pagedProgram + '&q=Paged&edition=2026-11-23');
        expect(first.statusCode, first.body).toBe(200);
        expect(first.json().items).toHaveLength(100);
        expect(first.json().nextCursor).toBe(expected.sort()[99]);
        const second = await get('/polls?programId=' + pagedProgram + '&q=Paged&edition=2026-11-23&after=' + first.json().nextCursor);
        expect(second.json().items.map((p: any) => p.id)).toEqual(expected.slice(100));
        expect(second.json().nextCursor).toBeNull();
    });
    it('rejects revoked session and never returns stale cursor-scoped rows', async () => {
        const revoked = await actor({
            'participation.read': 'global', 'poll.read': 'global'
        });
        await pool.query("UPDATE admin_session SET revoked_at=clock_timestamp(),revoke_reason='fixture' WHERE id=$1", [revoked.sid]);
        expect((await get('/polls?edition=2026-11-23', revoked)).statusCode).toBe(401);
        expect((await get('/participations?order=newest&after=' + messages[0]!.id, revoked)).statusCode).toBe(401);
    });
});
