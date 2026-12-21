import { createHash, randomBytes } from 'node:crypto';
import type { PoolClient } from 'pg';
import { pool } from '../../database/client.js';
import { AppError } from '../../lib/errors.js';
import { revalidateClerkIdentity } from './clerk-adapter.js';
import { assertSamePrincipal, resolveAccount88 } from './repository.js';
import type { LegacyListenerAuthProof } from '../../services/listener-auth-proof.js';
import type { ProfileDto, VerifiedClerkIdentity } from './types.js';

const invalidLink = () => new AppError(401, 'ACCOUNT88_LINK_INVALID', 'Nao foi possivel confirmar este vinculo. Inicie novamente.');
const linkConflict = () => new AppError(409, 'ACCOUNT88_LINK_CONFLICT', 'Esta Conta 88 ja possui um perfil vinculado. Procure o suporte para revisar o acesso.');
const invalidLegacySession = () => new AppError(401, 'LISTENER_SESSION_INVALID', 'Entre novamente.');
const FRESH_SESSION = "s.created_at >= clock_timestamp() - interval '5 minutes'";

interface TargetRow {
  public_account_id: string;
  state: 'onboarding' | 'active' | 'blocked' | 'closed';
  credential_status: 'active' | 'revoked';
}

interface LegacyRow {
  listener_account_id: string;
  profile_id: string;
  email_normalized: string;
  cpf_last_two: string;
  origin: string;
  name: string;
  neighborhood: string;
  city: string;
  phone: string;
}

interface IntentRow {
  id: string;
  public_account_id: string;
  listener_account_id: string;
  listener_profile_id: string;
  legacy_session_id: string;
  consumed_at: Date | null;
}

async function inTransaction<T>(operation: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await operation(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

function sameClerkSession(before: VerifiedClerkIdentity, after: VerifiedClerkIdentity): void {
  if (before.issuer !== after.issuer || before.subject !== after.subject || before.sessionId !== after.sessionId) {
    throw invalidLink();
  }
}

async function revalidateClerkAfterLocks(identity: VerifiedClerkIdentity): Promise<VerifiedClerkIdentity> {
  try {
    const current = await revalidateClerkIdentity(identity);
    sameClerkSession(identity, current);
    return current;
  } catch {
    throw invalidLink();
  }
}

async function lockTarget(
  client: PoolClient,
  identity: VerifiedClerkIdentity,
): Promise<TargetRow> {
  const target = (await client.query<TargetRow>(
    `SELECT pa.id AS public_account_id,pa.state,c.status AS credential_status
     FROM public_account pa JOIN public_account_credential c ON c.public_account_id=pa.id
     WHERE c.issuer=$1 AND c.subject=$2
     FOR UPDATE OF pa,c`,
    [identity.issuer, identity.subject],
  )).rows[0];
  if (!target) throw invalidLink();
  if (target.state !== 'onboarding' || target.credential_status !== 'active') throw linkConflict();
  return target;
}

async function lockLegacy(
  client: PoolClient,
  proof: LegacyListenerAuthProof,
): Promise<LegacyRow> {
  if (proof.principal.source !== 'legacy' || proof.principal.publicAccountId !== null || !proof.legacySessionId) {
    throw invalidLegacySession();
  }

  // Acquire all identity locks first. Freshness is checked in a second statement below so
  // clock_timestamp() runs after any lock wait, against this exact session id.
  const locked = (await client.query(
    `SELECT a.id,s.id AS session_id,p.id AS profile_id
     FROM listener_account a
     JOIN listener_account_session s ON s.account_id=a.id
     JOIN listener_profile p ON p.id=a.listener_profile_id
     WHERE a.id=$1 AND a.listener_profile_id=$2 AND s.id=$3
     FOR UPDATE OF a,s,p`,
    [proof.principal.listenerAccountId, proof.principal.profileId, proof.legacySessionId],
  )).rows[0];
  if (!locked) throw invalidLegacySession();

  const fresh = await client.query<LegacyRow & { fresh: boolean }>(
    `SELECT a.id AS listener_account_id,p.id AS profile_id,a.email_normalized,a.cpf_last_two,a.origin,
       p.name,p.neighborhood,p.city,p.phone,
       (s.revoked_at IS NULL AND s.expires_at > clock_timestamp() AND ${FRESH_SESSION}
         AND s.transport='web' AND a.auth_mode='legacy' AND a.password_hash IS NOT NULL
         AND a.status='active' AND a.email_verified_at IS NOT NULL
         AND p.status='active' AND p.deleted_at IS NULL) AS fresh
     FROM listener_account a
     JOIN listener_account_session s ON s.account_id=a.id
     JOIN listener_profile p ON p.id=a.listener_profile_id
     WHERE a.id=$1 AND a.listener_profile_id=$2 AND s.id=$3`,
    [proof.principal.listenerAccountId, proof.principal.profileId, proof.legacySessionId],
  );
  const row = fresh.rows[0] as (LegacyRow & { fresh: boolean }) | undefined;
  if (!row?.fresh) throw invalidLegacySession();

  const current = await proof.revalidate(client);
  try {
    assertSamePrincipal(proof.principal, current);
  } catch {
    throw invalidLegacySession();
  }
  return row;
}

async function assertTargetStillOnboarding(client: PoolClient, target: TargetRow): Promise<void> {
  const attached = await client.query(
    `SELECT id FROM listener_account WHERE public_account_id=$1`, [target.public_account_id],
  );
  if (attached.rowCount) throw linkConflict();
}

function maskEmail(email: string): string {
  const separator = email.lastIndexOf('@');
  if (separator <= 0) return '••••';
  const local = email.slice(0, separator);
  const domain = email.slice(separator + 1);
  return `${local.slice(0, 1)}***@${domain}`;
}

function profileDto(row: LegacyRow): ProfileDto {
  return {
    id: row.profile_id,
    name: row.name,
    neighborhood: row.neighborhood,
    city: row.city,
    phone: row.phone,
    email: row.email_normalized,
    cpfMasked: `***.***.***-${row.cpf_last_two}`,
    origin: row.origin,
  };
}

export async function createLinkIntent(
  clerkIdentity: VerifiedClerkIdentity,
  legacyProof: LegacyListenerAuthProof,
): Promise<{ challenge: string; expiresAt: string; maskedSource: string }> {
  const targetState = await resolveAccount88(clerkIdentity);
  if (targetState.state !== 'onboarding' || !targetState.publicAccountId) throw linkConflict();

  return inTransaction(async (client) => {
    const target = await lockTarget(client, clerkIdentity);
    const legacy = await lockLegacy(client, legacyProof);
    await assertTargetStillOnboarding(client, target);

    const currentIdentity = await revalidateClerkAfterLocks(clerkIdentity);
    const credential = await client.query(
      `SELECT id FROM public_account_credential
       WHERE public_account_id=$1 AND issuer=$2 AND subject=$3 AND status='active'`,
      [target.public_account_id, currentIdentity.issuer, currentIdentity.subject],
    );
    if (!credential.rowCount) throw invalidLink();

    const challenge = randomBytes(32).toString('base64url');
    const challengeHash = createHash('sha256').update(challenge).digest('hex');
    const intent = (await client.query<{ expires_at: Date }>(
      `INSERT INTO public_account_link_intent(public_account_id,issuer,subject,listener_account_id,
        listener_profile_id,legacy_session_id,challenge_hash,expires_at)
       VALUES($1,$2,$3,$4,$5,$6,$7,clock_timestamp()+interval '10 minutes')
       RETURNING expires_at`,
      [target.public_account_id, currentIdentity.issuer, currentIdentity.subject,
        legacy.listener_account_id, legacy.profile_id, legacyProof.legacySessionId, challengeHash],
    )).rows[0]!;
    return {
      challenge,
      expiresAt: intent.expires_at.toISOString(),
      maskedSource: maskEmail(legacy.email_normalized),
    };
  });
}

export async function confirmLinkIntent(
  clerkIdentity: VerifiedClerkIdentity,
  legacyProof: LegacyListenerAuthProof,
  challenge: string,
): Promise<ProfileDto> {
  const challengeHash = createHash('sha256').update(challenge).digest('hex');
  return inTransaction(async (client) => {
    const intent = (await client.query<IntentRow>(
      `SELECT id,public_account_id,listener_account_id,listener_profile_id,
         legacy_session_id,consumed_at
       FROM public_account_link_intent
       WHERE challenge_hash=$1 AND issuer=$2 AND subject=$3 AND consumed_at IS NULL
       FOR UPDATE`,
      [challengeHash, clerkIdentity.issuer, clerkIdentity.subject],
    )).rows[0];
    if (!intent || intent.consumed_at || intent.legacy_session_id !== legacyProof.legacySessionId) {
      throw invalidLink();
    }

    const target = await lockTarget(client, clerkIdentity);
    if (target.public_account_id !== intent.public_account_id) throw invalidLink();
    const legacy = await lockLegacy(client, legacyProof);
    if (legacy.listener_account_id !== intent.listener_account_id || legacy.profile_id !== intent.listener_profile_id) {
      throw invalidLink();
    }
    await assertTargetStillOnboarding(client, target);

    const currentIdentity = await revalidateClerkAfterLocks(clerkIdentity);
    const credential = await client.query(
      `SELECT id FROM public_account_credential
       WHERE public_account_id=$1 AND issuer=$2 AND subject=$3 AND status='active'`,
      [target.public_account_id, currentIdentity.issuer, currentIdentity.subject],
    );
    if (!credential.rowCount) throw invalidLink();

    // Recheck expiration using the database clock after waiting on every identity lock.
    const stillUsable = await client.query(
      `SELECT id FROM public_account_link_intent
       WHERE id=$1 AND consumed_at IS NULL AND expires_at>clock_timestamp()`,
      [intent.id],
    );
    if (!stillUsable.rowCount) throw invalidLink();

    const changed = await client.query(
      `UPDATE listener_account SET public_account_id=$2,auth_mode='clerk',password_hash=NULL,updated_at=clock_timestamp()
       WHERE id=$1 AND listener_profile_id=$3 AND auth_mode='legacy' AND password_hash IS NOT NULL AND status='active'`,
      [legacy.listener_account_id, target.public_account_id, legacy.profile_id],
    );
    if (!changed.rowCount) throw invalidLink();

    await client.query(
      `UPDATE public_account SET state='active',updated_at=clock_timestamp() WHERE id=$1 AND state='onboarding'`,
      [target.public_account_id],
    );
    await client.query(
      'UPDATE listener_account_session SET revoked_at=clock_timestamp() WHERE account_id=$1 AND revoked_at IS NULL',
      [legacy.listener_account_id],
    );
    await client.query(
      `UPDATE listener_account_token SET used_at=clock_timestamp()
       WHERE account_id=$1 AND used_at IS NULL`,
      [legacy.listener_account_id],
    );
    const consumed = await client.query(
      `UPDATE public_account_link_intent SET consumed_at=clock_timestamp()
       WHERE id=$1 AND consumed_at IS NULL`,
      [intent.id],
    );
    if (!consumed.rowCount) throw invalidLink();
    await client.query(
      `INSERT INTO listener_account_event(account_id,kind) VALUES($1,'account88_linked')`,
      [legacy.listener_account_id],
    );

    return profileDto(legacy);
  });
}
