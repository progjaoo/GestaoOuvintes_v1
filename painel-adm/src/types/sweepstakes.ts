export interface SweepstakeMediaRef { assetId: string; altText: string; focalX: number; focalY: number }
export interface SweepstakeAsset { id: string; url: string; width: number; height: number; variants: { url: string; width: number; height: number }[] }
export interface SweepstakeAssetView extends SweepstakeAsset { altText: string; focalX: number; focalY: number }
export interface SweepstakeDraft {
  internalName: string; slug: string; title: string; summary: string; description: string; prizeDescription: string;
  programId: string | null; startsAt: string | null; endsAt: string | null; privacyNoticeVersion: string;
  privacyNoticeUrl: string; termsUrl: string | null; regulation: string; externalRequirements: string;
  winnerCount: number; alternateCount: number; cover: SweepstakeMediaRef | null; gallery: SweepstakeMediaRef[];
}
export type SweepstakeState = 'draft' | 'published' | 'unpublished' | 'archived';
export interface Sweepstake {
  id: string; version: number; currentRevision: number; campaignStatus: 'draft' | 'active' | 'paused' | 'closed'; state: SweepstakeState; publicPath: string | null;
  entriesState: 'draft' | 'upcoming' | 'open' | 'paused' | 'closed'; frozen: boolean; ruleVersion: number | null;
  draft: SweepstakeDraft; cover: SweepstakeAssetView | null; gallery: SweepstakeAssetView[];
  publishedRevision: number | null; createdAt: string; updatedAt: string;
}
export interface SweepstakeFilters { page: number; pageSize: number; q?: string; state?: SweepstakeState }
export interface SweepstakeList { enabled: boolean; items: Sweepstake[]; pagination: { page: number; pageSize: number; total: number; totalPages: number } }
export type SweepstakeCommand = 'publish' | 'unpublish' | 'archive' | 'open' | 'pause' | 'close';
export interface SweepstakeHistory { version: number; action: string; actorId: string; createdAt: string }
export interface SweepstakeAdoptionInventory {
  eligibleIds: string[];
  blockedIds: { id: string; reasons: string[] }[];
  fingerprint: string;
  legacyCount: number;
  alreadyAdopted: number;
}
