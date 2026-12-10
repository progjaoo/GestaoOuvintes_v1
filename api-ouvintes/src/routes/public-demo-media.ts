import type { FastifyInstance } from 'fastify';
import type { LocalDemoMediaStorage } from '../services/media-storage/local-demo-media-storage.js';

export async function publicDemoMediaRoutes(app: FastifyInstance, storage: LocalDemoMediaStorage) {
  app.get<{ Params: { '*': string } }>('/api/public/demo-media/*', async (request, reply) => {
    let image: Buffer | null;
    try { image = await storage.read(request.params['*']); }
    catch { image = null; }
    if (!image) return reply.code(404).send({ code: 'DEMO_MEDIA_NOT_FOUND', message: 'Imagem de demonstração não encontrada.' });
    return reply
      .type('image/webp')
      .header('Cache-Control', 'public, max-age=31536000, immutable')
      .header('X-Content-Type-Options', 'nosniff')
      .header('Cross-Origin-Resource-Policy', 'cross-origin')
      .send(image);
  });
}
