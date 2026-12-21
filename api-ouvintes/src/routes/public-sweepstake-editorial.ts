import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { promotionSlug } from '../services/promotion-service.js';
import { sweepstakePublicList } from '../schemas/sweepstake-editorial.js';
import { publicSweepstakes } from '../modules/sweepstakes/service.js';
import { resolvePublicSweepstake } from '../modules/sweepstakes/read-model.js';
export const publicSweepstakeEditorialRoutes: FastifyPluginAsync = async (app) => {
    app.addHook('onRequest', async (_r, reply) => {
        reply.header('Cache-Control', 'no-store');
    });
    app.get('/', r => publicSweepstakes(sweepstakePublicList.parse(r.query)));
    app.get('/:slug', r => {
        z.object({}).strict().parse(r.query);
        return resolvePublicSweepstake(z.object({
            slug: promotionSlug
        }).strict().parse(r.params).slug);
    });
};
