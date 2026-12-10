import type { PoolClient } from 'pg';
import { pool } from '../database/client.js';
import { AppError } from '../lib/errors.js';
import { sanitizeHandoffField, sanitizeHandoffMessage } from './poll-handoff-format.js';
import type { receptionHandoffPreview, receptionPollFilters } from '../schemas/reception.js';
import type { z } from 'zod';

export interface PollHandoffActor {
  adminUserId: string;
  sessionId: string;
  authzVersion: number;
}

const pollReadSql = `
  EXISTS (SELECT 1 FROM admin_user u JOIN admin_session s ON s.admin_user_id=u.id
    WHERE u.id=$1 AND s.id=$2 AND u.active AND u.authz_version=$3 AND s.authz_version=u.authz_version
      AND s.session_type='interactive' AND s.revoked_at IS NULL AND s.expires_at>clock_timestamp())
  AND NOT EXISTS (SELECT 1 FROM admin_permission_override d JOIN permission p ON p.id=d.permission_id
    WHERE d.admin_user_id=$1 AND p.key='poll.handoff.read' AND d.effect='DENY')
  AND EXISTS (
    SELECT 1 FROM (
      SELECT rs.scope_type FROM admin_user_role ur JOIN role_permission rp ON rp.role_id=ur.role_id
      JOIN permission p ON p.id=rp.permission_id JOIN role_permission_scope rs
        ON rs.role_id=rp.role_id AND rs.permission_id=rp.permission_id
      WHERE ur.admin_user_id=$1 AND p.key='poll.handoff.read'
      UNION ALL
      SELECT o.scope_type FROM admin_permission_override o JOIN permission p ON p.id=o.permission_id
      WHERE o.admin_user_id=$1 AND p.key='poll.handoff.read' AND o.effect='ALLOW'
    ) grants WHERE grants.scope_type='global'
      OR (grants.scope_type='participation' AND EXISTS (
        SELECT 1 FROM radio_program_host h WHERE h.radio_key=p.radio_key AND h.program_id=p.program_id
          AND h.admin_user_id=$1 AND h.active=true AND h.valid_from<=clock_timestamp()
          AND (h.valid_until IS NULL OR h.valid_until>clock_timestamp())
      ))
  )`;

const pollNotFound = () => new AppError(404, 'POLL_HANDOFF_UNAVAILABLE', 'Enquete indisponivel para encaminhamento.');

function submissionSelect() {
  return `SELECT s.id,COALESCE(m.display_name,s.display_name) AS display_name,
      COALESCE(m.neighborhood,s.neighborhood) AS neighborhood,o.text AS option_text,m.message,m.state
    FROM radio_poll_submission s
    LEFT JOIN radio_poll_vote v ON v.id=s.vote_id AND v.radio_key=s.radio_key
      AND v.program_id=s.program_id AND v.poll_id=s.poll_id
    LEFT JOIN radio_poll_option o ON o.id=v.option_id AND o.radio_key=v.radio_key
      AND o.program_id=v.program_id AND o.poll_id=v.poll_id
    LEFT JOIN radio_program_participation m ON m.id=s.participation_id AND m.radio_key=s.radio_key
      AND m.program_id=s.program_id AND m.edition_id=s.edition_id AND m.poll_id=s.poll_id`;
}

function item(row: any) {
  return {
    id: row.id as string,
    displayName: sanitizeHandoffField(row.display_name as string | null),
    neighborhood: sanitizeHandoffField(row.neighborhood as string | null),
    optionText: sanitizeHandoffField(row.option_text as string | null),
    message: sanitizeHandoffMessage(row.message as string | null),
    state: row.state as 'received' | 'reviewed' | 'selected' | 'rejected' | null,
  };
}

export async function listReceptionPolls(actor: PollHandoffActor, filters: z.infer<typeof receptionPollFilters>) {
  const rows = (await pool.query(`SELECT p.id,p.program_id,pr.name AS program_name,p.question,p.state,p.starts_at,p.ends_at
    FROM radio_poll p JOIN radio_program pr ON pr.id=p.program_id AND pr.radio_key=p.radio_key
    WHERE p.state IN ('published','closed') AND ${pollReadSql}
      AND ($4::uuid IS NULL OR p.id<$4)
    ORDER BY p.id DESC LIMIT $5`,
  [actor.adminUserId, actor.sessionId, actor.authzVersion, filters.after ?? null, filters.limit + 1])).rows;
  const hasMore = rows.length > filters.limit;
  const visibleRows = hasMore ? rows.slice(0, filters.limit) : rows;
  return {
    items: visibleRows.map(row => ({
      id: row.id as string,
      programId: row.program_id as string,
      programName: row.program_name as string,
      question: row.question as string,
      state: row.state as string,
      startsAt: (row.starts_at as Date).toISOString(),
      endsAt: (row.ends_at as Date).toISOString(),
    })),
    nextCursor: hasMore ? visibleRows.at(-1)?.id ?? null : null,
  };
}

export async function listReceptionPollSubmissions(
  actor: PollHandoffActor,
  pollId: string,
  filters: z.infer<typeof receptionPollFilters>,
) {
  const rows = (await pool.query(`${submissionSelect()}
    JOIN radio_poll p ON p.id=s.poll_id AND p.radio_key=s.radio_key AND p.program_id=s.program_id
    WHERE s.poll_id=$4 AND p.state IN ('published','closed') AND ${pollReadSql}
      AND (m.id IS NULL OR m.state<>'rejected') AND ($5::uuid IS NULL OR s.id<$5)
    ORDER BY s.id DESC LIMIT $6`,
  [actor.adminUserId, actor.sessionId, actor.authzVersion, pollId, filters.after ?? null, filters.limit + 1])).rows;
  const hasMore = rows.length > filters.limit;
  const visibleRows = hasMore ? rows.slice(0, filters.limit) : rows;
  return {
    items: visibleRows.map(item),
    nextCursor: hasMore ? visibleRows.at(-1)?.id ?? null : null,
  };
}

async function auditPrepared(c: PoolClient, actor: PollHandoffActor, poll: { id: string; radio_key: string; program_id: string }, count: number) {
  await c.query(`INSERT INTO admin_audit_log(admin_user_id,action,resource_type,resource_id,metadata)
    VALUES($1,'poll.handoff.prepared','radio_poll',$2,
      jsonb_build_object('radioKey',$3::text,'programId',$4::text,'pollId',$2::uuid::text,'submissionCount',$5::int))`,
  [actor.adminUserId, poll.id, poll.radio_key, poll.program_id, count]);
}

export async function preparePollHandoff(
  actor: PollHandoffActor,
  pollId: string,
  input: z.infer<typeof receptionHandoffPreview>,
) {
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    const poll = (await c.query(`SELECT p.id,p.radio_key,p.program_id
      FROM radio_poll p WHERE p.id=$4 AND p.state IN ('published','closed') AND ${pollReadSql}
      FOR SHARE OF p`, [actor.adminUserId, actor.sessionId, actor.authzVersion, pollId])).rows[0];
    if (!poll) throw pollNotFound();

    const rows = (await c.query(`${submissionSelect()}
      JOIN radio_poll p ON p.id=s.poll_id AND p.radio_key=s.radio_key AND p.program_id=s.program_id
      WHERE s.poll_id=$4 AND s.id=ANY($5::uuid[]) AND p.state IN ('published','closed')
        AND ${pollReadSql} AND (m.id IS NULL OR m.state<>'rejected')
      ORDER BY array_position($5::uuid[],s.id)`,
    [actor.adminUserId, actor.sessionId, actor.authzVersion, pollId, input.submissionIds])).rows;
    if (rows.length !== input.submissionIds.length) throw pollNotFound();

    const expiresAt = (await c.query("SELECT (clock_timestamp()+interval '10 minutes') AS expires_at")).rows[0].expires_at as Date;
    await auditPrepared(c, actor, poll, rows.length);
    await c.query('COMMIT');
    return { items: rows.map(item), expiresAt: expiresAt.toISOString() };
  } catch (error) {
    await c.query('ROLLBACK');
    throw error;
  } finally {
    c.release();
  }
}
