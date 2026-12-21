import { z } from 'zod';

export const receptionPromotionFilters = z.object({
  page: z.coerce.number().int().min(1).max(1000000).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(20),
}).strict();

export const receptionEntryFilters = z.object({
  page: z.coerce.number().int().min(1).max(1000000).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(20),
  q: z.string().trim().max(100).optional(),
  status: z.enum(['eligible', 'entered', 'withdrawn', 'disqualified']).optional(),
}).strict();

export const receptionPollFilters = z.object({
  after: z.uuid().optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
}).strict();

export const receptionHandoffPreview = z.object({
  submissionIds: z.array(z.uuid()).min(1).max(10)
    .refine(ids => new Set(ids).size === ids.length, 'Submissoes duplicadas nao sao permitidas.'),
}).strict();
