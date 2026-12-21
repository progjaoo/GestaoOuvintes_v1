import type { FastifyPluginAsync } from 'fastify';
import { env } from '../config/env.js';
import { isCronRequestAuthorized } from '../lib/cron-auth.js';
import { AppError } from '../lib/errors.js';
import { dispatchListenerEmail,cleanupListenerIdentity } from '../services/listener-email-outbox.js';
export const listenerEmailCronRoutes:FastifyPluginAsync=async app=>{
  app.post('/listener-email',async(request,reply)=>{
    reply.header('Cache-Control','no-store');
    if(!env.CRON_SECRET||!isCronRequestAuthorized(request.headers.authorization,env.CRON_SECRET))throw new AppError(401,'CRON_UNAUTHORIZED','Acesso nao autorizado.');
    await cleanupListenerIdentity();return dispatchListenerEmail();
  });
};
