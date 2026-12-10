import type { PoolClient } from 'pg';
import { pool } from '../database/client.js';
import { env } from '../config/env.js';
import { hashListenerToken } from '../lib/listener-security.js';
import { AppError } from '../lib/errors.js';
export interface PromotionPage {
    page: number;
    pageSize: number;
}
const pagination = (f: PromotionPage, total: number) => ({
    ...f, total, totalPages: Math.ceil(total / f.pageSize)
});
const iso = (v: Date | string | null): string | null => v === null ? null : new Date(v).toISOString();
export async function listPublicPromotions(filters: PromotionPage) {
    const enabled = env.LISTENER_PROMOTIONS_ENABLED && env.LISTENER_ACCOUNTS_ENABLED;
    if (!enabled)
        return {
            enabled, items: [], pagination: pagination(filters, 0)
        };
    const c = await pool.connect();
    try {
        const now = (await c.query('SELECT clock_timestamp() AS now')).rows[0].now;
        const from = `FROM campaign c JOIN promotion_policy p ON p.campaign_id=c.id
      JOIN promotion_rule r ON r.campaign_id=c.id AND r.version=p.current_version
      WHERE c.status='active' AND c.archived_at IS NULL AND p.enrollment_enabled AND (NOT EXISTS(SELECT 1 FROM sweepstake_profile s WHERE s.campaign_id=c.id) OR EXISTS(SELECT 1 FROM sweepstake_publication pub JOIN sweepstake_profile sp ON sp.campaign_id=pub.campaign_id WHERE pub.campaign_id=c.id AND pub.active AND NOT sp.archived))
      AND c.starts_at <= $1::timestamptz AND (c.ends_at IS NULL OR c.ends_at > $1::timestamptz)`;
        const total = Number((await c.query('SELECT count(*) ' + from, [now])).rows[0].count);
        const rows = (await c.query(`SELECT c.slug,c.title,r.version,
      r.winner_count,r.alternate_count,c.starts_at,c.ends_at ${from}
      ORDER BY c.starts_at DESC,c.slug ASC LIMIT $2 OFFSET $3`, [now, filters.pageSize, (filters.page - 1) * filters.pageSize])).rows;
        return {
            enabled, items: rows.map(r => ({
                slug: r.slug, title: r.title, ruleVersion: r.version,
                winnerCount: r.winner_count, alternateCount: r.alternate_count,
                startsAt: iso(r.starts_at), endsAt: iso(r.ends_at), enrollmentEnabled: true
            })), pagination: pagination(filters, total)
        };
    }
    finally {
        c.release();
    }
}
async function owner(c: PoolClient, token: string, transport: 'web' | 'native') {
    const row = (await c.query(`SELECT a.listener_profile_id AS id FROM listener_account_session s
    JOIN listener_account a ON a.id=s.account_id JOIN listener_profile p ON p.id=a.listener_profile_id
    WHERE s.token_hash=$1 AND s.transport=$2 AND s.revoked_at IS NULL AND s.expires_at>clock_timestamp()
      AND a.status='active' AND a.email_verified_at IS NOT NULL AND p.status='active' AND p.deleted_at IS NULL`, [hashListenerToken(token), transport])).rows[0];
    if (!row)
        throw new AppError(401, 'LISTENER_SESSION_INVALID', 'Entre novamente para acessar suas inscricoes.');
    return row.id as string;
}
export async function listOwnPromotionEntries(token: string, transport: 'web' | 'native', filters: PromotionPage) {
    const c = await pool.connect();
    try {
        await c.query('BEGIN');
        const profileId = await owner(c, token, transport);
        const total = Number((await c.query('SELECT count(*) FROM promotion_entry e WHERE e.listener_profile_id=$1', [profileId])).rows[0].count);
        const rows = (await c.query(`SELECT e.receipt,e.registration_number::text AS registration_number,e.accepted_at,e.rule_version,
      cp.status AS participation_status,c.id AS campaign_id,c.slug,c.title,c.status AS campaign_status,c.starts_at,c.ends_at,
      picked.sequence AS selected_sequence,picked.kind,picked.position,
      (SELECT max(sequence) FROM promotion_draw WHERE campaign_id=e.campaign_id) AS current_sequence,
      a.id AS award_id,a.lifecycle,a.external_status,a.document_status,
      p.title AS prize_title,p.pickup_location,p.pickup_address,p.pickup_instructions,p.pickup_deadline,p.allow_third_party,
      d.recipient_kind,d.delivered_at
      FROM promotion_entry e JOIN campaign c ON c.id=e.campaign_id
      JOIN campaign_participation cp ON cp.id=e.participation_id AND cp.campaign_id=e.campaign_id AND cp.listener_profile_id=e.listener_profile_id
      LEFT JOIN LATERAL (
        SELECT pd.sequence,s.item->>'kind' AS kind,(s.item->>'position')::integer AS position
        FROM promotion_draw pd CROSS JOIN LATERAL jsonb_array_elements(pd.selections) s(item)
        WHERE pd.campaign_id=e.campaign_id AND s.item->>'receipt'=e.receipt::text
        ORDER BY pd.sequence DESC LIMIT 1
      ) picked ON true
      LEFT JOIN promotion_award a ON a.receipt=e.receipt AND a.campaign_id=e.campaign_id
      LEFT JOIN promotion_prize p ON p.id=a.prize_id AND p.campaign_id=a.campaign_id
      LEFT JOIN promotion_award_delivery d ON d.award_id=a.id
      WHERE e.listener_profile_id=$1 ORDER BY e.accepted_at DESC,e.receipt DESC LIMIT $2 OFFSET $3`, [profileId, filters.pageSize, (filters.page - 1) * filters.pageSize])).rows;
        const data = rows.map(r => {
            let result = null;
            if (r.kind) {
                const status = r.lifecycle === 'cancelled' || r.selected_sequence < r.current_sequence ? 'replaced'
                    : r.delivered_at ? 'delivered' : !r.award_id ? 'provisional'
                        : new Date(r.pickup_deadline).getTime() <= Date.now() ? 'expired'
                            : r.external_status === 'impeded' || r.document_status === 'impeded' ? 'impeded'
                                : r.external_status === 'approved' && r.document_status === 'approved' ? 'ready' : 'verification';
                result = {
                    status, selectionKind: r.kind, position: r.position,
                    prize: r.award_id ? {
                        title: r.prize_title, pickupLocation: r.pickup_location, pickupAddress: r.pickup_address,
                        pickupInstructions: r.pickup_instructions, pickupDeadline: iso(r.pickup_deadline), allowThirdParty: r.allow_third_party
                    } : null,
                    delivery: r.delivered_at ? {
                        recipientKind: r.recipient_kind, deliveredAt: iso(r.delivered_at)
                    } : null
                };
            }
            return {
                receipt: r.receipt, registrationNumber: r.registration_number, acceptedAt: iso(r.accepted_at),
                ruleVersion: r.rule_version, status: r.participation_status,
                campaign: {
                    slug: r.slug, title: r.title, status: r.campaign_status, startsAt: iso(r.starts_at), endsAt: iso(r.ends_at)
                }, result
            };
        });
        // READ COMMITTED final check observes revocation/reset/account deletion during any read wait.
        if (await owner(c, token, transport) !== profileId)
            throw new AppError(401, 'LISTENER_SESSION_INVALID', 'Entre novamente.');
        await c.query('COMMIT');
        return {
            data, pagination: pagination(filters, total)
        };
    }
    catch (error) {
        await c.query('ROLLBACK');
        throw error;
    }
    finally {
        c.release();
    }
}
