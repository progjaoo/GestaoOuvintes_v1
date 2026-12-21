import { createHash, randomBytes } from 'node:crypto';
import type { PoolClient } from 'pg';
import { pool } from '../../database/client.js';
import { AppError } from '../../lib/errors.js';
import { assertSamePrincipal } from '../account88/repository.js';
import { readProgrammingSnapshot } from '../../services/programming-public-snapshot.js';
import { programNameFromSnapshot } from './program-resolution.js';
import type { ListenerAuthProof } from '../account88/types.js';
import type { musicRequestInput, musicRequestStatus, musicRequestPolicyInput } from './schema.js';
import type { z } from 'zod';

type MusicRequestInput = z.infer<typeof musicRequestInput>;
type MusicRequestStatus = z.infer<typeof musicRequestStatus>;
type PolicyInput = z.infer<typeof musicRequestPolicyInput>;
type Queryable = Pick<PoolClient, 'query'>;

export type MusicRequestFilters = { page: number; pageSize: number; status?: MusicRequestStatus; search?: string };
export type MusicRequestReceipt = {
  id: string; receipt: string; status: MusicRequestStatus; createdAt: Date; nextAllowedAt: Date; replayed: boolean;
};

async function transaction<T>(run: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await run(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

function payloadHash(input: MusicRequestInput): string {
  return createHash('sha256').update(JSON.stringify({
    songTitle: input.songTitle,
    artist: input.artist,
    message: input.message ?? '',
  })).digest('hex');
}

function friendlyReceipt(): string {
  return `88-${randomBytes(4).toString('hex').toUpperCase()}`;
}

async function currentProgramName(): Promise<string | null> {
  try {
    const snapshot = await readProgrammingSnapshot();
    return programNameFromSnapshot(snapshot, new Date());
  } catch {
    return null;
  }
}

async function activeProfile(client: Queryable, proof: ListenerAuthProof) {
  const { listenerAccountId, profileId, source, publicAccountId } = proof.principal;
  const row = (await client.query<{ id: string }>(`
    SELECT p.id
    FROM listener_account a JOIN listener_profile p ON p.id=a.listener_profile_id
    WHERE a.id=$1 AND p.id=$2 AND a.auth_mode=$3 AND a.public_account_id IS NOT DISTINCT FROM $4::uuid
      AND a.status='active' AND a.email_verified_at IS NOT NULL
      AND a.cpf_lookup IS NOT NULL AND a.cpf_ciphertext IS NOT NULL
      AND p.status='active' AND p.deleted_at IS NULL
      AND length(trim(p.name))>0 AND length(trim(p.neighborhood))>0
      AND length(trim(p.city))>0
  `, [listenerAccountId, profileId, source, publicAccountId])).rows[0];
  if (!row) throw new AppError(401, 'ACCOUNT88_AUTH_REQUIRED', 'Entre novamente e complete seu perfil.');
  return row;
}

export async function createMusicRequest(
  proof: ListenerAuthProof,
  input: MusicRequestInput,
  idempotencyKey: string,
): Promise<MusicRequestReceipt> {
  const hash = payloadHash(input);
  const programName = await currentProgramName();
  return transaction(async (client) => {
    const lockedAccount = await client.query(
      "SELECT id FROM listener_account WHERE id=$1 AND status='active' FOR UPDATE",
      [proof.principal.listenerAccountId],
    );
    if (!lockedAccount.rowCount) throw new AppError(401, 'ACCOUNT88_AUTH_REQUIRED', 'Entre novamente.');
    await activeProfile(client, proof);
    const current = await proof.revalidate(client);
    assertSamePrincipal(proof.principal, current);

    const previous = (await client.query<MusicRequestReceipt & { payloadHash: string }>(`
      SELECT id,receipt,status,created_at AS "createdAt",payload_hash AS "payloadHash"
      FROM music_request WHERE listener_account_id=$1 AND idempotency_key=$2
    `, [current.listenerAccountId, idempotencyKey])).rows[0];
    if (previous) {
      if (previous.payloadHash !== hash) throw new AppError(409, 'IDEMPOTENCY_CONFLICT', 'Esta tentativa já foi usada com outro pedido.');
      const policy = await client.query<{ windowSeconds: number }>(
        'SELECT window_seconds AS "windowSeconds" FROM music_request_policy WHERE id=1',
      );
      const windowSeconds = policy.rows[0]?.windowSeconds ?? 3600;
      const nextAllowedAt = new Date(new Date(previous.createdAt).getTime() + windowSeconds * 1000);
      const { payloadHash: _payloadHash, ...receipt } = previous;
      return { ...receipt, nextAllowedAt, replayed: true };
    }

    const policy = (await client.query<{ requestsPerWindow: number; windowSeconds: number }>(`
      SELECT requests_per_window AS "requestsPerWindow",window_seconds AS "windowSeconds"
      FROM music_request_policy WHERE id=1
    `)).rows[0] ?? { requestsPerWindow: 1, windowSeconds: 3600 };
    const recent = (await client.query<{ createdAt: Date; count: string }>(`
      SELECT min(created_at) AS "createdAt",count(*)::text AS count
      FROM music_request
      WHERE listener_account_id=$1 AND created_at > clock_timestamp() - ($2 * interval '1 second')
    `, [current.listenerAccountId, policy.windowSeconds])).rows[0]!;
    if (Number(recent.count) >= policy.requestsPerWindow && recent.createdAt) {
      const nextAllowedAt = new Date(new Date(recent.createdAt).getTime() + policy.windowSeconds * 1000);
      throw new AppError(429, 'MUSIC_REQUEST_QUOTA_REACHED', 'Você já fez um pedido recentemente.', { nextAllowedAt });
    }

    const createdAt = (await client.query<{ createdAt: Date }>('SELECT clock_timestamp() AS "createdAt"')).rows[0]!.createdAt;
    const nextAllowedAt = new Date(new Date(createdAt).getTime() + policy.windowSeconds * 1000);
    for (let attempt = 0; attempt < 3; attempt++) {
      const result = await client.query<MusicRequestReceipt>(`
        INSERT INTO music_request (receipt,listener_account_id,listener_profile_id,idempotency_key,payload_hash,song_title,artist,message,program_name)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
        ON CONFLICT (receipt) DO NOTHING
        RETURNING id,receipt,status,created_at AS "createdAt"
      `, [friendlyReceipt(), current.listenerAccountId, current.profileId, idempotencyKey, hash,
        input.songTitle, input.artist, input.message ?? null, programName]);
      if (result.rows[0]) return { ...result.rows[0], nextAllowedAt, replayed: false };
    }
    throw new AppError(503, 'MUSIC_REQUEST_UNAVAILABLE', 'Não foi possível registrar o pedido. Tente novamente.');
  });
}

export async function listOwnMusicRequests(proof: ListenerAuthProof, filters: Pick<MusicRequestFilters, 'page' | 'pageSize'>) {
  const principal = await proof.revalidate();
  assertSamePrincipal(proof.principal, principal);
  const offset = (filters.page - 1) * filters.pageSize;
  const [items, count] = await Promise.all([
    pool.query(`SELECT id,receipt,song_title AS "songTitle",artist,message,program_name AS "programName",status,
      created_at AS "createdAt",status_changed_at AS "statusChangedAt"
      FROM music_request WHERE listener_account_id=$1 ORDER BY created_at DESC,id DESC LIMIT $2 OFFSET $3`,
    [principal.listenerAccountId, filters.pageSize, offset]),
    pool.query<{ total: string }>('SELECT count(*)::text AS total FROM music_request WHERE listener_account_id=$1', [principal.listenerAccountId]),
  ]);
  return { items: items.rows, page: filters.page, pageSize: filters.pageSize, total: Number(count.rows[0]?.total ?? 0) };
}

export async function listAdminMusicRequests(filters: MusicRequestFilters) {
  const offset = (filters.page - 1) * filters.pageSize;
  const args: unknown[] = [];
  const where: string[] = [];
  if (filters.status) { args.push(filters.status); where.push(`r.status=$${args.length}`); }
  if (filters.search) {
    args.push(`%${filters.search.replace(/[\\%_]/g, '\\$&')}%`);
    where.push(`(p.name ILIKE $${args.length} ESCAPE '\\' OR r.song_title ILIKE $${args.length} ESCAPE '\\' OR r.artist ILIKE $${args.length} ESCAPE '\\')`);
  }
  const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const dataArgs = [...args, filters.pageSize, offset];
  const [items, count] = await Promise.all([
    pool.query(`SELECT r.id,r.receipt,r.song_title AS "songTitle",r.artist,r.message,r.program_name AS "programName",
      r.status,r.created_at AS "createdAt",p.name,p.neighborhood,p.city
      FROM music_request r JOIN listener_profile p ON p.id=r.listener_profile_id ${clause}
      ORDER BY r.created_at DESC,r.id DESC LIMIT $${args.length + 1} OFFSET $${args.length + 2}`, dataArgs),
    pool.query<{ total: string }>(`SELECT count(*)::text AS total FROM music_request r JOIN listener_profile p ON p.id=r.listener_profile_id ${clause}`, args),
  ]);
  return { items: items.rows, page: filters.page, pageSize: filters.pageSize, total: Number(count.rows[0]?.total ?? 0) };
}

export async function setMusicRequestStatus(id: string, status: MusicRequestStatus, adminUserId: string) {
  return transaction(async (client) => {
    const current = (await client.query<{ status: MusicRequestStatus }>(
      'SELECT status FROM music_request WHERE id=$1 FOR UPDATE', [id],
    )).rows[0];
    if (!current) throw new AppError(404, 'MUSIC_REQUEST_NOT_FOUND', 'Pedido não encontrado.');
    const allowed: Record<MusicRequestStatus, MusicRequestStatus[]> = {
      received: ['reviewing', 'not_attended'],
      reviewing: ['attended', 'not_attended'],
      not_attended: ['reviewing'],
      attended: [],
    };
    if (current.status === status) return { id, status, changed: false };
    if (!allowed[current.status].includes(status)) throw new AppError(409, 'MUSIC_REQUEST_STATUS_CONFLICT', 'Esta mudança de situação não é permitida.');
    await client.query(`UPDATE music_request SET status=$2,status_changed_by_admin_user_id=$3,
      status_changed_at=clock_timestamp(),updated_at=clock_timestamp() WHERE id=$1`, [id, status, adminUserId]);
    await client.query(`INSERT INTO music_request_admin_event (admin_user_id,music_request_id,action,metadata)
      VALUES ($1,$2,'status_changed',jsonb_build_object('from',$3::text,'to',$4::text))`, [adminUserId, id, current.status, status]);
    return { id, status, changed: true };
  });
}

export async function getMusicRequestPolicy() {
  const row = (await pool.query('SELECT requests_per_window AS "requestsPerWindow",window_seconds AS "windowSeconds",updated_at AS "updatedAt" FROM music_request_policy WHERE id=1')).rows[0];
  return row ?? { requestsPerWindow: 1, windowSeconds: 3600, updatedAt: null };
}

export async function updateMusicRequestPolicy(input: PolicyInput, adminUserId: string) {
  return transaction(async (client) => {
    const result = await client.query(`UPDATE music_request_policy SET requests_per_window=$1,window_seconds=$2,
      updated_by_admin_user_id=$3,updated_at=clock_timestamp() WHERE id=1
      RETURNING requests_per_window AS "requestsPerWindow",window_seconds AS "windowSeconds",updated_at AS "updatedAt"`,
    [input.requestsPerWindow, input.windowSeconds, adminUserId]);
    await client.query(`INSERT INTO music_request_admin_event (admin_user_id,action,metadata)
      VALUES ($1,'policy_changed',jsonb_build_object('requestsPerWindow',$2::integer,'windowSeconds',$3::integer))`,
    [adminUserId, input.requestsPerWindow, input.windowSeconds]);
    return result.rows[0];
  });
}

export async function prepareMusicRequestHandoff(ids: string[], adminUserId: string) {
  const result = await pool.query(`SELECT r.id,r.song_title AS "songTitle",r.artist,r.message,r.receipt,
    p.name,p.neighborhood,p.city FROM music_request r JOIN listener_profile p ON p.id=r.listener_profile_id
    WHERE r.id=ANY($1::uuid[]) ORDER BY array_position($1::uuid[],r.id)`, [ids]);
  if (result.rowCount !== ids.length) throw new AppError(404, 'MUSIC_REQUEST_SELECTION_INVALID', 'Um ou mais pedidos não estão disponíveis. Atualize a fila.');
  await pool.query(`INSERT INTO music_request_admin_event (admin_user_id,action,metadata)
    VALUES ($1,'handoff_prepared',jsonb_build_object('count',$2::integer))`, [adminUserId, result.rowCount]);
  const text = result.rows.map((item, index) => [
    `${index + 1}. ${item.name} (${item.neighborhood} - ${item.city})`,
    `Pedido: ${item.songTitle} - ${item.artist}`,
    item.message ? `Mensagem: ${item.message}` : undefined,
    `Protocolo: ${item.receipt}`,
  ].filter(Boolean).join('\n')).join('\n\n');
  return { text, count: result.rows.length };
}
