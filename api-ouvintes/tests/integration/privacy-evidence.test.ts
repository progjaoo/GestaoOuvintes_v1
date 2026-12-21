import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { InjectPayload, Response as LightMyRequestResponse } from 'light-my-request';
import type { FastifyInstance } from 'fastify';

const clerk = vi.hoisted(() => ({ verify: vi.fn(), revalidate: vi.fn() }));
vi.mock('../../src/modules/account88/clerk-adapter.js', () => ({
  verifyClerkIdentity: clerk.verify,
  revalidateClerkIdentity: clerk.revalidate,
}));

import { buildApp } from '../../src/app.js';
import { pool } from '../../src/database/client.js';
import { assertDisposableDatabase } from '../../src/lib/disposable-database.js';
import type { VerifiedClerkIdentity } from '../../src/modules/account88/types.js';

const connectionString = process.env.DATABASE_URL;
if (!connectionString) throw new Error('Privacy evidence tests require a declared disposable database.');
assertDisposableDatabase(connectionString);

const allowedOrigin = 'http://localhost:8080';
let app: FastifyInstance;
const identities = new Map<string, VerifiedClerkIdentity>();
let cpfSequence = 91_000_000;

function nextCpf(): string {
  const base = String(cpfSequence++).padStart(9, '0').slice(-9);
  const digit = (digits: string) => {
    const sum = [...digits].reduce((total, value, index) => total + Number(value) * (digits.length + 1 - index), 0);
    const result = (sum * 10) % 11;
    return result === 10 ? 0 : result;
  };
  const first = digit(base);
  return `${base}${first}${digit(`${base}${first}`)}`;
}

function newIdentity(): VerifiedClerkIdentity {
  const identity = {
    issuer: process.env.ACCOUNT88_CLERK_ISSUER!,
    subject: `user_${randomUUID()}`,
    sessionId: `sess_${randomUUID()}`,
    verifiedEmail: `privacy-${randomUUID()}@example.test`,
  };
  identities.set(identity.subject, identity);
  return identity;
}

async function call(path: string, identity: VerifiedClerkIdentity, method: 'GET' | 'POST' = 'GET', payload?: InjectPayload): Promise<LightMyRequestResponse> {
  const response = await app.inject({
    method,
    url: path,
    payload,
    headers: { authorization: `Bearer ${identity.subject}`, origin: allowedOrigin },
    remoteAddress: '127.0.0.1',
  });
  return response as LightMyRequestResponse;
}

describe('Account 88 privacy evidence - disposable PostgreSQL', () => {
  beforeAll(async () => {
    clerk.verify.mockImplementation(async (request: { headers: Record<string, unknown> }) => {
      const token = request.headers.authorization;
      if (typeof token !== 'string' || !token.startsWith('Bearer ')) throw new Error('invalid fixture session');
      const identity = identities.get(token.slice('Bearer '.length));
      if (!identity) throw new Error('invalid fixture session');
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

  afterAll(async () => {
    await app?.close();
    await pool.end();
  });

  it('requires the current notice acknowledgment and persists its server version only with the completed profile', async () => {
    const identity = newIdentity();
    const onboarding = await call('/api/public/account88/me', identity);
    expect(onboarding.statusCode).toBe(200);
    expect(onboarding.json()).toMatchObject({ state: 'onboarding', profile: null });

    const cpf = nextCpf();
    const profile = { name: 'Synthetic Listener', neighborhood: 'Centro', city: 'Test City', phone: '24999999999', cpf };
    const before = Number((await pool.query('SELECT count(*) FROM listener_profile')).rows[0]!.count);
    const declined = await call('/api/public/account88/profile/complete', identity, 'POST', { ...profile, privacyAccepted: false });
    expect(declined.statusCode).toBe(400);
    expect(Number((await pool.query('SELECT count(*) FROM listener_profile')).rows[0]!.count)).toBe(before);

    const accepted = await call('/api/public/account88/profile/complete', identity, 'POST', { ...profile, privacyAccepted: true });
    expect(accepted.statusCode, accepted.body).toBe(200);
    expect(accepted.body).not.toContain(cpf);

    const persisted = await pool.query<{ privacy_notice_version: string; privacy_accepted_at: Date | null; origin: string; cpf_ciphertext: string }>(
      `SELECT privacy_notice_version,privacy_accepted_at,origin,cpf_ciphertext
       FROM listener_account WHERE email_normalized=$1`, [identity.verifiedEmail],
    );
    expect(persisted.rows).toHaveLength(1);
    expect(persisted.rows[0]).toMatchObject({
      privacy_notice_version: 'listener-account-v1-2026-11-20',
      origin: 'web',
    });
    expect(persisted.rows[0]!.privacy_accepted_at).toBeInstanceOf(Date);
    expect(persisted.rows[0]!.cpf_ciphertext).not.toContain(cpf);
  });
});
