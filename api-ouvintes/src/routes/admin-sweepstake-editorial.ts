import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { MediaStorage } from '../services/media-storage/media-storage.js';
import { z } from 'zod';
import { requireAuthentication, requirePermission } from '../plugins/auth.js';
import { sweepstakeDraft, sweepstakeUpdate, sweepstakeVersion, sweepstakeEntryCommand, sweepstakeList, sweepstakeAdoption } from '../schemas/sweepstake-editorial.js';
import { createEditorialSweepstake, updateEditorialSweepstake, editorialCommand, getEditorialSweepstake, listEditorialSweepstakes, editorialHistory, dryRunAdoption, adoptSweepstakes } from '../modules/sweepstakes/service.js';
import { uploadSweepstakeAsset } from '../modules/sweepstakes/media.js';
import { AppError } from '../lib/errors.js';
export async function registerSweepstakeEditorial(app: FastifyInstance, storage?: MediaStorage) {
    const actor = (r: FastifyRequest) => ({
        adminUserId: r.user.sub, sessionId: r.user.sid, authzVersion: r.user.authzVersion
    });
    const id = (r: FastifyRequest) => z.object({
        id: z.uuid()
    }).strict().parse(r.params).id;
    const key = (r: FastifyRequest) => {
        z.object({}).strict().parse(r.query);
        return z.object({
            'idempotency-key': z.uuid()
        }).parse(r.headers)['idempotency-key'];
    };
    const options = (cap: string, mutate = false) => ({
        bodyLimit: 128 * 1024, onRequest: async (_r: FastifyRequest, reply: FastifyReply) => {
            reply.header('Cache-Control', 'private, no-store');
        }, preHandler: [requireAuthentication, requirePermission(cap)], ...(mutate ? {
            config: {
                rateLimit: {
                    max: 10, timeWindow: '1 minute'
                }
            }
        } : {})
    });
    app.get('/api/admin/sweepstakes', options('sweepstake.page.read'), r => listEditorialSweepstakes(actor(r), sweepstakeList.parse(r.query)));
    app.get('/api/admin/sweepstakes/adoption', options('sweepstake.adopt'), r => {
        z.object({}).strict().parse(r.query);
        return dryRunAdoption(actor(r));
    });
    app.post('/api/admin/sweepstakes/adoption', options('sweepstake.adopt', true), async (r, reply) => {
        const input = sweepstakeAdoption.parse(r.body);
        const out = await adoptSweepstakes(actor(r), key(r), input.campaignIds, input.expectedFingerprint);
        return reply.code(out.replayed ? 200 : 201).send(out);
    });
    app.post('/api/admin/sweepstakes/assets', {
        ...options('sweepstake.media.upload', true), bodyLimit: 10 * 1024 * 1024 + 65536
    }, async (r, reply) => {
        z.object({}).strict().parse(r.query);
        const file = await r.file({
            limits: {
                files: 1, fileSize: 10 * 1024 * 1024
            }
        });
        if (!file)
            throw new AppError(400, 'FILE_REQUIRED', 'Selecione imagem.');
        return reply.code(201).send(await uploadSweepstakeAsset(actor(r), await file.toBuffer(), file.filename, storage));
    });
    app.post('/api/admin/sweepstakes', options('sweepstake.page.edit', true), async (r, reply) => {
        const out = await createEditorialSweepstake(actor(r), key(r), sweepstakeDraft.parse(r.body));
        return reply.code(out.replayed ? 200 : 201).send(out);
    });
    app.get('/api/admin/sweepstakes/:id', options('sweepstake.page.read'), r => {
        z.object({}).strict().parse(r.query);
        return getEditorialSweepstake(actor(r), id(r));
    });
    app.get('/api/admin/sweepstakes/:id/history', options('sweepstake.page.read'), r => {
        z.object({}).strict().parse(r.query);
        return editorialHistory(actor(r), id(r));
    });
    app.put('/api/admin/sweepstakes/:id', options('sweepstake.page.edit', true), r => {
        const { expectedVersion, ...d } = sweepstakeUpdate.parse(r.body);
        return updateEditorialSweepstake(actor(r), id(r), key(r), d, expectedVersion);
    });
    for (const action of ['publish', 'unpublish', 'archive'] as const)
        app.post('/api/admin/sweepstakes/:id/' + action, options(action === 'archive' ? 'sweepstake.archive' : 'sweepstake.page.publish', true), r => editorialCommand(actor(r), id(r), key(r), action, sweepstakeVersion.parse(r.body).expectedVersion));
    app.post('/api/admin/sweepstakes/:id/entries', options('sweepstake.entries.manage', true), r => {
        const input = sweepstakeEntryCommand.parse(r.body);
        return editorialCommand(actor(r), id(r), key(r), input.action, input.expectedVersion);
    });
}
