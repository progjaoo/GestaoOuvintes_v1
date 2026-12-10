import { pool } from '../database/client.js';
import { unprotectListenerData } from '../lib/listener-security.js';
import { sendListenerEmail } from './listener-account-email.js';

// Called by a bounded authenticated scheduler, or a separate long-lived Docker worker.
// No delivery runs after an HTTP response. Stable job/token IDs make uncertain retries idempotent at Resend.
export async function dispatchListenerEmail() {
  const c=await pool.connect();
  try {
    await c.query('BEGIN');
    const j=(await c.query(`SELECT j.*,t.account_id,t.expires_at,t.used_at FROM listener_account_email_job j
      JOIN listener_account_token t ON t.id=j.token_id WHERE j.completed_at IS NULL AND j.next_attempt_at<=clock_timestamp()
      ORDER BY j.next_attempt_at FOR UPDATE OF j SKIP LOCKED LIMIT 1`)).rows[0];
    if(!j){await c.query('COMMIT');return {processed:0};}
    let status='expired';
    if(!j.used_at && j.expires_at.getTime()>Date.now() && j.attempts<8 && j.payload_ciphertext) {
      const input=JSON.parse(unprotectListenerData(j.payload_ciphertext));
      status=await sendListenerEmail(input);
    }
    const done=status==='sent'||status==='expired'||j.attempts>=7;
    await c.query(`UPDATE listener_account_email_job SET attempts=attempts+1,next_attempt_at=clock_timestamp()+interval '1 minute',
      completed_at=CASE WHEN $2 THEN clock_timestamp() ELSE NULL END,payload_ciphertext=CASE WHEN $2 THEN NULL ELSE payload_ciphertext END WHERE token_id=$1`,[j.token_id,done]);
    await c.query('UPDATE listener_account_token SET delivery_status=$2 WHERE id=$1',[j.token_id,status]);
    await c.query('COMMIT');return {processed:1,status};
  }catch(error){await c.query('ROLLBACK');throw error;}finally{c.release();}
}
export async function cleanupListenerIdentity() {
  // Expired pending PII is cleared, not retained indefinitely; identities with historical events remain.
  await pool.query(`UPDATE listener_account SET pending_profile=NULL WHERE status='pending' AND pending_expires_at<clock_timestamp() AND pending_profile IS NOT NULL`);
  await pool.query(`UPDATE listener_account_email_job j SET payload_ciphertext=NULL,completed_at=clock_timestamp() FROM listener_account_token t
    WHERE t.id=j.token_id AND j.completed_at IS NULL AND (t.expires_at<clock_timestamp() OR t.used_at IS NOT NULL)`);
  await pool.query("DELETE FROM listener_account_rate WHERE started_at<clock_timestamp()-interval '1 day'");
}
