import type { PoolClient } from 'pg';
import { z } from 'zod';
export const publicWinnerSchema = z.object({
  name: z.string().trim().min(1).max(220),
  registrationNumber: z.string().regex(/^[0-9]+$/).max(30),
});
// Only confirmed, current awards are public. No receipt, profile ID or contact data.
export async function confirmedSweepstakeWinners(c: Pick<PoolClient, 'query'>, campaignId: string) {
  const result = await c.query(
    `SELECT p.name,e.registration_number::text AS registration_number
     FROM promotion_award a
     JOIN promotion_entry e ON e.receipt=a.receipt AND e.campaign_id=a.campaign_id
     JOIN listener_profile p ON p.id=e.listener_profile_id
     JOIN campaign_participation cp ON cp.id=e.participation_id AND cp.campaign_id=e.campaign_id AND cp.listener_profile_id=e.listener_profile_id
     JOIN promotion_draw d ON d.id=a.draw_id AND d.campaign_id=a.campaign_id
     WHERE a.campaign_id=$1 AND a.lifecycle='active'
       AND a.external_status='approved' AND a.document_status='approved'
       AND p.deleted_at IS NULL AND p.status='active'
       AND cp.status IN ('eligible','entered')
       AND NOT EXISTS(SELECT 1 FROM promotion_draw newer WHERE newer.campaign_id=d.campaign_id AND newer.sequence>d.sequence)
     ORDER BY a.allocated_at,a.id LIMIT 100`, [campaignId]);
  return result.rows.map(row => publicWinnerSchema.parse({
    name: row.name, registrationNumber: row.registration_number,
  }));
}
