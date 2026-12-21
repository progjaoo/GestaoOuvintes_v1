import { getPromotionRules, getPromotionRulesFreeze, setPromotionRules, promotionRuleInput } from '../services/promotion-service.js';
import { pool } from '../database/client.js';
import { registerPromotionDrawRoutes } from './admin-promotion-draws.js';
import { registerPromotionAwardRoutes } from './admin-promotion-awards.js';
import { listPromotionEntries, promotionEntriesQuerySchema } from '../services/promotion-entry-query-service.js';
import { hasGlobalPermission } from '../services/authorization-service.js';
import type { FastifyPluginAsync } from "fastify";
import { requireAuthentication, requirePermission } from "../plugins/auth.js";
import {
  campaignIdParamsSchema,
  campaignListQuerySchema,
  createCampaignSchema,
  placementParamsSchema,
  publishCampaignSchema,
  updateCampaignSchema,
} from "../schemas/campaign.js";
import {
  createCampaign,
  listPlacements,
  listCampaigns,
  publishCampaignToPlacement,
  updateCampaign,
} from "../services/campaign-service.js";
import { syncPublicConfigAfterMutation } from "../services/public-config-sync.js";

export const adminCampaignRoutes: FastifyPluginAsync = async (app) => {
  app.addHook("preHandler", requireAuthentication);
  const canRead = requirePermission("campaign.read");
  const canCreate = requirePermission("campaign.create");
  const canUpdate = requirePermission("campaign.update");
  const canPublish = requirePermission("campaign.publish");
  const canManage = requirePermission("campaign.admin.manage");
  await registerPromotionDrawRoutes(app);
  await registerPromotionAwardRoutes(app);

  app.get('/:id/promotion-entries', {
    onRequest: async (_request, reply) => { reply.header('Cache-Control', 'private, no-store'); },
    preHandler: [canRead, requirePermission('listener.read')],
  }, async request => {
    const { id } = campaignIdParamsSchema.parse(request.params);
    return listPromotionEntries(id, promotionEntriesQuerySchema.parse(request.query),
      hasGlobalPermission(request.authz, 'listener.phone.read'));
  });

  app.get('/:id/promotion-rules',{preHandler:canRead},async request=>{
    const {id}=campaignIdParamsSchema.parse(request.params);
    if((await pool.query('SELECT 1 FROM sweepstake_profile WHERE campaign_id=$1',[id])).rowCount)
      await requirePermission('sweepstake.page.read')(request);
    return {items:await getPromotionRules(id),...await getPromotionRulesFreeze(id)};
  });
  app.put('/:id/promotion-rules',{preHandler:canUpdate},async request=>{
    const {id}=campaignIdParamsSchema.parse(request.params);
    return setPromotionRules(id,promotionRuleInput.parse(request.body),request.user.sub);
  });
  app.get("/", { preHandler: canRead }, async (request) => {
    const filters = campaignListQuerySchema.parse(request.query);
    return {
      items: await listCampaigns(filters),
    };
  });

  app.get("/placements/list", { preHandler: canRead }, async () => ({
    items: await listPlacements(),
  }));

  app.post(
    "/placements/:placementKey/unpublish",
    {
      preHandler: canManage,
    },
    async (request, reply) => {
      // Endpoint reservado para a proxima etapa do painel; mantido fora para evitar comportamento parcial.
      placementParamsSchema.parse(request.params);
      return reply.code(501).send({
        code: "NOT_IMPLEMENTED",
        message: "Despublicacao sera liberada na proxima etapa.",
      });
    },
  );

  app.post(
    "/",
    {
      preHandler: canCreate,
    },
    async (request, reply) => {
      const input = createCampaignSchema.parse(request.body);
      const campaign = await createCampaign(input);
      await syncPublicConfigAfterMutation(request, reply);
      return reply.code(201).send(campaign);
    },
  );

  app.put(
    "/:id",
    {
      preHandler: canUpdate,
    },
    async (request, reply) => {
      const { id } = campaignIdParamsSchema.parse(request.params);
      const input = updateCampaignSchema.parse(request.body);
      const campaign = await updateCampaign(id, input);
      await syncPublicConfigAfterMutation(request, reply);
      return campaign;
    },
  );

  app.post(
    "/:id/publish",
    {
      preHandler: canPublish,
    },
    async (request, reply) => {
      const { id } = campaignIdParamsSchema.parse(request.params);
      const input = publishCampaignSchema.parse(request.body);
      const placement = await publishCampaignToPlacement({
        campaignId: id,
        placementKey: input.placementKey,
        adminUserId: request.user.sub,
      });
      await syncPublicConfigAfterMutation(request, reply);
      return placement;
    },
  );
};
