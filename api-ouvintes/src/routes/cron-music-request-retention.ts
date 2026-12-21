import type { FastifyPluginAsync } from 'fastify';
import { env } from '../config/env.js';
import { isCronRequestAuthorized } from '../lib/cron-auth.js';
import { AppError } from '../lib/errors.js';
import { purgeExpiredMusicRequests } from '../modules/music-requests/retention.js';

export const musicRequestRetentionCronRoutes: FastifyPluginAsync = async (app) => {
  app.get('/music-request-retention', async (request, reply) => {
    if (!env.CRON_SECRET) {
      throw new AppError(404, 'NOT_FOUND', 'Rota indisponivel.');
    }
    if (!isCronRequestAuthorized(request.headers.authorization, env.CRON_SECRET)) {
      throw new AppError(401, 'CRON_UNAUTHORIZED', 'Acesso nao autorizado.');
    }

    reply.header('Cache-Control', 'no-store');
    return purgeExpiredMusicRequests();
  });
};
