import type { Pagination } from './api';

export type ReceptionEntryStatus = 'eligible' | 'entered' | 'withdrawn' | 'disqualified';
export type ReceptionParticipationState = 'received' | 'reviewed' | 'selected' | 'rejected' | null;

export interface ReceptionPromotion {
  id: string;
  name: string;
  title: string;
  status: string;
  startsAt: string;
  endsAt: string | null;
  entryCount: number;
}

export interface ReceptionPromotionListResponse {
  items: ReceptionPromotion[];
  pagination: Pagination;
}

export interface ReceptionEntry {
  receipt: string;
  registrationNumber: string;
  acceptedAt: string;
  status: ReceptionEntryStatus;
  listener: { id: string; name: string | null; neighborhood: string | null; city: string | null };
}

export interface ReceptionEntryListResponse {
  items: ReceptionEntry[];
  pagination: Pagination;
}

export interface ReceptionPoll {
  id: string;
  programId: string;
  programName: string;
  question: string;
  state: 'published' | 'closed';
  startsAt: string;
  endsAt: string;
}

export interface ReceptionPollListResponse {
  items: ReceptionPoll[];
  nextCursor: string | null;
}

export interface PollHandoffSubmission {
  id: string;
  displayName: string | null;
  neighborhood: string | null;
  optionText: string | null;
  message: string | null;
  state: ReceptionParticipationState;
}

export interface PollHandoffSubmissionListResponse {
  items: PollHandoffSubmission[];
  nextCursor: string | null;
}

export interface PollHandoffPreviewResponse {
  items: PollHandoffSubmission[];
  expiresAt: string;
}
