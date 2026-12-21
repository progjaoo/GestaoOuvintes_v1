import { createHash, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';

const clerk = vi.hoisted(() => ({ verify: vi.fn(), revalidate: vi.fn() }));
const mail = vi.hoisted(() => ({ send: vi.fn() }));
vi.mock('../../src/modules/account88/clerk-adapter.js', () => ({
  verifyClerkIdentity: clerk.verify,
  revalidateClerkIdentity: clerk.revalidate,
}));
vi.mock('../../src/services/listener-account-email.js', () => ({ sendListenerEmail: mail.send }));

import { buildApp } from '../../src/app.js';
import { pool } from '../../src/database/client.js';
import { assertDisposableDatabase } from '../../src/lib/disposable-database.js';
import { csrfForToken, cpfLookup, hashListenerToken, opaqueToken, protectListenerData } from '../../src/lib/listener-security.js';
import { env } from '../../src/config/env.js';
import { createLegacyAuthProof } from '../../src/services/listener-auth-proof.js';
import { dispatchListenerEmail } from '../../src/services/listener-email-outbox.js';
import { createClerkAuthProof } from '../../src/modules/account88/repository.js';
import type { VerifiedClerkIdentity } from '../../src/modules/account88/types.js';

const connectionString = process.env.DATABASE_URL;
if (!connectionString) throw new Error('Account 88 link tests require a declared disposable database.');
assertDisposableDatabase(connectionString);

const allowedOrigin = new URL(env.LISTENER_APP_BASE_URL!).origin;
const account88Base = '/api/public/account88';
const identities = new Map<string, VerifiedClerkIdentity>();
const revokedSubjects = new Set<string>();
let signalNextVerification: (() => void) | undefined;
let app: FastifyInstance;

function newIdentity(verifiedEmail = `clerk-${randomUUID()}@example.test`): VerifiedClerkIdentity {
  const identity = {
    issuer: process.env.ACCOUNT88_CLERK_ISSUER!,
    subject: `user_${randomUUID()}`,
    sessionId: `sess_${randomUUID()}`,
    verifiedEmail,
  };
  identities.set(identity.subject, identity);
  return identity;
}

function linkHeaders(identity: VerifiedClerkIdentity, token: string): Record<string, string> {
  return {
    authorization: `Bearer ${identity.subject}`,
    origin: allowedOrigin,
    'x-listener-client': 'web',
    'x-listener-proxy-authorization': env.LISTENER_WEB_PROXY_SECRET!,
    'x-listener-client-ip': '127.0.0.1',
    cookie: `radio88_listener=${token}`,
    'x-csrf-token': csrfForToken(token),
  };
}

async function postIntent(identity: VerifiedClerkIdentity, token: string) {
  return app.inject({
    method: 'POST', url: `${account88Base}/link-intents`, headers: linkHeaders(identity, token),
    payload: {}, remoteAddress: '127.0.0.1',
  });
}

async function confirmIntent(identity: VerifiedClerkIdentity, token: string, challenge: string) {
  return app.inject({
    method: 'POST', url: `${account88Base}/link-intents/confirm`, headers: linkHeaders(identity, token),
    payload: { challenge }, remoteAddress: '127.0.0.1',
  });
}

async function seedLegacyAccount(email = `legacy-${randomUUID()}@example.test`, status = 'active') {
  const profileId = randomUUID();
  const accountId = randomUUID();
  const cpf = `synthetic-cpf-${randomUUID()}`;
  await pool.query(
    `INSERT INTO listener_profile(id,name,neighborhood,city,phone,phone_normalized)
     VALUES($1,'Legacy Listener','Centro','Test City','24999999999','24999999999')`, [profileId],
  );
  await pool.query(
    `INSERT INTO listener_account(id,listener_profile_id,email_normalized,password_hash,email_verified_at,
      cpf_ciphertext,cpf_lookup,cpf_last_two,origin,status)
     VALUES($1,$2,$3,'synthetic-legacy-password-hash',clock_timestamp(),$4,$5,'42','web',$6)`,
    [accountId, profileId, email, protectListenerData(cpf), cpfLookup(cpf), status],
  );
  return { profileId, accountId, email, cpfLookup: cpfLookup(cpf), cpfCiphertext: (await pool.query<{ cpf_ciphertext: string }>(
    'SELECT cpf_ciphertext FROM listener_account WHERE id=$1', [accountId],
  )).rows[0]!.cpf_ciphertext };
}

async function seedSession(accountId: string, ageMinutes = 0) {
  const token = opaqueToken();
  const row = (await pool.query<{ id: string }>(
    `INSERT INTO listener_account_session(account_id,token_hash,transport,expires_at,created_at)
     VALUES($1,$2,'web',clock_timestamp()+interval '1 hour',
       clock_timestamp()-($3::int*interval '1 minute')) RETURNING id`,
    [accountId, hashListenerToken(token), ageMinutes],
  )).rows[0]!;
  return { id: row.id, token };
}

async function seedPromotionReceipt(profileId: string) {
  const adminId = randomUUID();
  const campaignId = randomUUID();
  const participationId = randomUUID();
  const receipt = randomUUID();
  const acceptedAt = new Date('2026-11-18T15:45:00.000Z');
  await pool.query(
    `INSERT INTO admin_user(id,name,username,password_hash,role)
     VALUES($1,'Synthetic link admin',$2,'unused synthetic hash','admin')`, [adminId, `link-${randomUUID()}`],
  );
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query("SET LOCAL radio88.sweepstake_writer='1'");
    await client.query(
      `INSERT INTO campaign(id,slug,name,title,description,type,starts_at,privacy_notice_version,privacy_notice_url)
       VALUES($1,$2,'Synthetic link campaign','Synthetic link campaign','Fixture for link preservation',
         'sweepstake',clock_timestamp(),'fixture-v1','/privacy')`, [campaignId, `link-${randomUUID()}`],
    );
    await client.query(
      `INSERT INTO campaign_participation(id,campaign_id,listener_profile_id,source,status,created_at)
       VALUES($1,$2,$3,'web','entered',$4)`, [participationId, campaignId, profileId, acceptedAt],
    );
    await client.query(
      `INSERT INTO promotion_policy(campaign_id,current_version,enrollment_enabled,next_number)
       VALUES($1,1,false,73)`, [campaignId],
    );
    await client.query(
      `INSERT INTO promotion_rule(campaign_id,version,regulation,external_requirements,created_by)
       VALUES($1,1,'Synthetic link regulation text longer than twenty characters','',$2)`, [campaignId, adminId],
    );
    await client.query(
      `INSERT INTO promotion_entry(receipt,campaign_id,listener_profile_id,participation_id,rule_version,
        registration_number,accepted_at)
       VALUES($1,$2,$3,$4,1,72,$5)`, [receipt, campaignId, profileId, participationId, acceptedAt],
    );
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
  return receipt;
}

async function promotionSnapshot(profileId: string) {
  return (await pool.query(
    `SELECT receipt::text,registration_number::text,accepted_at
     FROM promotion_entry WHERE listener_profile_id=$1 ORDER BY registration_number`, [profileId],
  )).rows;
}

async function seedPendingEmailJob(accountId: string, payload: string) {
  const token = opaqueToken();
  const tokenId = randomUUID();
  await pool.query(
    `INSERT INTO listener_account_token(id,account_id,kind,token_hash,expires_at)
     VALUES($1,$2,'reset',$3,clock_timestamp()+interval '30 minutes')`,
    [tokenId, accountId, hashListenerToken(token)],
  );
  let payloadForStorage = payload;
  try {
    const decoded = JSON.parse(payload) as Record<string, unknown>;
    decoded.id = tokenId;
    payloadForStorage = JSON.stringify(decoded);
  } catch {
    // Keep malformed fixture payloads malformed so the worker's discard path is exercised.
  }
  await pool.query(
    'INSERT INTO listener_account_email_job(token_id,payload_ciphertext) VALUES($1,$2)',
    [tokenId, protectListenerData(payloadForStorage)],
  );
  return tokenId;
}

async function seedActiveClerkAccount(identity: VerifiedClerkIdentity) {
  const me = await app.inject({
    method: 'GET', url: `${account88Base}/me`,
    headers: { authorization: `Bearer ${identity.subject}`, origin: allowedOrigin },
    remoteAddress: '127.0.0.1',
  });
  expect(me.statusCode, me.body).toBe(200);
  const publicAccountId = me.json().publicAccountId as string;
  const profileId = randomUUID();
  const accountId = randomUUID();
  const cpf = `synthetic-cpf-${randomUUID()}`;
  await pool.query(
    `INSERT INTO listener_profile(id,name,neighborhood,city,phone,phone_normalized)
     VALUES($1,'Existing Clerk Listener','Centro','Test City','24999999998','24999999998')`, [profileId],
  );
  await pool.query(
    `INSERT INTO listener_account(id,listener_profile_id,public_account_id,auth_mode,email_normalized,
      password_hash,email_verified_at,cpf_ciphertext,cpf_lookup,cpf_last_two,origin,status)
     VALUES($1,$2,$3,'clerk',$4,NULL,clock_timestamp(),$5,$6,'43','web','active')`,
    [accountId, profileId, publicAccountId, identity.verifiedEmail, protectListenerData(cpf), cpfLookup(cpf)],
  );
  await pool.query("UPDATE public_account SET state='active' WHERE id=$1", [publicAccountId]);
  return { publicAccountId, profileId, accountId };
}

function waitForNextVerification(): Promise<void> {
  return new Promise((resolve) => { signalNextVerification = resolve; });
}

async function waitUntilConfirmIsLockingTarget(publicAccountId: string): Promise<void> {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const waiting = await pool.query(
      `SELECT 1 FROM pg_stat_activity
       WHERE datname=current_database() AND wait_event_type='Lock'
         AND query ILIKE '%FROM public_account pa JOIN public_account_credential%'`,
    );
    if (waiting.rowCount) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error(`Confirm did not wait on the test lock for ${publicAccountId}.`);
}

beforeAll(async () => {
  clerk.verify.mockImplementation(async (request: { headers: Record<string, unknown> }) => {
    signalNextVerification?.();
    signalNextVerification = undefined;
    const authorization = request.headers.authorization;
    if (typeof authorization !== 'string' || !authorization.startsWith('Bearer ')) throw new Error('invalid fixture session');
    const subject = authorization.slice('Bearer '.length);
    const identity = identities.get(subject);
    if (!identity || revokedSubjects.has(subject)) throw new Error('invalid fixture session');
    return identity;
  });
  clerk.revalidate.mockImplementation(async (identity: VerifiedClerkIdentity) => {
    const current = identities.get(identity.subject);
    if (!current || revokedSubjects.has(identity.subject) || current.sessionId !== identity.sessionId) {
      throw new Error('revoked fixture session');
    }
    return current;
  });
  mail.send.mockResolvedValue('sent');
  app = await buildApp();
  await app.ready();
});

  beforeEach(async () => {
    // Give each case a fresh synthetic IP budget and keep the outbox worker
    // from consuming another case's queued fixture.
    await pool.query('DELETE FROM listener_account_rate');
    await pool.query('UPDATE listener_account_email_job SET completed_at=clock_timestamp() WHERE completed_at IS NULL');
    await pool.query("UPDATE listener_account_token SET delivery_status='expired' WHERE delivery_status='pending'");
  });

afterAll(async () => {
  await app?.close();
  await pool.end();
});

describe('Account 88 gradual link API - disposable PostgreSQL', () => {
  it('requires Clerk, legacy cookie, Origin/CSRF, and trusted proxy proofs separately from the V1 parser', async () => {
    const legacy = await seedLegacyAccount();
    const session = await seedSession(legacy.accountId);
    const identity = newIdentity(legacy.email);
    const missingCookie = await app.inject({
      method: 'POST', url: `${account88Base}/link-intents`,
      headers: {
        authorization: `Bearer ${identity.subject}`, origin: allowedOrigin,
        'x-listener-client': 'web',
        'x-listener-proxy-authorization': env.LISTENER_WEB_PROXY_SECRET!,
        'x-listener-client-ip': '127.0.0.1',
      },
      payload: {}, remoteAddress: '127.0.0.1',
    });
    expect(missingCookie.statusCode).toBe(401);
    expect(missingCookie.json()).toMatchObject({ code: 'LISTENER_SESSION_INVALID' });

    const validHeaders = linkHeaders(identity, session.token);
    const badOrigin = await app.inject({
      method: 'POST', url: `${account88Base}/link-intents`,
      headers: { ...validHeaders, origin: 'https://attacker.example' }, payload: {}, remoteAddress: '127.0.0.1',
    });
    expect(badOrigin.statusCode).toBe(403);

    const badProxy = await app.inject({
      method: 'POST', url: `${account88Base}/link-intents`,
      headers: { ...validHeaders, 'x-listener-proxy-authorization': 'untrusted-proxy' }, payload: {}, remoteAddress: '127.0.0.1',
    });
    expect(badProxy.statusCode).toBe(403);

    const badCsrf = await app.inject({
      method: 'POST', url: `${account88Base}/link-intents`,
      headers: { ...validHeaders, 'x-csrf-token': 'invalid-csrf' }, payload: {}, remoteAddress: '127.0.0.1',
    });
    expect(badCsrf.statusCode).toBe(403);
    expect(badCsrf.json()).toMatchObject({ code: 'LISTENER_CSRF_INVALID' });

    const missingClerk = { ...validHeaders };
    delete missingClerk.authorization;
    const noClerkProof = await app.inject({
      method: 'POST', url: `${account88Base}/link-intents`,
      headers: missingClerk, payload: {}, remoteAddress: '127.0.0.1',
    });
    expect(noClerkProof.statusCode).toBe(401);
    expect(noClerkProof.json()).toMatchObject({ code: 'ACCOUNT88_AUTH_REQUIRED' });
    expect((await pool.query('SELECT auth_mode FROM listener_account WHERE id=$1', [legacy.accountId])).rows[0]?.auth_mode).toBe('legacy');
  });

  it('links the exact legacy profile, preserves receipts and CPF, revokes legacy access, and keeps the business email', async () => {
    const legacy = await seedLegacyAccount();
    const session = await seedSession(legacy.accountId);
    const receipt = await seedPromotionReceipt(legacy.profileId);
    const beforeReceipts = await promotionSnapshot(legacy.profileId);
    expect(beforeReceipts.map((row) => row.receipt)).toEqual([receipt]);
    const pendingReset = await seedPendingEmailJob(legacy.accountId, JSON.stringify({
      email: legacy.email, token: opaqueToken(), kind: 'reset', id: randomUUID(),
    }));
    const identity = newIdentity(`clerk-${randomUUID()}@example.test`);
    const intent = await postIntent(identity, session.token);
    expect(intent.statusCode, intent.body).toBe(201);
    const challenge = intent.json().challenge as string;
    expect(challenge).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(intent.json().maskedSource).toBe(`${legacy.email[0]}***@example.test`);
    expect(Date.parse(intent.json().expiresAt)).toBeGreaterThan(Date.now());
    expect(intent.body).not.toContain(session.token);
    expect(intent.body).not.toContain(legacy.email);

    const storedIntent = await pool.query<{ challenge_hash: string; legacy_session_id: string; subject: string }>(
      `SELECT challenge_hash,legacy_session_id,subject FROM public_account_link_intent
       WHERE subject=$1`, [identity.subject],
    );
    expect(storedIntent.rows[0]).toMatchObject({
      challenge_hash: createHash('sha256').update(challenge).digest('hex'),
      legacy_session_id: session.id,
      subject: identity.subject,
    });

    const legacyProof = await createLegacyAuthProof(session.token, 'web');
    const legacyClient = await pool.connect();
    const poolQuery = vi.spyOn(pool, 'query').mockRejectedValue(new Error('unexpected pool checkout during proof revalidation'));
    try {
      await legacyClient.query('BEGIN');
      expect((await legacyProof.revalidate(legacyClient)).profileId).toBe(legacy.profileId);
      expect(poolQuery).not.toHaveBeenCalled();
      await legacyClient.query('ROLLBACK');
    } finally {
      poolQuery.mockRestore();
      legacyClient.release();
    }

    const linked = await confirmIntent(identity, session.token, challenge);
    expect(linked.statusCode, linked.body).toBe(200);
    expect(linked.json()).toMatchObject({
      id: legacy.profileId,
      name: 'Legacy Listener',
      email: legacy.email,
      cpfMasked: '***.***.***-42',
    });
    expect(linked.body).not.toContain('synthetic-cpf');
    expect(await promotionSnapshot(legacy.profileId)).toEqual(beforeReceipts);

    const account = await pool.query<{
      auth_mode: string; password_hash: string | null; public_account_id: string; email_normalized: string;
      cpf_lookup: string; cpf_ciphertext: string; cpf_last_two: string;
    }>(
      `SELECT auth_mode,password_hash,public_account_id,email_normalized,cpf_lookup,cpf_ciphertext,cpf_last_two
       FROM listener_account WHERE id=$1`, [legacy.accountId],
    );
    expect(account.rows[0]).toMatchObject({
      auth_mode: 'clerk', password_hash: null, email_normalized: legacy.email,
      cpf_lookup: legacy.cpfLookup, cpf_ciphertext: legacy.cpfCiphertext, cpf_last_two: '42',
    });
    const sessionRow = await pool.query<{ revoked_at: Date | null }>(
      'SELECT revoked_at FROM listener_account_session WHERE id=$1', [session.id],
    );
    expect(sessionRow.rows[0]?.revoked_at).not.toBeNull();
    const resetToken = await pool.query<{ used_at: Date | null }>(
      'SELECT used_at FROM listener_account_token WHERE id=(SELECT token_id FROM listener_account_email_job WHERE token_id=$1)',
      [pendingReset],
    );
    expect(resetToken.rows[0]?.used_at).not.toBeNull();
    const storedReceipt = await pool.query('SELECT receipt FROM promotion_entry WHERE listener_profile_id=$1', [legacy.profileId]);
    expect(storedReceipt.rowCount).toBe(1);

    const currentVerifiedEmail = identities.get(identity.subject)!.verifiedEmail;
    expect(currentVerifiedEmail).not.toBe(legacy.email);
    const me = await app.inject({
      method: 'GET', url: `${account88Base}/me`,
      headers: { authorization: `Bearer ${identity.subject}`, origin: allowedOrigin },
      remoteAddress: '127.0.0.1',
    });
    expect(me.statusCode).toBe(200);
    expect(me.json()).toMatchObject({ state: 'active', profile: { id: legacy.profileId, email: legacy.email } });
    expect(me.json().profile.email).toBe(legacy.email);
    expect(me.json().profile.email).not.toBe(currentVerifiedEmail);

    const clerkProof = await createClerkAuthProof(identity);
    const clerkClient = await pool.connect();
    const clerkPoolQuery = vi.spyOn(pool, 'query').mockRejectedValue(new Error('unexpected pool checkout during Clerk proof revalidation'));
    try {
      await clerkClient.query('BEGIN');
      expect((await clerkProof.revalidate(clerkClient)).profileId).toBe(legacy.profileId);
      expect(clerkPoolQuery).not.toHaveBeenCalled();
      await clerkClient.query('ROLLBACK');
    } finally {
      clerkPoolQuery.mockRestore();
      clerkClient.release();
    }

    const legacyReplay = await confirmIntent(identity, session.token, challenge);
    expect(legacyReplay.statusCode).toBe(401);
    expect((await pool.query('SELECT auth_mode FROM listener_account WHERE id=$1', [legacy.accountId])).rows[0]?.auth_mode).toBe('clerk');

    // The worker protects against a stale queued reset even if the Account 88 flags are off.
    const lateJob = await seedPendingEmailJob(legacy.accountId, JSON.stringify({
      email: legacy.email, token: opaqueToken(), kind: 'reset', id: randomUUID(),
    }));
    const savedAccount88Enabled = env.ACCOUNT88_ENABLED;
    const savedLinkingEnabled = env.ACCOUNT88_LINKING_ENABLED;
    env.ACCOUNT88_ENABLED = false;
    env.ACCOUNT88_LINKING_ENABLED = false;
    try {
      mail.send.mockClear();
      await dispatchListenerEmail();
      await dispatchListenerEmail();
      expect(mail.send).not.toHaveBeenCalled();
      const job = await pool.query<{ completed_at: Date | null; delivery_status: string }>(
        `SELECT j.completed_at,t.delivery_status FROM listener_account_email_job j
         JOIN listener_account_token t ON t.id=j.token_id WHERE j.token_id=$1`, [lateJob],
      );
      expect(job.rows[0]?.completed_at).not.toBeNull();
      expect(job.rows[0]?.delivery_status).toBe('expired');
    } finally {
      env.ACCOUNT88_ENABLED = savedAccount88Enabled;
      env.ACCOUNT88_LINKING_ENABLED = savedLinkingEnabled;
    }
  });

  it('does not merge a legacy record when its email matches a verified Clerk email', async () => {
    const legacy = await seedLegacyAccount();
    const identity = newIdentity(legacy.email);
    const response = await app.inject({
      method: 'GET', url: `${account88Base}/me`,
      headers: { authorization: `Bearer ${identity.subject}`, origin: allowedOrigin },
      remoteAddress: '127.0.0.1',
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ state: 'onboarding', profile: null });
    expect((await pool.query('SELECT auth_mode,listener_profile_id FROM listener_account WHERE id=$1', [legacy.accountId])).rows[0])
      .toMatchObject({ auth_mode: 'legacy', listener_profile_id: legacy.profileId });
    expect((await pool.query(
      `SELECT count(*)::int AS count FROM listener_account a
       JOIN public_account_credential c ON c.public_account_id=a.public_account_id
       WHERE c.issuer=$1 AND c.subject=$2`, [identity.issuer, identity.subject],
    )).rows[0]?.count).toBe(0);
  });

  it('rejects a stale exact session even when the same legacy account has a new session', async () => {
    const legacy = await seedLegacyAccount();
    const oldSession = await seedSession(legacy.accountId, 6);
    const newerSession = await seedSession(legacy.accountId);
    const identity = newIdentity();
    const response = await postIntent(identity, oldSession.token);
    expect(response.statusCode).toBe(401);
    expect(response.json()).toMatchObject({ code: 'LISTENER_SESSION_INVALID' });
    expect((await pool.query('SELECT count(*)::int AS count FROM public_account_link_intent WHERE listener_account_id=$1', [legacy.accountId])).rows[0]?.count).toBe(0);
    expect((await pool.query('SELECT count(*)::int AS count FROM listener_account_session WHERE id=$1 AND revoked_at IS NULL', [newerSession.id])).rows[0]?.count).toBe(1);
    expect((await pool.query('SELECT auth_mode,password_hash FROM listener_account WHERE id=$1', [legacy.accountId])).rows[0]).toMatchObject({ auth_mode: 'legacy', password_hash: 'synthetic-legacy-password-hash' });
  });

  it('rejects a different legacy session, a different Clerk destination, expired intents, blocked accounts, and active Clerk profiles', async () => {
    const legacy = await seedLegacyAccount();
    const firstSession = await seedSession(legacy.accountId);
    const secondSession = await seedSession(legacy.accountId);
    const target = newIdentity();
    const created = await postIntent(target, firstSession.token);
    expect(created.statusCode).toBe(201);
    const challenge = created.json().challenge as string;

    const wrongSession = await confirmIntent(target, secondSession.token, challenge);
    expect(wrongSession.statusCode).toBe(401);
    expect(wrongSession.json()).toMatchObject({ code: 'ACCOUNT88_LINK_INVALID' });
    const otherTarget = newIdentity();
    const wrongTarget = await confirmIntent(otherTarget, firstSession.token, challenge);
    expect(wrongTarget.statusCode).toBe(401);
    expect(wrongTarget.json()).toMatchObject({ code: 'ACCOUNT88_LINK_INVALID' });

    await pool.query(
      `UPDATE public_account_link_intent
       SET created_at=clock_timestamp()-interval '11 minutes',expires_at=clock_timestamp()-interval '1 minute'
       WHERE subject=$1`, [target.subject],
    );
    const expired = await confirmIntent(target, firstSession.token, challenge);
    expect(expired.statusCode).toBe(401);
    expect((await pool.query('SELECT auth_mode FROM listener_account WHERE id=$1', [legacy.accountId])).rows[0]?.auth_mode).toBe('legacy');

    const blocked = await seedLegacyAccount(`blocked-${randomUUID()}@example.test`, 'disabled');
    const blockedSession = await seedSession(blocked.accountId);
    const blockedIntent = await postIntent(newIdentity(), blockedSession.token);
    expect(blockedIntent.statusCode).toBe(401);

    const existingIdentity = newIdentity();
    const existing = await seedActiveClerkAccount(existingIdentity);
    const unrelatedLegacy = await seedLegacyAccount();
    const unrelatedSession = await seedSession(unrelatedLegacy.accountId);
    const cannotMerge = await postIntent(existingIdentity, unrelatedSession.token);
    expect(cannotMerge.statusCode).toBe(409);
    expect(cannotMerge.json()).toMatchObject({ code: 'ACCOUNT88_LINK_CONFLICT' });
    expect((await pool.query('SELECT public_account_id FROM listener_account WHERE id=$1', [unrelatedLegacy.accountId])).rows[0]?.public_account_id).toBeNull();
    expect((await pool.query('SELECT count(*)::int AS count FROM listener_account WHERE public_account_id=$1', [existing.publicAccountId])).rows[0]?.count).toBe(1);
  });

  it('allows only one concurrent confirmation and rolls back if either proof is revoked while waiting for a lock', async () => {
    const legacy = await seedLegacyAccount();
    const session = await seedSession(legacy.accountId);
    const identity = newIdentity();
    const created = await postIntent(identity, session.token);
    expect(created.statusCode).toBe(201);
    const challenge = created.json().challenge as string;
    const [first, second] = await Promise.all([
      confirmIntent(identity, session.token, challenge),
      confirmIntent(identity, session.token, challenge),
    ]);
    expect([first.statusCode, second.statusCode].filter((status) => status === 200)).toHaveLength(1);
    expect([first.statusCode, second.statusCode].filter((status) => status === 401)).toHaveLength(1);
    expect((await pool.query('SELECT auth_mode FROM listener_account WHERE id=$1', [legacy.accountId])).rows[0]?.auth_mode).toBe('clerk');

    const waitingLegacy = await seedLegacyAccount();
    const waitingSession = await seedSession(waitingLegacy.accountId);
    const waitingIdentity = newIdentity();
    const waitingIntent = await postIntent(waitingIdentity, waitingSession.token);
    expect(waitingIntent.statusCode).toBe(201);
    const waitingChallenge = waitingIntent.json().challenge as string;
    const publicAccountId = (await pool.query<{ public_account_id: string }>(
      `SELECT public_account_id FROM public_account_credential WHERE issuer=$1 AND subject=$2`,
      [waitingIdentity.issuer, waitingIdentity.subject],
    )).rows[0]!.public_account_id;
    const lockClient = await pool.connect();
    try {
      await lockClient.query('BEGIN');
      await lockClient.query('SELECT id FROM public_account WHERE id=$1 FOR UPDATE', [publicAccountId]);
      const verified = waitForNextVerification();
      const pending = confirmIntent(waitingIdentity, waitingSession.token, waitingChallenge);
      await verified;
      await waitUntilConfirmIsLockingTarget(publicAccountId);
      revokedSubjects.add(waitingIdentity.subject);
      await lockClient.query('COMMIT');
      const revoked = await pending;
      expect(revoked.statusCode).toBe(401);
      expect(revoked.json()).toMatchObject({ code: 'ACCOUNT88_LINK_INVALID' });
      expect((await pool.query('SELECT auth_mode,password_hash FROM listener_account WHERE id=$1', [waitingLegacy.accountId])).rows[0])
        .toMatchObject({ auth_mode: 'legacy', password_hash: 'synthetic-legacy-password-hash' });
      expect((await pool.query('SELECT revoked_at FROM listener_account_session WHERE id=$1', [waitingSession.id])).rows[0]?.revoked_at).toBeNull();
      revokedSubjects.delete(waitingIdentity.subject);
    } finally {
      await lockClient.query('ROLLBACK').catch(() => undefined);
      lockClient.release();
    }

    const legacyRevokedAccount = await seedLegacyAccount();
    const legacyRevokedSession = await seedSession(legacyRevokedAccount.accountId);
    const legacyRevokedIdentity = newIdentity();
    const legacyRevokedIntent = await postIntent(legacyRevokedIdentity, legacyRevokedSession.token);
    expect(legacyRevokedIntent.statusCode).toBe(201);
    const legacyRevokedChallenge = legacyRevokedIntent.json().challenge as string;
    const legacyRevokedPublicAccount = (await pool.query<{ public_account_id: string }>(
      'SELECT public_account_id FROM public_account_credential WHERE issuer=$1 AND subject=$2',
      [legacyRevokedIdentity.issuer, legacyRevokedIdentity.subject],
    )).rows[0]!.public_account_id;
    const legacyLockClient = await pool.connect();
    try {
      await legacyLockClient.query('BEGIN');
      await legacyLockClient.query('SELECT id FROM public_account WHERE id=$1 FOR UPDATE', [legacyRevokedPublicAccount]);
      const verified = waitForNextVerification();
      const pending = confirmIntent(legacyRevokedIdentity, legacyRevokedSession.token, legacyRevokedChallenge);
      await verified;
      await waitUntilConfirmIsLockingTarget(legacyRevokedPublicAccount);
      await pool.query('UPDATE listener_account_session SET revoked_at=clock_timestamp() WHERE id=$1', [legacyRevokedSession.id]);
      await legacyLockClient.query('COMMIT');
      const revoked = await pending;
      expect(revoked.statusCode).toBe(401);
      expect(revoked.json()).toMatchObject({ code: 'LISTENER_SESSION_INVALID' });
      expect((await pool.query('SELECT auth_mode,password_hash FROM listener_account WHERE id=$1', [legacyRevokedAccount.accountId])).rows[0])
        .toMatchObject({ auth_mode: 'legacy', password_hash: 'synthetic-legacy-password-hash' });
    } finally {
      await legacyLockClient.query('ROLLBACK').catch(() => undefined);
      legacyLockClient.release();
    }
  });

  it('retains legacy access and an unused intent when the link transaction fails after starting its writes', async () => {
    const legacy = await seedLegacyAccount();
    const session = await seedSession(legacy.accountId);
    const identity = newIdentity();
    const created = await postIntent(identity, session.token);
    expect(created.statusCode).toBe(201);
    const challenge = created.json().challenge as string;
    await pool.query(`
      CREATE FUNCTION task4_reject_account88_link() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF NEW.auth_mode='clerk' THEN RAISE EXCEPTION 'synthetic transaction rollback'; END IF;
        RETURN NEW;
      END $$
    `);
    await pool.query(`
      CREATE TRIGGER task4_reject_account88_link BEFORE UPDATE OF auth_mode ON listener_account
      FOR EACH ROW EXECUTE FUNCTION task4_reject_account88_link()
    `);
    try {
      const failed = await confirmIntent(identity, session.token, challenge);
      expect(failed.statusCode).toBe(500);
      expect((await pool.query('SELECT auth_mode,password_hash FROM listener_account WHERE id=$1', [legacy.accountId])).rows[0])
        .toMatchObject({ auth_mode: 'legacy', password_hash: 'synthetic-legacy-password-hash' });
      expect((await pool.query('SELECT revoked_at FROM listener_account_session WHERE id=$1', [session.id])).rows[0]?.revoked_at).toBeNull();
      expect((await pool.query('SELECT consumed_at FROM public_account_link_intent WHERE subject=$1', [identity.subject])).rows[0]?.consumed_at).toBeNull();
    } finally {
      await pool.query('DROP TRIGGER task4_reject_account88_link ON listener_account');
      await pool.query('DROP FUNCTION task4_reject_account88_link()');
    }
    const retried = await confirmIntent(identity, session.token, challenge);
    expect(retried.statusCode, retried.body).toBe(200);
    expect((await pool.query('SELECT auth_mode FROM listener_account WHERE id=$1', [legacy.accountId])).rows[0]?.auth_mode).toBe('clerk');
  });

  it('discards malformed queued email jobs without sending', async () => {
    const legacy = await seedLegacyAccount();
    const tokenId = await seedPendingEmailJob(legacy.accountId, 'not-json');
    mail.send.mockClear();
    await dispatchListenerEmail();
    expect(mail.send).not.toHaveBeenCalled();
    const job = await pool.query<{ completed_at: Date | null; delivery_status: string }>(
      `SELECT j.completed_at,t.delivery_status FROM listener_account_email_job j
       JOIN listener_account_token t ON t.id=j.token_id WHERE j.token_id=$1`, [tokenId],
    );
    expect(job.rows[0]?.completed_at).not.toBeNull();
    expect(job.rows[0]?.delivery_status).toBe('expired');
  });
});
