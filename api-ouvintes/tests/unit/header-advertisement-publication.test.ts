import { describe, expect, it } from "vitest";
import {
  buildHeaderAdvertisementDelivery,
  selectEligibleHeaderAdvertisements,
  selectPublishableHeaderAdvertisementDrafts,
} from "../../src/services/header-advertisement-publication.js";

const active = {
  id: "4d96ee86-09ef-46e9-8441-d97ed40eb880",
  contentType: "text" as const,
  order: 1,
  startsAt: "2026-12-16T11:00:00.000Z",
  endsAt: "2026-12-16T13:00:00.000Z",
  desktopText: "Aviso ativo",
  mobileText: null,
  backgroundToken: "radio-yellow" as const,
  foregroundToken: "neutral-dark" as const,
  fontToken: "body" as const,
};
const future = {
  ...active,
  id: "0c180d9c-6fb2-45c4-9509-4931d89f25c1",
  order: 2,
  startsAt: "2026-12-16T12:00:30.000Z",
  endsAt: "2026-12-16T14:00:00.000Z",
  desktopText: "Aviso futuro",
};
const expired = {
  ...active,
  id: "e3b822e3-c483-49a8-94ac-901259022928",
  order: 3,
  startsAt: "2026-12-16T09:00:00.000Z",
  endsAt: "2026-12-16T11:00:00.000Z",
  desktopText: "Aviso expirado",
};

describe("header advertisement publication projection", () => {
  it("publishes only active drafts in their saved order", () => {
    const drafts = [
      { id: "paused", publicationState: "paused", displayOrder: 1 },
      { id: "second", publicationState: "active", displayOrder: 2 },
      { id: "archived", publicationState: "archived", displayOrder: 3 },
      { id: "first", publicationState: "active", displayOrder: 1 },
      { id: "draft", publicationState: "draft", displayOrder: 4 },
    ];

    expect(selectPublishableHeaderAdvertisementDrafts(drafts).map((draft) => draft.id)).toEqual(["first", "second"]);
  });

  it("uses the half-open schedule interval at both exact boundaries", () => {
    const startsAt = new Date("2026-12-16T12:00:30.000Z");
    const endsAt = new Date("2026-12-16T13:00:00.000Z");

    expect(selectEligibleHeaderAdvertisements([active, future, expired], startsAt).map((item) => item.id)).toEqual([active.id, future.id]);
    expect(selectEligibleHeaderAdvertisements([active, future], endsAt).map((item) => item.id)).toEqual([future.id]);
  });

  it("revalidates at the earlier of the next schedule boundary or sixty seconds", () => {
    const now = new Date("2026-12-16T12:00:00.000Z");
    const delivery = buildHeaderAdvertisementDelivery("a".repeat(64), [active, future, expired], now);

    expect(delivery.items.map((item) => item.id)).toEqual([active.id]);
    expect(delivery.nextRevalidateAt).toBe("2026-12-16T12:00:30.000Z");
    expect(delivery.cacheControl).toBe("public, max-age=0, s-maxage=30");
  });

  it("changes the validator at a schedule transition even when the snapshot revision is unchanged", () => {
    const before = buildHeaderAdvertisementDelivery("a".repeat(64), [active, future], new Date("2026-12-16T12:00:00.000Z"));
    const after = buildHeaderAdvertisementDelivery("a".repeat(64), [active, future], new Date("2026-12-16T12:00:30.000Z"));

    expect(after.etag).not.toBe(before.etag);
    expect(after.items.map((item) => item.id)).toEqual([active.id, future.id]);
  });
});
