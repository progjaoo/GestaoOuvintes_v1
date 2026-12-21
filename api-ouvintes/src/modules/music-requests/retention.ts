import { pool } from '../../database/client.js';

export const MUSIC_REQUEST_RETENTION_DAYS = 90;
const DAY_IN_MS = 24 * 60 * 60 * 1000;

type RetentionExecutor = {
  query: (text: string, values?: unknown[]) => Promise<{ rowCount: number | null }>;
};

export function getMusicRequestRetentionCutoff(now = new Date()): Date {
  return new Date(now.getTime() - MUSIC_REQUEST_RETENTION_DAYS * DAY_IN_MS);
}

export async function purgeExpiredMusicRequests(
  executor: RetentionExecutor = pool,
  now = new Date(),
): Promise<{ retentionDays: number; deletedCount: number }> {
  const cutoff = getMusicRequestRetentionCutoff(now);
  const result = await executor.query(
    'DELETE FROM music_request WHERE created_at < $1::timestamptz',
    [cutoff],
  );
  return { retentionDays: MUSIC_REQUEST_RETENTION_DAYS, deletedCount: result.rowCount ?? 0 };
}
