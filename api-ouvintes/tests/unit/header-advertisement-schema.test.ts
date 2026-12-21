import { describe, expect, it } from "vitest";
import {
  headerAdvertisementDraftSchema,
  headerAdvertisementPublicSchema,
} from "../../src/schemas/header-advertisement.js";

const imageDraft = {
  id: "4d96ee86-09ef-46e9-8441-d97ed40eb880",
  title: "Campanha de dezembro",
  publicationState: "draft",
  displayOrder: 1,
  startsAtLocal: "2026-12-16T09:00",
  endsAtLocal: "2026-12-20T18:00",
  contentType: "image",
  desktop: {
    assetId: "e3b822e3-c483-49a8-94ac-901259022928",
    width: 2400,
    height: 96,
    altText: "Oferta especial de dezembro",
    backgroundColor: "#123456",
  },
  mobile: {
    assetId: "0c180d9c-6fb2-45c4-9509-4931d89f25c1",
    width: 780,
    height: 96,
    altText: "Oferta especial de dezembro",
    backgroundColor: "#123456",
  },
};

describe("header advertisement draft schema", () => {
  it("accepts responsive images only at the approved desktop and mobile dimensions", () => {
    expect(headerAdvertisementDraftSchema.parse(imageDraft)).toMatchObject({
      contentType: "image",
      desktop: { width: 2400, height: 96 },
      mobile: { width: 780, height: 96 },
    });

    expect(headerAdvertisementDraftSchema.safeParse({
      ...imageDraft,
      mobile: { ...imageDraft.mobile, width: 2400 },
    }).success).toBe(false);
  });

  it("requires a short mobile line when desktop text exceeds the mobile limit", () => {
    const longDesktopText = {
      id: imageDraft.id,
      title: "Oferta",
      publicationState: "draft",
      displayOrder: 1,
      startsAtLocal: imageDraft.startsAtLocal,
      endsAtLocal: imageDraft.endsAtLocal,
      contentType: "text",
      desktopText: "Uma mensagem institucional longa para a faixa superior",
      backgroundToken: "radio-yellow",
      foregroundToken: "neutral-dark",
      fontToken: "body",
    };

    expect(headerAdvertisementDraftSchema.safeParse(longDesktopText).success).toBe(false);
    expect(headerAdvertisementDraftSchema.safeParse({
      ...longDesktopText,
      mobileText: "Mensagem curta",
    }).success).toBe(true);
  });

  it("rejects unapproved style tokens and fields from the other content format", () => {
    const textDraft = {
      id: imageDraft.id,
      title: "Aviso",
      publicationState: "draft",
      displayOrder: 1,
      startsAtLocal: imageDraft.startsAtLocal,
      endsAtLocal: imageDraft.endsAtLocal,
      contentType: "text",
      desktopText: "Ouça a programação especial",
      backgroundToken: "url(javascript:alert(1))",
      foregroundToken: "neutral-light",
      fontToken: "body",
      desktop: imageDraft.desktop,
    };

    expect(headerAdvertisementDraftSchema.safeParse(textDraft).success).toBe(false);
  });

  it("rejects text and background token pairs below the approved contrast", () => {
    const textDraft = {
      id: imageDraft.id,
      title: "Aviso",
      publicationState: "draft",
      displayOrder: 1,
      startsAtLocal: imageDraft.startsAtLocal,
      endsAtLocal: imageDraft.endsAtLocal,
      contentType: "text",
      desktopText: "Ouça a programação especial",
      mobileText: null,
      backgroundToken: "radio-blue",
      foregroundToken: "neutral-dark",
      fontToken: "body",
    };

    expect(headerAdvertisementDraftSchema.safeParse(textDraft).success).toBe(false);
    expect(headerAdvertisementDraftSchema.safeParse({ ...textDraft, foregroundToken: "neutral-light" }).success).toBe(true);
  });

  it("rejects an end time that is not after the start time", () => {
    expect(headerAdvertisementDraftSchema.safeParse({
      ...imageDraft,
      endsAtLocal: imageDraft.startsAtLocal,
    }).success).toBe(false);
  });
});

describe("header advertisement public schema", () => {
  it("accepts only the public projection and rejects administrative storage fields", () => {
    const publicItem = {
      id: imageDraft.id,
      contentType: "image",
      order: 1,
      startsAt: "2026-12-16T12:00:00.000Z",
      endsAt: "2026-12-20T21:00:00.000Z",
      desktop: {
        imageUrl: "https://media.example.test/header/desktop.webp",
        altText: "Oferta especial de dezembro",
        backgroundColor: "#123456",
      },
      mobile: {
        imageUrl: "https://media.example.test/header/mobile.webp",
        altText: "Oferta especial de dezembro",
        backgroundColor: "#123456",
      },
    };

    expect(headerAdvertisementPublicSchema.parse(publicItem)).toEqual(publicItem);
    expect(headerAdvertisementPublicSchema.safeParse({
      ...publicItem,
      objectKey: "drafts/private.webp",
      title: "Nome interno",
    }).success).toBe(false);
  });
});

describe("per-advertisement rotation timing", () => {
  it("accepts bounded display and transition durations for a draft", () => {
    const parsed = headerAdvertisementDraftSchema.parse({ ...imageDraft, displayDurationMs: 8000, transitionDurationMs: 450 });
    expect(parsed.displayDurationMs).toBe(8000);
    expect(parsed.transitionDurationMs).toBe(450);
  });
  it("rejects timings outside the supported range", () => {
    expect(headerAdvertisementDraftSchema.safeParse({ ...imageDraft, displayDurationMs: 1999, transitionDurationMs: 300 }).success).toBe(false);
    expect(headerAdvertisementDraftSchema.safeParse({ ...imageDraft, displayDurationMs: 6000, transitionDurationMs: 1001 }).success).toBe(false);
  });
});

it("preserves legacy public snapshots and accepts explicit timing in new ones", () => {
  const legacy = {
    id: imageDraft.id, contentType: "text", order: 1,
    startsAt: "2026-12-16T12:00:00.000Z", endsAt: null,
    desktopText: "Aviso público", mobileText: null,
    backgroundToken: "radio-blue", foregroundToken: "neutral-light", fontToken: "body",
  };
  expect(headerAdvertisementPublicSchema.parse(legacy)).toEqual(legacy);
  expect(headerAdvertisementPublicSchema.parse({ ...legacy, displayDurationMs: 8000, transitionDurationMs: 450 }))
    .toMatchObject({ displayDurationMs: 8000, transitionDurationMs: 450 });
});
