import { afterEach, expect, it, vi } from "vitest";
import { api } from "@/services/api";
import { invalidOperationParams, operationAwardLink, operationParams, readOperationFilters } from "@/components/prizes/operation-links";
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });
it("uses exact private operation endpoints, civil dates, encoded ids and cancellation", async () => {
  const fetcher = vi.fn().mockImplementation(() => Promise.resolve(Response.json({})));
  vi.stubGlobal("fetch", fetcher);
  const signal = new AbortController().signal;
  const filters = { page: 3, pageSize: 20, campaignId: "campaign", prizeId: "prize", fromDate: "2026-11-01", toDate: "2026-11-23", status: "impeded" as const, queue: "verification" as const };
  await api.getPromotionOperations(filters, signal);
  await api.getListenerPromotionAwards("id/with?reserved", filters, signal);
  const first = new URL(fetcher.mock.calls[0][0]);
  expect(first.pathname).toBe("/api/admin/promotion-operations");
  expect(Object.fromEntries(first.searchParams)).toEqual({ page: "3", pageSize: "20", campaignId: "campaign", prizeId: "prize", fromDate: "2026-11-01", toDate: "2026-11-23", status: "impeded", queue: "verification" });
  expect(fetcher.mock.calls[1][0]).toContain("/api/admin/listeners/id%2Fwith%3Freserved/promotion-awards?");
  for (const [, options] of fetcher.mock.calls) expect(options).toMatchObject({ cache: "no-store", signal });
});
it("keeps public URL aliases distinct from backend filter names and strips accidental PII from generated links", () => {
  const c = "11111111-1111-4111-8111-111111111111";
  const a = "22222222-2222-4222-8222-222222222222";
  const filters = readOperationFilters(new URLSearchParams(`promotion=${c}&queue=delivery&page=2&email=private@example.test`));
  expect(filters).toMatchObject({ campaignId: c, queue: "delivery", page: 2 });
  expect(operationParams(filters).get("promotion")).toBe(c);
  expect(operationParams(filters).has("campaignId")).toBe(false);
  const link = operationAwardLink(c, a, new URLSearchParams(`promotion=${c}&email=private@example.test`));
  expect(link).not.toContain("private");
  expect(link).toContain(`award=${a}`);
});
it.each(["promotion=private@example.test", "fromDate=2026-02-31", "queue=pickup", "status=unknown", "page=1000001", "page=-1", "email=private@example.test", "queue=delivery&queue=verification"])("rejects invalid URL values %s", (query) => {
  expect(invalidOperationParams(new URLSearchParams(query))).toBe(true);
});
