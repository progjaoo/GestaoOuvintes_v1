import type { Sweepstake, SweepstakeDraft, SweepstakeFilters, SweepstakeList, SweepstakeCommand, SweepstakeAsset, SweepstakeHistory, SweepstakeAdoptionInventory } from "@/types/sweepstakes";
import type { PromotionOperationFilters, PromotionOperationsResponse } from "@/types/promotion-operations";
import type { PromotionPrizeInput, PromotionPrizesResponse, PromotionAwardsResponse, PromotionAwardDetail, PromotionPrize, PromotionAward, AwardVerificationInput, AwardContactInput, AwardContact, PrizeDelivery, AwardDeliveryInput } from "@/types/promotion-prizes";
import type { PromotionDraw, PromotionDrawStatus, PromotionRedrawRequest, PromotionRulesResponse, PromotionRuleInput } from "@/types/promotion-draws";
import type { PromotionEntryFilters, PromotionEntriesResponse } from "@/types/promotion-entries";
import type { ReceptionEntryListResponse, ReceptionPollListResponse, ReceptionPromotionListResponse, PollHandoffPreviewResponse, PollHandoffSubmissionListResponse } from "@/types/reception";
import { getAccessToken } from "@/services/session";
import type {
  AdminUser,
  AdminAccessScope,
  AdminPermissionCatalogItem,
  ManagedAdminRole,
  ManagedAdminUser,
  AdminUserListResponse,
  ApiErrorPayload,
  BootstrapAdminInput,
  BootstrapStatusResponse,
  Campaign,
  CampaignInput,
  CampaignPlacement,
  CampaignFilters,
  LoginResponse,
  PaginatedResponse,
  RegistrationDetail,
  RegistrationFilters,
  RegistrationListItem,
  HeaderAdvertisementAsset,
  HeaderAdvertisementCreateInput,
  HeaderAdvertisementDraft,
  HeaderAdvertisementListResponse,
  HeaderAdvertisementPublishResponse,
  HeaderAdvertisementSaveResponse,
  InstitutionalBanner,
  InstitutionalBannerAsset,
  InstitutionalBannerInput,
  SweepstakeDrawResponse,
  SweepstakeStatusResponse,
} from "@/types/api";
import type { EditorialCategory, EditorialMediaAsset, EditorialMediaPreview, EditorialPost, EditorialRevisionInput } from "@/types/feed";
import type { ListenerDetailResponse, ListenerFilters, ListenerListResponse } from "@/types/listeners";
import type {
  CalendarOAuthStatus,
  CalendarProgram,
  CalendarSource,
  CalendarSyncResult,
  PollCalendarResponse,
  StagedCalendarEvent,
} from "@/types/calendar-integration";
import type { MusicRequestHandoffPreview, MusicRequestListResponse, MusicRequestPolicy, MusicRequestStatus } from "@/types/music-requests";

const API_URL = (import.meta.env.VITE_CADASTROS_API_URL ?? "http://127.0.0.1:3010")
  .replace(/\/+$/, "");

export const UNAUTHORIZED_EVENT = "radio88-admin:unauthorized";
export const PUBLIC_CONFIG_SYNC_EVENT = "radio88-admin:public-config-sync";
export const PUBLIC_CONFIG_SYNC_STORAGE_KEY = "radio88-admin:public-config-sync-pending";
let publicConfigSyncPending: boolean | null = null;

export function getPublicConfigSyncPending(): boolean | null {
  return publicConfigSyncPending;
}

function capturePublicConfigSync(response: Response) {
  const status = response.headers.get("x-public-config-sync");
  if (!status || typeof window === "undefined") return;

  const state =
    status === "pending"
      ? { pending: true, revision: response.headers.get("x-public-config-revision") }
      : status === "published" || status === "disabled"
        ? { pending: false, revision: null }
        : null;
  if (!state) return;

  publicConfigSyncPending = state.pending;

  try {
    if (state.pending) {
      window.localStorage.setItem(PUBLIC_CONFIG_SYNC_STORAGE_KEY, JSON.stringify(state));
    } else {
      window.localStorage.removeItem(PUBLIC_CONFIG_SYNC_STORAGE_KEY);
    }
  } catch {
    // The in-memory state and event still notify the active panel when storage is blocked.
  }

  window.dispatchEvent(new CustomEvent(PUBLIC_CONFIG_SYNC_EVENT, { detail: state }));
}

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly fields?: ApiErrorPayload["fields"],
    public readonly details?: ApiErrorPayload["details"],
  ) {
    super(message);
    this.name = "ApiError";
  }
}

interface RequestOptions extends RequestInit {
  authenticated?: boolean;
}

async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const headers = new Headers(options.headers);
  headers.set("Accept", "application/json");

  if (options.body && !(options.body instanceof FormData) && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  if (options.authenticated !== false) {
    const token = getAccessToken();
    if (token) {
      headers.set("Authorization", `Bearer ${token}`);
    }
  }

  let response: Response;
  try {
    response = await fetch(`${API_URL}${path}`, {
      ...options,
      headers,
    });
  } catch {
    throw new ApiError(
      0,
      "NETWORK_ERROR",
      "Não foi possível conectar à API de cadastros.",
    );
  }

  capturePublicConfigSync(response);

  if (response.status === 401 && options.authenticated !== false) {
    window.dispatchEvent(new Event(UNAUTHORIZED_EVENT));
  }

  if (!response.ok) {
    const payload = (await response.json().catch(() => null)) as ApiErrorPayload | null;
    throw new ApiError(
      response.status,
      payload?.code ?? "REQUEST_FAILED",
      payload?.message ?? "Não foi possível concluir a operação.",
      payload?.fields,
      payload?.details,
    );
  }

  if (response.status === 204) {
    return undefined as T;
  }

  return response.json() as Promise<T>;
}

function toQueryString(params: object): string {
  const query = new URLSearchParams();

  for (const [key, value] of Object.entries(params as Record<string, unknown>)) {
    if (value === undefined || value === null || value === "") {
      continue;
    }
    query.set(key, String(value));
  }

  const result = query.toString();
  return result ? `?${result}` : "";
}

async function download(path: string, fallbackName: string): Promise<void> {
  const token = getAccessToken();
  const response = await fetch(`${API_URL}${path}`, {
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });

  if (response.status === 401) {
    window.dispatchEvent(new Event(UNAUTHORIZED_EVENT));
  }

  if (!response.ok) {
    const payload = (await response.json().catch(() => null)) as ApiErrorPayload | null;
    throw new ApiError(
      response.status,
      payload?.code ?? "EXPORT_FAILED",
      payload?.message ?? "Não foi possível gerar a exportação.",
    );
  }

  const blob = await response.blob();
  const disposition = response.headers.get("content-disposition");
  const fileName = disposition?.match(/filename="([^"]+)"/)?.[1] ?? fallbackName;
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

export const api = {
  listSweepstakes(filters: SweepstakeFilters, signal?: AbortSignal) {
    const query = new URLSearchParams();
    Object.entries(filters).forEach(([key, value]) => { if (value !== undefined && value !== "") query.set(key, String(value)); });
    return request<SweepstakeList>(`/api/admin/sweepstakes?${query}`, { signal, cache: "no-store" });
  },
  getSweepstake(id: string, signal?: AbortSignal) { return request<{ item: Sweepstake }>(`/api/admin/sweepstakes/${encodeURIComponent(id)}`, { signal, cache: "no-store" }); },
  saveSweepstake(id: string | null, draft: SweepstakeDraft, expectedVersion: number | undefined, key: string) {
    return request<{ replayed: boolean; item: Sweepstake }>(`/api/admin/sweepstakes${id ? "/" + encodeURIComponent(id) : ""}`, { method: id ? "PUT" : "POST", headers: { "Idempotency-Key": key }, body: JSON.stringify(id ? { ...draft, expectedVersion } : draft), cache: "no-store" });
  },
  commandSweepstake(id: string, action: SweepstakeCommand, expectedVersion: number, key: string) {
    const entries = ["open", "pause", "close"].includes(action);
    return request<{ replayed: boolean; item: Sweepstake }>(`/api/admin/sweepstakes/${encodeURIComponent(id)}/${entries ? "entries" : action}`, { method: "POST", headers: { "Idempotency-Key": key }, body: JSON.stringify({ expectedVersion, ...(entries ? { action } : {}) }), cache: "no-store" });
  },
  getSweepstakeHistory(id: string, signal?: AbortSignal) { return request<{ items: SweepstakeHistory[] }>(`/api/admin/sweepstakes/${encodeURIComponent(id)}/history`, { signal, cache: "no-store" }); },
  getSweepstakeAdoption(signal?: AbortSignal) { return request<SweepstakeAdoptionInventory>("/api/admin/sweepstakes/adoption", { signal, cache: "no-store" }); },
  adoptSweepstakes(campaignIds: string[], expectedFingerprint: string, key: string) { return request<{ replayed: boolean; adoptedIds: string[] }>("/api/admin/sweepstakes/adoption", { method: "POST", headers: { "Idempotency-Key": key }, body: JSON.stringify({ campaignIds, expectedFingerprint }), cache: "no-store" }); },
  uploadSweepstakeAsset(file: File) { const body = new FormData(); body.append("file", file); return request<SweepstakeAsset>("/api/admin/sweepstakes/assets", { method: "POST", body, cache: "no-store" }); },
  listPromotionEntries(id: string, filters: PromotionEntryFilters = { page: 1, pageSize: 20 }, signal?: AbortSignal) {
    return request<PromotionEntriesResponse>(`/api/admin/campaigns/${encodeURIComponent(id)}/promotion-entries${toQueryString({ ...filters, pageSize: Math.min(50, filters.pageSize) })}`, { signal, cache: "no-store" });
  },
  getPromotionRules(id: string, signal?: AbortSignal) { return request<PromotionRulesResponse>(`/api/admin/campaigns/${encodeURIComponent(id)}/promotion-rules`, { signal, cache: "no-store" }); },
  setPromotionRules(id: string, input: PromotionRuleInput) { return request<{version:number}>(`/api/admin/campaigns/${encodeURIComponent(id)}/promotion-rules`, { method: "PUT", body: JSON.stringify(input) }); },
  getPromotionOperations(filters: PromotionOperationFilters = { page: 1, pageSize: 20 }, signal?: AbortSignal) {
    return request<PromotionOperationsResponse>(`/api/admin/promotion-operations${toQueryString(filters)}`, { signal, cache: "no-store" });
  },
  listReceptionPromotions(filters: { page: number; pageSize: number } = { page: 1, pageSize: 20 }, signal?: AbortSignal) {
    return request<ReceptionPromotionListResponse>(`/api/admin/reception/promotions${toQueryString({ ...filters, pageSize: Math.min(50, filters.pageSize) })}`, { signal, cache: "no-store" });
  },
  listReceptionEntries(id: string, filters: { page: number; pageSize: number; q?: string; status?: string }, signal?: AbortSignal) {
    return request<ReceptionEntryListResponse>(`/api/admin/reception/promotions/${encodeURIComponent(id)}/entries${toQueryString({ ...filters, pageSize: Math.min(50, filters.pageSize) })}`, { signal, cache: "no-store" });
  },
  listReceptionPolls(filters: { after?: string; limit: number } = { limit: 20 }, signal?: AbortSignal) {
    return request<ReceptionPollListResponse>(`/api/admin/reception/polls${toQueryString({ ...filters, limit: Math.min(50, filters.limit) })}`, { signal, cache: "no-store" });
  },
  listReceptionPollSubmissions(pollId: string, filters: { after?: string; limit: number } = { limit: 50 }, signal?: AbortSignal) {
    return request<PollHandoffSubmissionListResponse>(`/api/admin/reception/polls/${encodeURIComponent(pollId)}/submissions${toQueryString({ ...filters, limit: Math.min(50, filters.limit) })}`, { signal, cache: "no-store" });
  },
  preparePollHandoff(pollId: string, input: { submissionIds: string[] }) {
    return request<PollHandoffPreviewResponse>(`/api/admin/reception/polls/${encodeURIComponent(pollId)}/handoff-preview`, { method: "POST", body: JSON.stringify(input), cache: "no-store" });
  },
  listMusicRequests(filters: { page: number; pageSize: number; status?: MusicRequestStatus; search?: string }, signal?: AbortSignal) {
    return request<MusicRequestListResponse>(`/api/admin/music-requests${toQueryString(filters)}`, { signal, cache: "no-store" });
  },
  setMusicRequestStatus(id: string, status: MusicRequestStatus) {
    return request<{ id: string; status: MusicRequestStatus; changed: boolean }>(`/api/admin/music-requests/${encodeURIComponent(id)}/status`, { method: "PATCH", body: JSON.stringify({ status }), cache: "no-store" });
  },
  getMusicRequestPolicy(signal?: AbortSignal) {
    return request<MusicRequestPolicy>("/api/admin/music-requests/policy", { signal, cache: "no-store" });
  },
  updateMusicRequestPolicy(input: Pick<MusicRequestPolicy, "requestsPerWindow" | "windowSeconds">) {
    return request<MusicRequestPolicy>("/api/admin/music-requests/policy", { method: "PATCH", body: JSON.stringify(input), cache: "no-store" });
  },
  prepareMusicRequestHandoff(ids: string[]) {
    return request<MusicRequestHandoffPreview>("/api/admin/music-requests/handoff-preview", { method: "POST", body: JSON.stringify({ ids }), cache: "no-store" });
  },
  getListenerPromotionAwards(listenerId: string, filters: PromotionOperationFilters = { page: 1, pageSize: 20 }, signal?: AbortSignal) {
    return request<PromotionOperationsResponse>(`/api/admin/listeners/${encodeURIComponent(listenerId)}/promotion-awards${toQueryString(filters)}`, { signal, cache: "no-store" });
  },
  getPromotionPrizes(id: string, signal?: AbortSignal) {
    return request<PromotionPrizesResponse>(`/api/admin/campaigns/${encodeURIComponent(id)}/promotion-prizes`, { signal, cache: "no-store" });
  },
  savePromotionPrize(id: string, prizeId: string | null, input: PromotionPrizeInput & { expectedVersion?: number }, token: string) {
    return request<{ replayed: boolean; prize: PromotionPrize }>(`/api/admin/campaigns/${encodeURIComponent(id)}/promotion-prizes${prizeId ? `/${encodeURIComponent(prizeId)}` : ""}`, { method: prizeId ? "PUT" : "POST", headers: { "Idempotency-Key": token }, body: JSON.stringify(input) });
  },
  getPromotionAwards(id: string, filters: { page: number; pageSize: number }, signal?: AbortSignal) {
    return request<PromotionAwardsResponse>(`/api/admin/campaigns/${encodeURIComponent(id)}/promotion-awards${toQueryString(filters)}`, { signal, cache: "no-store" });
  },
  allocatePromotionAward(id: string, input: { prizeId: string; drawId: string; receipt: string }, token: string) {
    return request<{ replayed: boolean; award: PromotionAward }>(`/api/admin/campaigns/${encodeURIComponent(id)}/promotion-awards`, { method: "POST", headers: { "Idempotency-Key": token }, body: JSON.stringify(input) });
  },
  getPromotionAward(id: string, awardId: string, signal?: AbortSignal) {
    return request<PromotionAwardDetail>(`/api/admin/campaigns/${encodeURIComponent(id)}/promotion-awards/${encodeURIComponent(awardId)}`, { signal, cache: "no-store" });
  },
  verifyPromotionAward(id: string, awardId: string, input: AwardVerificationInput, token: string) {
    return request<{ replayed: boolean; award: PromotionAward }>(`/api/admin/campaigns/${encodeURIComponent(id)}/promotion-awards/${encodeURIComponent(awardId)}/verification`, { method: "PUT", headers: { "Idempotency-Key": token }, body: JSON.stringify(input) });
  },
  contactPromotionAward(id: string, awardId: string, input: AwardContactInput, token: string) {
    return request<{ replayed: boolean; contactAttempt: AwardContact }>(`/api/admin/campaigns/${encodeURIComponent(id)}/promotion-awards/${encodeURIComponent(awardId)}/contact-attempts`, { method: "POST", headers: { "Idempotency-Key": token }, body: JSON.stringify(input) });
  },
  replacePromotionAward(id: string, awardId: string, input: { expectedVersion: number; reason: string }, token: string) {
    return request<{ replayed: boolean; award: PromotionAward; previousAward: PromotionAward }>(`/api/admin/campaigns/${encodeURIComponent(id)}/promotion-awards/${encodeURIComponent(awardId)}/replace-by-next-alternate`, { method: "POST", headers: { "Idempotency-Key": token }, body: JSON.stringify(input) });
  },
  deliverPromotionAward(id: string, awardId: string, input: AwardDeliveryInput, token: string) {
    return request<{ replayed: boolean; delivery: PrizeDelivery }>(`/api/admin/campaigns/${encodeURIComponent(id)}/promotion-awards/${encodeURIComponent(awardId)}/delivery`, { method: "POST", headers: { "Idempotency-Key": token }, body: JSON.stringify(input) });
  },
  getPromotionDraws(id: string, filters: { page: number; pageSize: number } = { page: 1, pageSize: 20 }, signal?: AbortSignal) {
    return request<PromotionDrawStatus>(`/api/admin/campaigns/${encodeURIComponent(id)}/promotion-draws${toQueryString(filters)}`, { signal, cache: "no-store" });
  },
  drawPromotion(id: string, ruleVersion: number, token: string) {
    return request<{ replayed: boolean; draw: PromotionDraw }>(`/api/admin/campaigns/${encodeURIComponent(id)}/promotion-draws`, { method: "POST", headers: { "Idempotency-Key": token }, body: JSON.stringify({ ruleVersion }) });
  },
  requestPromotionRedraw(id: string, previousDrawId: string, reason: string, token: string) {
    return request<{ replayed: boolean; request: PromotionRedrawRequest }>(`/api/admin/campaigns/${encodeURIComponent(id)}/promotion-redraw-requests`, { method: "POST", headers: { "Idempotency-Key": token }, body: JSON.stringify({ previousDrawId, reason }) });
  },
  approvePromotionRedraw(id: string, requestId: string, token: string) {
    return request<{ replayed: boolean; draw: PromotionDraw }>(`/api/admin/campaigns/${encodeURIComponent(id)}/promotion-redraw-requests/${encodeURIComponent(requestId)}/approve`, { method: "POST", headers: { "Idempotency-Key": token }, body: JSON.stringify({}) });
  },
  listListeners(filters: ListenerFilters = { page: 1, pageSize: 20 }, signal?: AbortSignal) {
    return request<ListenerListResponse>(`/api/admin/listeners${toQueryString(filters)}`, { signal, cache: "no-store" });
  },
  getListener(id: string, signal?: AbortSignal, history?: { page: number; pageSize: number }) {
    return request<ListenerDetailResponse>(`/api/admin/listeners/${encodeURIComponent(id)}${history ? toQueryString(history) : ""}`, { signal, cache: "no-store" });
  },
  listParticipations(filters: import('@/types/participations').ParticipationFilters = {}, signal?: AbortSignal) {
    return request<{items: import('@/types/participations').ProgramParticipation[]; nextCursor: string | null}>(`/api/admin/participations${toQueryString(filters)}`, { signal, cache: "no-store" });
  },
  getParticipation(id: string, signal?: AbortSignal) {
    return request<import('@/types/participations').ProgramParticipation>(`/api/admin/participations/${encodeURIComponent(id)}`, { signal });
  },
  moderateParticipation(id: string, input: import('@/types/participations').ParticipationModeration, signal?: AbortSignal) {
    return request<import('@/types/participations').ProgramParticipation>(`/api/admin/participations/${encodeURIComponent(id)}/moderation`, {method: 'PATCH', body: JSON.stringify(input), signal});
  },
  listPolls(filters: { programId?: string; state?: string; after?: string; q?: string; edition?: string } = {}, signal?: AbortSignal) {
    return request<{ items: import('@/types/polls').Poll[]; nextCursor: string | null }>(`/api/admin/polls${toQueryString(filters)}`, { signal, cache: "no-store" });
  },
  getPoll(id: string, signal?: AbortSignal) { return request<import('@/types/polls').Poll>(`/api/admin/polls/${encodeURIComponent(id)}`, { signal, cache: "no-store" }); },
  createPoll(programId: string, input: import('@/types/polls').PollInput) {
    return request<import('@/types/polls').Poll>(`/api/admin/programs/${encodeURIComponent(programId)}/polls`, { method: 'POST', body: JSON.stringify(input) });
  },
  updatePoll(id: string, input: import('@/types/polls').PollInput & { version: number }) {
    return request<import('@/types/polls').Poll>(`/api/admin/polls/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(input) });
  },
  transitionPoll(id: string, action: import('@/types/polls').PollAction, version: number) {
    return request<import('@/types/polls').Poll>(`/api/admin/polls/${encodeURIComponent(id)}/${action}`, { method: 'POST', body: JSON.stringify({ version }) });
  },
  pollResults(id: string, signal?: AbortSignal) { return request<import('@/types/polls').PollResults>(`/api/admin/polls/${encodeURIComponent(id)}/results`, { signal, cache: "no-store" }); },
  publishPollPublic(id: string) {
    return request<unknown>(`/api/admin/polls/${encodeURIComponent(id)}/publish-public`, { method: 'POST' });
  },
  getCalendarOAuthStatus(signal?: AbortSignal) {
    return request<CalendarOAuthStatus>("/api/admin/calendar-integrations/status", { signal, cache: "no-store" });
  },
  startCalendarOAuth() {
    return request<{ authorizationUrl: string; expiresInSeconds: number }>("/api/admin/calendar-integrations/oauth/start", { method: "POST" });
  },
  listCalendarPrograms(signal?: AbortSignal) {
    return request<CalendarProgram[]>("/api/admin/calendar-integrations/programs", { signal });
  },
  listCalendarSources(signal?: AbortSignal) {
    return request<CalendarSource[]>("/api/admin/calendar-integrations/sources", { signal, cache: "no-store" });
  },
  createCalendarSource(programId: string) {
    return request<{ id: string; version: number; active: boolean }>("/api/admin/calendar-integrations/sources", {
      method: "POST",
      body: JSON.stringify({ programId }),
    });
  },
  configureCalendarSourcePrograms(sourceId: string, input: { version: number; defaultProgramId: string; allowedProgramIds: string[] }) {
    return request<{ id: string; version: number; active: boolean; defaultProgramId: string }>(
      `/api/admin/calendar-integrations/sources/${encodeURIComponent(sourceId)}/programs`,
      { method: "PATCH", body: JSON.stringify(input) },
    );
  },
  setCalendarSourceActive(sourceId: string, version: number, active: boolean) {
    return request<{ id: string; version: number; active: boolean }>(
      `/api/admin/calendar-integrations/sources/${encodeURIComponent(sourceId)}`,
      { method: "PATCH", body: JSON.stringify({ version, active }) },
    );
  },
  syncCalendarSource(sourceId: string) {
    return request<CalendarSyncResult>(
      `/api/admin/calendar-integrations/sources/${encodeURIComponent(sourceId)}/sync`,
      { method: "POST" },
    );
  },
  listStagedCalendarEvents(sourceId: string, after?: string, signal?: AbortSignal) {
    return request<{ items: StagedCalendarEvent[]; nextCursor: string | null }>(
      `/api/admin/calendar-integrations/sources/${encodeURIComponent(sourceId)}/events${toQueryString({ after, limit: 50 })}`,
      { signal, cache: "no-store" },
    );
  },
  async listPollCalendar(filters: { from: string; to: string; programId?: string; state?: string; q?: string }, signal?: AbortSignal): Promise<PollCalendarResponse> {
    const items: PollCalendarResponse["items"] = [];
    let after: string | undefined;
    let page: PollCalendarResponse | undefined;
    for (let index = 0; index < 20; index++) {
      page = await request<PollCalendarResponse>(`/api/admin/calendar-integrations/calendar${toQueryString({ ...filters, after, limit: 200 })}`, { signal, cache: "no-store" });
      items.push(...page.items);
      if (!page.nextCursor) return { ...page, items, nextCursor: null };
      after = page.nextCursor;
    }
    throw new ApiError(413, "POLL_CALENDAR_LIMIT", "O período contém mais itens do que o calendário consegue carregar de uma vez.");
  },
 uploadProgramImage(file:File){const body=new FormData();body.append('file',file);return request<{id:string;imageUrl:string}>('/api/admin/programs/assets',{method:'POST',body});},
 saveProgramSlotsBatch(id:string,weekdays:number[],slot:import('@/types/programming').SlotInput){return request('/api/admin/programs/'+id+'/slots/batch',{method:'POST',body:JSON.stringify({weekdays,slot})});},
 listProgrammingOverrides(){return request<{items:import('@/types/programming').ProgrammingOverride[]}>('/api/admin/programming/overrides');},
 saveProgrammingOverride(input:import('@/types/programming').OverrideInput,id?:string){return request('/api/admin/programming/overrides'+(id?'/'+id:''),{method:id?'PATCH':'POST',body:JSON.stringify(input)});},
 programmingPublication(){return request<{enabled:boolean;publication:{revision:string;status:string;attempts:number;lastError:string|null;validUntil:string}|null}>('/api/admin/programming/publication');},
 publishProgramming(retry=false){return request<{status:string;revision?:string}>('/api/admin/programming/'+(retry?'publications/retry':'publish'),{method:'POST'});},
 programmingWeek(){return request<{items:Array<import('@/types/programming').ProgramSlot & {programId:string;programName:string}>}>('/api/admin/programming/weekly');},

  listPrograms(after?:string) { return request<{items:import('@/types/programming').RadioProgram[];nextCursor:string|null}>(`/api/admin/programs${after?'?after='+encodeURIComponent(after):''}`); },
  getProgram(id:string) { return request<import('@/types/programming').ProgramDetail>(`/api/admin/programs/${id}`); },
  saveProgram(input:Omit<import('@/types/programming').RadioProgram,'id'|'version'> & {version?:number},id?:string) { return request<import('@/types/programming').RadioProgram>(`/api/admin/programs${id?'/'+id:''}`,{method:id?'PATCH':'POST',body:JSON.stringify(input)}); },
  saveProgramSlot(id:string,input:import('@/types/programming').SlotInput,slotId?:string) {return request(`/api/admin/programs/${id}/slots${slotId?'/'+slotId:''}`,{method:slotId?'PATCH':'POST',body:JSON.stringify(input)});},
  saveProgramHost(id:string,userId:string,input:import('@/types/programming').HostInput) {return request(`/api/admin/programs/${id}/hosts/${userId}`,{method:'PUT',body:JSON.stringify(input)});},
  eligibleProgramHosts(id:string) {return request<{items:{id:string;name:string}[]}>(`/api/admin/programs/${id}/eligible-hosts`);},
  simulateProgramming(at:string) {return request<{at:string;timezone:string;current:{programId:string;name:string;source:string}|null}>(`/api/admin/programming/simulate?at=${encodeURIComponent(at)}`);},

  republishPublicConfig() {
    return request<{ syncStatus: "published" | "pending" | "disabled"; revision: string | null }>(
      "/api/admin/public-config/republish",
      { method: "POST" },
    );
  },

  getBootstrapStatus() {
    return request<BootstrapStatusResponse>("/api/admin/auth/bootstrap-status", {
      authenticated: false,
    });
  },

  bootstrapAdmin(input: BootstrapAdminInput) {
    return request<LoginResponse>("/api/admin/auth/bootstrap", {
      method: "POST",
      authenticated: false,
      body: JSON.stringify(input),
    });
  },

  login(identifier: string, password: string) {
    return request<LoginResponse>("/api/admin/auth/login", {
      method: "POST",
      authenticated: false,
      body: JSON.stringify({ identifier, password }),
    });
  },

  requestPasswordReset(email: string) {
    return request<{ message: string }>("/api/admin/auth/forgot-password", {
      method: "POST", authenticated: false, body: JSON.stringify({ email }),
    });
  },

  consumeIdentityToken(token: string, password?: string) {
    return request<void>("/api/admin/auth/identity/consume", {
      method: "POST", authenticated: false, body: JSON.stringify({ token, ...(password ? { password } : {}) }),
    });
  },

  requestEmailVerification() {
    return request<{ message: string }>("/api/admin/auth/email-verification/request", { method: "POST" });
  },

  reauthenticate(password: string) {
    return request<void>("/api/admin/auth/reauthenticate", { method: "POST", body: JSON.stringify({ password }) });
  },

  listAdminUsers(params: { q?: string; status?: "active" | "inactive" | "all"; page?: number; pageSize?: number } = {}) {
    return request<AdminUserListResponse>(`/api/admin/users${toQueryString(params)}`);
  },

  getAdminUser(userId: string) {
    return request<{ user: ManagedAdminUser }>(`/api/admin/users/${userId}`);
  },

  createAdminUser(input: { name: string; email: string; phone?: string | null; roleIds: string[] }) {
    return request<{ user: ManagedAdminUser; deliveryStatus: string }>("/api/admin/users", { method: "POST", body: JSON.stringify(input) });
  },

  updateAdminUser(userId: string, input: { name?: string; email?: string; phone?: string | null; active?: boolean; roleIds?: string[]; version: number }) {
    return request<{ user: ManagedAdminUser; emailDeliveryStatus?: string }>(`/api/admin/users/${userId}`, { method: "PATCH", body: JSON.stringify(input) });
  },

  resendAdminInvitation(userId: string) {
    return request<{ deliveryStatus: string }>(`/api/admin/users/${userId}/invitation/resend`, { method: "POST" });
  },

  updateAdminOverrides(userId: string, overrides: Array<{ permissionKey: string; effect: "ALLOW" | "DENY"; scopeType?: AdminAccessScope; departmentId?: string | null; reason: string }>) {
    return request<void>(`/api/admin/users/${userId}/overrides`, { method: "PUT", body: JSON.stringify({ overrides }) });
  },

  requestAdminPasswordReset(userId: string, reason: string) {
    return request<{ deliveryStatus: string }>(`/api/admin/users/${userId}/password-reset`, { method: "POST", body: JSON.stringify({ reason }) });
  },

  revokeAdminSession(userId: string, sessionId: string) {
    return request<void>(`/api/admin/users/${userId}/sessions/${sessionId}`, { method: "DELETE" });
  },

  listAdminRoles() {
    return request<{ items: ManagedAdminRole[] }>("/api/admin/roles");
  },

  createAdminRole(input: { key: string; name: string; description?: string | null; grants: Array<{ permissionKey: string; scopeType: AdminAccessScope; departmentId?: string | null }> }) {
    return request<ManagedAdminRole>("/api/admin/roles", { method: "POST", body: JSON.stringify(input) });
  },

  updateAdminRole(roleId: string, input: { name: string; description?: string | null; version: number; grants: Array<{ permissionKey: string; scopeType: AdminAccessScope; departmentId?: string | null }> }) {
    return request<ManagedAdminRole>(`/api/admin/roles/${roleId}`, { method: "PATCH", body: JSON.stringify(input) });
  },

  deleteAdminRole(roleId: string) {
    return request<void>(`/api/admin/roles/${roleId}`, { method: "DELETE" });
  },

  listAdminPermissions() {
    return request<{ items: AdminPermissionCatalogItem[] }>("/api/admin/permissions");
  },

  me() {
    return request<{ user: AdminUser }>("/api/admin/auth/me");
  },

  logout() {
    return request<void>("/api/admin/auth/logout", { method: "POST" });
  },

  listCampaigns(filters: CampaignFilters = {}) {
    return request<{ items: Campaign[] }>(`/api/admin/campaigns${toQueryString(filters)}`);
  },

  listCampaignPlacements() {
    return request<{ items: CampaignPlacement[] }>(
      "/api/admin/campaigns/placements/list",
    );
  },

  createCampaign(input: CampaignInput) {
    return request<Campaign>("/api/admin/campaigns", {
      method: "POST",
      body: JSON.stringify(input),
    });
  },

  updateCampaign(id: string, input: Partial<CampaignInput>) {
    return request<Campaign>(`/api/admin/campaigns/${id}`, {
      method: "PUT",
      body: JSON.stringify(input),
    });
  },

  publishCampaign(id: string, placementKey = "institutional_modal") {
    return request<{ placementKey: string; campaignId: string; version: number }>(
      `/api/admin/campaigns/${id}/publish`,
      {
        method: "POST",
        body: JSON.stringify({ placementKey }),
      },
    );
  },

  getSweepstakeStatus(campaignId: string) {
    return request<SweepstakeStatusResponse>(
      `/api/admin/sweepstakes/${campaignId}/status`,
    );
  },

  drawSweepstake(campaignId: string, requestToken: string) {
    return request<SweepstakeDrawResponse>(
      `/api/admin/sweepstakes/${campaignId}/draw`,
      {
        method: "POST",
        headers: { "Idempotency-Key": requestToken },
      },
    );
  },

  redrawSweepstake(
    campaignId: string,
    previousDrawId: string,
    requestToken: string,
  ) {
    return request<SweepstakeDrawResponse>(
      `/api/admin/sweepstakes/${campaignId}/redraw`,
      {
        method: "POST",
        headers: { "Idempotency-Key": requestToken },
        body: JSON.stringify({ previousDrawId }),
      },
    );
  },

  listHeaderAdvertisements(signal?: AbortSignal) {
    return request<HeaderAdvertisementListResponse>("/api/admin/header-advertisements", { signal, cache: "no-store" });
  },
  createHeaderAdvertisement(input: HeaderAdvertisementCreateInput) {
    return request<HeaderAdvertisementSaveResponse>("/api/admin/header-advertisements", { method: "POST", body: JSON.stringify(input), cache: "no-store" });
  },
  updateHeaderAdvertisement(id: string, input: Omit<HeaderAdvertisementDraft, "id">) {
    return request<HeaderAdvertisementSaveResponse>(`/api/admin/header-advertisements/${encodeURIComponent(id)}`, { method: "PUT", body: JSON.stringify(input), cache: "no-store" });
  },
  deleteHeaderAdvertisement(id: string) {
    return request<{ draftRevision: number }>(`/api/admin/header-advertisements/${encodeURIComponent(id)}`, { method: "DELETE", cache: "no-store" });
  },
  reorderHeaderAdvertisements(orderedIds: string[]) {
    return request<{ draftRevision: number }>("/api/admin/header-advertisements/reorder", { method: "PUT", body: JSON.stringify({ orderedIds }), cache: "no-store" });
  },
  uploadHeaderAdvertisementAsset(file: File, variant: "desktop" | "mobile") {
    const body = new FormData();
    body.append("file", file);
    return request<HeaderAdvertisementAsset>(`/api/admin/header-advertisements/assets?variant=${variant}`, { method: "POST", body, cache: "no-store" });
  },
  publishHeaderAdvertisements(expectedDraftRevision: number) {
    return request<HeaderAdvertisementPublishResponse>("/api/admin/header-advertisements/publish", { method: "POST", body: JSON.stringify({ expectedDraftRevision }), cache: "no-store" });
  },
  async getHeaderAdvertisementPreview(id: string, variant: "desktop" | "mobile") {
    const token = getAccessToken();
    const response = await fetch(`${API_URL}/api/admin/header-advertisements/${encodeURIComponent(id)}/preview/${variant}`, {
      cache: "no-store", headers: { Accept: "image/webp", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    });
    if (response.status === 401) window.dispatchEvent(new Event(UNAUTHORIZED_EVENT));
    if (!response.ok) throw new ApiError(response.status, "HEADER_ADVERTISEMENT_PREVIEW_FAILED", "Não foi possível carregar a prévia da arte.");
    return response.blob();
  },

  listInstitutionalBanners() {
    return request<{ items: InstitutionalBanner[]; capabilities?: { primaryBanner: boolean } }>(
      "/api/admin/institutional-banners?placement=home_hero",
    );
  },


  uploadInstitutionalBannerAsset(file: File) {
    const body = new FormData();
    body.append("file", file);
    return request<InstitutionalBannerAsset>("/api/admin/institutional-banners/assets", {
      method: "POST",
      body,
    });
  },

  createInstitutionalBanner(input: InstitutionalBannerInput) {
    return request<InstitutionalBanner>("/api/admin/institutional-banners", {
      method: "POST",
      body: JSON.stringify(input),
    });
  },

  updateInstitutionalBanner(id: string, input: Partial<InstitutionalBannerInput>) {
    return request<InstitutionalBanner>("/api/admin/institutional-banners/" + id, {
      method: "PUT",
      body: JSON.stringify(input),
    });
  },

  setInstitutionalBannerActive(id: string, active: boolean) {
    return request<InstitutionalBanner>(
      "/api/admin/institutional-banners/" + id + (active ? "/activate" : "/deactivate"),
      { method: "POST" },
    );
  },

  reorderInstitutionalBanners(orderedIds: string[]) {
    return request<void>("/api/admin/institutional-banners/reorder", {
      method: "PUT",
      body: JSON.stringify({ placementKey: "home_hero", orderedIds }),
    });
  },

  deleteInstitutionalBanner(id: string) {
    return request<void>("/api/admin/institutional-banners/" + id, { method: "DELETE" });
  },

  listRegistrations(filters: RegistrationFilters) {
    return request<PaginatedResponse<RegistrationListItem>>(
      `/api/admin/listener-registrations${toQueryString(filters)}`,
    );
  },

  getRegistration(id: string) {
    return request<RegistrationDetail>(
      `/api/admin/listener-registrations/${id}`,
    );
  },

  exportRegistrations(
    format: "csv" | "xlsx",
    filters: Omit<RegistrationFilters, "page" | "pageSize">,
  ) {
    const query = toQueryString({ ...filters, format });
    return download(
      `/api/admin/listener-registrations/export${query}`,
      `cadastros-radio88.${format}`,
    );
  },

  listFeedCategories() {
    return request<{ items: EditorialCategory[] }>("/api/admin/feed/categories");
  },

  createFeedCategory(input: { name: string; slug: string }) {
    return request<EditorialCategory>("/api/admin/feed/categories", { method: "POST", body: JSON.stringify(input) });
  },

  updateFeedCategory(id: string, input: Partial<{ name: string; slug: string; active: boolean }>) {
    return request<EditorialCategory>(`/api/admin/feed/categories/${id}`, { method: "PATCH", body: JSON.stringify(input) });
  },

  listFeedPosts(params: { page?: number; pageSize?: number; status?: "draft" | "published" | "archived" | "all"; q?: string; categoryId?: string } = {}) {
    return request<{ items: EditorialPost[]; page: number; pageSize: number; total: number }>(`/api/admin/feed/posts${toQueryString(params)}`);
  },

  getFeedPost(id: string) {
    return request<EditorialPost>(`/api/admin/feed/posts/${id}`);
  },

  createFeedDraft(revision: EditorialRevisionInput) {
    return request<{ id: string; revisionId: string; revisionNumber: number }>("/api/admin/feed/posts", {
      method: "POST",
      body: JSON.stringify({ revision }),
    });
  },

  updateFeedDraft(postId: string, expectedVersion: number, revision: EditorialRevisionInput) {
    return request<{ id: string; revisionId: string; revisionNumber: number }>(`/api/admin/feed/posts/${postId}`, {
      method: "PATCH",
      body: JSON.stringify({ expectedVersion, revision }),
    });
  },

  listFeedAssets(params: { page?: number; pageSize?: number } = {}) {
    return request<{ items: EditorialMediaAsset[]; page: number; pageSize: number }>(`/api/admin/feed/assets${toQueryString(params)}`);
  },

  getFeedAssetPreview(id: string) {
    return request<EditorialMediaPreview>(`/api/admin/feed/assets/${id}/preview`);
  },
  getCurrentFeedRelease() {
    return request<{ release: { id: string; status: string } | null }>("/api/admin/feed/releases/current");
  },

  publishFeedPost(postId: string, revisionId: string) {
    const idempotencyKey = crypto.randomUUID();
    return request<{ releaseId: string; status: string; duplicate: boolean }>(`/api/admin/feed/posts/${postId}/publish`, {
      method: "POST",
      headers: { "Idempotency-Key": idempotencyKey },
      body: JSON.stringify({ revisionId, idempotencyKey }),
    });
  },

  async uploadFeedAsset(file: File, mediaType: "image" | "gif" | "video", onProgress?: (progress: number) => void, signal?: AbortSignal) {
    const digest = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
    const checksumSha256 = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
    const upload = await request<{ asset: EditorialMediaAsset; uploadUrl: string; requiredHeaders: Record<string, string> }>("/api/admin/feed/assets/uploads", {
      method: "POST",
      body: JSON.stringify({ mediaType, mimeType: file.type, byteSize: file.size, filename: file.name, checksumSha256 }),
    });
    await new Promise<void>((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      const abort = () => xhr.abort();
      xhr.open("PUT", upload.uploadUrl);
      xhr.withCredentials = false;
      for (const [name, value] of Object.entries(upload.requiredHeaders)) xhr.setRequestHeader(name, value);
      xhr.upload.onprogress = (event) => {
        if (event.lengthComputable) onProgress?.(Math.round((event.loaded / event.total) * 100));
      };
      xhr.onload = () => {
        signal?.removeEventListener("abort", abort);
        if (xhr.status >= 200 && xhr.status < 300) resolve();
        else reject(new ApiError(xhr.status, "FEED_UPLOAD_FAILED", "Não foi possível enviar a mídia ao armazenamento privado de Preview."));
      };
      xhr.onerror = () => {
        signal?.removeEventListener("abort", abort);
        reject(new ApiError(0, "FEED_UPLOAD_CORS_OR_NETWORK", "O envio ao R2 falhou. Verifique o CORS do bucket privado para a origem deste painel e tente novamente."));
      };
      xhr.onabort = () => {
        signal?.removeEventListener("abort", abort);
        reject(new ApiError(0, "FEED_UPLOAD_ABORTED", "O envio da mídia foi cancelado."));
      };
      if (signal?.aborted) {
        reject(new ApiError(0, "FEED_UPLOAD_ABORTED", "O envio da mídia foi cancelado."));
        return;
      }
      signal?.addEventListener("abort", abort, { once: true });
      xhr.send(file);
    });
    onProgress?.(100);
    return request<EditorialMediaAsset>(`/api/admin/feed/assets/${upload.asset.id}/complete`, { method: "POST" });
  },

  archiveFeedPost(postId: string, revisionId: string) {
    const idempotencyKey = crypto.randomUUID();
    return request<{ releaseId: string; status: string; duplicate: boolean }>(`/api/admin/feed/posts/${postId}/archive`, {
      method: "POST",
      body: JSON.stringify({ revisionId, idempotencyKey }),
    });
  },

  checkFeedRelease(releaseId: string) {
    return request<{ id: string; status: string; live: boolean }>(`/api/admin/feed/releases/${releaseId}/check`, { method: "POST" });
  },

  getFeedRelease(releaseId: string) {
    return request<{ id: string; status: string; errorCode?: string | null; updatedAt: string }>(`/api/admin/feed/releases/${releaseId}`);
  },

  retryFeedRelease(releaseId: string) {
    return request<{ releaseId: string; status: string }>(`/api/admin/feed/releases/${releaseId}/retry`, { method: "POST" });
  },
};

export { API_URL, toQueryString };
