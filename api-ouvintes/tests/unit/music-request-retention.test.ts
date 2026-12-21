import { describe, expect, it, vi } from 'vitest';
import { getMusicRequestRetentionCutoff, purgeExpiredMusicRequests } from '../../src/modules/music-requests/retention.js';

describe('music request retention', () => {
  it('expires request records 90 days after creation', () => {
    expect(getMusicRequestRetentionCutoff(new Date('2026-12-17T15:00:00.000Z')))
      .toEqual(new Date('2026-09-18T15:00:00.000Z'));
  });

  it('deletes only requests older than the cutoff and returns a count, never identifiers', async () => {
    const query = vi.fn().mockResolvedValue({ rowCount: 2 });
    const result = await purgeExpiredMusicRequests({ query }, new Date('2026-12-17T15:00:00.000Z'));

    expect(query).toHaveBeenCalledOnce();
    expect(query.mock.calls[0]?.[0]).toContain('DELETE FROM music_request');
    expect(query.mock.calls[0]?.[0]).toContain('created_at < $1::timestamptz');
    expect(query.mock.calls[0]?.[1]).toEqual([new Date('2026-09-18T15:00:00.000Z')]);
    expect(result).toEqual({ retentionDays: 90, deletedCount: 2 });
  });
});
