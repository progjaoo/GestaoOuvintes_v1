import type { FastifyPluginAsync, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { requireAuthentication, requirePermission } from '../plugins/auth.js';
import { receptionEntryFilters, receptionPromotionFilters } from '../schemas/reception.js';
import { listReceptionEntries, listReceptionPromotions } from '../services/reception-service.js';

const campaignId = (request: FastifyRequest) => z.object({ id: z.uuid() }).parse(request.params).id;
const actor = (request: FastifyRequest) => ({
  adminUserId: request.user.sub,
  sessionId: request.user.sid,
  authzVersion: request.user.authzVersion,
});

export const adminReceptionRoutes: FastifyPluginAsync = async app => {
  app.addHook('preHandler', requireAuthentication);
  app.addHook('onSend', async (_request, reply) => { reply.header('Cache-Control', 'private, no-store'); });
  app.get('/promotions', { preHandler: requirePermission('promotion.operations.read') }, request =>
    listReceptionPromotions(actor(request), receptionPromotionFilters.parse(request.query)));
  app.get('/promotions/:id/entries', { preHandler: requirePermission('promotion.operations.read') }, request =>
    listReceptionEntries(actor(request), campaignId(request), receptionEntryFilters.parse(request.query)));
};
