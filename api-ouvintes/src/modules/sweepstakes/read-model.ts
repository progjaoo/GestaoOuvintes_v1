import type { PoolClient } from 'pg';
import { pool } from '../../database/client.js';
import { env } from '../../config/env.js';
import { AppError } from '../../lib/errors.js';
import { sweepstakeDraft, type SweepstakeDraft } from '../../schemas/sweepstake-editorial.js';
import { entriesState } from './domain.js';
import { frozen } from './repository.js';
import { confirmedSweepstakeWinners } from './public-winners.js';
export const pagePath = (slug: string) => '/sorteio-' + slug;
export async function assetView(c: PoolClient, ref: SweepstakeDraft['cover']) {
    if (!ref)
        return null;
    const r = (await c.query("SELECT s.renditions,m.id,m.width,m.height FROM sweepstake_asset s JOIN media_asset m ON m.id=s.asset_id WHERE s.asset_id=$1 AND m.status='ready'", [ref.assetId])).rows[0];
    if (!r)
        throw new AppError(422, 'MEDIA_NOT_READY', 'Imagem processada indisponivel.');
    return {
        id: r.id, url: r.renditions.at(-1).url, width: r.width, height: r.height, variants: r.renditions, altText: ref.altText, focalX: ref.focalX, focalY: ref.focalY
    };
}
export async function editorialRow(c: PoolClient, id: string) {
    return (await c.query(`SELECT s.*,r.content,r.rule_version,r.version AS revision,p.active AS published,p.revision_id AS published_id,
 (SELECT canonical.path FROM sweepstake_route_alias canonical WHERE canonical.campaign_id=s.campaign_id AND canonical.canonical) AS public_path,
 c.status AS campaign_status,c.slug AS enrollment_slug,c.starts_at,c.ends_at
 FROM sweepstake_profile s JOIN campaign c ON c.id=s.campaign_id LEFT JOIN sweepstake_page_revision r ON r.id=s.current_revision_id
 LEFT JOIN sweepstake_publication p ON p.campaign_id=s.campaign_id WHERE s.campaign_id=$1`, [id])).rows[0];
}
export async function adminDTO(c: PoolClient, id: string) {
    const r = await editorialRow(c, id);
    if (!r)
        throw new AppError(404, 'SWEEPSTAKE_NOT_FOUND', 'Sorteio nao encontrado.');
    const draft = sweepstakeDraft.parse(r.content);
    return {
        id, version: r.version, currentRevision: r.revision, campaignStatus: r.campaign_status, state: r.archived ? 'archived' : r.published ? 'published' : r.published_id ? 'unpublished' : 'draft', publicPath: r.public_path ?? null, entriesState: entriesState(r.campaign_status, draft.startsAt, draft.endsAt), frozen: await frozen(c, id), ruleVersion: r.rule_version ?? null, draft, cover: await assetView(c, draft.cover), gallery: await Promise.all(draft.gallery.map(v => assetView(c, v))), publishedRevision: r.published_id ? (await c.query('SELECT version FROM sweepstake_page_revision WHERE id=$1', [r.published_id])).rows[0].version : null, createdAt: r.created_at.toISOString(), updatedAt: r.updated_at.toISOString()
    };
}
export async function publishedDTO(c: PoolClient, id: string, alias?: string) {
    const r = (await c.query(`SELECT c.slug AS enrollment_slug,c.status,c.archived_at,pub.revision_id,r.content,r.rule_version,
 rt.path AS public_path,(pol.enrollment_enabled AND pub.revision_id=s.current_revision_id AND r.rule_version=pol.current_version) AS enrollment_enabled FROM sweepstake_publication pub JOIN sweepstake_profile s ON s.campaign_id=pub.campaign_id
 JOIN campaign c ON c.id=s.campaign_id JOIN sweepstake_page_revision r ON r.id=pub.revision_id
 JOIN sweepstake_route_alias rt ON rt.campaign_id=s.campaign_id AND rt.canonical
 JOIN promotion_policy pol ON pol.campaign_id=s.campaign_id WHERE s.campaign_id=$1 AND NOT s.archived AND pub.active AND c.archived_at IS NULL`, [id])).rows[0];
    if (!r)
        throw new AppError(404, 'SWEEPSTAKE_NOT_FOUND', 'Pagina indisponivel.');
    const d = sweepstakeDraft.parse(r.content);
    const state = entriesState(r.status, d.startsAt, d.endsAt);
    return {
        winners: await confirmedSweepstakeWinners(c, id), slug: d.slug, title: d.title, summary: d.summary, description: d.description, prizeDescription: d.prizeDescription, publicPath: r.public_path, cover: await assetView(c, d.cover), gallery: await Promise.all(d.gallery.map(v => assetView(c, v))), startsAt: d.startsAt, endsAt: d.endsAt, entriesState: state === 'draft' ? 'paused' : state, enrollmentEnabled: env.LISTENER_PROMOTIONS_ENABLED && env.LISTENER_ACCOUNTS_ENABLED && r.enrollment_enabled && state === 'open', winnerCount: d.winnerCount, alternateCount: d.alternateCount, ruleVersion: r.rule_version, regulation: d.regulation, externalRequirements: d.externalRequirements, privacyNoticeUrl: d.privacyNoticeUrl, termsUrl: d.termsUrl, enrollmentSlug: r.enrollment_slug, redirectTo: alias && alias !== r.public_path ? r.public_path : null
    };
}
export async function resolvePublicSweepstake(slug: string) {
    if (!env.SWEEPSTAKES_ENABLED)
        throw new AppError(404, 'SWEEPSTAKE_NOT_FOUND', 'Pagina indisponivel.');
    const c = await pool.connect();
    try {
        const route = (await c.query('SELECT campaign_id FROM sweepstake_route_alias WHERE path=$1', [pagePath(slug)])).rows[0];
        if (!route)
            throw new AppError(404, 'SWEEPSTAKE_NOT_FOUND', 'Pagina indisponivel.');
        return await publishedDTO(c, route.campaign_id, pagePath(slug));
    }
    finally {
        c.release();
    }
}
export async function sweepstakeDestination(id: string) {
    if (!env.SWEEPSTAKES_ENABLED)
        return null;
    const c = await pool.connect();
    try {
        return (await publishedDTO(c, id)).publicPath;
    }
    catch (e) {
        if (e instanceof AppError && e.statusCode === 404)
            return null;
        throw e;
    }
    finally {
        c.release();
    }
}
