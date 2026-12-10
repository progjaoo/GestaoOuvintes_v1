import { z } from 'zod';
export const promotionPagination = {
    page: z.coerce.number().int().min(1).max(1000000).default(1),
    pageSize: z.coerce.number().int().min(1).max(50).default(20),
};
export const promotionPageQuery = z.object(promotionPagination).strict();
export const promotionOperationsQuery = z.object({
    ...promotionPagination,
    campaignId: z.uuid().optional(),
    prizeId: z.uuid().optional(),
    fromDate: z.iso.date().optional(),
    toDate: z.iso.date().optional(),
    status: z.enum(['pending_verification', 'impeded', 'ready_for_pickup', 'expired', 'delivered', 'replaced']).optional(),
    queue: z.enum(['verification', 'delivery']).optional(),
}).strict().refine(q => !q.fromDate || !q.toDate || q.fromDate <= q.toDate, {
    message: 'Periodo invalido.', path: ['toDate'],
});
