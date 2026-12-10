import type { z } from 'zod';
import { pool } from '../database/client.js';
import { AppError } from '../lib/errors.js';
import type { receptionEntryFilters, receptionPromotionFilters } from '../schemas/reception.js';

export interface ReceptionActor {
  adminUserId: string;
  sessionId: string;
  authzVersion: number;
}

const permissionSql = `
  EXISTS (SELECT 1 FROM admin_user u JOIN admin_session s ON s.admin_user_id=u.id
    WHERE u.id=$1 AND s.id=$2 AND u.active AND u.authz_version=$3 AND s.authz_version=u.authz_version
      AND s.session_type='interactive' AND s.revoked_at IS NULL AND s.expires_at>clock_timestamp())
  AND NOT EXISTS (SELECT 1 FROM admin_permission_override d JOIN permission p ON p.id=d.permission_id
    WHERE d.admin_user_id=$1 AND p.key='promotion.operations.read' AND d.effect='DENY')
  AND EXISTS (
    SELECT 1 FROM (
      SELECT rs.scope_type FROM admin_user_role ur JOIN role_permission rp ON rp.role_id=ur.role_id
      JOIN permission p ON p.id=rp.permission_id JOIN role_permission_scope rs
        ON rs.role_id=rp.role_id AND rs.permission_id=rp.permission_id
      WHERE ur.admin_user_id=$1 AND p.key='promotion.operations.read'
      UNION ALL
      SELECT o.scope_type FROM admin_permission_override o JOIN permission p ON p.id=o.permission_id
      WHERE o.admin_user_id=$1 AND p.key='promotion.operations.read' AND o.effect='ALLOW'
    ) grants WHERE grants.scope_type='global'
  )`;

const missingCampaign = () => new AppError(404, 'RECEPTION_PROMOTION_NOT_FOUND', 'Sorteio indisponivel.');

export async function listReceptionPromotions(actor: ReceptionActor, filters: z.infer<typeof receptionPromotionFilters>) {
  const actorArgs = [actor.adminUserId, actor.sessionId, actor.authzVersion];
  const where = `c.type='sweepstake' AND EXISTS (SELECT 1 FROM promotion_policy pp WHERE pp.campaign_id=c.id) AND ${permissionSql}`;
  const total = Number((await pool.query<{ total: string }>(`SELECT count(*)::text AS total FROM campaign c WHERE ${where}`, actorArgs)).rows[0]?.total ?? 0);
  const rows = (await pool.query(`SELECT c.id,c.name,c.title,c.status,c.starts_at,c.ends_at,
      (SELECT count(*)::int FROM promotion_entry e WHERE e.campaign_id=c.id) AS entry_count
    FROM campaign c WHERE ${where}
    ORDER BY c.starts_at DESC,c.id DESC LIMIT $4 OFFSET $5`,
  [...actorArgs, filters.pageSize, (filters.page - 1) * filters.pageSize])).rows;
  return {
    items: rows.map(row => ({
      id: row.id, name: row.name, title: row.title, status: row.status,
      startsAt: row.starts_at.toISOString(), endsAt: row.ends_at?.toISOString() ?? null,
      entryCount: Number(row.entry_count),
    })),
    pagination: { page: filters.page, pageSize: filters.pageSize, total, totalPages: Math.ceil(total / filters.pageSize) },
  };
}

export async function listReceptionEntries(
  actor: ReceptionActor,
  campaignId: string,
  filters: z.infer<typeof receptionEntryFilters>,
) {
  const actorArgs = [actor.adminUserId, actor.sessionId, actor.authzVersion];
  const accessible = await pool.query(`SELECT c.id FROM campaign c
    WHERE c.id=$4 AND c.type='sweepstake'
      AND EXISTS (SELECT 1 FROM promotion_policy pp WHERE pp.campaign_id=c.id)
      AND ${permissionSql}`,
  [...actorArgs, campaignId]);
  if (!accessible.rowCount) throw missingCampaign();

  const params: unknown[] = [...actorArgs, campaignId];
  const add = (value: unknown) => { params.push(value); return '$' + params.length; };
  const where = [
    'e.campaign_id=$4', "c.type='sweepstake'",
    'EXISTS (SELECT 1 FROM promotion_policy pp WHERE pp.campaign_id=c.id)',
    permissionSql,
    'p.deleted_at IS NULL',
  ];
  if (filters.q) {
    const search = add('%' + filters.q.replace(/[\\%_]/g, '\\$&') + '%');
    where.push(`(p.name ILIKE ${search} OR p.neighborhood ILIKE ${search} OR p.city ILIKE ${search})`);
  }
  if (filters.status) where.push(`cp.status=${add(filters.status)}`);
  const from = `FROM promotion_entry e
    JOIN campaign c ON c.id=e.campaign_id
    JOIN campaign_participation cp ON cp.id=e.participation_id
      AND cp.campaign_id=e.campaign_id AND cp.listener_profile_id=e.listener_profile_id
    JOIN listener_profile p ON p.id=e.listener_profile_id
    WHERE ${where.join(' AND ')}`;
  const total = Number((await pool.query<{ total: string }>(`SELECT count(*)::text AS total ${from}`, params)).rows[0]?.total ?? 0);
  const rows = (await pool.query(`SELECT e.receipt,e.registration_number::text AS "registrationNumber",
      e.accepted_at AS "acceptedAt",cp.status,p.id AS listener_id,p.name,p.neighborhood,p.city ${from}
    ORDER BY e.accepted_at DESC,e.receipt DESC LIMIT ${add(filters.pageSize)} OFFSET ${add((filters.page - 1) * filters.pageSize)}`,
  params)).rows;
  return {
    items: rows.map(row => ({
      receipt: row.receipt, registrationNumber: row.registrationNumber,
      acceptedAt: row.acceptedAt.toISOString(), status: row.status,
      listener: { id: row.listener_id, name: row.name, neighborhood: row.neighborhood, city: row.city },
    })),
    pagination: { page: filters.page, pageSize: filters.pageSize, total, totalPages: Math.ceil(total / filters.pageSize) },
  };
}
