import { describe, it, expect } from 'vitest';
import { sweepstakeDraft, sweepstakePublicList } from '../../src/schemas/sweepstake-editorial.js';
import { assertMaterialUnchanged, assertPublishable, entriesState } from '../../src/modules/sweepstakes/domain.js';
import { createInstitutionalBannerSchema } from '../../src/schemas/institutional-banner.js';
const draft = () => sweepstakeDraft.parse({
    internalName: 'Synthetic', slug: 'synthetic-page', title: 'Synthetic page'
});
describe('Plan017 editorial invariants', () => {
    it('keeps incomplete draft separate from publication', () => {
        const d = draft();
        expect(d.startsAt).toBeNull();
        expect(() => assertPublishable(d)).toThrow();
        expect(entriesState('draft', null, null)).toBe('draft');
    });
    it('freezes all material fields with stable JSONB key ordering but permits visualmedia', () => {
        const d = draft();
        expect(() => assertMaterialUnchanged({
            ...d
        }, sweepstakeDraft.parse(JSON.parse(JSON.stringify(d))), true)).not.toThrow();
        for (const patch of [{
                description: 'changed'
            }, {
                prizeDescription: 'changed'
            }, {
                winnerCount: 2
            }, {
                slug: 'new-page'
            }])
            expect(() => assertMaterialUnchanged(d, {
                ...d, ...patch
            }, true)).toThrow();
        expect(() => assertMaterialUnchanged(d, {
            ...d, cover: {
                assetId: '11111111-1111-4111-8111-111111111111', altText: 'Imagem', focalX: .2, focalY: .8
            }
        }, true)).not.toThrow();
    });
    it('accepts only structured bounded fields with30char privacy version', () => {
        for (const patch of [{
                html: '<b>unsafe</b>'
            }, {
                description: '<script>x</script>'
            }, {
                privacyNoticeVersion: 'a'.repeat(31)
            }, {
                gallery: Array(7).fill({
                    assetId: '11111111-1111-4111-8111-111111111111', altText: 'Image'
                })
            }, {
                privacyNoticeUrl: 'javascript:alert(1)'
            }])
            expect(sweepstakeDraft.safeParse({
                ...draft(), ...patch
            }).success).toBe(false);
    });
    it('separates upcoming/open/closed from page publication and enrollmentgate', () => {
        expect(entriesState('active', '2099-01-01', '2100-01-01')).toBe('upcoming');
        expect(entriesState('paused', '2020-01-01', '2100-01-01')).toBe('paused');
        expect(entriesState('closed', '2020-01-01', '2100-01-01')).toBe('closed');
        expect(entriesState('active', '2020-01-01', '2021-01-01')).toBe('closed');
    });
    it('strict public pages and typed banner target have no arbitrarydestination', () => {
        expect(sweepstakePublicList.safeParse({
            profileId: 'x'
        }).success).toBe(false);
        const b = {
            title: 'Banner', altText: 'Imagem do sorteio', mediaAssetId: '11111111-1111-4111-8111-111111111111', actionType: 'sweepstake_page', sweepstakeId: '22222222-2222-4222-8222-222222222222'
        };
        expect(createInstitutionalBannerSchema.parse(b)).toMatchObject({
            destinationUrl: null, scrollToEntry: false
        });
        expect(createInstitutionalBannerSchema.safeParse({
            ...b, destinationUrl: 'https://foreign.example'
        }).success).toBe(false);
    });
});
