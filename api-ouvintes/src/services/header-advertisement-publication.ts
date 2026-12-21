import { createHash } from "node:crypto";
import type { HeaderAdvertisementPublic } from "../schemas/header-advertisement.js";

const MAX_REVALIDATION_MS = 60_000;

export function selectPublishableHeaderAdvertisementDrafts<
  T extends { publicationState: string; displayOrder: number },
>(drafts: T[]): T[] {
  return drafts
    .filter((draft) => draft.publicationState === "active")
    .toSorted((left, right) => left.displayOrder - right.displayOrder);
}

export function selectEligibleHeaderAdvertisements(
  items: HeaderAdvertisementPublic[],
  now = new Date(),
) {
  const instant = now.getTime();
  return items
    .filter((item) => Date.parse(item.startsAt) <= instant && (item.endsAt === null || Date.parse(item.endsAt) > instant))
    .toSorted((left, right) => left.order - right.order);
}

export function nextHeaderAdvertisementBoundary(
  items: HeaderAdvertisementPublic[],
  now = new Date(),
) {
  const instant = now.getTime();
  const transitions = items.flatMap((item) => [item.startsAt, item.endsAt])
    .filter((value): value is string => value !== null)
    .map((value) => Date.parse(value))
    .filter((time) => time > instant);
  const next = Math.min(...transitions);
  return Number.isFinite(next) ? new Date(next) : null;
}

export function buildHeaderAdvertisementDelivery(
  revision: string,
  items: HeaderAdvertisementPublic[],
  now = new Date(),
) {
  const eligibleItems = selectEligibleHeaderAdvertisements(items, now);
  const nextBoundary = nextHeaderAdvertisementBoundary(items, now);
  const boundedTime = now.getTime() + MAX_REVALIDATION_MS;
  const nextRevalidateAt = new Date(Math.min(nextBoundary?.getTime() ?? Number.POSITIVE_INFINITY, boundedTime));
  const maxAge = Math.max(0, Math.floor((nextRevalidateAt.getTime() - now.getTime()) / 1000));
  const etagHash = createHash("sha256").update(JSON.stringify({
    revision,
    eligibleIds: eligibleItems.map((item) => item.id),
    nextBoundary: nextBoundary?.toISOString() ?? null,
  })).digest("hex");

  return {
    items: eligibleItems,
    serverNow: now.toISOString(),
    nextRevalidateAt: nextRevalidateAt.toISOString(),
    etag: `"${etagHash}"`,
    cacheControl: `public, max-age=0, s-maxage=${maxAge}`,
  };
}
