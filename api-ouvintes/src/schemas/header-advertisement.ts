import { z } from "zod";

const localDateTime = z.iso.datetime({ local: true, precision: -1 });
const hexColor = z.string().regex(/^#[0-9a-fA-F]{6}$/, "Informe uma cor hexadecimal de seis caracteres.");
const paletteToken = z.enum(["radio-blue", "radio-yellow", "neutral-dark", "neutral-light"]);
const fontToken = z.enum(["body", "display"]);
const publicationState = z.enum(["draft", "active", "paused", "archived"]);
const altText = z.string().trim().min(2).max(220);
const accessibleForegrounds: Record<z.infer<typeof paletteToken>, readonly z.infer<typeof paletteToken>[]> = {
  "radio-blue": ["neutral-light"],
  "radio-yellow": ["neutral-dark"],
  "neutral-dark": ["neutral-light", "radio-yellow"],
  "neutral-light": ["neutral-dark", "radio-blue"],
};

function validateTextContrast(
  draft: { contentType: string; backgroundToken?: string; foregroundToken?: string },
  context: z.RefinementCtx,
) {
  if (draft.contentType !== "text" || !draft.backgroundToken || !draft.foregroundToken) return;
  const allowed = accessibleForegrounds[draft.backgroundToken as keyof typeof accessibleForegrounds] ?? [];
  if (!allowed.includes(draft.foregroundToken as (typeof allowed)[number])) {
    context.addIssue({
      code: "custom",
      path: ["foregroundToken"],
      message: "Escolha uma cor de texto com contraste acessível para este fundo.",
    });
  }
}

const draftFields = {
  id: z.uuid(),
  title: z.string().trim().min(2).max(160),
  publicationState,
  displayOrder: z.number().int().min(1).max(100),
  displayDurationMs: z.number().int().min(2000).max(30000).default(6000),
  transitionDurationMs: z.number().int().min(0).max(1000).default(300),
  startsAtLocal: localDateTime,
  endsAtLocal: localDateTime.nullable(),
};

const desktopImageDraft = z.strictObject({
  assetId: z.uuid(),
  width: z.literal(2400),
  height: z.literal(96),
  altText,
  backgroundColor: hexColor,
});
const mobileImageDraft = z.strictObject({
  assetId: z.uuid(),
  width: z.literal(780),
  height: z.literal(96),
  altText,
  backgroundColor: hexColor,
});

export const headerAdvertisementDraftSchema = z.discriminatedUnion("contentType", [
  z.strictObject({
    ...draftFields,
    contentType: z.literal("image"),
    desktop: desktopImageDraft,
    mobile: mobileImageDraft,
  }),
  z.strictObject({
    ...draftFields,
    contentType: z.literal("text"),
    desktopText: z.string().trim().min(1).max(120),
    mobileText: z.string().trim().min(1).max(60).nullable(),
    backgroundToken: paletteToken,
    foregroundToken: paletteToken,
    fontToken,
  }),
]).superRefine((draft, context) => {
  if (draft.endsAtLocal && draft.endsAtLocal <= draft.startsAtLocal) {
    context.addIssue({
      code: "custom",
      path: ["endsAtLocal"],
      message: "O fim da vigência deve ser posterior ao início.",
    });
  }

  if (draft.contentType === "text" && draft.desktopText.length > 60 && !draft.mobileText) {
    context.addIssue({
      code: "custom",
      path: ["mobileText"],
      message: "Informe uma versão mobile para mensagens com mais de 60 caracteres.",
    });
  }
  validateTextContrast(draft, context);
});

const publicImageVariant = z.strictObject({
  imageUrl: z.url(),
  altText,
  backgroundColor: hexColor,
});
const publicCommon = {
  id: z.uuid(),
  order: z.number().int().min(1).max(100),
  // Optional for previously published snapshots, whose hashes must remain valid.
  displayDurationMs: z.number().int().min(2000).max(30000).optional(),
  transitionDurationMs: z.number().int().min(0).max(1000).optional(),
  startsAt: z.iso.datetime({ offset: true }),
  endsAt: z.iso.datetime({ offset: true }).nullable(),
};

export const headerAdvertisementPublicSchema = z.discriminatedUnion("contentType", [
  z.strictObject({
    ...publicCommon,
    contentType: z.literal("image"),
    desktop: publicImageVariant,
    mobile: publicImageVariant,
  }),
  z.strictObject({
    ...publicCommon,
    contentType: z.literal("text"),
    desktopText: z.string().trim().min(1).max(120),
    mobileText: z.string().trim().min(1).max(60).nullable(),
    backgroundToken: paletteToken,
    foregroundToken: paletteToken,
    fontToken,
  }),
]).superRefine(validateTextContrast);

export type HeaderAdvertisementDraft = z.infer<typeof headerAdvertisementDraftSchema>;
export type HeaderAdvertisementPublic = z.infer<typeof headerAdvertisementPublicSchema>;
export type HeaderAdvertisementDraftContent = Omit<HeaderAdvertisementDraft, "id" | "title" | "publicationState" | "displayOrder" | "startsAtLocal" | "endsAtLocal">;
