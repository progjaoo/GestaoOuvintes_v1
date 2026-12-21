import type { Pagination } from "@/types/api";
import type { PromotionAward } from "@/types/promotion-prizes";
export interface PromotionOperation extends PromotionAward {
  campaign: { id: string; slug: string; title: string };
}
export interface PromotionOperationFilters {
  page: number;
  pageSize: number;
  campaignId?: string;
  prizeId?: string;
  fromDate?: string;
  toDate?: string;
  status?: PromotionAward["status"];
  queue?: "verification" | "delivery";
}
export interface PromotionOperationsResponse { enabled: boolean; data: PromotionOperation[]; pagination: Pagination }
