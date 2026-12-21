export interface CalendarSourceSyncResult {
  scanned: number;
  changed: number;
  pending: number;
  canceled: number;
  skippedPast: number;
  publication?: { scheduled: number; alreadyLinked: number; canceled: number; needsReview: number; failed: number };
  fullSyncRequired?: true;
}

export type CalendarAutomationStatus = 'completed' | 'partial' | 'failed' | 'resync_required';

export interface CalendarAutomationSummary {
  status: CalendarAutomationStatus;
  sources: number;
  scanned: number;
  changed: number;
  applied: number;
  pending: number;
  needsReview: number;
  failures: number;
}

export function summarizeCalendarAutomation(
  results: readonly CalendarSourceSyncResult[],
  readFailures: number,
): CalendarAutomationSummary {
  const sources = results.length + readFailures;
  const failures = readFailures + results.reduce((sum, item) => sum + (item.publication?.failed ?? 0), 0);
  const resyncRequired = results.some((item) => item.fullSyncRequired === true);
  const applied = results.reduce((sum, item) => sum + (item.publication?.scheduled ?? 0), 0);
  const needsReview = results.reduce((sum, item) => sum + (item.publication?.needsReview ?? 0), 0);
  const status: CalendarAutomationStatus = resyncRequired
    ? 'resync_required'
    : failures === 0
      ? 'completed'
      : results.length === 0
        ? 'failed'
        : 'partial';

  return {
    status,
    sources,
    scanned: results.reduce((sum, item) => sum + item.scanned, 0),
    changed: results.reduce((sum, item) => sum + item.changed, 0),
    applied,
    pending: results.reduce((sum, item) => sum + item.pending, 0),
    needsReview,
    failures,
  };
}
