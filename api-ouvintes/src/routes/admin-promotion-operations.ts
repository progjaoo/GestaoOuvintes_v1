import type { FastifyPluginAsync } from 'fastify';
import { requireAuthentication, requireAnyPermissionGroup } from '../plugins/auth.js';
import { awardReadPermissions } from '../services/promotion-award-service.js';
import { promotionOperationsQuery } from '../schemas/promotion-query.js';
import { queryPromotionOperations } from '../services/promotion-operations-service.js';
export const adminPromotionOperationsRoutes: FastifyPluginAsync = async (app) => {
    app.addHook('onRequest', async (_request, reply) => {
        reply.header('Cache-Control', 'private, no-store');
    });
    app.addHook('preHandler', requireAuthentication);
    app.get('/', {
        preHandler: requireAnyPermissionGroup([['promotion.operations.read'], awardReadPermissions])
    }, async (request) => queryPromotionOperations({
        adminUserId: request.user.sub, sessionId: request.user.sid, authzVersion: request.user.authzVersion
    }, promotionOperationsQuery.parse(request.query)));
};
