import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { InjectPayload, Response as LightMyRequestResponse } from 'light-my-request';

const clerk = vi.hoisted(() => ({ verify: vi.fn(), revalidate: vi.fn() }));
vi.mock('../../src/modules/account88/clerk-adapter.js', () => ({
  verifyClerkIdentity: clerk.verify,
  revalidateClerkIdentity: clerk.revalidate,
}));

import { buildApp } from '../../src/app.js';
import { pool } from '../../src/database/client.js';
import { assertDisposableDatabase } from '../../src/lib/disposable-database.js';
import { cpfLookup, hashListenerToken, listenerSignupSchema, opaqueToken, protectListenerData, unprotectListenerData } from '../../src/lib/listener-security.js';
import { env } from '../../src/config/env.js';
import type { FastifyInstance } from 'fastify';
import type { VerifiedClerkIdentity } from '../../src/modules/account88/types.js';
import { signupListener } from '../../src/services/listener-account-service.js';

const connectionString = process.env.DATABASE_URL;
if (!connectionString) throw new Error('Account 88 profile tests require a declared disposable database.');
assertDisposableDatabase(connectionString);

const allowedOrigin = 'http://localhost:8080';
const account88Base = '/api/public/account88';
const legacyBase = '/api/public/listener-account';
const identities = new Map<string, VerifiedClerkIdentity>();
let app: FastifyInstance;
let cpfSequence = 10_000_000;

function nextCpf(): string {
  const base = String(cpfSequence++).padStart(9, '0').slice(-9);
  const checkDigit = (digits: string) => {
    const sum = [...digits].reduce((total, digit, index) => total + Number(digit) * (digits.length + 1 - index), 0);
    const result = (sum * 10) % 11;
    return result === 10 ? 0 : result;
  };
  const first = checkDigit(base);
  const second = checkDigit(base + first);
  return base + first + second;
}

function newIdentity(): VerifiedClerkIdentity {
  const subject = `user_${randomUUID()}`;
  const identity = {
    issuer: process.env.ACCOUNT88_CLERK_ISSUER!,
    subject,
    sessionId: `sess_${randomUUID()}`,
    verifiedEmail: `listener-${randomUUID()}@example.test`,
  };
  identities.set(subject, identity);
  return identity;
}

function authHeaders(identity: VerifiedClerkIdentity): Record<string, string> {
  return { authorization: `Bearer ${identity.subject}`, origin: allowedOrigin };
}

function validProfile(cpf = nextCpf()) {
  return {
    name: 'Synthetic Listener',
    neighborhood: 'Centro',
    city: 'Test City',
    phone: '24999999999',
    cpf,
    privacyAccepted: true,
  };
}

async function call(
  path: string,
  options: { method?: 'GET' | 'POST' | 'PATCH'; identity?: VerifiedClerkIdentity; payload?: InjectPayload; headers?: Record<string, string> } = {},
): Promise<LightMyRequestResponse> {
  const response = await app.inject({
    method: options.method ?? 'GET',
    url: path,
    payload: options.payload,
    headers: {
      ...(options.identity ? authHeaders(options.identity) : {}),
      ...options.headers,
    },
    remoteAddress: '127.0.0.1',
  });
  return response as LightMyRequestResponse;
}

async function counts() {
  const result = await pool.query<{ accounts: number; profiles: number; publicAccounts: number; credentials: number; orphanPublicAccounts: number }>(
    `SELECT (SELECT count(*)::int FROM listener_account) AS accounts,
      (SELECT count(*)::int FROM listener_profile) AS profiles,
      (SELECT count(*)::int FROM public_account) AS "publicAccounts",
      (SELECT count(*)::int FROM public_account_credential) AS credentials,
      (SELECT count(*)::int FROM public_account pa LEFT JOIN public_account_credential c
        ON c.public_account_id=pa.id WHERE c.id IS NULL) AS "orphanPublicAccounts"`,
  );
  return result.rows[0]!;
}

async function seedLegacyAccount(email: string, cpf: string, name = 'Synthetic Legacy Listener') {
  const profile = (await pool.query<{ id: string }>(
    `INSERT INTO listener_profile(name,neighborhood,city,phone,phone_normalized)
     VALUES($1,'Centro','Test City','24999999998','24999999998') RETURNING id`, [name],
  )).rows[0]!;
  const account = (await pool.query<{ id: string }>(
    `INSERT INTO listener_account(listener_profile_id,email_normalized,password_hash,email_verified_at,
      cpf_ciphertext,cpf_lookup,cpf_last_two,origin,status)
     VALUES($1,$2,'synthetic-legacy-hash',now(),$3,$4,$5,'web','active') RETURNING id`,
    [profile.id, email, protectListenerData(cpf), cpfLookup(cpf), cpf.slice(-2)],
  )).rows[0]!;
  return { profileId: profile.id, accountId: account.id };
}

describe('Account 88 profile API - disposable PostgreSQL', () => {
  beforeAll(async () => {
    clerk.verify.mockImplementation(async (request: { headers: Record<string, unknown> }) => {
      const authorization = request.headers.authorization;
      if (typeof authorization !== 'string' || !authorization.startsWith('Bearer ')) throw new Error('invalid fixture session');
      const subject = authorization.slice('Bearer '.length);
      const identity = identities.get(subject);
      if (!identity || subject === 'invalid-clerk') throw new Error('invalid fixture session');
      return identity;
    });
    clerk.revalidate.mockImplementation(async (identity: VerifiedClerkIdentity) => {
      const current = identities.get(identity.subject);
      if (!current || current.sessionId !== identity.sessionId) throw new Error('revoked fixture session');
      return current;
    });
    app = await buildApp();
    await app.ready();
  });

  beforeEach(async () => {
    // Unrelated test cases share loopback by default; keep their abuse budgets
    // independent while preserving the limiter across requests in each case.
    await pool.query('DELETE FROM listener_account_rate');
  });

  afterAll(async () => {
    await app?.close();
    await pool.end();
  });

  it('returns an onboarding state without a listener profile, then the active profile DTO', async () => {
    const identity = newIdentity();
    const payload = validProfile();
    const before = await counts();
    const onboarding = await call(`${account88Base}/me`, { identity });
    expect(onboarding.statusCode).toBe(200);
    expect(onboarding.json()).toMatchObject({ state: 'onboarding', profile: null });

    const completed = await call(`${account88Base}/profile/complete`, {
      method: 'POST', identity, payload,
    });
    expect(completed.statusCode, completed.body).toBe(200);
    expect(completed.json()).toMatchObject({
      name: 'Synthetic Listener', neighborhood: 'Centro', city: 'Test City',
      email: identity.verifiedEmail, cpfMasked: `***.***.***-${payload.cpf.slice(-2)}`, origin: 'web',
    });
    expect(completed.body).not.toContain(payload.cpf);
    expect(completed.body).not.toContain('publicAccountId');
    expect(completed.body).not.toContain('password');
    const persisted = await pool.query<{ email_normalized: string; auth_mode: string; password_hash: string | null; cpf_ciphertext: string; cpf_lookup: string; privacy_notice_version: string; privacy_accepted_at: Date; origin: string }>(
      `SELECT a.email_normalized,a.auth_mode,a.password_hash,a.cpf_ciphertext,a.cpf_lookup,
          a.privacy_notice_version,a.privacy_accepted_at,a.origin
       FROM listener_account a WHERE a.email_normalized=$1`, [identity.verifiedEmail],
    );
    expect(persisted.rows[0]).toMatchObject({
      email_normalized: identity.verifiedEmail, auth_mode: 'clerk', password_hash: null,
      privacy_notice_version: 'listener-account-v1-2026-11-20', origin: 'web',
    });
    expect(persisted.rows[0]!.privacy_accepted_at).toBeInstanceOf(Date);
    expect(persisted.rows[0]!.cpf_ciphertext).not.toContain(payload.cpf);
    expect(persisted.rows[0]!.cpf_lookup).toBe(cpfLookup(payload.cpf));

    const active = await call(`${account88Base}/me`, { identity });
    expect(active.statusCode).toBe(200);
    expect(active.json()).toMatchObject({ state: 'active', profile: { id: completed.json().id } });
    const after = await counts();
    expect(after.profiles).toBe(before.profiles + 1);
  });

  it('rejects every missing required field and an invalid CPF without creating a profile', async () => {
    const identity = newIdentity();
    const before = await counts();
    const base = validProfile();
    for (const field of ['name', 'neighborhood', 'city', 'phone', 'cpf', 'privacyAccepted'] as const) {
      const payload = { ...base } as Record<string, unknown>;
      delete payload[field];
      const result = await call(`${account88Base}/profile/complete`, { method: 'POST', identity, payload });
      expect(result.statusCode, `missing ${field}: ${result.body}`).toBe(400);
    }
    const invalidCpf = await call(`${account88Base}/profile/complete`, {
      method: 'POST', identity, payload: validProfile('11111111111'),
    });
    expect(invalidCpf.statusCode).toBe(400);
    expect((await counts()).profiles).toBe(before.profiles);
  });

  it('rejects caller supplied email, IDs and permissions in the strict completion body', async () => {
    const identity = newIdentity();
    const before = await counts();
    const result = await call(`${account88Base}/profile/complete`, {
      method: 'POST', identity,
      payload: { ...validProfile(), email: 'attacker@example.test', id: randomUUID(), publicAccountId: randomUUID(), role: 'admin' },
    });
    expect(result.statusCode).toBe(400);
    expect((await counts()).profiles).toBe(before.profiles);
  });

  it('returns the same profile on concurrent completion and sequential retries', async () => {
    const identity = newIdentity();
    const payload = validProfile();
    const before = await counts();
    const [first, second] = await Promise.all([
      call(`${account88Base}/profile/complete`, { method: 'POST', identity, payload }),
      call(`${account88Base}/profile/complete`, { method: 'POST', identity, payload }),
    ]);
    expect(first.statusCode, first.body).toBe(200);
    expect(second.statusCode, second.body).toBe(200);
    expect(first.json().id).toBe(second.json().id);
    const retry = await call(`${account88Base}/profile/complete`, { method: 'POST', identity, payload });
    expect(retry.statusCode).toBe(200);
    expect(retry.json().id).toBe(first.json().id);
    expect((await counts()).profiles).toBe(before.profiles + 1);
    expect(retry.json().cpfMasked).not.toContain(payload.cpf);
  });

  it('keeps the stored email when the verified Clerk email changes on completion retries', async () => {
    const identity = newIdentity();
    const payload = validProfile();
    const completed = await call(`${account88Base}/profile/complete`, { method: 'POST', identity, payload });
    expect(completed.statusCode, completed.body).toBe(200);
    const originalDto = completed.json();
    const initialCounts = await counts();
    const ownBefore = await pool.query(
      `SELECT a.id AS account_id,a.email_normalized,a.cpf_lookup,a.cpf_ciphertext,
         p.id AS profile_id,p.name,p.neighborhood,p.city,p.phone
       FROM listener_account a JOIN listener_profile p ON p.id=a.listener_profile_id
       WHERE a.email_normalized=$1`, [identity.verifiedEmail],
    );
    const initialOwn = ownBefore.rows[0];
    expect(initialOwn).toBeDefined();

    const freeEmail = `changed-free-${randomUUID()}@example.test`;
    identities.set(identity.subject, { ...identity, verifiedEmail: freeEmail });
    const freeRetry = await call(`${account88Base}/profile/complete`, {
      method: 'POST', identity, payload: { ...payload, name: 'Ignored Retry Name' },
    });
    expect(freeRetry.statusCode, freeRetry.body).toBe(200);
    expect(freeRetry.json()).toEqual(originalDto);
    expect((await counts())).toEqual(initialCounts);
    expect((await pool.query(
      `SELECT a.id AS account_id,a.email_normalized,a.cpf_lookup,a.cpf_ciphertext,
         p.id AS profile_id,p.name,p.neighborhood,p.city,p.phone
       FROM listener_account a JOIN listener_profile p ON p.id=a.listener_profile_id
       WHERE a.id=$1`, [initialOwn?.account_id],
    )).rows[0]).toEqual(initialOwn);

    const legacyEmail = `other-legacy-${randomUUID()}@example.test`;
    const legacy = await seedLegacyAccount(legacyEmail, nextCpf(), 'Untouched Legacy Profile');
    const legacyBefore = await pool.query(
      `SELECT a.id AS account_id,a.email_normalized,a.cpf_lookup,a.cpf_ciphertext,
         p.id AS profile_id,p.name,p.neighborhood,p.city,p.phone
       FROM listener_account a JOIN listener_profile p ON p.id=a.listener_profile_id
       WHERE a.id=$1`, [legacy.accountId],
    );
    const beforeLegacyRetry = await counts();
    identities.set(identity.subject, { ...identity, verifiedEmail: legacyEmail });
    const legacyEmailRetry = await call(`${account88Base}/profile/complete`, {
      method: 'POST', identity, payload: { ...payload, name: 'Another Ignored Retry Name' },
    });
    expect(legacyEmailRetry.statusCode, legacyEmailRetry.body).toBe(200);
    expect(legacyEmailRetry.json()).toEqual(originalDto);
    expect((await counts())).toEqual(beforeLegacyRetry);
    expect((await pool.query(
      `SELECT a.id AS account_id,a.email_normalized,a.cpf_lookup,a.cpf_ciphertext,
         p.id AS profile_id,p.name,p.neighborhood,p.city,p.phone
       FROM listener_account a JOIN listener_profile p ON p.id=a.listener_profile_id
       WHERE a.id=$1`, [initialOwn?.account_id],
    )).rows[0]).toEqual(initialOwn);
    expect((await pool.query(
      `SELECT a.id AS account_id,a.email_normalized,a.cpf_lookup,a.cpf_ciphertext,
         p.id AS profile_id,p.name,p.neighborhood,p.city,p.phone
       FROM listener_account a JOIN listener_profile p ON p.id=a.listener_profile_id
       WHERE a.id=$1`, [legacy.accountId],
    )).rows[0]).toEqual(legacyBefore.rows[0]);
  });

  it('rejects email or CPF already owned by a legacy account without merging or leaving a profile', async () => {
    const legacyEmail = `legacy-email-${randomUUID()}@example.test`;
    const legacyCpf = nextCpf();
    await seedLegacyAccount(legacyEmail, legacyCpf);

    const emailIdentity = newIdentity();
    emailIdentity.verifiedEmail = legacyEmail;
    identities.set(emailIdentity.subject, emailIdentity);
    const beforeEmail = await counts();
    const emailConflict = await call(`${account88Base}/profile/complete`, {
      method: 'POST', identity: emailIdentity, payload: validProfile(),
    });
    expect(emailConflict.statusCode).toBe(409);
    expect(emailConflict.json()).toMatchObject({ code: 'ACCOUNT88_PROFILE_CONFLICT' });
    expect(emailConflict.body).not.toContain(legacyEmail);
    expect((await counts()).profiles).toBe(beforeEmail.profiles);

    const cpfIdentity = newIdentity();
    const beforeCpf = await counts();
    const cpfConflict = await call(`${account88Base}/profile/complete`, {
      method: 'POST', identity: cpfIdentity, payload: validProfile(legacyCpf),
    });
    expect(cpfConflict.statusCode).toBe(409);
    expect(cpfConflict.json()).toMatchObject({ code: 'ACCOUNT88_PROFILE_CONFLICT' });
    expect(cpfConflict.body).not.toContain(legacyCpf);
    expect((await counts()).profiles).toBe(beforeCpf.profiles);
    const clerkRows = await pool.query(
      `SELECT count(*)::int AS accounts FROM listener_account a
       JOIN public_account pa ON pa.id=a.public_account_id
       JOIN public_account_credential c ON c.public_account_id=pa.id
       WHERE c.issuer=$1 AND c.subject=ANY($2::text[])`,
      [emailIdentity.issuer, [emailIdentity.subject, cpfIdentity.subject]],
    );
    expect(clerkRows.rows[0]?.accounts).toBe(0);
    expect((await counts()).orphanPublicAccounts).toBe(0);
  });

  it('updates editable profile fields while keeping CPF and email outside PATCH', async () => {
    const identity = newIdentity();
    const initial = validProfile();
    const created = await call(`${account88Base}/profile/complete`, { method: 'POST', identity, payload: initial });
    expect(created.statusCode).toBe(200);

    const invalid = await call(`${account88Base}/profile`, {
      method: 'PATCH', identity,
      payload: { name: 'Changed Listener', neighborhood: 'Centro', city: 'New City', phone: '24911112222', email: 'changed@example.test', cpf: nextCpf() },
    });
    expect(invalid.statusCode).toBe(400);

    const updated = await call(`${account88Base}/profile`, {
      method: 'PATCH', identity,
      payload: { name: 'Changed Listener', neighborhood: 'Centro', city: 'New City', phone: '24911112222' },
    });
    expect(updated.statusCode, updated.body).toBe(200);
    expect(updated.json()).toMatchObject({
      id: created.json().id, name: 'Changed Listener', city: 'New City',
      email: identity.verifiedEmail, cpfMasked: created.json().cpfMasked,
    });
  });

  it('does not fall back to a valid legacy session when Clerk verification fails', async () => {
    const email = `legacy-session-${randomUUID()}@example.test`;
    const cpf = nextCpf();
    const legacy = await seedLegacyAccount(email, cpf, 'Old Legacy Profile Data');
    const token = opaqueToken();
    await pool.query(
      `INSERT INTO listener_account_session(account_id,token_hash,transport,expires_at)
       VALUES($1,$2,'web',now()+interval '1 hour')`, [legacy.accountId, hashListenerToken(token)],
    );
    const legacyHeaders = {
      'x-listener-client': 'web',
      'x-listener-proxy-authorization': process.env.LISTENER_WEB_PROXY_SECRET!,
      'x-listener-client-ip': '127.0.0.1',
      cookie: `radio88_listener=${token}`,
    };
    const v1 = await call(`${legacyBase}/session`, { headers: legacyHeaders });
    expect(v1.statusCode, v1.body).toBe(200);
    expect(v1.body).toContain('Old Legacy Profile Data');

    const v2 = await call(`${account88Base}/me`, {
      headers: { ...legacyHeaders, authorization: 'Bearer invalid-clerk', origin: allowedOrigin },
    });
    expect(v2.statusCode).toBe(401);
    expect(v2.body).not.toContain('Old Legacy Profile Data');
    expect(v2.body).not.toContain(email);
    expect(v2.body).not.toContain(cpf);
  });

  it('blocks new legacy signups while the enabled Account 88 signup leaves pending confirmation intact', async () => {
    const before = await counts();
    const legacySignup = await call(`${legacyBase}/signup`, {
      method: 'POST',
      payload: {
        email: `blocked-legacy-${randomUUID()}@example.test`, password: 'synthetic long password',
        ...validProfile(), origin: 'web',
      },
      headers: {
        'x-listener-client': 'web',
        'x-listener-proxy-authorization': process.env.LISTENER_WEB_PROXY_SECRET!,
        'x-listener-client-ip': '127.0.0.1',
        origin: 'http://127.0.0.1:8086',
      },
    });
    expect(legacySignup.statusCode).toBe(409);
    expect(legacySignup.json()).toMatchObject({ code: 'ACCOUNT88_SIGNUP_REQUIRED' });
    expect((await counts()).accounts).toBe(before.accounts);

    const pendingEmail = `legacy-pending-${randomUUID()}@example.test`;
    const pendingPassword = 'synthetic legacy pending password';
    const input = listenerSignupSchema.parse({
      email: pendingEmail, password: pendingPassword,
      ...validProfile(), origin: 'web',
    });
    await signupListener(input);
    const pending = await pool.query<{ payload_ciphertext: string }>(
      `SELECT j.payload_ciphertext FROM listener_account_email_job j
       JOIN listener_account_token t ON t.id=j.token_id
       JOIN listener_account a ON a.id=t.account_id WHERE a.email_normalized=$1`, [pendingEmail],
    );
    const emailPayload = JSON.parse(unprotectListenerData(pending.rows[0]!.payload_ciphertext)) as { token: string };
    const confirmed = await call(`${legacyBase}/verify-email`, {
      method: 'POST', payload: { token: emailPayload.token, password: pendingPassword },
      headers: {
        'x-listener-client': 'web',
        'x-listener-proxy-authorization': process.env.LISTENER_WEB_PROXY_SECRET!,
        'x-listener-client-ip': '127.0.0.1',
        origin: 'http://127.0.0.1:8086',
      },
    });
    expect(confirmed.statusCode, confirmed.body).toBe(204);
    expect((await pool.query("SELECT status FROM listener_account WHERE email_normalized=$1", [pendingEmail])).rows[0]?.status).toBe('active');
  });

  it('honors the signup flag and refuses invalid Clerk proof without creating identity rows', async () => {
    const original = env.ACCOUNT88_SIGNUP_ENABLED;
    env.ACCOUNT88_SIGNUP_ENABLED = false;
    const identity = newIdentity();
    const before = await counts();
    try {
      const disabled = await call(`${account88Base}/profile/complete`, {
        method: 'POST', identity, payload: validProfile(),
      });
      expect(disabled.statusCode).toBe(403);
      expect(disabled.json()).toMatchObject({ code: 'ACCOUNT88_SIGNUP_DISABLED' });
    } finally {
      env.ACCOUNT88_SIGNUP_ENABLED = original;
    }
    const invalid = await call(`${account88Base}/me`, {
      headers: { authorization: 'Bearer invalid-clerk', origin: allowedOrigin },
    });
    expect(invalid.statusCode).toBe(401);
    const after = await counts();
    expect(after.profiles).toBe(before.profiles);
    expect(after.accounts).toBe(before.accounts);
  });
});
