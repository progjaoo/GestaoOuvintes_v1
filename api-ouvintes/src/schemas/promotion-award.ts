import { z } from 'zod';
// Operational notes/references must not become a new document/phone storage channel.
const noSensitiveDocument = (value: string) => !/(?:\d[.\s-]?){11}/.test(value);
const text = (max: number, min = 0) => z.string().trim().min(min).max(max).refine(noSensitiveDocument, 'Nao inclua CPF, telefone ou documento pessoal.');
export const prizeFields = {
    title: text(160, 2), description: text(1000), quantity: z.number().int().min(1).max(100), pickupLocation: text(160, 2), pickupAddress: text(500, 5), pickupInstructions: text(500).default(''), pickupDeadline: z.iso.datetime({
        offset: true
    }), allowThirdParty: z.boolean().default(false)
};
export const createPrizeInput = z.object(prizeFields).strict();
export const updatePrizeInput = z.object({
    ...prizeFields, expectedVersion: z.number().int().positive()
}).strict();
export const allocateAwardInput = z.object({
    prizeId: z.uuid(), drawId: z.uuid(), receipt: z.uuid()
}).strict();
export const verificationInput = z.object({
    expectedVersion: z.number().int().positive(), externalStatus: z.enum(['pending', 'approved', 'impeded']), documentStatus: z.enum(['pending', 'approved', 'impeded']), reason: text(1000, 10)
}).strict();
export const contactAttemptInput = z.object({
    expectedVersion: z.number().int().positive(), channel: z.enum(['phone', 'whatsapp', 'email']), outcome: z.enum(['reached', 'no_answer', 'invalid_contact']), note: text(1000).default('')
}).strict();
export const deliveryInput = z.object({
    expectedVersion: z.number().int().positive(), recipientKind: z.enum(['self', 'third_party']), winnerName: z.string().trim().min(2).max(160), winnerCpf: z.string().min(1).max(20)
}).strict();
export const awardQuery = z.object({
    page: z.coerce.number().int().min(1).max(1000000).default(1), pageSize: z.coerce.number().int().min(1).max(50).default(20)
}).strict();
export const emptyAwardQuery = z.object({}).strict();
export const awardParams = z.object({
    id: z.uuid(), prizeId: z.uuid().optional(), awardId: z.uuid().optional()
}).strict();
export const awardHeaders = z.object({
    'idempotency-key': z.uuid()
});
export const replacementInput = z.object({
    expectedVersion: z.number().int().positive(), reason: text(1000, 10)
}).strict();
