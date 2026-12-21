import type { FastifyPluginAsync, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { requireAuthentication, requireScopedPermission } from '../plugins/auth.js';
import { receptionHandoffPreview, receptionPollFilters } from '../schemas/reception.js';
import { listReceptionPollSubmissions, listReceptionPolls, preparePollHandoff } from '../services/poll-handoff-service.js';

const actor = (request: FastifyRequest) => ({
  adminUserId: request.user.sub,
  sessionId: request.user.sid,
  authzVersion: request.user.authzVersion,
});
const pollId = (request: FastifyRequest) => z.object({ pollId: z.uuid() }).parse(request.params).pollId;

export const adminReceptionPollRoutes: FastifyPluginAsync = async app => {
  app.addHook('preHandler', requireAuthentication);
  app.addHook('onSend', async (_request, reply) => { reply.header('Cache-Control', 'private, no-store'); });
  app.addHook('preHandler', requireScopedPermission('poll.handoff.read'));
  app.get('/polls', request => listReceptionPolls(actor(request), receptionPollFilters.parse(request.query)));
  app.get('/polls/:pollId/submissions', request =>
    listReceptionPollSubmissions(actor(request), pollId(request), receptionPollFilters.parse(request.query)));
  app.post('/polls/:pollId/handoff-preview', request =>
    preparePollHandoff(actor(request), pollId(request), receptionHandoffPreview.parse(request.body)));
};
