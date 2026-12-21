import type { FastifyPluginAsync, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { env } from '../config/env.js';
import { AppError } from '../lib/errors.js';
import { requireAuthentication, requirePermission } from '../plugins/auth.js';
import {
  getMusicRequestPolicy,
  listAdminMusicRequests,
  prepareMusicRequestHandoff,
  setMusicRequestStatus,
  updateMusicRequestPolicy,
} from '../modules/music-requests/service.js';
import { musicRequestHandoffInput, musicRequestListQuery, musicRequestPolicyInput, musicRequestStatusInput } from '../modules/music-requests/schema.js';

const adminId = (request: FastifyRequest) => request.user.sub;
const unavailable = () => new AppError(404, 'MUSIC_REQUESTS_DISABLED', 'Pedidos de música indisponíveis.');

export const adminMusicRequestRoutes: FastifyPluginAsync = async (app) => {
  app.addHook('preHandler', requireAuthentication);
  app.addHook('onSend', async (_request, reply) => { reply.header('Cache-Control', 'private, no-store'); });
  app.addHook('preHandler', async () => { if (!env.MUSIC_REQUESTS_ENABLED) throw unavailable(); });

  app.get('/', { preHandler: requirePermission('music_request.read') }, (request) =>
    listAdminMusicRequests(musicRequestListQuery.parse(request.query)));

  app.patch('/:id/status', { preHandler: requirePermission('music_request.manage') }, (request) => {
    const { id } = z.object({ id: z.uuid() }).strict().parse(request.params);
    return setMusicRequestStatus(id, musicRequestStatusInput.parse(request.body).status, adminId(request));
  });

  app.get('/policy', { preHandler: requirePermission('music_request.read') }, getMusicRequestPolicy);

  app.patch('/policy', { preHandler: requirePermission('music_request.policy.manage') }, (request) =>
    updateMusicRequestPolicy(musicRequestPolicyInput.parse(request.body), adminId(request)));

  app.post('/handoff-preview', { preHandler: requirePermission('music_request.read') }, (request) => {
    const { ids } = musicRequestHandoffInput.parse(request.body);
    return prepareMusicRequestHandoff(ids, adminId(request));
  });
};
