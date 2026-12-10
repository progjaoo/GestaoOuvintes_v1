import type { Pagination } from "@/types/api";

export interface PromotionDrawSelection {
  receipt: string;
  registrationNumber: string;
  kind: "winner" | "alternate";
  position: number;
}
export interface PromotionDraw {
  drawId: string;
  campaignId: string;
  sequence: number;
  ruleVersion: number;
  winnerCount: number;
  alternateCount: number;
  candidateCount: number;
  candidateHash: string;
  algorithm: "node_crypto_partial_fisher_yates_v1";
  createdAt: string;
  executedBy: string;
  previousDrawId: string | null;
  status: "provisional_pending_verification";
  selections: PromotionDrawSelection[];
}
export interface PromotionRedrawRequest {
  requestId: string;
  campaignId: string;
  previousDrawId: string;
  reason: string;
  requestedBy: string;
  requestedAt: string;
  approvedBy: string | null;
  approvedAt: string | null;
  drawId: string | null;
}
export interface PromotionDrawStatus {
  enabled: boolean;
  currentDraw: PromotionDraw | null;
  pendingRedrawRequest: PromotionRedrawRequest | null;
  history: PromotionDraw[];
  redrawRequests: PromotionRedrawRequest[];
  historyPagination: Pagination;
}
export interface PromotionRule {
  version: number;
  currentVersion: number;
  regulation: string;
  externalRequirements: string;
  enrollmentEnabled: boolean;
  createdAt: string;
  winnerCount: number;
  alternateCount: number;
}
export interface PromotionRulesResponse {
  items: PromotionRule[];
  frozen: boolean;
  frozenReason: "entries_exist" | null;
}
export interface PromotionRuleInput {
  expectedVersion: number;
  regulation: string;
  externalRequirements: string;
  enrollmentEnabled: boolean;
  winnerCount: number;
  alternateCount: number;
}
