import { beforeEach, describe, it, expect, vi } from 'vitest';
const { query } = vi.hoisted(() => ({
    query: vi.fn()
}));
vi.mock('../../src/database/client.js', () => ({
    pool: {
        query
    }
}));
import { pollListFilters } from '../../src/schemas/poll.js';
import { participationFilters } from '../../src/schemas/participation.js';
import { listPolls } from '../../src/services/poll-service.js';
import { listParticipations } from '../../src/services/participation-service.js';
import type { AuthorizationContext } from '../../src/services/authorization-service.js';
const ctx: AuthorizationContext = {
    adminUserId: '11111111-1111-4111-8111-111111111111', sessionId: '22222222-2222-4222-8222-222222222222', authzVersion: 1, permissions: new Set(), scopes: new Map(), departmentIds: new Set()
};
describe('Plan017 poll metadata and ordered participation queries', () => {
    beforeEach(() => {
        query.mockReset();
        query.mockResolvedValue({
            rows: []
        });
    });
    it('accepts bounded metadata and actual civil dates, rejects private text and unknown keys', () => {
        expect(pollListFilters.parse({
            q: '  Palavra  ', edition: '2026-11-23'
        })).toEqual({
            q: 'Palavra', edition: '2026-11-23'
        });
        for (const value of [{
                q: 'a'.repeat(201)
            }, {
                edition: '2026-02-29'
            }, {
                edition: '2026-11-23T03:00:00Z'
            }, {
                q: ['a', 'b']
            }, {
                message: 'private'
            }, {
                order: 'newest'
            }])
            expect(pollListFilters.safeParse(value).success).toBe(false);
        expect(pollListFilters.parse({})).toEqual({});
    });
    it('binds literal metadata search and timezone date while retaining RBAC and UUID traversal', async () => {
        await listPolls(ctx, {
            q: "%_' OR 1=1 --", edition: '2026-11-23'
        });
        const [sql, values] = query.mock.calls[0]!;
        expect(values.slice(5)).toEqual([null, null, null, "%\\%\\_' OR 1=1 --%", '2026-11-23']);
        expect(sql).not.toContain("OR 1=1 --");
        expect(sql).toContain("AT TIME ZONE 'America/Sao_Paulo'");
        expect(sql).toContain('pr.name ILIKE $9');
        expect(sql).toContain('p.question ILIKE $9');
        expect(sql).not.toContain('message ILIKE');
        expect(sql).toContain("d.effect='DENY'");
        expect(sql).toContain('radio_program_host');
        expect(sql).toContain('ORDER BY p.id LIMIT 101');
    });
    it('keeps legacy filters/order optional and never accepts private-text search', () => {
        expect(participationFilters.parse({})).toEqual({});
        for (const order of ['newest', 'oldest'])
            expect(participationFilters.parse({
                order
            })).toEqual({
                order
            });
        for (const value of [{
                order: 'random'
            }, {
                order: ['newest', 'oldest']
            }, {
                q: 'private'
            }, {
                message: 'private'
            }])
            expect(participationFilters.safeParse(value).success).toBe(false);
    });
    it('keeps default UUID-only SQL intact', async () => {
        await listParticipations(ctx, {});
        const [sql] = query.mock.calls[0]!;
        expect(sql).not.toContain('WITH anchor');
        expect(sql).toContain('p.id>$9');
        expect(sql).toContain('ORDER BY p.id LIMIT 101');
    });
    it.each([['newest', '<', 'DESC'], ['oldest', '>', 'ASC']] as const)('resolves %s anchors inside scope with stable timestamp+UUID ordering', async (order, operator, direction) => {
        await listParticipations(ctx, {
            order, after: ctx.sessionId
        });
        const [sql, values] = query.mock.calls[0]!;
        expect(sql).toContain('WITH anchor');
        expect(sql).toContain(`(p.created_at,p.id) ${operator} (SELECT created_at,id FROM anchor)`);
        expect(sql).toContain(`ORDER BY p.created_at ${direction},p.id ${direction} LIMIT 101`);
        expect(sql.match(/d.effect='DENY'/g)).toHaveLength(2);
        expect(sql.match(/radio_program_host/g)).toHaveLength(2);
        expect(values[8]).toBe(ctx.sessionId);
    });
});
