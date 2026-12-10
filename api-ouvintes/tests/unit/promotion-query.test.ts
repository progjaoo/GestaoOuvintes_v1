import { describe, it, expect } from 'vitest';
import { promotionOperationsQuery, promotionPageQuery } from '../../src/schemas/promotion-query.js';
describe('operational and owner promotion query boundaries', () => {
    it('defaults bounded pagination', () => {
        expect(promotionPageQuery.parse({})).toEqual({
            page: 1, pageSize: 20
        });
        expect(promotionOperationsQuery.parse({
            queue: 'delivery'
        })).toEqual({
            page: 1, pageSize: 20, queue: 'delivery'
        });
    });
    it('rejects unsupported identity filters, scoped shortcuts and duplicate shapes', () => {
        for (const value of [{
                profileId: 'forged'
            }, {
                phone: '00000000000'
            }, {
                cpf: '00000000000'
            }, {
                page: ['1', '2']
            }, {
                queue: 'all'
            }]) {
            expect(promotionOperationsQuery.safeParse(value).success).toBe(false);
        }
        expect(promotionPageQuery.safeParse({
            campaignId: 'forged'
        }).success).toBe(false);
    });
    it('validates genuine civil dates and inclusive ordered date ranges', () => {
        for (const dates of [{
                fromDate: '2026-02-29'
            }, {
                fromDate: '2026-11-24', toDate: '2026-11-23'
            }, {
                toDate: '2026-11-23T03:00:00Z'
            }]) {
            expect(promotionOperationsQuery.safeParse(dates).success).toBe(false);
        }
        expect(promotionOperationsQuery.safeParse({
            fromDate: '2026-11-23', toDate: '2026-11-23'
        }).success).toBe(true);
    });
    it('enforces status/queue enums and maximum offsets', () => {
        for (const value of [{
                page: 1000001
            }, {
                pageSize: 51
            }, {
                status: 'active'
            }, {
                queue: 'pickup'
            }, {
                prizeId: "' OR true --"
            }]) {
            expect(promotionOperationsQuery.safeParse(value).success).toBe(false);
        }
    });
});
