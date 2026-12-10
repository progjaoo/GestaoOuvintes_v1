import type { Pagination } from "@/types/api";

export type ListenerOrigin = "web" | "expo_ios" | "expo_android" | "legacy";
export type ListenerAccountStatus = "verified" | "pending" | "legacy";

export interface ListenerProfile {
  id: string;
  name: string;
  neighborhood: string;
  city: string;
  status: string;
  createdAt: string;
  origin: ListenerOrigin;
  accountStatus: ListenerAccountStatus;
  email: string | null;
  phone: string | null;
  cpfMasked: string | null;
  participationsCount: number;
}

export interface ListenerFilters {
  page: number;
  pageSize: number;
  q?: string;
  city?: string;
  origin?: ListenerOrigin;
  accountStatus?: ListenerAccountStatus;
}

export interface ListenerListResponse {
  data: ListenerProfile[];
  pagination: Pagination;
}

export interface ListenerDetailResponse {
  profile: ListenerProfile;
  participationsPagination?: Pagination;
  participations: Array<{
    id: string;
    campaignName: string;
    status: string;
    createdAt: string;
    source: string;
  }>;
  /** Identified messages from radio_poll_submission, not all poll votes. */
  pollParticipationsCount: number;
}
