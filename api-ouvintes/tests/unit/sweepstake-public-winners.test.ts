import { describe, expect, it, vi } from 'vitest';
import { confirmedSweepstakeWinners } from '../../src/modules/sweepstakes/public-winners.js';
describe('public sweepstake winners', () => {
  it('projects only name and public registration code, preserving large codes', async () => {
    const query = vi.fn().mockResolvedValue({ rows: [{ name: 'Pessoa de Teste', registration_number: '9007199254740993', receipt: 'private', phone: 'private' }] });
    expect(await confirmedSweepstakeWinners({ query } as never, 'campaign')).toEqual([{ name: 'Pessoa de Teste', registrationNumber: '9007199254740993' }]);
    expect(query).toHaveBeenCalledWith(expect.stringContaining("a.external_status='approved' AND a.document_status='approved'"), ['campaign']);
    const sql = query.mock.calls[0]![0];
    expect(sql).toContain("a.lifecycle='active'");
    expect(sql).toContain('p.deleted_at IS NULL');
    expect(sql).toContain('newer.sequence>d.sequence');
  });
  it('does not invent winners before confirmation', async () => {
    const query = vi.fn().mockResolvedValue({ rows: [] });
    expect(await confirmedSweepstakeWinners({ query } as never, 'campaign')).toEqual([]);
  });
});
