import { describe, expect, it, vi } from "vitest";
import {
  createHeaderAdvertisementService,
  resolveLocalSchedule,
  type HeaderAdvertisementRepository,
  type HeaderAdvertisementRelease,
  type HeaderAdvertisementSyncResult,
} from "../../src/services/header-advertisement-service.js";
import type { HeaderAdvertisementPublic } from "../../src/schemas/header-advertisement.js";
import type { MediaStorage } from "../../src/services/media-storage/media-storage.js";

const imageDraft = {
  id: "4d96ee86-09ef-46e9-8441-d97ed40eb880",
  title: "Campanha de dezembro",
  publicationState: "active" as const,
  displayOrder: 1,
  startsAtLocal: "2026-12-16T09:00",
  endsAtLocal: "2026-12-20T18:00",
  contentType: "image" as const,
  desktop: { assetId: "e3b822e3-c483-49a8-94ac-901259022928", width: 2400 as const, height: 96 as const, altText: "Oferta especial de dezembro", backgroundColor: "#123456" },
  mobile: { assetId: "0c180d9c-6fb2-45c4-9509-4931d89f25c1", width: 780 as const, height: 96 as const, altText: "Oferta especial de dezembro", backgroundColor: "#123456" },
};

function storage(): MediaStorage {
  return {
    put: vi.fn(async () => ({ etag: "etag-local" })),
    get: vi.fn(async () => null),
    delete: vi.fn(async () => undefined),
    publicUrl: vi.fn((key: string) => `https://media.example.test/${key}`),
  };
}

function repository(overrides: Partial<HeaderAdvertisementRepository> = {}): HeaderAdvertisementRepository {
  return {
    listDrafts: vi.fn(async () => ({ items: [], draftRevision: 0, publishedRevision: null, publishedDraftRevision: null, publishedItemIds: [] })),
    saveDraft: vi.fn(async (input) => ({ draft: input, draftRevision: 1 })),
    reorderDrafts: vi.fn(async () => ({ draftRevision: 1 })),
    deleteDraft: vi.fn(async () => ({ draftRevision: 1 })),
    saveUploadedAsset: vi.fn(async () => undefined),
    getPreviewKey: vi.fn(async () => null),
    publishDraft: vi.fn(async (draftRevision, _adminUserId, synchronize) => ({
      release: { revision: 1, draftRevision, items: [], alreadyPublished: false },
      syncStatus: (await synchronize(1)).syncStatus,
    })),
    ...overrides,
  };
}

describe("header advertisement service", () => {
  it("saves new content as a draft without publishing it", async () => {
    const repo = repository();
    const service = createHeaderAdvertisementService({
      repository: repo,
      storage: storage(),
      objectPrefix: "local-preview",
      processImage: vi.fn(),
    });

    const result = await service.createDraft(imageDraft, "admin-1");

    expect(result.draft.publicationState).toBe("draft");
    expect(repo.saveDraft).toHaveBeenCalledWith(expect.objectContaining({ publicationState: "draft" }), "admin-1", true);
    expect(JSON.stringify(result)).not.toMatch(/objectKey|publicUrl/);
  });

  it("rejects a processed asset with the wrong responsive dimensions before storage", async () => {
    const repo = repository();
    const media = storage();
    const service = createHeaderAdvertisementService({
      repository: repo,
      storage: media,
      objectPrefix: "local-preview",
      processImage: vi.fn(async (buffer, filename) => ({
        buffer,
        filename,
        mimeType: "image/webp" as const,
        extension: "webp" as const,
        width: 2400,
        height: 96,
        originalName: filename,
      })),
    });

    await expect(service.uploadAsset({
      buffer: Buffer.from("synthetic-image"),
      filename: "mobile.webp",
      variant: "mobile",
      adminUserId: "admin-1",
    })).rejects.toMatchObject({ code: "INVALID_HEADER_ADVERTISEMENT_DIMENSIONS", statusCode: 422 });

    expect(media.put).not.toHaveBeenCalled();
    expect(repo.saveUploadedAsset).not.toHaveBeenCalled();
  });

  it("stores a correctly sized image but returns only the opaque asset identifier", async () => {
    const repo = repository();
    const media = storage();
    const service = createHeaderAdvertisementService({
      repository: repo,
      storage: media,
      objectPrefix: "local-preview",
      processImage: vi.fn(async (buffer, filename) => ({
        buffer,
        mimeType: "image/webp" as const,
        extension: "webp" as const,
        width: 780,
        height: 96,
        originalName: filename,
      })),
    });

    const result = await service.uploadAsset({
      buffer: Buffer.from("synthetic-image"),
      filename: "mobile.png",
      variant: "mobile",
      adminUserId: "admin-1",
    });

    expect(media.put).toHaveBeenCalledWith(expect.objectContaining({
      key: expect.stringMatching(/^local-preview\/header-advertisements\/[0-9a-f-]+-mobile\.webp$/),
      contentType: "image/webp",
    }));
    expect(repo.saveUploadedAsset).toHaveBeenCalledWith(expect.objectContaining({ width: 780, height: 96 }));
    expect(media.publicUrl).not.toHaveBeenCalled();
    expect(result).toMatchObject({ width: 780, height: 96, contentType: "image/webp" });
    expect(JSON.stringify(result)).not.toMatch(/objectKey|publicUrl|local-preview/);
  });

  it("fails closed when the existing object namespace is empty", async () => {
    const repo = repository();
    const media = storage();
    const service = createHeaderAdvertisementService({
      repository: repo,
      storage: media,
      objectPrefix: "",
      processImage: vi.fn(async (buffer, filename) => ({
        buffer,
        mimeType: "image/webp" as const,
        extension: "webp" as const,
        width: 780,
        height: 96,
        originalName: filename,
      })),
    });

    await expect(service.uploadAsset({
      buffer: Buffer.from("synthetic-image"),
      filename: "mobile.webp",
      variant: "mobile",
      adminUserId: "admin-1",
    })).rejects.toMatchObject({ code: "MEDIA_STORAGE_NAMESPACE_NOT_CONFIGURED", statusCode: 503 });
    expect(media.put).not.toHaveBeenCalled();
  });

  it("keeps a pending immutable release unpublished when snapshot sync fails and rejects stale revisions", async () => {
    const originalItem: HeaderAdvertisementPublic = {
      id: "4d96ee86-09ef-46e9-8441-d97ed40eb880",
      contentType: "text",
      order: 1,
      startsAt: "2026-12-16T11:00:00.000Z",
      endsAt: "2026-12-16T13:00:00.000Z",
      desktopText: "Aviso original",
      mobileText: null,
      backgroundToken: "radio-yellow",
      foregroundToken: "neutral-dark",
      fontToken: "body",
    };
    let draftRevision = 4;
    let publishedRevision = 3;
    const pendingState: { value: HeaderAdvertisementRelease | null } = { value: null };
    const repo = repository({
      publishDraft: vi.fn(async (expected: number, _admin: string, synchronize: (revision: number) => Promise<HeaderAdvertisementSyncResult>) => {
        if (expected !== draftRevision) throw Object.assign(new Error("stale"), { statusCode: 409, code: "HEADER_ADVERTISEMENT_REVISION_CONFLICT" });
        pendingState.value ??= { revision: 12, draftRevision, items: [originalItem], alreadyPublished: false };
        const prepared = pendingState.value;
        const syncResult = await synchronize(prepared.revision);
        if (syncResult.syncStatus === "published") {
          publishedRevision = prepared.revision;
          pendingState.value = null;
        }
        return { release: pendingState.value ?? { ...prepared, alreadyPublished: true }, syncStatus: syncResult.syncStatus };
      }),
    });
    const service = createHeaderAdvertisementService({ repository: repo, storage: storage(), processImage: vi.fn() });
    const syncFailed = vi.fn(async () => ({ syncStatus: "pending" as const, revision: null }));

    await expect(service.publishDraft(3, "admin-1", syncFailed)).rejects.toMatchObject({ code: "HEADER_ADVERTISEMENT_REVISION_CONFLICT", statusCode: 409 });
    const outcome = await service.publishDraft(4, "admin-1", syncFailed);
    draftRevision += 1;

    expect(outcome.syncStatus).toBe("pending");
    expect(publishedRevision).toBe(3);
    expect(pendingState.value?.items).toEqual([originalItem]);
    expect(syncFailed).toHaveBeenCalledOnce();
  });

  it("converts form-local schedule values with the approved PostgreSQL timezone", async () => {
    const query = vi.fn(async () => ({
      rows: [{
        startsAt: new Date("2026-12-16T12:00:00.000Z"),
        endsAt: new Date("2026-12-20T21:00:00.000Z"),
      }],
    }));

    const result = await resolveLocalSchedule(query, "2026-12-16T09:00", "2026-12-20T18:00");

    expect(query).toHaveBeenCalledWith(
      expect.stringContaining("AT TIME ZONE 'America/Sao_Paulo'"),
      ["2026-12-16T09:00", "2026-12-20T18:00"],
    );
    expect(result.startsAt.toISOString()).toBe("2026-12-16T12:00:00.000Z");
    expect(result.endsAt?.toISOString()).toBe("2026-12-20T21:00:00.000Z");
  });
});
