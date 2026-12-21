import { z } from 'zod';
import { promotionSlug } from '../services/promotion-service.js';
const text = (max: number, min = 0) => z.string().trim().min(min).max(max).refine(s => !/<\/?[a-z][^>]*>/i.test(s), 'Use texto simples, sem HTML.');
const link = z.string().max(2048).refine(s => /^\/(?!\/)[^\s\\]*$/.test(s) || /^https:\/\/[^\s]+$/.test(s), 'Use caminho local ou HTTPS.');
export const sweepstakeMediaRef = z.object({
    assetId: z.uuid(), altText: text(220, 2), focalX: z.number().min(0).max(1).default(.5), focalY: z.number().min(0).max(1).default(.5)
}).strict();
export const sweepstakeDraft = z.object({
    internalName: text(160, 2), slug: promotionSlug, title: text(160, 2), summary: text(500).default(''), description: text(12000).default(''), prizeDescription: text(4000).default(''),
    programId: z.uuid().nullable().default(null), startsAt: z.iso.datetime({
        offset: true
    }).nullable().default(null), endsAt: z.iso.datetime({
        offset: true
    }).nullable().default(null),
    privacyNoticeVersion: text(30, 1).default('listener-account-v1'), privacyNoticeUrl: link.default('/privacidade'), termsUrl: link.nullable().default(null),
    regulation: text(12000).default(''), externalRequirements: text(2000).default(''), winnerCount: z.number().int().min(1).max(100).default(1), alternateCount: z.number().int().min(0).max(100).default(0),
    cover: sweepstakeMediaRef.nullable().default(null), gallery: z.array(sweepstakeMediaRef).max(6).default([]),
}).strict().refine(d => !d.startsAt || !d.endsAt || Date.parse(d.endsAt) > Date.parse(d.startsAt), {
    message: 'Periodo invalido.', path: ['endsAt']
});
export const sweepstakeUpdate = sweepstakeDraft.safeExtend({
    expectedVersion: z.number().int().positive()
});
export const sweepstakeVersion = z.object({
    expectedVersion: z.number().int().positive()
}).strict();
export const sweepstakeEntryCommand = sweepstakeVersion.extend({
    action: z.enum(['open', 'pause', 'close'])
}).strict();
const pagination = {
    page: z.coerce.number().int().min(1).max(1000000).default(1), pageSize: z.coerce.number().int().min(1).max(50).default(20)
};
export const sweepstakeList = z.object({
    ...pagination, q: z.string().trim().max(200).optional(), state: z.enum(['draft', 'published', 'unpublished', 'archived']).optional()
}).strict();
export const sweepstakePublicList = z.object({
    ...pagination, state: z.enum(['upcoming', 'open', 'paused', 'closed']).optional()
}).strict();
export const sweepstakeAdoption = z.object({
    campaignIds: z.array(z.uuid()).min(1).max(100).refine(a => new Set(a).size === a.length), expectedFingerprint: z.string().regex(/^[a-f0-9]{64}$/)
}).strict();
export type SweepstakeDraft = z.infer<typeof sweepstakeDraft>;
