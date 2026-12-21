import type { FastifyPluginAsync } from "fastify";
import { readPublicConfigSnapshot } from "../services/public-config-snapshot.js";
import { buildHeaderAdvertisementDelivery } from "../services/header-advertisement-publication.js";

export const publicHeaderAdvertisementRoutes: FastifyPluginAsync = async (app) => {
  app.get("/", async (request, reply) => {
    const snapshot = await readPublicConfigSnapshot();
    const delivery = buildHeaderAdvertisementDelivery(
      snapshot.revision,
      snapshot.headerAdvertisements ?? [],
    );
    reply.header("Cache-Control", delivery.cacheControl)
      .header("ETag", delivery.etag)
      .header("Vary", "If-None-Match");

    const ifNoneMatch = request.headers["if-none-match"];
    const validators = (Array.isArray(ifNoneMatch) ? ifNoneMatch : ifNoneMatch?.split(",") ?? [])
      .map((value) => value.trim());
    if (validators.includes("*") || validators.includes(delivery.etag)) {
      return reply.code(304).send();
    }

    return {
      revision: snapshot.revision,
      serverNow: delivery.serverNow,
      nextRevalidateAt: delivery.nextRevalidateAt,
      items: delivery.items,
    };
  });
};
