import { afterEach, describe, expect, it, vi } from "vitest";
import {
  api,
  getPublicConfigSyncPending,
  PUBLIC_CONFIG_SYNC_EVENT,
  toQueryString,
} from "@/services/api";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("api helpers", () => {
  it("reads listener profiles with encoded filters, cancellation and no HTTP cache", async () => {
    const response = { data: [], pagination: { page: 2, pageSize: 20, total: 0, totalPages: 0 } };
    const fetcher = vi.fn().mockResolvedValue(Response.json(response));
    vi.stubGlobal("fetch", fetcher);
    const controller = new AbortController();
    expect(await api.listListeners({ page: 2, pageSize: 20, q: "Ana & João", city: "Volta Redonda", origin: "expo_ios", accountStatus: "verified" }, controller.signal)).toEqual(response);
    const [url, options] = fetcher.mock.calls[0];
    const parsed = new URL(url);
    expect(parsed.pathname).toBe("/api/admin/listeners");
    expect(Object.fromEntries(parsed.searchParams)).toEqual({ page: "2", pageSize: "20", q: "Ana & João", city: "Volta Redonda", origin: "expo_ios", accountStatus: "verified" });
    expect(options).toMatchObject({ cache: "no-store", signal: controller.signal });
    expect(options.body).toBeUndefined();
    expect(options.method ?? "GET").toBe("GET");
  });

  it("reads listener detail through the private request utility and encodes its id", async () => {
    const fetcher = vi.fn().mockResolvedValue(Response.json({ profile: {}, participations: [], pollParticipationsCount: 0 }));
    vi.stubGlobal("fetch", fetcher);
    const signal = new AbortController().signal;
    await api.getListener("id/with?reserved", signal);
    expect(fetcher.mock.calls[0][0]).toMatch(/\/api\/admin\/listeners\/id%2Fwith%3Freserved$/);
    expect(fetcher.mock.calls[0][1]).toMatchObject({ signal, cache: "no-store" });
    expect(fetcher.mock.calls[0][1].body).toBeUndefined();
  });
  it("omite filtros vazios e serializa booleanos", () => {
    const query = toQueryString({
      page: 2,
      city: "",
      campaignId: undefined,
      hasPhone: false,
    });

    expect(query).toBe("?page=2&hasPhone=false");
  });

  it("notifica a pendência mesmo quando o navegador bloqueia localStorage", async () => {
    const onSync = vi.fn();
    window.addEventListener(PUBLIC_CONFIG_SYNC_EVENT, onSync);
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("Storage blocked", "SecurityError");
    });
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ syncStatus: "pending", revision: null }), {
          headers: { "content-type": "application/json", "x-public-config-sync": "pending" },
        }),
      ),
    );

    await api.republishPublicConfig();

    expect(getPublicConfigSyncPending()).toBe(true);
    expect(onSync).toHaveBeenCalledOnce();
    expect(onSync.mock.calls[0]?.[0]).toMatchObject({
      detail: { pending: true, revision: null },
    });
    window.removeEventListener(PUBLIC_CONFIG_SYNC_EVENT, onSync);
  });
});

 it("publica snapshot somente no endpoint explícito sem dados privados", async () => {
   const fetcher = vi.fn().mockResolvedValue(Response.json({ revision: 1 }));
   vi.stubGlobal("fetch", fetcher);
   await api.publishPollPublic("poll-1");
   expect(fetcher.mock.calls[0]?.[0]).toMatch(/\/api\/admin\/polls\/poll-1\/publish-public$/);
   expect(fetcher.mock.calls[0]?.[1]).toMatchObject({ method: "POST" });
   expect(fetcher.mock.calls[0]?.[1].body).toBeUndefined();
 });

it("encodes listener history pagination without exposing data in the URL", async () => {
  const fetcher = vi.fn().mockResolvedValue(Response.json({ profile: {}, participations: [] }));
  vi.stubGlobal("fetch", fetcher);
  await api.getListener("listener-id", undefined, { page: 6, pageSize: 20 });
  const parsed = new URL(fetcher.mock.calls[0][0]);
  expect(parsed.pathname).toBe("/api/admin/listeners/listener-id");
  expect(Object.fromEntries(parsed.searchParams)).toEqual({ page: "6", pageSize: "20" });
  expect(fetcher.mock.calls[0][1]).toMatchObject({ cache: "no-store" });
});

it("reads promotion entries with encoded id, filters, defaults and cancellation", async () => {
  const fetcher = vi.fn().mockResolvedValue(Response.json({ data: [], pagination: {} }));
  vi.stubGlobal("fetch", fetcher);
  const signal = new AbortController().signal;
  await api.listPromotionEntries("id/with?reserved", { page: 2, pageSize: 99, q: "Ana & João", status: "entered" }, signal);
  const url = new URL(fetcher.mock.calls[0][0]);
  expect(url.pathname).toBe("/api/admin/campaigns/id%2Fwith%3Freserved/promotion-entries");
  expect(Object.fromEntries(url.searchParams)).toEqual({ page: "2", pageSize: "50", q: "Ana & João", status: "entered" });
  expect(fetcher.mock.calls[0][1]).toMatchObject({ cache: "no-store", signal });
  fetcher.mockResolvedValueOnce(Response.json({ data: [], pagination: {} }));
  await api.listPromotionEntries("one");
  expect(fetcher.mock.calls[1][0]).toMatch(/promotion-entries\?page=1&pageSize=20$/);
});

it("uses fixed Phase4 private contracts, encoded paths and idempotency headers", async () => {
  const fetcher = vi.fn().mockImplementation(() => Promise.resolve(Response.json({})));
  vi.stubGlobal("fetch", fetcher);
  const signal = new AbortController().signal;
  await api.getPromotionDraws("campaign/id", { page: 2, pageSize: 20 }, signal);
  expect(fetcher.mock.calls[0][0]).toMatch(/campaigns\/campaign%2Fid\/promotion-draws\?page=2&pageSize=20$/);
  expect(fetcher.mock.calls[0][1]).toMatchObject({ signal, cache: "no-store" });
  await api.drawPromotion("campaign/id", 2, "draw-token");
  expect(fetcher.mock.calls[1][1]).toMatchObject({ method: "POST", body: JSON.stringify({ ruleVersion: 2 }) });
  expect(new Headers(fetcher.mock.calls[1][1].headers).get("Idempotency-Key")).toBe("draw-token");
  await api.requestPromotionRedraw("campaign/id", "previous", "Motivo sintético", "request-token");
  expect(fetcher.mock.calls[2][0]).toMatch(/promotion-redraw-requests$/);
  expect(fetcher.mock.calls[2][1]).toMatchObject({ method: "POST", body: JSON.stringify({ previousDrawId: "previous", reason: "Motivo sintético" }) });
  expect(new Headers(fetcher.mock.calls[2][1].headers).get("Idempotency-Key")).toBe("request-token");
  await api.approvePromotionRedraw("campaign/id", "request/id", "approve-token");
  expect(fetcher.mock.calls[3][0]).toMatch(/promotion-redraw-requests\/request%2Fid\/approve$/);
  expect(fetcher.mock.calls[3][1]).toMatchObject({ method: "POST", body: "{}" });
  expect(new Headers(fetcher.mock.calls[3][1].headers).get("Idempotency-Key")).toBe("approve-token");
  await api.getPromotionRules("campaign/id", signal);
  expect(fetcher.mock.calls[4][1]).toMatchObject({ signal, cache: "no-store" });
});
