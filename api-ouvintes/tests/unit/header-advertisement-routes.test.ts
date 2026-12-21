import Fastify from "fastify";
import { afterEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  authenticated: true,
  permissions: new Set<string>(),
  requestedPermissions: [] as string[],
  service: {
    listDrafts: vi.fn(async () => ({ items: [], draftRevision: 4, publishedRevision: null })),
    createDraft: vi.fn(async (input) => ({ draft: { ...input, publicationState: "draft" }, draftRevision: 5 })),
    updateDraft: vi.fn(async (id, input) => ({ draft: { ...input, id }, draftRevision: 6 })),
    reorderDrafts: vi.fn(async () => ({ draftRevision: 7 })),
    deleteDraft: vi.fn(async () => ({ draftRevision: 8 })),
    uploadAsset: vi.fn(async () => ({ assetId: "e3b822e3-c483-49a8-94ac-901259022928", width: 780, height: 96, contentType: "image/webp" })),
    getPreview: vi.fn(async () => ({ body: Buffer.from("webp-preview"), contentType: "image/webp" })),
    publishDraft: vi.fn(async (_expectedDraftRevision: number, _adminUserId: string, synchronize: (revision: number) => Promise<{ syncStatus: "published" | "pending" | "disabled"; revision: string | null }>) => {
      const synced = await synchronize(9);
      return { release: { revision: 9, draftRevision: _expectedDraftRevision, items: [], alreadyPublished: false }, syncStatus: synced.syncStatus };
    }),
  },
}));

vi.mock("../../src/plugins/auth.js", () => ({
  requireAuthentication: async (request: { user?: unknown }, reply: { code: (status: number) => { send: (body: unknown) => unknown } }) => {
    if (!mocks.authenticated) return reply.code(401).send({ code: "UNAUTHENTICATED" });
    request.user = { sub: "admin-1", sid: "session-1", authzVersion: 1 };
  },
  requirePermission: (permission: string) => {
    mocks.requestedPermissions.push(permission);
    return async (_request: unknown, reply: { code: (status: number) => { send: (body: unknown) => unknown } }) => {
      if (!mocks.permissions.has(permission)) return reply.code(403).send({ code: "FORBIDDEN" });
    };
  },
}));

vi.mock("../../src/services/public-config-sync.js", () => ({
  syncPublicConfigAfterMutation: vi.fn(),
}));

import { registerAdminHeaderAdvertisementRoutes } from "../../src/routes/admin-header-advertisements.js";
import { syncPublicConfigAfterMutation } from "../../src/services/public-config-sync.js";

async function makeServer() {
  const app = Fastify();
  await app.register(async (scope) => {
    await registerAdminHeaderAdvertisementRoutes(scope, mocks.service as never);
  }, { prefix: "/api/admin/header-advertisements" });
  await app.ready();
  return app;
}

afterEach(() => {
  mocks.authenticated = true;
  mocks.permissions.clear();
  mocks.requestedPermissions.length = 0;
  vi.clearAllMocks();
});

describe("header advertisement admin routes", () => {
  it("requires authentication before returning draft data", async () => {
    mocks.authenticated = false;
    const app = await makeServer();
    try {
      const response = await app.inject({ method: "GET", url: "/api/admin/header-advertisements" });
      expect(response.statusCode).toBe(401);
      expect(mocks.service.listDrafts).not.toHaveBeenCalled();
    } finally {
      await app.close();
    }
  });

  it("requires the read permission on direct list requests", async () => {
    const app = await makeServer();
    try {
      const response = await app.inject({ method: "GET", url: "/api/admin/header-advertisements" });
      expect(response.statusCode).toBe(403);
      expect(mocks.requestedPermissions).toContain("header_advertisement.read");
      expect(mocks.service.listDrafts).not.toHaveBeenCalled();
    } finally {
      await app.close();
    }
  });

  it("requires separate edit and upload permissions", async () => {
    const app = await makeServer();
    try {
      const edit = await app.inject({ method: "PUT", url: "/api/admin/header-advertisements/4d96ee86-09ef-46e9-8441-d97ed40eb880", payload: {} });
      const upload = await app.inject({ method: "POST", url: "/api/admin/header-advertisements/assets?variant=mobile" });

      expect(edit.statusCode).toBe(403);
      expect(upload.statusCode).toBe(403);
      expect(mocks.requestedPermissions).toContain("header_advertisement.edit");
      expect(mocks.requestedPermissions).toContain("header_advertisement.upload");
      expect(mocks.service.updateDraft).not.toHaveBeenCalled();
      expect(mocks.service.uploadAsset).not.toHaveBeenCalled();
    } finally {
      await app.close();
    }
  });

  it("saves and reorders only the draft without syncing the public snapshot", async () => {
    mocks.permissions.add("header_advertisement.edit");
    const app = await makeServer();
    try {
      const create = await app.inject({ method: "POST", url: "/api/admin/header-advertisements", payload: { contentType: "text" } });
      const reorder = await app.inject({ method: "PUT", url: "/api/admin/header-advertisements/reorder", payload: { orderedIds: ["4d96ee86-09ef-46e9-8441-d97ed40eb880"] } });

      expect(create.statusCode).toBe(201);
      expect(reorder.statusCode).toBe(200);
      expect(mocks.service.createDraft).toHaveBeenCalledOnce();
      expect(mocks.service.reorderDrafts).toHaveBeenCalledOnce();
      expect(syncPublicConfigAfterMutation).not.toHaveBeenCalled();
    } finally {
      await app.close();
    }
  });

  it("requires publish permission on direct publish requests", async () => {
    const app = await makeServer();
    try {
      const response = await app.inject({ method: "POST", url: "/api/admin/header-advertisements/publish", payload: { expectedDraftRevision: 4 } });
      expect(response.statusCode).toBe(403);
      expect(mocks.requestedPermissions).toContain("header_advertisement.publish");
      expect(mocks.service.publishDraft).not.toHaveBeenCalled();
    } finally {
      await app.close();
    }
  });

  it("keeps a failed snapshot sync pending instead of reporting it as published", async () => {
    mocks.permissions.add("header_advertisement.publish");
    vi.mocked(syncPublicConfigAfterMutation).mockResolvedValue({ syncStatus: "pending", revision: null });
    const app = await makeServer();
    try {
      const response = await app.inject({ method: "POST", url: "/api/admin/header-advertisements/publish", payload: { expectedDraftRevision: 4 } });
      expect(response.statusCode).toBe(202);
      expect(response.json()).toMatchObject({ syncStatus: "pending", revision: 9 });
      expect(syncPublicConfigAfterMutation).toHaveBeenCalledOnce();
    } finally {
      await app.close();
    }
  });

  it("serves authenticated previews with private no-store caching", async () => {
    mocks.permissions.add("header_advertisement.read");
    const app = await makeServer();
    try {
      const response = await app.inject({ method: "GET", url: "/api/admin/header-advertisements/4d96ee86-09ef-46e9-8441-d97ed40eb880/preview/mobile" });
      expect(response.statusCode).toBe(200);
      expect(response.headers["cache-control"]).toBe("private, no-store");
      expect(response.headers["content-type"]).toContain("image/webp");
      expect(response.body).toBe("webp-preview");
    } finally {
      await app.close();
    }
  });
});

describe("header advertisement deletion", () => {
  it("requires edit permission and never publishes on deletion", async () => {
    const app = await makeServer();
    const url = "/api/admin/header-advertisements/4d96ee86-09ef-46e9-8441-d97ed40eb880";
    try {
      const denied = await app.inject({ method: "DELETE", url });
      expect(denied.statusCode).toBe(403);
      expect(mocks.service.deleteDraft).not.toHaveBeenCalled();
      mocks.permissions.add("header_advertisement.edit");
      const removed = await app.inject({ method: "DELETE", url });
      expect(removed.statusCode).toBe(200);
      expect(removed.json()).toEqual({ draftRevision: 8 });
      expect(mocks.service.deleteDraft).toHaveBeenCalledWith("4d96ee86-09ef-46e9-8441-d97ed40eb880", "admin-1");
      expect(syncPublicConfigAfterMutation).not.toHaveBeenCalled();
    } finally { await app.close(); }
  });
});
