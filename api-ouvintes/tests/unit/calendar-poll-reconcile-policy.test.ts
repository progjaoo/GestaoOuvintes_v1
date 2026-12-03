import { describe, expect, it } from 'vitest';
import { decideCalendarReconciliation, type CalendarReconcileInput } from '../../src/services/calendar-poll-reconcile-policy.js';

const base: CalendarReconcileInput = {
  hasLink: true,
  eventCanceled: false,
  validPayload: true,
  pollState: 'scheduled',
  hasResponses: false,
  manuallyChanged: false,
  targetEditionValid: true,
  sameProgram: true,
  future: true,
  contentChanged: true,
  editionChanged: false,
  targetEditionOccupied: false,
  externalState: 'active',
};

describe('decideCalendarReconciliation', () => {
  it('refreshes future scheduled polls with unchanged local data even at the current parser revision', () => {
    expect(decideCalendarReconciliation(base)).toBe('refresh');
  });

  it('reschedules a safe poll to another valid edition of the same program', () => {
    expect(decideCalendarReconciliation({ ...base, contentChanged: false, editionChanged: true })).toBe('reschedule');
  });

  it.each([
    [{ ...base, pollState: 'published' as const }, 'review'],
    [{ ...base, hasResponses: true }, 'review'],
    [{ ...base, manuallyChanged: true }, 'review'],
    [{ ...base, sameProgram: false }, 'review'],
    [{ ...base, targetEditionValid: false }, 'review'],
    [{ ...base, editionChanged: true, targetEditionOccupied: true }, 'review'],
    [{ ...base, externalState: 'review' as const }, 'review'],
  ] as const)('sends protected or conflicting changes to review', (input, expected) => {
    expect(decideCalendarReconciliation(input)).toBe(expected);
  });

  it('never reopens a manually closed poll when the source event is restored', () => {
    expect(decideCalendarReconciliation({ ...base, pollState: 'closed', eventCanceled: false })).toBe('preserve');
  });

  it('creates only a new valid, unoccupied calendar item and cancels only linked open polls', () => {
    expect(decideCalendarReconciliation({ ...base, hasLink: false, contentChanged: false })).toBe('create');
    expect(decideCalendarReconciliation({ ...base, hasLink: false, targetEditionOccupied: true })).toBe('review');
    expect(decideCalendarReconciliation({ ...base, eventCanceled: true })).toBe('cancel');
    expect(decideCalendarReconciliation({ ...base, hasLink: false, eventCanceled: true })).toBe('preserve');
  });

  it('does not automatically change a non-future scheduled poll', () => {
    expect(decideCalendarReconciliation({ ...base, future: false })).toBe('preserve');
  });
});
