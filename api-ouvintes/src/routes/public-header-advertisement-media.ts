import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { LocalHeaderAdvertisementStorage } from "../services/media-storage/local-header-advertisement-storage.js";
import { readPublicConfigSnapshot } from "../services/public-config-snapshot.js";

const paramsSchema = z.object({ id: z.uuid(), variant: z.enum(["desktop", "mobile"]) });

export async function publicHeaderAdvertisementMediaRoutes(app: FastifyInstance, storage: LocalHeaderAdvertisementStorage) {
  app.get("/api/public/header-advertisement-media/:id/:variant", async (request, reply) => {
    const params = paramsSchema.safeParse(request.params);
    if (!params.success) return reply.code(404).send();
    const key = storage.keyFor(params.data.id, params.data.variant);
    const url = storage.publicUrl(key);
    const snapshot = await readPublicConfigSnapshot();
    const published = snapshot.headerAdvertisements?.some(item =>
      item.contentType === "image" && (item.desktop.imageUrl === url || item.mobile.imageUrl === url));
    if (!published) return reply.code(404).send();
    const image = await storage.get(key);
    if (!image) return reply.code(404).send();
    return reply.type("image/webp")
      .header("Cache-Control", "public, max-age=31536000, immutable")
      .header("X-Content-Type-Options", "nosniff")
      .header("Cross-Origin-Resource-Policy", "cross-origin")
      .send(image.body);
  });
}
