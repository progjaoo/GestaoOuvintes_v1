import { z } from 'zod';

const plainText = /^[^<>\u0000-\u001f\u007f]+$/u;

export const musicRequestInput = z.object({
  songTitle: z.string().trim().min(1).max(120).regex(plainText),
  artist: z.string().trim().min(1).max(120).regex(plainText),
  message: z.string().trim().max(280).regex(plainText).optional(),
}).strict().transform((value) => ({
  songTitle: value.songTitle,
  artist: value.artist,
  ...(value.message ? { message: value.message } : {}),
}));

export const musicRequestStatus = z.enum(['received', 'reviewing', 'attended', 'not_attended']);

export const musicRequestStatusInput = z.object({ status: musicRequestStatus }).strict();

export const musicRequestListQuery = z.object({
  page: z.coerce.number().int().min(1).max(100_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(20),
  status: musicRequestStatus.optional(),
  search: z.string().trim().max(120).optional(),
}).strict();

export const musicRequestOwnListQuery = z.object({
  page: z.coerce.number().int().min(1).max(100_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(10),
}).strict();

export const musicRequestPolicyInput = z.object({
  requestsPerWindow: z.number().int().min(1).max(5),
  windowSeconds: z.number().int().min(900).max(86_400),
}).strict();

export const musicRequestHandoffInput = z.object({
  ids: z.array(z.uuid()).min(1).max(50),
}).strict().refine(({ ids }) => new Set(ids).size === ids.length, 'IDs duplicados.');
