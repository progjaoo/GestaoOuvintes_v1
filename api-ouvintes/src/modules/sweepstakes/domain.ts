import type { SweepstakeDraft } from '../../schemas/sweepstake-editorial.js';
import { AppError } from '../../lib/errors.js';
export const material = (d: SweepstakeDraft) => {
    const { cover, gallery, ...fields } = d;
    return Object.fromEntries(Object.entries(fields).sort(([a], [b]) => a.localeCompare(b)));
};
export function assertMaterialUnchanged(before: SweepstakeDraft, next: SweepstakeDraft, frozen: boolean) {
    if (frozen && JSON.stringify(material(before)) !== JSON.stringify(material(next)))
        throw new AppError(409, 'SWEEPSTAKE_MATERIAL_FROZEN', 'Condicoes e textos congelados apos a primeira inscricao.');
}
export function assertPublishable(d: SweepstakeDraft) {
    if (!d.cover || !d.startsAt || !d.endsAt || d.regulation.length < 20 || !d.description || !d.prizeDescription)
        throw new AppError(422, 'SWEEPSTAKE_INCOMPLETE', 'Complete capa, periodo, descricao, premio e regulamento.');
}
export function entriesState(status: string, starts: Date | string | null, ends: Date | string | null, now = Date.now()) {
    if (status === 'closed' || (ends && new Date(ends).getTime() <= now))
        return 'closed';
    if (status === 'paused')
        return 'paused';
    if (status === 'draft')
        return 'draft';
    return starts && new Date(starts).getTime() > now ? 'upcoming' : 'open';
}
