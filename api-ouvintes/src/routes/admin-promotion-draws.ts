import type { FastifyInstance, FastifyRequest } from 'fastify';
import { requirePermission } from '../plugins/auth.js';
import { promotionApprovalInput,promotionDrawHeaders,promotionDrawInput,promotionDrawParams,promotionDrawQuery,promotionDrawMutationQuery,promotionRedrawInput } from '../schemas/promotion-draw.js';
import { approvePromotionRedraw,drawPromotion,getPromotionDrawStatus,promotionDrawReadPermissions,requestPromotionRedraw } from '../services/promotion-draw-service.js';
const actor=(r:FastifyRequest)=>({adminUserId:r.user.sub,sessionId:r.user.sid,authzVersion:r.user.authzVersion});
export async function registerPromotionDrawRoutes(app:FastifyInstance) {
  const options=(action?:'draw'|'redraw')=>({
    ...(action?{config:{rateLimit:{max:5,timeWindow:'1 minute'}}}:{}),
    onRequest:async (_r:FastifyRequest,reply:import('fastify').FastifyReply)=>{reply.header('Cache-Control','private, no-store');},
    preHandler:[...promotionDrawReadPermissions,...(action?['sweepstake.'+action]:[])].map(requirePermission),
  });
  app.get('/:id/promotion-draws',options(),async r=>{
    const {id}=promotionDrawParams.parse(r.params);const filters=promotionDrawQuery.parse(r.query);
    return getPromotionDrawStatus(id,actor(r),filters);
  });
  app.post('/:id/promotion-draws',options('draw'),async(r,reply)=>{
    const {id}=promotionDrawParams.parse(r.params);promotionDrawMutationQuery.parse(r.query);
    const input=promotionDrawInput.parse(r.body);const key=promotionDrawHeaders.parse(r.headers)['idempotency-key'];
    const result=await drawPromotion(id,actor(r),key,input.ruleVersion);
    return reply.code(result.replayed?200:201).send(result);
  });
  app.post('/:id/promotion-redraw-requests',options('redraw'),async(r,reply)=>{
    const {id}=promotionDrawParams.parse(r.params);promotionDrawMutationQuery.parse(r.query);
    const input=promotionRedrawInput.parse(r.body);const key=promotionDrawHeaders.parse(r.headers)['idempotency-key'];
    const result=await requestPromotionRedraw(id,actor(r),key,input.previousDrawId,input.reason);
    return reply.code(result.replayed?200:201).send(result);
  });
  app.post('/:id/promotion-redraw-requests/:requestId/approve',options('redraw'),async(r,reply)=>{
    const {id,requestId}=promotionDrawParams.required().parse(r.params);promotionDrawMutationQuery.parse(r.query);
    promotionApprovalInput.parse(r.body);const key=promotionDrawHeaders.parse(r.headers)['idempotency-key'];
    const result=await approvePromotionRedraw(id,requestId,actor(r),key);
    return reply.code(result.replayed?200:201).send(result);
  });
}
