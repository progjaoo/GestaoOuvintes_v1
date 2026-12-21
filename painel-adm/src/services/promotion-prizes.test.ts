import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "@/services/api";
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });
describe("Phase5 private API contracts", () => {
  it("encodes campaign/award/prize ids and uses no-store reads with abort", async () => {
    const fetcher = vi.fn().mockImplementation(() => Promise.resolve(Response.json({})));
    vi.stubGlobal("fetch", fetcher);
    const signal = new AbortController().signal;
    await api.getPromotionPrizes("c/id", signal);
    await api.getPromotionAwards("c/id", { page: 2, pageSize: 20 }, signal);
    await api.getPromotionAward("c/id", "a/id", signal);
    expect(fetcher.mock.calls[0][0]).toMatch(/c%2Fid\/promotion-prizes$/);
    expect(fetcher.mock.calls[1][0]).toMatch(/c%2Fid\/promotion-awards\?page=2&pageSize=20$/);
    expect(fetcher.mock.calls[2][0]).toMatch(/c%2Fid\/promotion-awards\/a%2Fid$/);
    for (const [, options] of fetcher.mock.calls) expect(options).toMatchObject({ cache: "no-store", signal });
  });
  it("sends exact versioned mutation bodies and idempotency headers", async () => {
    const fetcher = vi.fn().mockImplementation(() => Promise.resolve(Response.json({})));
    vi.stubGlobal("fetch", fetcher);
    const prize = { title: "Prêmio", description: "Kit", quantity: 1, pickupLocation: "Rádio", pickupAddress: "Rua de teste", pickupInstructions: "Manual", pickupDeadline: "2099-01-01T00:00:00Z", allowThirdParty: true };
    await api.savePromotionPrize("c/id", null, prize, "create-token");
    await api.savePromotionPrize("c/id", "p/id", { ...prize, expectedVersion: 2 }, "update-token");
    await api.allocatePromotionAward("c/id", { prizeId: "p", drawId: "d", receipt: "r" }, "allocate-token");
    await api.verifyPromotionAward("c/id", "a/id", { expectedVersion: 3, externalStatus: "approved", documentStatus: "pending", reason: "Conferência manual" }, "verify-token");
    await api.contactPromotionAward("c/id", "a/id", { expectedVersion: 4, channel: "phone", outcome: "reached", note: "Teste" }, "contact-token");
    await api.deliverPromotionAward("c/id", "a/id", { expectedVersion: 5, recipientKind: "third_party", winnerName: "Pessoa Sintética", winnerCpf: "52998224725" }, "delivery-token");
    expect(fetcher.mock.calls.map((call) => call[1].method)).toEqual(["POST", "PUT", "POST", "PUT", "POST", "POST"]);
    expect(fetcher.mock.calls[1][0]).toMatch(/promotion-prizes\/p%2Fid$/);
    expect(JSON.parse(fetcher.mock.calls[1][1].body)).toMatchObject({ expectedVersion: 2 });
    expect(JSON.parse(fetcher.mock.calls[5][1].body)).toEqual({ expectedVersion: 5, recipientKind: "third_party", winnerName: "Pessoa Sintética", winnerCpf: "52998224725" });
    for (const [index, expected] of ["create-token", "update-token", "allocate-token", "verify-token", "contact-token", "delivery-token"].entries()) expect(new Headers(fetcher.mock.calls[index][1].headers).get("Idempotency-Key")).toBe(expected);
    expect(fetcher.mock.calls[5][0]).toMatch(/a%2Fid\/delivery$/);
  });
});

it("requests the next alternate without accepting an arbitrary receipt", async () => {
  const fetcher = vi.fn().mockResolvedValue(Response.json({}));
  vi.stubGlobal("fetch", fetcher);
  await api.replacePromotionAward("c/id", "a/id", { expectedVersion: 5, reason: "Impedimento confirmado" }, "replacement-token");
  expect(fetcher.mock.calls[0][0]).toMatch(/c%2Fid\/promotion-awards\/a%2Fid\/replace-by-next-alternate$/);
  expect(JSON.parse(fetcher.mock.calls[0][1].body)).toEqual({ expectedVersion: 5, reason: "Impedimento confirmado" });
  expect(new Headers(fetcher.mock.calls[0][1].headers).get("Idempotency-Key")).toBe("replacement-token");
});
