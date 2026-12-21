import type { FastifyPluginAsync } from 'fastify';
import { promotionPageQuery } from '../schemas/promotion-query.js';
import { listPublicPromotions } from '../services/public-promotion-query-service.js';
export const publicPromotionCatalogRoutes: FastifyPluginAsync = async (app) => {
    app.addHook('onRequest', async (_request, reply) => {
        reply.header('Cache-Control', 'no-store');
    });
    app.get('/', async (request) => listPublicPromotions(promotionPageQuery.parse(request.query)));
};
