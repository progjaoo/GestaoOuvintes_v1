const SAFE_ERROR_CODES = new Set([
  'CALENDAR_NOT_CONNECTED',
  'CALENDAR_RECONNECT_REQUIRED',
  'CALENDAR_TOKEN_REFRESH_FAILED',
  'CALENDAR_READ_FAILED',
  'CALENDAR_READ_DENIED',
  'CALENDAR_READ_THROTTLED',
  'CALENDAR_RESPONSE_INVALID',
  'CALENDAR_CURSOR_MISSING',
  'CALENDAR_EVENT_ID_MISSING',
  'CALENDAR_SYNC_TOKEN_EXPIRED',
  'CALENDAR_LEASE_EXPIRED',
  'MATERIALIZATION_PARTIAL',
  'SYNC_FAILED',
]);

export type CalendarSyncState = 'never' | 'fresh' | 'stale' | 'running' | 'partial' | 'failed' | 'resync_required';
export type CalendarConnectionState = 'not_connected' | 'unverified' | 'healthy' | 'reconnect_required';

export interface CalendarHealthInput {
  connected: boolean;
  syncState: 'never' | 'running' | 'completed' | 'partial' | 'failed' | 'resync_required';
  lastAttemptAt: Date | string | null;
  lastSuccessfulReadAt: Date | string | null;
  lastAppliedAt: Date | string | null;
  lastErrorCode: string | null;
  leaseUntil: Date | string | null;
}

export interface CalendarHealth {
  connectionState: CalendarConnectionState;
  syncState: CalendarSyncState;
  lastAttemptAt: string | null;
  lastSuccessfulReadAt: string | null;
  lastAppliedAt: string | null;
  lastErrorCode: string | null;
}

function iso(value: Date | string | null): string | null {
  if (value === null) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isFinite(date.getTime()) ? date.toISOString() : null;
}

export function sanitizeCalendarErrorCode(value: string | null): string {
  if (!value) return 'SYNC_FAILED';
  return SAFE_ERROR_CODES.has(value) ? value : 'SYNC_FAILED';
}

export function deriveCalendarHealth(input: CalendarHealthInput, now = new Date()): CalendarHealth {
  const lastSuccessfulReadAt = iso(input.lastSuccessfulReadAt);
  const lastErrorCode = input.lastErrorCode ? sanitizeCalendarErrorCode(input.lastErrorCode) : null;
  const leaseUntil = input.leaseUntil ? new Date(input.leaseUntil).getTime() : null;
  let syncState: CalendarSyncState;

  if (input.syncState === 'resync_required') syncState = 'resync_required';
  else if (input.syncState === 'partial') syncState = 'partial';
  else if (input.syncState === 'failed' || input.lastErrorCode) syncState = 'failed';
  else if (input.syncState === 'running') {
    syncState = leaseUntil !== null && leaseUntil > now.getTime() ? 'running' : 'failed';
  } else if (!lastSuccessfulReadAt) syncState = 'never';
  else if (now.getTime() - Date.parse(lastSuccessfulReadAt) > 10 * 60_000) syncState = 'stale';
  else syncState = 'fresh';

  const connectionState: CalendarConnectionState = !input.connected
    ? 'not_connected'
    : lastErrorCode === 'CALENDAR_RECONNECT_REQUIRED' || input.lastErrorCode === 'CALENDAR_RECONNECT_REQUIRED'
      ? 'reconnect_required'
      : lastSuccessfulReadAt
        ? 'healthy'
        : 'unverified';

  return {
    connectionState,
    syncState,
    lastAttemptAt: iso(input.lastAttemptAt),
    lastSuccessfulReadAt,
    lastAppliedAt: iso(input.lastAppliedAt),
    lastErrorCode: syncState === 'failed' && input.syncState === 'running' && leaseUntil !== null && leaseUntil <= now.getTime()
      ? 'CALENDAR_LEASE_EXPIRED'
      : lastErrorCode,
  };
}
