import { pool } from '../database/client.js';
// Aggregate-only liveness check: never expose recipients, tokens or payloads.
try {
  const row=(await pool.query(`SELECT
    count(*) FILTER (WHERE j.completed_at IS NULL AND t.used_at IS NULL AND t.expires_at>clock_timestamp() AND j.next_attempt_at<clock_timestamp()-interval '5 minutes')::int AS stalled,
    count(*) FILTER (WHERE j.completed_at IS NOT NULL AND t.delivery_status IN ('failed','uncertain','not_configured') AND t.created_at>clock_timestamp()-interval '24 hours')::int AS failed
    FROM listener_account_email_job j JOIN listener_account_token t ON t.id=j.token_id`)).rows[0];
  if(row.stalled>0||row.failed>0){console.error(JSON.stringify({component:'listener-email',stalled:row.stalled,failed:row.failed}));process.exitCode=1;}
} catch { console.error('Listener email health unavailable.');process.exitCode=1; }
finally {await pool.end();}
