import { describe, expect, it } from 'vitest';
import { summarizeCalendarAutomation } from '../../src/services/calendar-sync-outcome.js';

const success = {
  scanned: 10,
  changed: 4,
  pending: 1,
  canceled: 0,
  skippedPast: 0,
  publication: { scheduled: 3, alreadyLinked: 2, canceled: 0, needsReview: 1, failed: 0 },
  readOnly: true as const,
};

describe('summarizeCalendarAutomation', () => {
  it('reports completed only when all sources finish cleanly', () => {
    expect(summarizeCalendarAutomation([success], 0)).toMatchObject({ status: 'completed', applied: 3, failures: 0 });
  });

  it('keeps cursor recovery distinct from completed sync', () => {
    expect(summarizeCalendarAutomation([{ ...success, fullSyncRequired: true }], 0))
      .toMatchObject({ status: 'resync_required', failures: 0 });
  });

  it('reports materialization errors as partial even after the Google read completes', () => {
    const partial = { ...success, publication: { ...success.publication, failed: 1 } };
    expect(summarizeCalendarAutomation([partial], 0)).toMatchObject({ status: 'partial', failures: 1 });
  });

  it('reports all-source read failures as failed and mixed results as partial', () => {
    expect(summarizeCalendarAutomation([], 1)).toMatchObject({ status: 'failed', failures: 1 });
    expect(summarizeCalendarAutomation([success], 1)).toMatchObject({ status: 'partial', failures: 1 });
  });
});
