import {z} from 'zod';
export const commercialInquirySchema=z.object({
 schemaVersion:z.literal(1),
 contact:z.object({name:z.string().trim().min(2).max(120),email:z.email().max(254).transform(v=>v.toLowerCase()),company:z.string().trim().min(2).max(180),city:z.string().trim().min(2).max(120),phone:z.string().trim().max(24).nullable(),role:z.enum(['advertiser','agency','exploring']).nullable()}).strict(),
 campaign:z.object({programId:z.uuid().nullable(),format:z.enum(['radio_spot','program_sponsorship','digital','studio_tv','custom']).nullable(),desiredPeriod:z.string().trim().max(180).nullable(),message:z.string().trim().max(2000).nullable()}).strict(),
 preferences:z.object({commercialUpdatesRequested:z.boolean()}).strict(),privacyVersion:z.literal('commercial-v1'),
}).strict();
export type CommercialInquiryInput=z.infer<typeof commercialInquirySchema>;
