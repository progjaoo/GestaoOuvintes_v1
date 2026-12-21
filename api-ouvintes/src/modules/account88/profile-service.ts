import type { PoolClient } from 'pg';
import { z } from 'zod';
import { pool } from '../../database/client.js';
import { AppError } from '../../lib/errors.js';
import {
  cpfLookup,
  emailSchema,
  listenerProfileSchema,
  normalizeCpf,
  protectListenerData,
  validCpf,
} from '../../lib/listener-security.js';
import { revalidateClerkIdentity } from './clerk-adapter.js';
import { assertSamePrincipal, resolveAccount88 } from './repository.js';
import type {
  CompleteProfileInput,
  ListenerAuthProof,
  ProfileDto,
  VerifiedClerkIdentity,
} from './types.js';

export const completeAccount88ProfileSchema = listenerProfileSchema.extend({
  cpf: z.string().max(20).refine(validCpf, 'CPF invalido.').transform(normalizeCpf),
  privacyAccepted: z.literal(true),
}).strict();

export const updateAccount88ProfileSchema = listenerProfileSchema.strict();

const authRequired = () => new AppError(401, 'ACCOUNT88_AUTH_REQUIRED', 'Entre novamente para acessar sua Conta 88.');
const profileConflict = () => new AppError(
  409,
  'ACCOUNT88_PROFILE_CONFLICT',
  'Nao foi possivel concluir com estes dados. Use a recuperacao segura ou procure o suporte para vincular sua Conta 88.',
);

interface LockedIdentityRow {
  public_account_id: string;
  public_account_state: 'onboarding' | 'active' | 'blocked' | 'closed';
  credential_status: 'active' | 'revoked';
}

interface ProfileRow {
  profile_id: string;
  name: string;
  neighborhood: string;
  city: string;
  phone: string | null;
  email_normalized: string;
  cpf_last_two: string;
  origin: string;
  account_status: string;
  auth_mode: string;
  email_verified_at: Date | null;
  profile_status: string;
  deleted_at: Date | null;
}

function identityEmail(identity: VerifiedClerkIdentity): string {
  const parsed = emailSchema.safeParse(identity.verifiedEmail);
  if (!parsed.success) throw authRequired();
  return parsed.data;
}

async function revalidateIdentity(identity: VerifiedClerkIdentity): Promise<VerifiedClerkIdentity> {
  try {
    const current = await revalidateClerkIdentity(identity);
    if (current.issuer !== identity.issuer || current.subject !== identity.subject ||
        current.sessionId !== identity.sessionId) {
      throw authRequired();
    }
    return { ...current, verifiedEmail: identityEmail(current) };
  } catch {
    throw authRequired();
  }
}

function profileDto(row: ProfileRow): ProfileDto {
  return {
    id: row.profile_id,
    name: row.name,
    neighborhood: row.neighborhood,
    city: row.city,
    phone: row.phone!,
    email: row.email_normalized,
    cpfMasked: `***.***.***-${row.cpf_last_two}`,
    origin: row.origin,
  };
}

async function readCompletedProfile(client: PoolClient, publicAccountId: string): Promise<ProfileRow | null> {
  const result = await client.query<ProfileRow>(
    `SELECT p.id AS profile_id,p.name,p.neighborhood,p.city,p.phone,a.email_normalized,
       a.cpf_last_two,a.origin,a.status AS account_status,a.auth_mode,a.email_verified_at,
       p.status AS profile_status,p.deleted_at
     FROM listener_account a JOIN listener_profile p ON p.id=a.listener_profile_id
     WHERE a.public_account_id=$1`,
    [publicAccountId],
  );
  return result.rows[0] ?? null;
}

function assertCompletedProfile(row: ProfileRow | null): asserts row is ProfileRow {
  if (!row || row.auth_mode !== 'clerk' || row.account_status !== 'active' ||
      row.email_verified_at === null || !row.cpf_last_two || row.profile_status !== 'active' ||
      row.deleted_at !== null || !row.name || !row.neighborhood || !row.city || !row.phone) {
    throw authRequired();
  }
}

function postgresCode(error: unknown): string | undefined {
  if (typeof error !== 'object' || error === null) return undefined;
  const candidate = error as { code?: unknown; cause?: unknown };
  if (typeof candidate.code === 'string') return candidate.code;
  return postgresCode(candidate.cause);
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

export async function completeAccount88Profile(
  identity: VerifiedClerkIdentity,
  rawInput: CompleteProfileInput,
): Promise<ProfileDto> {
  const input = completeAccount88ProfileSchema.parse(rawInput);
  const initialState = await resolveAccount88(identity);
  if (initialState.state === 'blocked') throw authRequired();

  try {
    return await inTransaction(async (client) => {
      const owner = (await client.query<LockedIdentityRow>(
        `SELECT pa.id AS public_account_id,pa.state AS public_account_state,c.status AS credential_status
         FROM public_account pa JOIN public_account_credential c ON c.public_account_id=pa.id
         WHERE c.issuer=$1 AND c.subject=$2 FOR UPDATE OF pa,c`,
        [identity.issuer, identity.subject],
      )).rows[0];
      if (!owner) throw authRequired();

      // Recheck the provider session only after the identity lock is held. A request that waited
      // behind a concurrent completion cannot persist with a revoked or changed Clerk session.
      const currentIdentity = await revalidateIdentity(identity);
      identityEmail(currentIdentity);
      if (owner.credential_status !== 'active' || owner.public_account_state === 'blocked' ||
          owner.public_account_state === 'closed') {
        throw authRequired();
      }

      if (owner.public_account_state === 'active') {
        const existing = await readCompletedProfile(client, owner.public_account_id);
        assertCompletedProfile(existing);
        return profileDto(existing);
      }
      if (owner.public_account_state !== 'onboarding') throw authRequired();

      const attached = await client.query(
        'SELECT id FROM listener_account WHERE public_account_id=$1 FOR UPDATE',
        [owner.public_account_id],
      );
      if (attached.rowCount) throw authRequired();

      const email = identityEmail(currentIdentity);
      const protectedCpf = protectListenerData(input.cpf);
      const lookup = cpfLookup(input.cpf);
      const lastTwo = input.cpf.slice(-2);
      const profile = (await client.query<{ id: string }>(
        `INSERT INTO listener_profile(name,neighborhood,city,phone,phone_normalized)
         VALUES($1,$2,$3,$4,$4) RETURNING id`,
        [input.name, input.neighborhood, input.city, input.phone],
      )).rows[0]!;

      await client.query(
        `INSERT INTO listener_account(listener_profile_id,public_account_id,auth_mode,email_normalized,
          password_hash,email_verified_at,cpf_ciphertext,cpf_lookup,cpf_last_two,origin,status)
         VALUES($1,$2,'clerk',$3,NULL,clock_timestamp(),$4,$5,$6,'web','active')`,
        [profile.id, owner.public_account_id, email, protectedCpf, lookup, lastTwo],
      );
      await client.query("UPDATE public_account SET state='active',updated_at=clock_timestamp() WHERE id=$1", [owner.public_account_id]);
      await client.query("INSERT INTO listener_account_event(account_id,kind) SELECT id,'profile_created' FROM listener_account WHERE public_account_id=$1", [owner.public_account_id]);

      return {
        id: profile.id,
        name: input.name,
        neighborhood: input.neighborhood,
        city: input.city,
        phone: input.phone,
        email,
        cpfMasked: `***.***.***-${lastTwo}`,
        origin: 'web',
      };
    });
  } catch (error) {
    if (postgresCode(error) === '23505') throw profileConflict();
    throw error;
  }
}

export async function updateAccount88Profile(
  proof: ListenerAuthProof,
  changes: { name: string; neighborhood: string; city: string; phone: string },
): Promise<ProfileDto> {
  const input = updateAccount88ProfileSchema.parse(changes);
  return inTransaction(async (client) => {
    const row = (await client.query(
      `SELECT a.id FROM listener_account a
       JOIN public_account pa ON pa.id=a.public_account_id
       JOIN public_account_credential c ON c.public_account_id=pa.id AND c.status='active'
       JOIN listener_profile p ON p.id=a.listener_profile_id
       WHERE a.id=$1 AND a.listener_profile_id=$2 AND a.public_account_id=$3
         AND a.auth_mode='clerk' AND a.status='active' AND a.email_verified_at IS NOT NULL
         AND pa.state='active' AND p.status='active' AND p.deleted_at IS NULL
       FOR UPDATE OF a,pa,c,p`,
      [proof.principal.listenerAccountId, proof.principal.profileId, proof.principal.publicAccountId],
    )).rows[0];
    if (!row) throw authRequired();

    const currentPrincipal = await proof.revalidate(client);
    assertSamePrincipal(proof.principal, currentPrincipal);

    const updated = await client.query(
      `UPDATE listener_profile p SET name=$2,neighborhood=$3,city=$4,phone=$5,
         phone_normalized=$5,updated_at=clock_timestamp()
       FROM listener_account a
       WHERE p.id=$1 AND a.listener_profile_id=p.id AND a.id=$6
         AND a.auth_mode='clerk' AND a.status='active' AND a.email_verified_at IS NOT NULL
         AND p.status='active' AND p.deleted_at IS NULL`,
      [proof.principal.profileId, input.name, input.neighborhood, input.city, input.phone,
        proof.principal.listenerAccountId],
    );
    if (!updated.rowCount) throw authRequired();
    await client.query("INSERT INTO listener_account_event(account_id,kind) VALUES($1,'profile_updated')", [proof.principal.listenerAccountId]);

    const profile = await client.query<ProfileRow>(
      `SELECT p.id AS profile_id,p.name,p.neighborhood,p.city,p.phone,a.email_normalized,
         a.cpf_last_two,a.origin,a.status AS account_status,a.auth_mode,a.email_verified_at,
         p.status AS profile_status,p.deleted_at
       FROM listener_account a JOIN listener_profile p ON p.id=a.listener_profile_id
       WHERE a.id=$1 AND a.public_account_id=$2`,
      [proof.principal.listenerAccountId, proof.principal.publicAccountId],
    );
    const result = profile.rows[0] ?? null;
    assertCompletedProfile(result);
    return profileDto(result);
  });
}
