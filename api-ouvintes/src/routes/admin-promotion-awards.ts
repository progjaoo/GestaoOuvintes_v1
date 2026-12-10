import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { requireAnyPermissionGroup, requirePermission } from '../plugins/auth.js';
import { createPrizeInput, updatePrizeInput, allocateAwardInput, verificationInput, contactAttemptInput, deliveryInput, replacementInput, awardQuery, emptyAwardQuery, awardParams, awardHeaders } from '../schemas/promotion-award.js';
import { awardReadPermissions, listPromotionPrizes, savePromotionPrize, listPromotionAwards, getPromotionAward, allocatePromotionAward, verifyPromotionAward, logPromotionContact, deliverPromotionAward, replacePromotionAward } from '../services/promotion-award-service.js';
const actor = (r: FastifyRequest) => ({
    adminUserId: r.user.sub, sessionId: r.user.sid, authzVersion: r.user.authzVersion
});
export async function registerPromotionAwardRoutes(app: FastifyInstance) {
    const awardRead = requireAnyPermissionGroup([['promotion.operations.read'], awardReadPermissions]);
    const options = (perms: string[] = []) => ({
        onRequest: async (_r: FastifyRequest, reply: FastifyReply) => {
            reply.header('Cache-Control', 'private, no-store');
        }, preHandler: [awardRead, ...perms.map(requirePermission)], ...(perms.length ? {
            config: {
                rateLimit: {
                    max: 10, timeWindow: '1 minute'
                }
            }
        } : {})
    });
    function params(r: FastifyRequest) {
        return awardParams.parse(r.params);
    }
    function key(r: FastifyRequest) {
        emptyAwardQuery.parse(r.query);
        return awardHeaders.parse(r.headers)['idempotency-key'];
    }
    app.get('/:id/promotion-prizes', options(), async (r) => {
        emptyAwardQuery.parse(r.query);
        return listPromotionPrizes(params(r).id, actor(r));
    });
    app.post('/:id/promotion-prizes', options(['promotion.prize.manage']), async (r, reply) => {
        const result = await savePromotionPrize(params(r).id, actor(r), key(r), createPrizeInput.parse(r.body));
        return reply.code(result.replayed ? 200 : 201).send(result);
    });
    app.put('/:id/promotion-prizes/:prizeId', options(['promotion.prize.manage']), async (r) => {
        const p = awardParams.required({
            prizeId: true
        }).parse(r.params);
        return savePromotionPrize(p.id, actor(r), key(r), updatePrizeInput.parse(r.body), p.prizeId);
    });
    app.get('/:id/promotion-awards', options(), async (r) => listPromotionAwards(params(r).id, actor(r), awardQuery.parse(r.query)));
    app.post('/:id/promotion-awards', options(['promotion.award.allocate']), async (r, reply) => {
        const result = await allocatePromotionAward(params(r).id, actor(r), key(r), allocateAwardInput.parse(r.body));
        return reply.code(result.replayed ? 200 : 201).send(result);
    });
    app.get('/:id/promotion-awards/:awardId', options(), async (r) => {
        emptyAwardQuery.parse(r.query);
        const p = awardParams.required({
            awardId: true
        }).parse(r.params);
        return getPromotionAward(p.id, p.awardId, actor(r));
    });
    app.put('/:id/promotion-awards/:awardId/verification', options(['promotion.award.verify']), async (r) => {
        const p = awardParams.required({
            awardId: true
        }).parse(r.params);
        return verifyPromotionAward(p.id, p.awardId, actor(r), key(r), verificationInput.parse(r.body));
    });
    app.post('/:id/promotion-awards/:awardId/contact-attempts', options(['promotion.award.contact', 'listener.phone.read']), async (r, reply) => {
        const p = awardParams.required({
            awardId: true
        }).parse(r.params);
        const result = await logPromotionContact(p.id, p.awardId, actor(r), key(r), contactAttemptInput.parse(r.body));
        return reply.code(result.replayed ? 200 : 201).send(result);
    });
    app.post('/:id/promotion-awards/:awardId/delivery', options(['promotion.award.deliver']), async (r, reply) => {
        const p = awardParams.required({
            awardId: true
        }).parse(r.params);
        const result = await deliverPromotionAward(p.id, p.awardId, actor(r), key(r), deliveryInput.parse(r.body));
        return reply.code(result.replayed ? 200 : 201).send(result);
    });
    app.post('/:id/promotion-awards/:awardId/replace-by-next-alternate', options(['promotion.award.verify', 'promotion.award.allocate']), async (r, reply) => {
        const p = awardParams.required({
            awardId: true
        }).parse(r.params);
        const result = await replacePromotionAward(p.id, p.awardId, actor(r), key(r), replacementInput.parse(r.body));
        return reply.code(result.replayed ? 200 : 201).send(result);
    });
}
