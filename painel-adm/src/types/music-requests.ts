export type MusicRequestStatus = 'received' | 'reviewing' | 'attended' | 'not_attended';

export interface MusicRequest {
  id: string;
  receipt: string;
  songTitle: string;
  artist: string;
  message: string | null;
  programName: string | null;
  status: MusicRequestStatus;
  createdAt: string;
  name: string;
  neighborhood: string;
  city: string;
}

export interface MusicRequestListResponse {
  items: MusicRequest[];
  page: number;
  pageSize: number;
  total: number;
}

export interface MusicRequestPolicy {
  requestsPerWindow: number;
  windowSeconds: number;
  updatedAt: string | null;
}

export interface MusicRequestHandoffPreview {
  text: string;
  count: number;
}
