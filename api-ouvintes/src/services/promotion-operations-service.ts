import type { z } from 'zod';
import { pool } from '../database/client.js';
import { AppError } from '../lib/errors.js';
import { env } from '../config/env.js';
import type { DrawActor } from './promotion-draw-service.js';
import { loadPromotionAward, authorizePromotionAwards, revalidatePromotionAwardRead } from './promotion-award-service.js';
import { hasLegacyAwardRead } from './reception-policy.js';
import type { promotionOperationsQuery } from '../schemas/promotion-query.js';
// Match the existing award DTO precedence; use one clock instant for filters/totals/page.
const statusSQL = `CASE WHEN a.lifecycle='cancelled' THEN 'replaced'
 WHEN d.id IS NOT NULL THEN 'delivered'
 WHEN p.pickup_deadline <= $1::timestamptz THEN 'expired'
 WHEN a.external_status='impeded' OR a.document_status='impeded' THEN 'impeded'
 WHEN a.external_status='approved' AND a.document_status='approved' THEN 'ready_for_pickup'
 ELSE 'pending_verification' END`;
export async function queryPromotionOperations(actor: DrawActor, filters: z.infer<typeof promotionOperationsQuery>, profileId?: string) {
    const c = await pool.connect();
    try {
        await c.query('BEGIN');
        const ctx = await authorizePromotionAwards(c, actor);
        const receptionOnly = !hasLegacyAwardRead(ctx);
        if (profileId && !(await c.query('SELECT 1 FROM listener_profile WHERE id=$1 AND deleted_at IS NULL', [profileId])).rowCount) {
            throw new AppError(404, 'LISTENER_NOT_FOUND', 'Ouvinte nao encontrado.');
        }
        const now = (await c.query('SELECT clock_timestamp() AS now')).rows[0].now;
        const params: unknown[] = [now];
        const add = (value: unknown) => {
            params.push(value);
            return '$' + params.length;
        };
        const conditions = ['$1::timestamptz IS NOT NULL'];
        if (receptionOnly)
            conditions.push("camp.type='sweepstake'");
        if (profileId)
            conditions.push('e.listener_profile_id=' + add(profileId));
        if (filters.campaignId)
            conditions.push('a.campaign_id=' + add(filters.campaignId));
        if (filters.prizeId)
            conditions.push('a.prize_id=' + add(filters.prizeId));
        if (filters.fromDate)
            conditions.push(`a.allocated_at >= (${add(filters.fromDate)}::date::timestamp AT TIME ZONE 'America/Sao_Paulo')`);
        if (filters.toDate)
            conditions.push(`a.allocated_at < ((${add(filters.toDate)}::date + 1)::timestamp AT TIME ZONE 'America/Sao_Paulo')`);
        if (filters.status)
            conditions.push(`(${statusSQL})=` + add(filters.status));
        if (filters.queue === 'verification')
            conditions.push(`(${statusSQL}) IN ('pending_verification','impeded')`);
        if (filters.queue === 'delivery')
            conditions.push(`(${statusSQL})='ready_for_pickup'`);
        const from = `FROM promotion_award a JOIN promotion_entry e ON e.receipt=a.receipt AND e.campaign_id=a.campaign_id
      JOIN promotion_prize p ON p.id=a.prize_id AND p.campaign_id=a.campaign_id
      JOIN campaign camp ON camp.id=a.campaign_id
      LEFT JOIN promotion_award_delivery d ON d.award_id=a.id WHERE ${conditions.join(' AND ')}`;
        const total = Number((await c.query('SELECT count(*) ' + from, params)).rows[0].count);
        const rows = (await c.query(`SELECT a.id,a.campaign_id,camp.slug,camp.title ${from}
      ORDER BY a.allocated_at DESC,a.id DESC LIMIT ${add(filters.pageSize)} OFFSET ${add((filters.page - 1) * filters.pageSize)}`, params)).rows;
        const data = [];
        for (const row of rows) {
            const item = await loadPromotionAward(c, row.id, row.campaign_id, ctx);
            data.push({
                ...item.dto, campaign: {
                    id: row.campaign_id, slug: row.slug, title: row.title
                }
            });
        }
        await revalidatePromotionAwardRead(c, actor, [], ctx);
        await c.query('COMMIT');
        return {
            enabled: env.LISTENER_PROMOTION_AWARDS_ENABLED, data,
            pagination: {
                page: filters.page, pageSize: filters.pageSize, total, totalPages: Math.ceil(total / filters.pageSize)
            }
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
