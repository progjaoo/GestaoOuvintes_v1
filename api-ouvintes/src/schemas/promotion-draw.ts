import { z } from 'zod';
export const promotionDrawInput = z.object({ruleVersion:z.number().int().positive()}).strict();
export const promotionRedrawInput = z.object({previousDrawId:z.uuid(),reason:z.string().trim().min(10).max(1000)}).strict();
export const promotionApprovalInput = z.object({}).strict();
export const promotionDrawParams = z.object({id:z.uuid(),requestId:z.uuid().optional()}).strict();
export const promotionDrawQuery = z.object({page:z.coerce.number().int().min(1).max(1000000).default(1),pageSize:z.coerce.number().int().min(1).max(50).default(20)}).strict();
export const promotionDrawMutationQuery = z.object({}).strict();
export const promotionDrawHeaders = z.object({'idempotency-key':z.uuid()});
