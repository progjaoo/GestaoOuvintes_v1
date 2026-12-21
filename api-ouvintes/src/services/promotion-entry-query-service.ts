import { z } from 'zod';
import { pool } from '../database/client.js';
import { AppError } from '../lib/errors.js';

export const promotionEntriesQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(1000000).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(20),
  q: z.string().trim().max(100).optional(),
  status: z.enum(['eligible', 'entered', 'withdrawn', 'disqualified']).optional(),
}).strict();

export async function listPromotionEntries(
  campaignId: string,
  filters: z.infer<typeof promotionEntriesQuerySchema>,
  canReadContacts: boolean,
) {
  if (!(await pool.query('SELECT 1 FROM campaign WHERE id=$1', [campaignId])).rowCount) {
    throw new AppError(404, 'CAMPAIGN_NOT_FOUND', 'Campanha nao encontrada.');
  }
  const params: unknown[] = [campaignId];
  const add = (value: unknown) => { params.push(value); return '$' + params.length; };
  // Deleted profiles are omitted, including from totals; no identity is reconstructed.
  const where = ['e.campaign_id=$1', 'p.deleted_at IS NULL'];
  if (filters.q) {
    const key = add('%' + filters.q.replace(/[\\%_]/g, '\\$&') + '%');
    where.push(`(p.name ILIKE ${key} OR p.neighborhood ILIKE ${key} OR p.city ILIKE ${key})`);
  }
  if (filters.status) where.push('cp.status=' + add(filters.status));
  const from = `FROM promotion_entry e
    JOIN campaign_participation cp ON cp.id=e.participation_id
      AND cp.campaign_id=e.campaign_id AND cp.listener_profile_id=e.listener_profile_id
    JOIN listener_profile p ON p.id=e.listener_profile_id
    JOIN listener_account a ON a.listener_profile_id=p.id
    WHERE ${where.join(' AND ')}`;
  const total = Number((await pool.query('SELECT count(*) ' + from, params)).rows[0].count);
  // Do not even select contact columns without the global contact permission.
  const contacts = canReadContacts ? 'a.email_normalized AS email,p.phone' : 'NULL::text AS email,NULL::text AS phone';
  const rows = (await pool.query(`SELECT e.receipt,e.registration_number::text AS "registrationNumber",
    e.accepted_at AS "acceptedAt",e.rule_version AS "ruleVersion",cp.status,
    p.id,p.name,p.neighborhood,p.city,${contacts} ${from}
    ORDER BY e.accepted_at DESC,e.receipt DESC
    LIMIT ${add(filters.pageSize)} OFFSET ${add((filters.page - 1) * filters.pageSize)}`, params)).rows;
  return {
    data: rows.map(r => ({
      receipt: r.receipt, registrationNumber: r.registrationNumber,
      acceptedAt: r.acceptedAt.toISOString(), ruleVersion: r.ruleVersion, status: r.status,
      listener: { id: r.id, name: r.name, neighborhood: r.neighborhood, city: r.city, email: r.email, phone: r.phone },
    })),
    pagination: { page: filters.page, pageSize: filters.pageSize, total, totalPages: Math.ceil(total / filters.pageSize) },
  };
}
