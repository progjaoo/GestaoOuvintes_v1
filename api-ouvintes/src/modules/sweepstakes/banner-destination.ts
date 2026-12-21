import { sweepstakeDestination } from './read-model.js';
import { AppError } from '../../lib/errors.js';
export async function validateSweepstakeBanner(action: {
    actionType: string;
    sweepstakeId?: string | null;
}) {
    if (action.actionType === 'sweepstake_page' && (!action.sweepstakeId || !await sweepstakeDestination(action.sweepstakeId)))
        throw new AppError(422, 'SWEEPSTAKE_NOT_PUBLISHED', 'Escolha um sorteio publicado.');
}
export async function resolveSweepstakeBanners<T extends {
    actionType: string;
    sweepstakeId?: string | null;
    scrollToEntry?: boolean;
    destinationUrl?: string | null;
}>(items: T[]) {
    const result: (T & {
        publicPath?: string;
    })[] = [];
    for (const item of items) {
        if (item.actionType !== 'sweepstake_page') {
            result.push(item);
            continue;
        }
        if (!item.sweepstakeId)
            continue;
        const path = await sweepstakeDestination(item.sweepstakeId);
        if (path)
            result.push({
                ...item, publicPath: path, destinationUrl: path + (item.scrollToEntry ? '#inscricao' : ''), openInNewTab: false
            });
    }
    return result;
}
