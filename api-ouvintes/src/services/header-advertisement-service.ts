import { randomUUID } from "node:crypto";
import type { PoolClient } from "pg";
import { env } from "../config/env.js";
import { pool } from "../database/client.js";
import { adminAuditLogs, mediaAssets } from "../database/banner-schema.js";
import { headerAdvertisementDrafts, headerAdvertisementState } from "../database/header-advertisement-schema.js";
import { AppError } from "../lib/errors.js";
import { z } from "zod";
import { headerAdvertisementDraftSchema, headerAdvertisementPublicSchema, type HeaderAdvertisementDraft, type HeaderAdvertisementPublic } from "../schemas/header-advertisement.js";
import { processBannerImage, type ProcessedBannerImage } from "./media-storage/media-image-processor.js";
import type { MediaStorage } from "./media-storage/media-storage.js";
import { createMediaStorage } from "./media-storage/r2-media-storage.js";
import { LocalHeaderAdvertisementStorage } from "./media-storage/local-header-advertisement-storage.js";
import { selectPublishableHeaderAdvertisementDrafts } from "./header-advertisement-publication.js";

export type HeaderAdvertisementVariant = "desktop" | "mobile";
export type HeaderAdvertisementPreview = { body: Buffer; contentType: "image/webp" };
export type HeaderAdvertisementSyncResult = { syncStatus: "published" | "pending" | "disabled"; revision: string | null };
export type HeaderAdvertisementRelease = {
  revision: number;
  draftRevision: number;
  items: HeaderAdvertisementPublic[];
  alreadyPublished: boolean;
};
export type HeaderAdvertisementPublicationResult = {
  release: HeaderAdvertisementRelease;
  syncStatus: HeaderAdvertisementSyncResult["syncStatus"];
};
export type UploadedHeaderAdvertisementAsset = {
  assetId: string;
  key: string;
  originalName: string;
  mimeType: "image/webp";
  byteSize: number;
  width: number;
  height: number;
  etag: string | null;
  adminUserId: string;
};

export interface HeaderAdvertisementRepository {
  listDrafts(): Promise<{ items: HeaderAdvertisementDraft[]; draftRevision: number; publishedRevision: number | null; publishedDraftRevision: number | null; publishedItemIds: string[] }>;
  saveDraft(input: HeaderAdvertisementDraft, adminUserId: string, create: boolean): Promise<{ draft: HeaderAdvertisementDraft; draftRevision: number }>;
  reorderDrafts(ids: string[], adminUserId: string): Promise<{ draftRevision: number }>;
  deleteDraft(id: string, adminUserId: string): Promise<{ draftRevision: number }>;
  saveUploadedAsset(asset: UploadedHeaderAdvertisementAsset): Promise<void>;
  getPreviewKey(draftId: string, variant: HeaderAdvertisementVariant): Promise<string | null>;
  publishDraft(
    expectedDraftRevision: number,
    adminUserId: string,
    synchronize: (revision: number) => Promise<HeaderAdvertisementSyncResult>,
  ): Promise<HeaderAdvertisementPublicationResult>;
}

export type HeaderAdvertisementScheduleQuery = (
  statement: string,
  values: readonly unknown[],
) => Promise<{ rows: Array<{ startsAt: Date | string; endsAt: Date | string | null }> }>;

export async function resolveLocalSchedule(
  query: HeaderAdvertisementScheduleQuery,
  startsAtLocal: string,
  endsAtLocal: string | null,
) {
  const result = await query(
    `SELECT
       ($1::timestamp without time zone) AT TIME ZONE 'America/Sao_Paulo' AS "startsAt",
       CASE WHEN $2::timestamp without time zone IS NULL THEN NULL
         ELSE ($2::timestamp without time zone) AT TIME ZONE 'America/Sao_Paulo'
       END AS "endsAt"`,
    [startsAtLocal, endsAtLocal],
  );
  const row = result.rows[0];
  if (!row) throw new AppError(500, "HEADER_ADVERTISEMENT_SCHEDULE_FAILED", "Nao foi possivel converter a vigencia do anuncio.");
  const startsAt = row.startsAt instanceof Date ? row.startsAt : new Date(row.startsAt);
  const endsAt = row.endsAt === null ? null : row.endsAt instanceof Date ? row.endsAt : new Date(row.endsAt);
  if (Number.isNaN(startsAt.getTime()) || (endsAt && Number.isNaN(endsAt.getTime()))) {
    throw new AppError(422, "INVALID_HEADER_ADVERTISEMENT_SCHEDULE", "Informe uma vigencia valida.");
  }
  if (endsAt && endsAt.getTime() <= startsAt.getTime()) {
    throw new AppError(422, "INVALID_HEADER_ADVERTISEMENT_SCHEDULE", "O fim da vigencia deve ser posterior ao inicio.");
  }
  return { startsAt, endsAt };
}

type SqlRow = Record<string, unknown>;
const imageDimensions: Record<HeaderAdvertisementVariant, { width: number; height: 96 }> = {
  desktop: { width: 2400, height: 96 },
  mobile: { width: 780, height: 96 },
};

function safeBody(input: unknown): Record<string, unknown> {
  return typeof input === "object" && input !== null && !Array.isArray(input)
    ? input as Record<string, unknown>
    : {};
}

function parseDraftRow(row: SqlRow): HeaderAdvertisementDraft {
  const content = typeof row.content === "string" ? JSON.parse(row.content) : row.content;
  return headerAdvertisementDraftSchema.parse({
    ...safeBody(content),
    id: row.id,
    title: row.title,
    publicationState: row.publication_state,
    displayOrder: row.display_order,
    startsAtLocal: row.starts_at_local,
    endsAtLocal: row.ends_at_local,
  });
}

async function withClientTransaction<T>(client: PoolClient, work: () => Promise<T>): Promise<T> {
  await client.query("BEGIN");
  try {
    const result = await work();
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  }
}

async function withTransaction<T>(work: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    return await withClientTransaction(client, () => work(client));
  } finally {
    client.release();
  }
}

async function lockConfiguration(client: PoolClient) {
  await client.query("SELECT pg_advisory_xact_lock(hashtext('institutional_header_advertisement:publication'))");
  await client.query("SELECT pg_advisory_xact_lock(hashtext('institutional_header_advertisement:configuration'))");
  const state = await client.query("SELECT draft_revision FROM institutional_header_advertisement_state WHERE id = 1 FOR UPDATE");
  if (!state.rows[0]) throw new AppError(503, "HEADER_ADVERTISEMENT_NOT_INITIALIZED", "A configuracao de anuncios ainda nao foi inicializada.");
}

async function validateDraftAssets(client: PoolClient, draft: HeaderAdvertisementDraft) {
  if (draft.contentType !== "image") return;
  const expected = [
    { id: draft.desktop.assetId, ...imageDimensions.desktop },
    { id: draft.mobile.assetId, ...imageDimensions.mobile },
  ];
  const ids = expected.map((item) => item.id);
  const result = await client.query(
    "SELECT id, width, height, mime_type, status FROM media_asset WHERE id = ANY($1::uuid[])",
    [ids],
  );
  if (result.rows.length !== 2 || expected.some((variant) => {
    const asset = result.rows.find((row) => row.id === variant.id);
    return !asset || asset.status !== "ready" || asset.mime_type !== "image/webp" || asset.width !== variant.width || asset.height !== variant.height;
  })) {
    throw new AppError(422, "INVALID_HEADER_ADVERTISEMENT_ASSETS", "Envie as artes desktop e mobile nas dimensoes aprovadas.");
  }
}

export function localHeaderAdvertisementStorage() {
  return new LocalHeaderAdvertisementStorage("/var/lib/radio88/plan027/media", env.R2_OBJECT_PREFIX.replace(/^\/+|\/+$/g, ""));
}

function headerAdvertisementPublicUrl(key: string) {
  if (env.PUBLIC_CONFIG_LOCAL_DEMO_ENABLED) return localHeaderAdvertisementStorage().publicUrl(key);
  if (!env.R2_PUBLIC_BASE_URL) throw new AppError(503, "MEDIA_PUBLIC_URL_NOT_CONFIGURED", "A URL publica do armazenamento nao foi configurada.");
  return `${env.R2_PUBLIC_BASE_URL.replace(/\/+$/, "")}/${key.split("/").map(encodeURIComponent).join("/")}`;
}

async function buildReleaseItems(client: PoolClient): Promise<HeaderAdvertisementPublic[]> {
  const drafts = await client.query(`SELECT id, title, publication_state, display_order,
    starts_at, ends_at,
    to_char(starts_at AT TIME ZONE 'America/Sao_Paulo', 'YYYY-MM-DD"T"HH24:MI') AS starts_at_local,
    CASE WHEN ends_at IS NULL THEN NULL ELSE to_char(ends_at AT TIME ZONE 'America/Sao_Paulo', 'YYYY-MM-DD"T"HH24:MI') END AS ends_at_local,
    content
    FROM institutional_header_advertisement_draft
    ORDER BY display_order, created_at, id`);
  const output: HeaderAdvertisementPublic[] = [];
  const publishableDrafts = selectPublishableHeaderAdvertisementDrafts(drafts.rows.map((row) => ({
    ...row,
    publicationState: String(row.publication_state),
    displayOrder: Number(row.display_order),
  })));
  for (const row of publishableDrafts) {
    const content = typeof row.content === "string" ? JSON.parse(row.content) : row.content;
    const draft = headerAdvertisementDraftSchema.parse({
      ...safeBody(content),
      id: row.id,
      title: row.title,
      publicationState: row.publication_state,
      displayOrder: row.display_order,
      startsAtLocal: row.starts_at_local,
      endsAtLocal: row.ends_at_local,
    });
    const publicItem: Record<string, unknown> = {
      id: draft.id,
      contentType: draft.contentType,
      order: row.display_order,
      displayDurationMs: draft.displayDurationMs,
      transitionDurationMs: draft.transitionDurationMs,
      startsAt: new Date(row.starts_at).toISOString(),
      endsAt: row.ends_at ? new Date(row.ends_at).toISOString() : null,
    };
    if (draft.contentType === "image") {
      const expected = [
        { id: draft.desktop.assetId, ...imageDimensions.desktop },
        { id: draft.mobile.assetId, ...imageDimensions.mobile },
      ];
      const media = await client.query("SELECT id, object_key, width, height, mime_type, status FROM media_asset WHERE id = ANY($1::uuid[])", [expected.map((item) => item.id)]);
      if (media.rows.length !== 2 || expected.some((variant) => {
        const asset = media.rows.find((candidate) => candidate.id === variant.id);
        const prefix = `${env.R2_OBJECT_PREFIX.replace(/^\/+|\/+$/g, "")}/header-advertisements/`;
        return !asset || asset.status !== "ready" || asset.mime_type !== "image/webp" || asset.width !== variant.width || asset.height !== variant.height || !String(asset.object_key).startsWith(prefix);
      })) {
        throw new AppError(422, "HEADER_ADVERTISEMENT_ASSET_NOT_READY", "Uma das artes do anuncio nao esta pronta ou fora do namespace permitido.");
      }
      const desktop = media.rows.find((asset) => asset.id === draft.desktop.assetId)!;
      const mobile = media.rows.find((asset) => asset.id === draft.mobile.assetId)!;
      Object.assign(publicItem, {
        desktop: { imageUrl: headerAdvertisementPublicUrl(String(desktop.object_key)), altText: draft.desktop.altText, backgroundColor: draft.desktop.backgroundColor },
        mobile: { imageUrl: headerAdvertisementPublicUrl(String(mobile.object_key)), altText: draft.mobile.altText, backgroundColor: draft.mobile.backgroundColor },
      });
    } else {
      Object.assign(publicItem, {
        desktopText: draft.desktopText,
        mobileText: draft.mobileText,
        backgroundToken: draft.backgroundToken,
        foregroundToken: draft.foregroundToken,
        fontToken: draft.fontToken,
      });
    }
    output.push(headerAdvertisementPublicSchema.parse(publicItem));
  }
  return output;
}

async function readRelease(client: PoolClient, revision: number): Promise<HeaderAdvertisementRelease | null> {
  const result = await client.query("SELECT revision, draft_revision, items FROM institutional_header_advertisement_release WHERE revision = $1", [revision]);
  const row = result.rows[0];
  if (!row) return null;
  return {
    revision: Number(row.revision),
    draftRevision: Number(row.draft_revision),
    items: z.array(headerAdvertisementPublicSchema).parse(typeof row.items === "string" ? JSON.parse(row.items) : row.items),
    alreadyPublished: false,
  };
}

const postgresRepository: HeaderAdvertisementRepository = {
  async listDrafts() {
    const [rows, state, published] = await Promise.all([
      pool.query<SqlRow>(`SELECT id, title, publication_state, display_order,
        to_char(starts_at AT TIME ZONE 'America/Sao_Paulo', 'YYYY-MM-DD"T"HH24:MI') AS starts_at_local,
        CASE WHEN ends_at IS NULL THEN NULL ELSE to_char(ends_at AT TIME ZONE 'America/Sao_Paulo', 'YYYY-MM-DD"T"HH24:MI') END AS ends_at_local,
        content
        FROM institutional_header_advertisement_draft
        ORDER BY display_order, created_at, id LIMIT 200`),
      pool.query<{ draft_revision: number; published_revision: number | null }>("SELECT draft_revision, published_revision FROM institutional_header_advertisement_state WHERE id = 1"),
      pool.query<{ items: unknown; draft_revision: number }>(`SELECT r.items, r.draft_revision FROM institutional_header_advertisement_state s
        JOIN institutional_header_advertisement_release r ON r.revision = s.published_revision WHERE s.id = 1`),
    ]);
    if (!state.rows[0]) throw new AppError(503, "HEADER_ADVERTISEMENT_NOT_INITIALIZED", "A configuracao de anuncios ainda nao foi inicializada.");
    const publishedItems = published.rows[0]?.items;
    const parsedPublishedItems = typeof publishedItems === "string" ? JSON.parse(publishedItems) : publishedItems;
    const publishedItemIds = Array.isArray(parsedPublishedItems)
      ? parsedPublishedItems.flatMap((item) => typeof item === "object" && item !== null && "id" in item && typeof item.id === "string" ? [item.id] : [])
      : [];
    return {
      items: rows.rows.map(parseDraftRow),
      draftRevision: Number(state.rows[0].draft_revision),
      publishedRevision: state.rows[0].published_revision === null ? null : Number(state.rows[0].published_revision),
      publishedDraftRevision: published.rows[0] ? Number(published.rows[0].draft_revision) : null,
      publishedItemIds,
    };
  },

  async saveDraft(draft, adminUserId, create) {
    return withTransaction(async (client) => {
      await lockConfiguration(client);
      const existing = await client.query("SELECT id FROM institutional_header_advertisement_draft WHERE id = $1 FOR UPDATE", [draft.id]);
      if (create && existing.rows.length) throw new AppError(409, "HEADER_ADVERTISEMENT_ALREADY_EXISTS", "Este rascunho ja existe.");
      if (!create && !existing.rows.length) throw new AppError(404, "HEADER_ADVERTISEMENT_NOT_FOUND", "Anuncio nao encontrado.");
      await validateDraftAssets(client, draft);
      const schedule = await resolveLocalSchedule(
        (statement, values) => client.query(statement, [...values]),
        draft.startsAtLocal,
        draft.endsAtLocal,
      );
      let displayOrder = draft.displayOrder;
      if (create) {
        const next = await client.query("SELECT COALESCE(MAX(display_order), 0) + 1 AS next_order FROM institutional_header_advertisement_draft");
        displayOrder = Number(next.rows[0].next_order);
      }
      const { id, title, publicationState, contentType, startsAtLocal, endsAtLocal, ...content } = draft;
      if (create) {
        await client.query(`INSERT INTO institutional_header_advertisement_draft
          (id, title, content_type, publication_state, display_order, starts_at, ends_at, content, created_by_admin_user_id, updated_by_admin_user_id)
          VALUES ($1, $2, $3, 'draft', $4, $5, $6, $7::jsonb, $8, $8)`,
        [id, title, contentType, displayOrder, schedule.startsAt, schedule.endsAt, JSON.stringify({ contentType, ...content }), adminUserId]);
      } else {
        await client.query(`UPDATE institutional_header_advertisement_draft SET
          title = $2, content_type = $3, publication_state = $4, display_order = $5,
          starts_at = $6, ends_at = $7, content = $8::jsonb,
          updated_by_admin_user_id = $9, updated_at = now()
          WHERE id = $1`,
        [id, title, contentType, publicationState, displayOrder, schedule.startsAt, schedule.endsAt, JSON.stringify({ contentType, ...content }), adminUserId]);
      }
      const revision = await client.query(`UPDATE institutional_header_advertisement_state
        SET draft_revision = draft_revision + 1, updated_at = now() WHERE id = 1 RETURNING draft_revision`);
      await client.query(`INSERT INTO admin_audit_log(admin_user_id, action, resource_type, resource_id, metadata)
        VALUES ($1, $2, 'header_advertisement', $3, $4::jsonb)`,
      [adminUserId, create ? "header_advertisement.draft.created" : "header_advertisement.draft.updated", id, JSON.stringify({ contentType, publicationState: create ? "draft" : publicationState, draftRevision: revision.rows[0].draft_revision })]);
      const savedDraft = { ...draft, publicationState: create ? "draft" as const : publicationState, displayOrder };
      return { draft: savedDraft, draftRevision: Number(revision.rows[0].draft_revision) };
    });
  },

  async deleteDraft(id, adminUserId) {
    return withTransaction(async (client) => {
      await lockConfiguration(client);
      const removed = await client.query(
        "DELETE FROM institutional_header_advertisement_draft WHERE id = $1 RETURNING publication_state",
        [id],
      );
      if (!removed.rows[0]) throw new AppError(404, "HEADER_ADVERTISEMENT_NOT_FOUND", "Anuncio nao encontrado.");
      // Keep order values within the supported range after removing a piece.
      await client.query(`WITH ordered AS (
        SELECT id, row_number() OVER (ORDER BY display_order, created_at, id)::integer AS position
        FROM institutional_header_advertisement_draft
      )
      UPDATE institutional_header_advertisement_draft AS draft
      SET display_order = ordered.position, updated_by_admin_user_id = $1, updated_at = now()
      FROM ordered WHERE draft.id = ordered.id AND draft.display_order <> ordered.position`, [adminUserId]);
      const revision = await client.query(`UPDATE institutional_header_advertisement_state
        SET draft_revision = draft_revision + 1, updated_at = now() WHERE id = 1 RETURNING draft_revision`);
      const draftRevision = Number(revision.rows[0].draft_revision);
      await client.query(`INSERT INTO admin_audit_log(admin_user_id, action, resource_type, resource_id, metadata)
        VALUES ($1, 'header_advertisement.draft.deleted', 'header_advertisement', $2, $3::jsonb)`,
      [adminUserId, id, JSON.stringify({ publicationState: removed.rows[0].publication_state, draftRevision })]);
      return { draftRevision };
    });
  },

  async reorderDrafts(ids, adminUserId) {
    return withTransaction(async (client) => {
      await lockConfiguration(client);
      const current = await client.query("SELECT id FROM institutional_header_advertisement_draft WHERE publication_state <> 'archived' ORDER BY display_order, id FOR UPDATE");
      const currentIds = current.rows.map((row) => row.id as string);
      if (ids.length !== currentIds.length || new Set(ids).size !== ids.length || ids.some((id) => !currentIds.includes(id))) {
        throw new AppError(409, "HEADER_ADVERTISEMENT_ORDER_CHANGED", "A lista de anuncios mudou. Atualize antes de ordenar.");
      }
      for (const [index, id] of ids.entries()) {
        await client.query("UPDATE institutional_header_advertisement_draft SET display_order = $2, updated_by_admin_user_id = $3, updated_at = now() WHERE id = $1", [id, index + 1, adminUserId]);
      }
      const revision = await client.query("UPDATE institutional_header_advertisement_state SET draft_revision = draft_revision + 1, updated_at = now() WHERE id = 1 RETURNING draft_revision");
      await client.query("INSERT INTO admin_audit_log(admin_user_id, action, resource_type, metadata) VALUES ($1, 'header_advertisement.draft.reordered', 'header_advertisement', $2::jsonb)", [adminUserId, JSON.stringify({ ids, draftRevision: revision.rows[0].draft_revision })]);
      return { draftRevision: Number(revision.rows[0].draft_revision) };
    });
  },

  async publishDraft(expectedDraftRevision, adminUserId, synchronize) {
    const client = await pool.connect();
    let sessionLockAcquired = false;
    try {
      await client.query("SELECT pg_advisory_lock(hashtext('institutional_header_advertisement:publication'))");
      sessionLockAcquired = true;
      const release = await withClientTransaction(client, async () => {
        const stateResult = await client.query(`SELECT draft_revision, published_revision, pending_revision
          FROM institutional_header_advertisement_state WHERE id = 1 FOR UPDATE`);
        const state = stateResult.rows[0];
        if (!state) throw new AppError(503, "HEADER_ADVERTISEMENT_NOT_INITIALIZED", "A configuracao de anuncios ainda nao foi inicializada.");
        const currentDraftRevision = Number(state.draft_revision);
        if (currentDraftRevision !== expectedDraftRevision) {
          throw new AppError(409, "HEADER_ADVERTISEMENT_REVISION_CONFLICT", "O rascunho mudou. Atualize a lista antes de publicar.", { expectedDraftRevision, currentDraftRevision });
        }
        if (state.published_revision !== null) {
          const published = await readRelease(client, Number(state.published_revision));
          if (published?.draftRevision === expectedDraftRevision) return { ...published, alreadyPublished: true };
        }
        if (state.pending_revision !== null) {
          const pending = await readRelease(client, Number(state.pending_revision));
          if (pending?.draftRevision === expectedDraftRevision) return pending;
        }

        const items = await buildReleaseItems(client);
        const inserted = await client.query(`INSERT INTO institutional_header_advertisement_release
          (draft_revision, items, created_by_admin_user_id)
          VALUES ($1, $2::jsonb, $3) RETURNING revision`, [expectedDraftRevision, JSON.stringify(items), adminUserId]);
        const revision = Number(inserted.rows[0].revision);
        await client.query(`UPDATE institutional_header_advertisement_state
          SET pending_revision = $1, updated_at = now() WHERE id = 1`, [revision]);
        await client.query(`INSERT INTO admin_audit_log(admin_user_id, action, resource_type, metadata)
          VALUES ($1, 'header_advertisement.release.prepared', 'header_advertisement', $2::jsonb)`, [adminUserId, JSON.stringify({ revision, draftRevision: expectedDraftRevision, itemCount: items.length })]);
        return { revision, draftRevision: expectedDraftRevision, items, alreadyPublished: false };
      });

      if (release.alreadyPublished) return { release, syncStatus: "published" as const };
      const syncResult = await synchronize(release.revision);
      if (syncResult.syncStatus === "published") {
        await withClientTransaction(client, async () => {
          const finalized = await client.query(`UPDATE institutional_header_advertisement_state
            SET published_revision = $1, pending_revision = NULL, updated_at = now()
            WHERE id = 1 AND pending_revision = $1 RETURNING id`, [release.revision]);
          if (!finalized.rows[0]) {
            const state = await client.query("SELECT published_revision FROM institutional_header_advertisement_state WHERE id = 1");
            if (Number(state.rows[0]?.published_revision) !== release.revision) {
              throw new AppError(409, "HEADER_ADVERTISEMENT_PUBLICATION_CHANGED", "O release mudou durante a publicacao.");
            }
          }
          await client.query(`INSERT INTO admin_audit_log(admin_user_id, action, resource_type, metadata)
            VALUES ($1, 'header_advertisement.release.published', 'header_advertisement', $2::jsonb)`, [adminUserId, JSON.stringify({ revision: release.revision, draftRevision: release.draftRevision })]);
        });
      }
      return { release, syncStatus: syncResult.syncStatus };
    } finally {
      if (sessionLockAcquired) {
        await client.query("SELECT pg_advisory_unlock(hashtext('institutional_header_advertisement:publication'))").catch(() => undefined);
      }
      client.release();
    }
  },

  async saveUploadedAsset(asset) {
    await withTransaction(async (client) => {
      await client.query(`INSERT INTO media_asset
        (id, object_key, original_name, mime_type, byte_size, width, height, etag, status, created_by_admin_user_id)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'ready', $9)`,
      [asset.assetId, asset.key, asset.originalName, asset.mimeType, asset.byteSize, asset.width, asset.height, asset.etag, asset.adminUserId]);
      await client.query("INSERT INTO admin_audit_log(admin_user_id, action, resource_type, resource_id, metadata) VALUES ($1, 'header_advertisement.asset.uploaded', 'media_asset', $2, $3::jsonb)", [asset.adminUserId, asset.assetId, JSON.stringify({ width: asset.width, height: asset.height })]);
    });
  },

  async getPreviewKey(draftId, variant) {
    const width = imageDimensions[variant].width;
    const result = await pool.query<{ object_key: string }>(`SELECT m.object_key FROM institutional_header_advertisement_draft d
      JOIN media_asset m ON m.id = (d.content -> $2 ->> 'assetId')::uuid
      WHERE d.id = $1 AND d.content_type = 'image' AND m.status = 'ready'
        AND m.mime_type = 'image/webp' AND m.width = $3 AND m.height = 96`, [draftId, variant, width]);
    return result.rows[0]?.object_key ?? null;
  },
};

export function createHeaderAdvertisementService(dependencies: {
  repository?: HeaderAdvertisementRepository;
  storage?: MediaStorage;
  getStorage?: () => MediaStorage;
  processImage?: typeof processBannerImage;
  objectPrefix?: string;
} = {}) {
  const repository = dependencies.repository ?? postgresRepository;
  const processImage = dependencies.processImage ?? processBannerImage;
  const getStorage = () => dependencies.storage ?? dependencies.getStorage?.() ?? (env.PUBLIC_CONFIG_LOCAL_DEMO_ENABLED ? localHeaderAdvertisementStorage() : createMediaStorage());
  const objectPrefix = (dependencies.objectPrefix ?? env.R2_OBJECT_PREFIX).replace(/^\/+|\/+$/g, "");

  return {
    listDrafts: () => repository.listDrafts(),

    async createDraft(input: unknown, adminUserId: string) {
      const body = safeBody(input);
      const draft = headerAdvertisementDraftSchema.parse({ ...body, id: randomUUID(), publicationState: "draft", displayOrder: 1 });
      return repository.saveDraft(draft, adminUserId, true);
    },

    async updateDraft(id: string, input: unknown, adminUserId: string) {
      const body = safeBody(input);
      const draft = headerAdvertisementDraftSchema.parse({ ...body, id, displayOrder: body.displayOrder ?? 1 });
      return repository.saveDraft(draft, adminUserId, false);
    },

    reorderDrafts: (ids: string[], adminUserId: string) => repository.reorderDrafts(ids, adminUserId),

    deleteDraft: (id: string, adminUserId: string) => repository.deleteDraft(id, adminUserId),

    publishDraft: (expectedDraftRevision: number, adminUserId: string, synchronize: (revision: number) => Promise<HeaderAdvertisementSyncResult>) => repository.publishDraft(expectedDraftRevision, adminUserId, synchronize),

    async uploadAsset(input: { buffer: Buffer; filename: string; variant: HeaderAdvertisementVariant; adminUserId: string }) {
      if (!objectPrefix) throw new AppError(503, "MEDIA_STORAGE_NAMESPACE_NOT_CONFIGURED", "O namespace de midia ainda nao foi configurado.");
      if (input.buffer.length > env.INSTITUTIONAL_BANNER_MAX_BYTES) throw new AppError(413, "IMAGE_TOO_LARGE", "A imagem excede o limite permitido.");
      const processed: ProcessedBannerImage = await processImage(input.buffer, input.filename);
      const expected = imageDimensions[input.variant];
      if (processed.width !== expected.width || processed.height !== expected.height) {
        throw new AppError(422, "INVALID_HEADER_ADVERTISEMENT_DIMENSIONS", `A arte ${input.variant} deve medir ${expected.width}x${expected.height}px.`);
      }
      const assetId = randomUUID();
      const key = `${objectPrefix}/header-advertisements/${assetId}-${input.variant}.webp`;
      const storage = getStorage();
      let stored = false;
      try {
        const result = await storage.put({ key, body: processed.buffer, contentType: "image/webp", cacheControl: "public, max-age=31536000, immutable" });
        stored = true;
        await repository.saveUploadedAsset({ assetId, key, originalName: processed.originalName, mimeType: "image/webp", byteSize: processed.buffer.length, width: processed.width, height: processed.height, etag: result.etag, adminUserId: input.adminUserId });
        return { assetId, width: processed.width, height: processed.height, contentType: "image/webp" as const };
      } catch (error) {
        if (stored) await storage.delete(key).catch(() => undefined);
        throw error;
      }
    },

    async getPreview(draftId: string, variant: HeaderAdvertisementVariant): Promise<HeaderAdvertisementPreview> {
      const key = await repository.getPreviewKey(draftId, variant);
      if (!key) throw new AppError(404, "HEADER_ADVERTISEMENT_PREVIEW_NOT_FOUND", "Previa nao encontrada.");
      const media = await getStorage().get(key);
      if (!media || media.contentType !== "image/webp") throw new AppError(404, "HEADER_ADVERTISEMENT_PREVIEW_NOT_FOUND", "Previa nao encontrada.");
      return { body: media.body, contentType: "image/webp" };
    },
  };
}

export const headerAdvertisementService = createHeaderAdvertisementService();
