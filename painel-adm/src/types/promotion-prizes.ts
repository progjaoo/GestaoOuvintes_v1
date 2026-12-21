import type { Pagination } from "@/types/api";
export type VerificationStatus = "pending" | "approved" | "impeded";
export interface PromotionPrizeInput {
  title: string;
  description: string;
  quantity: number;
  pickupLocation: string;
  pickupAddress: string;
  pickupInstructions: string;
  pickupDeadline: string;
  allowThirdParty: boolean;
}
export interface PromotionPrize extends PromotionPrizeInput {
  id: string;
  campaignId: string;
  version: number;
  allocatedCount: number;
  availableCount: number;
  frozen: boolean;
  createdAt: string;
  updatedAt: string;
}
export interface PrizeDelivery {
  id: string;
  awardId: string;
  deliveredBy: string;
  deliveredAt: string;
  recipientKind: "self" | "third_party";
  reference: string;
}
export interface PromotionAward {
  id: string;
  campaignId: string;
  prizeId: string;
  drawId: string;
  receipt: string;
  registrationNumber: string;
  version: number;
  externalStatus: VerificationStatus;
  documentStatus: VerificationStatus;
  status: "pending_verification" | "impeded" | "ready_for_pickup" | "delivered" | "expired" | "replaced";
  listener: { name: string | null; neighborhood: string | null; city: string | null };
  contact: { phone: string | null; email: string | null } | null;
  replacementAwardId: string | null;
  allocatedAt: string;
  allocatedBy: string;
  prize: PromotionPrize;
  delivery: PrizeDelivery | null;
}
export interface AwardVerification {
  id: string;
  externalStatus: VerificationStatus;
  documentStatus: VerificationStatus;
  reason: string;
  version: number;
  performedBy: string;
  performedAt: string;
}
export interface AwardContact {
  awardId: string;
  version: number;  id: string;
  channel: "phone" | "whatsapp" | "email";
  outcome: "reached" | "no_answer" | "invalid_contact";
  note: string;
  performedBy: string;
  performedAt: string;
}
export interface PromotionPrizesResponse { enabled: boolean; items: PromotionPrize[] }
export interface PromotionAwardsResponse { enabled: boolean; data: PromotionAward[]; pagination: Pagination }
export interface PromotionAwardDetail { enabled: boolean; award: PromotionAward; verificationHistory: AwardVerification[]; contactAttempts: AwardContact[] | null; canReadContacts: boolean; replacementHistory: AwardReplacement[] }
export interface AwardVerificationInput { expectedVersion: number; externalStatus: VerificationStatus; documentStatus: VerificationStatus; reason: string }
export interface AwardContactInput { expectedVersion: number; channel: AwardContact["channel"]; outcome: AwardContact["outcome"]; note: string }

export interface AwardDeliveryInput { expectedVersion: number; recipientKind: "self" | "third_party"; winnerName: string; winnerCpf: string }

export interface AwardReplacement { id: string; previousAwardId: string; newAwardId: string; reason: string; performedBy: string; performedAt: string }
