import { describe, it, expect } from 'vitest';
import { createPrizeInput, deliveryInput, verificationInput, replacementInput } from '../../src/schemas/promotion-award.js';
import { canonicalWinnerName, awardOperationHash } from '../../src/services/promotion-award-service.js';
describe('promotion prizes and transient pickup identity', () => {
    it('normalizes exact full names by accents, case and whitespace, never fuzzy', () => {
        expect(canonicalWinnerName('  JOSE\u0301   DÁ SILVA ')).toBe('jose da silva');
        expect(canonicalWinnerName('Jose Silva')).not.toBe(canonicalWinnerName('Jose da Silva'));
    });
    it('uses keyed operation hashes and never serializes identity', () => {
        const value = {
            winnerName: 'Fixture', winnerCpf: '52998224725'
        };
        const hash = awardOperationHash(value);
        expect(hash).toMatch(/^[0-9a-f]{64}$/);
        expect(hash).not.toContain(value.winnerCpf);
        expect(hash).not.toBe(awardOperationHash({
            ...value, winnerCpf: '11111111111'
        }));
    });
    it('strict delivery supports both recipient kinds without new thirdparty personal data', () => {
        for (const recipientKind of ['self', 'third_party'])
            expect(deliveryInput.parse({
                expectedVersion: 2, recipientKind, winnerName: 'Fixture Winner', winnerCpf: '529.982.247-25'
            })).toMatchObject({
                recipientKind
            });
        for (const extra of [{
                recipientName: 'Other'
            }, {
                authorizationReference: 'ref'
            }, {
                identityConfirmed: true
            }, {
                winnerCpfPhoto: 'file'
            }])
            expect(deliveryInput.safeParse({
                expectedVersion: 1, recipientKind: 'third_party', winnerName: 'Fixture', winnerCpf: '52998224725', ...extra
            }).success).toBe(false);
    });
    it('catalog is bounded and thirdparty disabled by default', () => {
        const p = {
            title: 'Fixture prize', description: 'Fixture', quantity: 1, pickupLocation: 'Radio fixture', pickupAddress: 'Fixture Street', pickupDeadline: '2099-01-01T00:00:00Z'
        };
        expect(createPrizeInput.parse(p)).toMatchObject({
            allowThirdParty: false, pickupInstructions: ''
        });
        for (const patch of [{
                quantity: 0
            }, {
                quantity: 101
            }, {
                title: 'x'.repeat(161)
            }])
            expect(createPrizeInput.safeParse({
                ...p, ...patch
            }).success).toBe(false);
    });
    it('requires meaningful manual reasons and blocks raw documents in audit text', () => {
        expect(verificationInput.safeParse({
            expectedVersion: 1, externalStatus: 'approved', documentStatus: 'approved', reason: 'CPF 529.982.247-25 conferido'
        }).success).toBe(false);
        expect(replacementInput.safeParse({
            expectedVersion: 1, reason: 'short'
        }).success).toBe(false);
        expect(replacementInput.safeParse({
            expectedVersion: 1, reason: 'Conferencia manual de impedimento.'
        }).success).toBe(true);
    });
});
