import type { PoolClient } from 'pg';
import { pool } from '../database/client.js';
import { hashListenerToken } from '../lib/listener-security.js';
import { AppError } from '../lib/errors.js';
import { assertSamePrincipal } from '../modules/account88/repository.js';
import type { ListenerAuthProof, ListenerPrincipal } from '../modules/account88/types.js';

export interface LegacyListenerAuthProof extends ListenerAuthProof {
  readonly legacySessionId: string;
}

interface LegacySessionRow {
  session_id: string;
  listener_account_id: string;
  profile_id: string;
  public_account_id: string | null;
}

const invalidSession = () => new AppError(401, 'LISTENER_SESSION_INVALID', 'Entre novamente.');

async function readLegacySession(
  identifier: { id: string } | { tokenHash: string },
  transport: 'web' | 'native',
  client?: PoolClient,
): Promise<LegacySessionRow> {
  const condition = 'id' in identifier ? 's.id=$1' : 's.token_hash=$1';
  const value = 'id' in identifier ? identifier.id : identifier.tokenHash;
  const executor = client ?? pool;
  const row = (await executor.query<LegacySessionRow>(
    `SELECT s.id AS session_id,a.id AS listener_account_id,p.id AS profile_id,a.public_account_id
     FROM listener_account_session s JOIN listener_account a ON a.id=s.account_id
     JOIN listener_profile p ON p.id=a.listener_profile_id
     WHERE ${condition} AND s.transport=$2 AND s.revoked_at IS NULL AND s.expires_at>clock_timestamp()
       AND a.auth_mode='legacy' AND a.password_hash IS NOT NULL AND a.status='active'
       AND a.email_verified_at IS NOT NULL AND p.status='active' AND p.deleted_at IS NULL`,
    [value, transport],
  )).rows[0];
  if (!row) throw invalidSession();
  return row;
}

function legacyPrincipal(row: LegacySessionRow): ListenerPrincipal {
  return {
    listenerAccountId: row.listener_account_id,
    profileId: row.profile_id,
    publicAccountId: row.public_account_id,
    source: 'legacy',
  };
}

export async function createLegacyAuthProof(
  token: string,
  transport: 'web' | 'native',
): Promise<LegacyListenerAuthProof> {
  if (!token.trim()) throw invalidSession();
  const session = await readLegacySession({ tokenHash: hashListenerToken(token) }, transport);
  const principal = legacyPrincipal(session);
  const legacySessionId = session.session_id;

  return {
    principal,
    legacySessionId,
    revalidate: async (client?: PoolClient) => {
      const current = legacyPrincipal(await readLegacySession({ id: legacySessionId }, transport, client));
      assertSamePrincipal(principal, current);
      return current;
    },
  };
}
