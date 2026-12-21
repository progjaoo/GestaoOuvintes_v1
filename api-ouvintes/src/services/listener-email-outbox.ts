import { pool } from '../database/client.js';
import { unprotectListenerData } from '../lib/listener-security.js';
import { sendListenerEmail } from './listener-account-email.js';

interface EmailJobInput {
  email: string;
  token: string;
  kind: 'verify' | 'reset';
  id: string;
}

function parseEmailJob(
  ciphertext: unknown,
  tokenId: string,
  tokenKind: string,
  accountEmail: string,
): EmailJobInput | null {
  if (typeof ciphertext !== 'string' || !ciphertext) return null;
  try {
    const value: unknown = JSON.parse(unprotectListenerData(ciphertext));
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
    const input = value as Record<string, unknown>;
    const keys = Object.keys(input).sort().join(',');
    if (keys !== 'email,id,kind,token' || typeof input.email !== 'string' ||
        input.email !== accountEmail || typeof input.token !== 'string' ||
        !/^[A-Za-z0-9_-]{43}$/.test(input.token) ||
        (input.kind !== 'verify' && input.kind !== 'reset') || input.kind !== tokenKind ||
        input.id !== tokenId) {
      return null;
    }
    return { email: input.email, token: input.token, kind: input.kind, id: input.id } as EmailJobInput;
  } catch {
    // A corrupt or obsolete payload is discarded without exposing its contents or sending mail.
    return null;
  }
}

// Called by a bounded authenticated scheduler, or a separate long-lived Docker worker.
// The account lock serializes delivery with migration: once linking commits, no legacy recovery is sent.
export async function dispatchListenerEmail() {
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    const owner = (await c.query<{ token_id: string; account_id: string }>(
      `SELECT j.token_id,t.account_id FROM listener_account_email_job j
       JOIN listener_account_token t ON t.id=j.token_id
       JOIN listener_account a ON a.id=t.account_id
       WHERE j.completed_at IS NULL AND j.next_attempt_at<=clock_timestamp()
       ORDER BY j.next_attempt_at FOR UPDATE OF a SKIP LOCKED LIMIT 1`,
    )).rows[0];
    if (!owner) {
      await c.query('COMMIT');
      return { processed: 0 };
    }

    const job = (await c.query<{
      token_id: string;
      account_id: string;
      auth_mode: string;
      email_normalized: string;
      kind: string;
      expires_at: Date;
      used_at: Date | null;
      attempts: number;
      payload_ciphertext: string | null;
    }>(
      `SELECT j.token_id,t.account_id,t.kind,t.expires_at,t.used_at,j.attempts,j.payload_ciphertext,
         a.auth_mode,a.email_normalized
       FROM listener_account_email_job j
       JOIN listener_account_token t ON t.id=j.token_id
       JOIN listener_account a ON a.id=t.account_id
       WHERE j.token_id=$1 AND j.completed_at IS NULL AND j.next_attempt_at<=clock_timestamp()
       FOR UPDATE OF j,t SKIP LOCKED`,
      [owner.token_id],
    )).rows[0];
    if (!job) {
      await c.query('COMMIT');
      return { processed: 0 };
    }

    let status = 'expired';
    if (job.auth_mode === 'legacy' && !job.used_at && job.expires_at.getTime() > Date.now() &&
        job.attempts < 8 && job.payload_ciphertext) {
      const input = parseEmailJob(job.payload_ciphertext, job.token_id, job.kind, job.email_normalized);
      if (input) status = await sendListenerEmail(input);
    }
    const done = status === 'sent' || status === 'expired' || job.attempts >= 7;
    await c.query(
      `UPDATE listener_account_email_job SET attempts=attempts+1,next_attempt_at=clock_timestamp()+interval '1 minute',
         completed_at=CASE WHEN $2 THEN clock_timestamp() ELSE NULL END,
         payload_ciphertext=CASE WHEN $2 THEN NULL ELSE payload_ciphertext END WHERE token_id=$1`,
      [job.token_id, done],
    );
    await c.query('UPDATE listener_account_token SET delivery_status=$2 WHERE id=$1', [job.token_id, status]);
    await c.query('COMMIT');
    return { processed: 1, status };
  } catch (error) {
    await c.query('ROLLBACK');
    throw error;
  } finally {
    c.release();
  }
}

export async function cleanupListenerIdentity() {
  // Expired pending PII is cleared, not retained indefinitely; identities with historical events remain.
  await pool.query(`UPDATE listener_account SET pending_profile=NULL WHERE status='pending' AND pending_expires_at<clock_timestamp() AND pending_profile IS NOT NULL`);
  await pool.query(`UPDATE listener_account_email_job j SET payload_ciphertext=NULL,completed_at=clock_timestamp() FROM listener_account_token t
    WHERE t.id=j.token_id AND j.completed_at IS NULL AND (t.expires_at<clock_timestamp() OR t.used_at IS NOT NULL)`);
  await pool.query(`WITH expired AS (
      SELECT key_hash FROM listener_account_rate
      WHERE started_at<clock_timestamp()-interval '1 day'
      ORDER BY started_at LIMIT 1000
    ) DELETE FROM listener_account_rate r USING expired e WHERE r.key_hash=e.key_hash`);
}
