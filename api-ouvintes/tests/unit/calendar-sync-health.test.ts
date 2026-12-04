import { describe, expect, it } from 'vitest';
import { deriveCalendarHealth } from '../../src/services/calendar-sync-health.js';

const now = new Date('2026-12-03T15:00:00.000Z');
const healthy = {
  connected: true,
  syncState: 'completed' as const,
  lastAttemptAt: '2026-12-03T14:55:00.000Z',
  lastSuccessfulReadAt: '2026-12-03T14:55:00.000Z',
  lastAppliedAt: '2026-12-03T14:55:00.000Z',
  lastErrorCode: null,
  leaseUntil: null,
};

describe('deriveCalendarHealth', () => {
  it('does not call saved credentials healthy before a successful read', () => {
    expect(deriveCalendarHealth({ ...healthy, lastSuccessfulReadAt: null, lastAppliedAt: null }, now))
      .toMatchObject({ connectionState: 'unverified', syncState: 'never' });
  });

  it('requires reconnection only for an explicit sanitized OAuth rejection', () => {
    expect(deriveCalendarHealth({ ...healthy, lastErrorCode: 'CALENDAR_RECONNECT_REQUIRED' }, now))
      .toMatchObject({ connectionState: 'reconnect_required', syncState: 'failed' });
    expect(deriveCalendarHealth({ ...healthy, lastErrorCode: 'oauth body: access token leaked' }, now).lastErrorCode)
      .toBe('SYNC_FAILED');
  });

  it('keeps transient provider errors distinct from rejected credentials', () => {
    expect(deriveCalendarHealth({ ...healthy, lastErrorCode: 'CALENDAR_READ_THROTTLED' }, now))
      .toMatchObject({ connectionState: 'healthy', syncState: 'failed', lastErrorCode: 'CALENDAR_READ_THROTTLED' });
  });

  it('does not advance successful read time when a cursor requires a full resync', () => {
    const result = deriveCalendarHealth({ ...healthy, syncState: 'resync_required', lastErrorCode: 'CALENDAR_SYNC_TOKEN_EXPIRED' }, now);
    expect(result).toMatchObject({ syncState: 'resync_required', lastSuccessfulReadAt: healthy.lastSuccessfulReadAt });
  });

  it('marks a successful read stale after ten minutes', () => {
    expect(deriveCalendarHealth({ ...healthy, lastSuccessfulReadAt: '2026-12-03T14:49:00.000Z' }, now).syncState)
      .toBe('stale');
  });

  it('reports an active lease as running and an expired lease as failed', () => {
    expect(deriveCalendarHealth({ ...healthy, syncState: 'running', leaseUntil: '2026-12-03T15:01:00.000Z' }, now).syncState)
      .toBe('running');
    expect(deriveCalendarHealth({ ...healthy, syncState: 'running', leaseUntil: '2026-12-03T14:59:00.000Z' }, now))
      .toMatchObject({ syncState: 'failed', lastErrorCode: 'CALENDAR_LEASE_EXPIRED' });
  });
});
