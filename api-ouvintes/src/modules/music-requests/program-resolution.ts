import { resolveOnAir } from '../../services/programming-resolver.js';
import type { ProgrammingSnapshot } from '../../services/programming-public-snapshot.js';

export function programNameFromSnapshot(snapshot: ProgrammingSnapshot, at: Date): string | null {
  const match = resolveOnAir({
    at,
    radioKey: snapshot.radioKey,
    slots: snapshot.slots.map((slot) => ({ ...slot, radioKey: snapshot.radioKey, active: true, programActive: true })),
    exceptions: snapshot.exceptions.map((item) => ({
      ...item, radioKey: snapshot.radioKey, active: true, programActive: item.programId !== null,
    })),
  });
  return match ? snapshot.programs.find((program) => program.id === match.programId)?.name ?? null : null;
}
