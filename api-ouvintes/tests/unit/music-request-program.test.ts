import { describe, expect, it } from 'vitest';
import { programNameFromSnapshot } from '../../src/modules/music-requests/program-resolution.js';
import type { ProgrammingSnapshot } from '../../src/services/programming-public-snapshot.js';

const snapshot: ProgrammingSnapshot = {
  schemaVersion: 1, radioKey: 'radio-88', namespace: 'test/radio-88', revision: 1,
  generatedAt: '2026-12-14T00:00:00.000Z', validUntil: '2027-01-14T00:00:00.000Z', timezone: 'America/Sao_Paulo',
  programs: [{ id: '11811111-1111-4111-8111-111111111111', name: 'Bom Dia 88', slug: 'bom-dia-88', description: '', presenters: [], imageUrl: null }],
  slots: [{ id: '11811111-1111-4111-8111-111111111112', programId: '11811111-1111-4111-8111-111111111111', weekday: 1, startMinute: 540, endMinute: 720, validFrom: '2026-01-01', validUntil: null }],
  exceptions: [],
};

describe('music request program association', () => {
  it('resolves the current program using the published Brasilia schedule', () => {
    expect(programNameFromSnapshot(snapshot, new Date('2026-12-14T14:00:00.000Z'))).toBe('Bom Dia 88');
  });

  it('returns null when there is no current program instead of trusting client input', () => {
    expect(programNameFromSnapshot(snapshot, new Date('2026-12-14T03:00:00.000Z'))).toBeNull();
  });
});
