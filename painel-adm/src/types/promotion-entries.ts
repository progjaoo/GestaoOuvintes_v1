import type { Pagination } from "@/types/api";

export type PromotionEntryStatus = "eligible" | "entered" | "withdrawn" | "disqualified";
export interface PromotionEntryFilters {
  page: number;
  pageSize: number;
  q?: string;
  status?: PromotionEntryStatus;
}
export interface PromotionEntriesResponse {
  data: Array<{
    receipt: string;
    registrationNumber: string;
    acceptedAt: string;
    ruleVersion: number;
    status: PromotionEntryStatus;
    listener: { id: string; name: string; neighborhood: string; city: string; email: string | null; phone: string | null };
  }>;
  pagination: Pagination;
}
