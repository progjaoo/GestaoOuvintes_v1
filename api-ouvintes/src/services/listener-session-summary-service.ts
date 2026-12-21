import { pool } from '../database/client.js';
import { hashListenerToken, csrfForToken } from '../lib/listener-security.js';
import { AppError } from '../lib/errors.js';
export async function listenerSessionSummary(token: string, transport: 'web' | 'native') {
    const r = (await pool.query(`SELECT a.listener_profile_id AS subject,p.name,s.expires_at FROM listener_account_session s
 JOIN listener_account a ON a.id=s.account_id JOIN listener_profile p ON p.id=a.listener_profile_id
 WHERE s.token_hash=$1 AND s.transport=$2 AND s.revoked_at IS NULL AND s.expires_at>clock_timestamp()
 AND a.auth_mode='legacy' AND a.password_hash IS NOT NULL AND a.status='active' AND a.email_verified_at IS NOT NULL AND p.status='active' AND p.deleted_at IS NULL`, [hashListenerToken(token), transport])).rows[0];
    if (!r)
        throw new AppError(401, 'LISTENER_SESSION_INVALID', 'Entre novamente.');
    return {
        authenticated: true, subject: r.subject, displayName: String(r.name).trim().split(/\s+/)[0]!.slice(0, 80), expiresAt: r.expires_at.toISOString(), ...(transport === 'web' ? {
            csrfToken: csrfForToken(token)
        } : {})
    };
}
