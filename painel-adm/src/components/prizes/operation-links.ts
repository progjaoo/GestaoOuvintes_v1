import type { PromotionOperationFilters } from "@/types/promotion-operations";
import { awardLabels } from "./prize-utils";
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function operationId(value: string | null): string | undefined { return value && uuid.test(value) ? value : undefined; }
function date(value: string | null): string | undefined {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return undefined;
  const parsed = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value ? value : undefined;
}
export function readOperationFilters(params: URLSearchParams): PromotionOperationFilters {
  const pageValue = params.get("page") ?? "1";
  const page = /^\d+$/.test(pageValue) ? Number(pageValue) : 1;
  const status = params.get("status");
  const queue = params.get("queue");
  return { page: page >= 1 && page <= 1000000 ? page : 1, pageSize: 20, campaignId: operationId(params.get("promotion")), prizeId: operationId(params.get("prize")), fromDate: date(params.get("fromDate")), toDate: date(params.get("toDate")), status: status && Object.hasOwn(awardLabels, status) ? status as PromotionOperationFilters["status"] : undefined, queue: queue === "verification" || queue === "delivery" ? queue : undefined };
}
export function operationParams(filters: PromotionOperationFilters): URLSearchParams {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries({ promotion: filters.campaignId, prize: filters.prizeId, fromDate: filters.fromDate, toDate: filters.toDate, status: filters.status, queue: filters.queue, page: filters.page > 1 ? filters.page : undefined })) if (value) params.set(key, String(value));
  return params;
}
export function operationAwardLink(campaignId: string, awardId: string, base: URLSearchParams = new URLSearchParams()): string {
  const params = operationParams(readOperationFilters(base));
  params.set("awardCampaign", campaignId); params.set("award", awardId);
  return `/campanhas/operacao?${params}`;
}

export function invalidOperationParams(params: URLSearchParams): boolean {
  const filters = readOperationFilters(params);
  const clean = operationParams(filters);
  const special = ["award", "awardCampaign"];
  const allowed = ["promotion", "prize", "fromDate", "toDate", "status", "queue", "page", ...special];
  for (const [key, value] of params) {
    if (!allowed.includes(key) || params.getAll(key).length !== 1) return true;
    if (!value) continue;
    if (special.includes(key)) { if (!operationId(value)) return true; }
    else if (key === "page") { if (!/^\d+$/.test(value) || Number(value) < 1 || Number(value) > 1000000) return true; }
    else if (!clean.has(key)) return true;
  }
  return Boolean(params.get("award") && !operationId(params.get("awardCampaign")) && !filters.campaignId);
}
