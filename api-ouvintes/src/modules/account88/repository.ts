import type { PoolClient } from 'pg';
import { pool } from '../../database/client.js';
import { AppError } from '../../lib/errors.js';
import { revalidateClerkIdentity } from './clerk-adapter.js';
import type {
  Account88State,
  ListenerAuthProof,
  ListenerPrincipal,
  ProfileDto,
  VerifiedClerkIdentity,
} from './types.js';

interface Account88Row {
  public_account_id: string;
  public_account_state: 'onboarding' | 'active' | 'blocked' | 'closed';
  credential_status: 'active' | 'revoked';
  listener_account_id: string | null;
  auth_mode: 'legacy' | 'clerk' | null;
  account_status: string | null;
  email_verified_at: Date | null;
  email_normalized: string | null;
  has_cpf: boolean | null;
  cpf_last_two: string | null;
  origin: string | null;
  profile_id: string | null;
  profile_name: string | null;
  neighborhood: string | null;
  city: string | null;
  phone: string | null;
  profile_status: string | null;
  deleted_at: Date | null;
}

const authRequired = () => new AppError(401, 'ACCOUNT88_AUTH_REQUIRED', 'Entre novamente para acessar sua Conta 88.');

async function readAccount88(identity: VerifiedClerkIdentity, client?: PoolClient): Promise<Account88Row | null> {
  const query = `SELECT pa.id AS public_account_id,pa.state AS public_account_state,c.status AS credential_status,
      a.id AS listener_account_id,a.auth_mode,a.status AS account_status,a.email_verified_at,a.email_normalized,
      (a.cpf_lookup IS NOT NULL) AS has_cpf,a.cpf_last_two,a.origin,p.id AS profile_id,p.name AS profile_name,
      p.neighborhood,p.city,p.phone,p.status AS profile_status,p.deleted_at
    FROM public_account_credential c JOIN public_account pa ON pa.id=c.public_account_id
    LEFT JOIN listener_account a ON a.public_account_id=pa.id
    LEFT JOIN listener_profile p ON p.id=a.listener_profile_id
    WHERE c.issuer=$1 AND c.subject=$2`;
  const result = client
    ? await client.query<Account88Row>(query, [identity.issuer, identity.subject])
    : await pool.query<Account88Row>(query, [identity.issuer, identity.subject]);
  return result.rows[0] ?? null;
}

function accountState(row: Account88Row | null): Account88State {
  if (!row) return { state: 'onboarding', publicAccountId: null, profile: null };

  const locallyBlocked = row.public_account_state === 'blocked' || row.public_account_state === 'closed' ||
    row.credential_status !== 'active' || row.account_status === 'disabled' || row.profile_status === 'blocked' ||
    row.profile_status === 'deleted' || row.deleted_at !== null;
  if (locallyBlocked) return { state: 'blocked', publicAccountId: null, profile: null };

  const complete = row.public_account_state === 'active' && row.auth_mode === 'clerk' &&
    row.account_status === 'active' && row.email_verified_at !== null && row.has_cpf === true &&
    row.cpf_last_two !== null && row.profile_id !== null && row.profile_status === 'active' &&
    row.profile_name !== null && row.neighborhood !== null && row.city !== null && row.phone !== null &&
    row.email_normalized !== null;
  if (!complete) return { state: 'onboarding', publicAccountId: row.public_account_id, profile: null };

  const profile: ProfileDto = {
    id: row.profile_id!,
    name: row.profile_name!,
    neighborhood: row.neighborhood!,
    city: row.city!,
    phone: row.phone!,
    email: row.email_normalized!,
    cpfMasked: `***.***.***-${row.cpf_last_two}`,
    origin: row.origin ?? 'web',
  };
  return { state: 'active', publicAccountId: row.public_account_id, profile };
}

function sameVerifiedIdentity(before: VerifiedClerkIdentity, after: VerifiedClerkIdentity): void {
  if (before.issuer !== after.issuer || before.subject !== after.subject || before.sessionId !== after.sessionId) {
    throw authRequired();
  }
}

async function revalidateProvider(identity: VerifiedClerkIdentity): Promise<VerifiedClerkIdentity> {
  try {
    const current = await revalidateClerkIdentity(identity);
    sameVerifiedIdentity(identity, current);
    return current;
  } catch {
    throw authRequired();
  }
}

function principalFromRow(row: Account88Row | null): ListenerPrincipal {
  if (!row || row.public_account_state !== 'active' || row.credential_status !== 'active' ||
      row.listener_account_id === null || row.auth_mode !== 'clerk' || row.account_status !== 'active' ||
      row.email_verified_at === null || row.has_cpf !== true || row.cpf_last_two === null ||
      row.profile_id === null || row.profile_status !== 'active' || row.deleted_at !== null ||
      row.profile_name === null || row.neighborhood === null || row.city === null || row.phone === null) {
    throw authRequired();
  }
  return {
    listenerAccountId: row.listener_account_id,
    profileId: row.profile_id,
    publicAccountId: row.public_account_id,
    source: 'clerk',
  };
}

export function assertSamePrincipal(before: ListenerPrincipal, after: ListenerPrincipal): void {
  if (before.listenerAccountId !== after.listenerAccountId || before.profileId !== after.profileId ||
      before.publicAccountId !== after.publicAccountId || before.source !== after.source) {
    throw authRequired();
  }
}

async function createOrReadOnboardingIdentity(identity: VerifiedClerkIdentity): Promise<Account88State> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(`SELECT pg_advisory_xact_lock(hashtextextended($1,0))`,[`account88-provider:${identity.issuer}:${identity.subject}`]);
    const provider=(await client.query<{state:string}>(`SELECT state FROM public_account_provider_state WHERE issuer=$1 AND subject=$2 FOR SHARE`,[identity.issuer,identity.subject])).rows[0];
    if(provider?.state==='deleted'||provider?.state==='blocked')throw authRequired();
    const account = (await client.query<{ id: string }>(
      `INSERT INTO public_account(state) VALUES('onboarding') RETURNING id`,
    )).rows[0]!;
    const credential = await client.query<{ public_account_id: string }>(
      `INSERT INTO public_account_credential(public_account_id,issuer,subject,status)
       VALUES($1,$2,$3,'active') ON CONFLICT(issuer,subject) DO NOTHING RETURNING public_account_id`,
      [account.id, identity.issuer, identity.subject],
    );

    // A conflicting unique insert may have waited for another request. Recheck the exact provider
    // session after that wait before returning or retaining any local identity row.
    const currentIdentity = await revalidateProvider(identity);
    if (!credential.rowCount) {
      await client.query('DELETE FROM public_account WHERE id=$1', [account.id]);
    }

    const row = await readAccount88(currentIdentity, client);
    if (!row) throw authRequired();
    await client.query('COMMIT');
    return accountState(row);
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

export async function resolveAccount88(identity: VerifiedClerkIdentity): Promise<Account88State> {
  const row = await readAccount88(identity);
  if (row) return accountState(row);
  return createOrReadOnboardingIdentity(identity);
}

export async function createClerkAuthProof(identity: VerifiedClerkIdentity): Promise<ListenerAuthProof> {
  const currentIdentity = await revalidateProvider(identity);
  const principal = principalFromRow(await readAccount88(currentIdentity));
  return {
    principal,
    revalidate: async (client?: PoolClient) => {
      const stillCurrent = await revalidateProvider(identity);
      const currentPrincipal = principalFromRow(await readAccount88(stillCurrent, client));
      assertSamePrincipal(principal, currentPrincipal);
      return currentPrincipal;
    },
  };
}

export async function requireAccount88Principal(identity: VerifiedClerkIdentity): Promise<ListenerAuthProof> {
  return createClerkAuthProof(identity);
}
