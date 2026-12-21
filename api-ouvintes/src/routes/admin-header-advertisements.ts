import type { FastifyInstance, FastifyPluginAsync } from "fastify";
import { z } from "zod";
import { env } from "../config/env.js";
import { AppError } from "../lib/errors.js";
import { requireAuthentication, requirePermission } from "../plugins/auth.js";
import { headerAdvertisementService, type HeaderAdvertisementVariant } from "../services/header-advertisement-service.js";
import { syncPublicConfigAfterMutation } from "../services/public-config-sync.js";

const idSchema = z.strictObject({ id: z.uuid() });
const previewParamsSchema = z.strictObject({ id: z.uuid(), variant: z.enum(["desktop", "mobile"]) });
const variantQuerySchema = z.strictObject({ variant: z.enum(["desktop", "mobile"]) });
const reorderSchema = z.strictObject({ orderedIds: z.array(z.uuid()).min(1).max(100) });
const publishSchema = z.strictObject({ expectedDraftRevision: z.number().int().nonnegative() });

export async function registerAdminHeaderAdvertisementRoutes(
  app: FastifyInstance,
  service: typeof headerAdvertisementService = headerAdvertisementService,
) {
  app.addHook("onRequest", async (_request, reply) => {
    reply.header("Cache-Control", "private, no-store");
  });
  app.addHook("preHandler", requireAuthentication);
  const canRead = requirePermission("header_advertisement.read");
  const canEdit = requirePermission("header_advertisement.edit");
  const canUpload = requirePermission("header_advertisement.upload");
  const canPublish = requirePermission("header_advertisement.publish");

  app.get("/", { preHandler: canRead }, async () => service.listDrafts());

  app.put("/reorder", { preHandler: canEdit }, async (request) => {
    const input = reorderSchema.parse(request.body);
    return service.reorderDrafts(input.orderedIds, request.user.sub);
  });

  app.post("/", { bodyLimit: 128 * 1024, preHandler: canEdit }, async (request, reply) => {
    const result = await service.createDraft(request.body, request.user.sub);
    return reply.code(201).send(result);
  });

  app.put("/:id", { bodyLimit: 128 * 1024, preHandler: canEdit }, async (request) => {
    const { id } = idSchema.parse(request.params);
    return service.updateDraft(id, request.body, request.user.sub);
  });

  app.delete("/:id", { preHandler: canEdit }, async (request) => {
    const { id } = idSchema.parse(request.params);
    return service.deleteDraft(id, request.user.sub);
  });

  app.post("/assets", { bodyLimit: env.INSTITUTIONAL_BANNER_MAX_BYTES + 64 * 1024, preHandler: canUpload }, async (request, reply) => {
    const { variant } = variantQuerySchema.parse(request.query);
    const file = await request.file({ limits: { files: 1, fileSize: env.INSTITUTIONAL_BANNER_MAX_BYTES } });
    if (!file) throw new AppError(400, "FILE_REQUIRED", "Selecione uma imagem.");
    const result = await service.uploadAsset({ buffer: await file.toBuffer(), filename: file.filename, variant, adminUserId: request.user.sub });
    return reply.code(201).send(result);
  });

  app.post("/publish", { bodyLimit: 16 * 1024, preHandler: canPublish }, async (request, reply) => {
    const input = publishSchema.parse(request.body);
    const outcome = await service.publishDraft(
      input.expectedDraftRevision,
      request.user.sub,
      (revision) => syncPublicConfigAfterMutation(request, reply, { headerAdvertisementRevision: revision }),
    );
    const statusCode = outcome.syncStatus === "published" ? 200 : 202;
    if (outcome.syncStatus !== "published") reply.code(statusCode);
    return reply.send({
      revision: outcome.release.revision,
      draftRevision: outcome.release.draftRevision,
      syncStatus: outcome.syncStatus,
      itemCount: outcome.release.items.length,
      alreadyPublished: outcome.release.alreadyPublished,
    });
  });

  app.get("/:id/preview/:variant", { preHandler: canRead }, async (request, reply) => {
    const { id, variant } = previewParamsSchema.parse(request.params);
    const image = await service.getPreview(id, variant as HeaderAdvertisementVariant);
    return reply.header("X-Content-Type-Options", "nosniff").type(image.contentType).send(image.body);
  });
}

export const adminHeaderAdvertisementRoutes: FastifyPluginAsync = async (app) => {
  await registerAdminHeaderAdvertisementRoutes(app);
};
