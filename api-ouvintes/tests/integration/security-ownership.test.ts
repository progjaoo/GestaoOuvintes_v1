import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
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

assertDisposableDatabase(process.env.DATABASE_URL ?? '');

const origin = 'http://localhost:8080';
const base = '/api/public/account88';
const identities = new Map<string, VerifiedClerkIdentity>();
let app: FastifyInstance;
let cpfSequence = 120_000_000;

function cpf() {
  const baseDigits = String(cpfSequence++).slice(0, 9);
  const digit = (digits: string) => {
    const sum = [...digits].reduce((total, value, index) => total + Number(value) * (digits.length + 1 - index), 0);
    const value = (sum * 10) % 11;
    return String(value === 10 ? 0 : value);
  };
  const first = digit(baseDigits);
  return baseDigits + first + digit(baseDigits + first);
}

function identity(): VerifiedClerkIdentity {
  const value = {
    issuer: process.env.ACCOUNT88_CLERK_ISSUER!,
    subject: 'user_' + randomUUID(),
    sessionId: 'sess_' + randomUUID(),
    verifiedEmail: randomUUID() + '@example.test',
  };
  identities.set(value.subject, value);
  return value;
}

async function call(method: 'GET' | 'POST' | 'PATCH', path: string, user?: VerifiedClerkIdentity, payload?: object) {
  return app.inject({
    method,
    url: path,
    headers: { origin, ...(user ? { authorization: 'Bearer ' + user.subject } : {}) },
    payload,
    remoteAddress: '127.0.0.1',
  });
}

async function createListener(name: string) {
  const user = identity();
  const response = await call('POST', base + '/profile/complete', user, {
    name,
    neighborhood: 'Centro',
    city: 'Synthetic City',
    phone: '24999999999',
    cpf: cpf(),
    privacyAccepted: true,
  });
  expect(response.statusCode, response.body).toBe(200);
  return { user, profileId: response.json().id as string };
}

describe('Account 88 ownership security - disposable PostgreSQL', () => {
  beforeAll(async () => {
    clerk.verify.mockImplementation(async (request: { headers: Record<string, unknown> }) => {
      const token = String(request.headers.authorization ?? '').replace(/^Bearer /, '');
      const verified = identities.get(token);
      if (!verified) throw new Error('Invalid synthetic identity');
      return verified;
    });
    clerk.revalidate.mockImplementation(async (verified: VerifiedClerkIdentity) => {
      const current = identities.get(verified.subject);
      if (!current || current.sessionId !== verified.sessionId) throw new Error('Revoked synthetic identity');
      return current;
    });
    app = await buildApp();
    await app.ready();
  });

  beforeEach(async () => {
    await pool.query('DELETE FROM listener_account_rate');
  });

  afterAll(async () => {
    await app?.close();
    await pool.end();
  });

  it('derives profile ownership from Clerk and rejects another profile ID on reads and writes', async () => {
    const a = await createListener('Synthetic listener A');
    const b = await createListener('Synthetic listener B');

    const own = await call('GET', base + '/me', a.user);
    expect(own.statusCode, own.body).toBe(200);
    expect(own.json().profile).toMatchObject({ id: a.profileId, name: 'Synthetic listener A' });

    expect((await call('GET', base + '/me?profileId=' + b.profileId, a.user)).statusCode).toBe(400);
    expect((await call('GET', base + '/me?subject=' + b.user.subject, a.user)).statusCode).toBe(400);
    expect((await call('GET', base + '/promotion-entries?profileId=' + b.profileId, a.user)).statusCode).toBe(400);

    const forgedProfile = await call('PATCH', base + '/profile', a.user, {
      name: 'Attacker overwrite', neighborhood: 'Centro', city: 'Synthetic City', phone: '24999999999', profileId: b.profileId,
    });
    expect(forgedProfile.statusCode).toBe(400);

    const forgedEntry = await call('POST', base + '/promotions/synthetic/entries', a.user, {
      ruleVersion: 1, accepted: true, profileId: b.profileId,
    });
    expect(forgedEntry.statusCode).toBe(400);

    const forgedPoll = await call('POST', base + '/polls/' + b.profileId + '/submit', a.user, {
      submissionId: randomUUID(), optionId: randomUUID(), message: 'Synthetic payload', identified: true,
      privacyAccepted: true, profileId: b.profileId,
    });
    expect(forgedPoll.statusCode).toBe(400);

    const bProfile = await call('GET', base + '/me', b.user);
    expect(bProfile.statusCode, bProfile.body).toBe(200);
    expect(bProfile.json().profile).toMatchObject({ id: b.profileId, name: 'Synthetic listener B' });
  });

  it('treats SQL-shaped profile input as data and cannot reach administrative routes', async () => {
    const a = await createListener('Synthetic listener A');
    const b = await createListener('Synthetic listener B');
    const sqlText = "Listener' OR 'x' LIKE 'x'";
    const changed = await call('PATCH', base + '/profile', a.user, {
      name: sqlText, neighborhood: 'Centro', city: 'Synthetic City', phone: '24999999999',
    });
    expect(changed.statusCode, changed.body).toBe(200);
    expect(changed.json().name).toBe(sqlText);

    const rows = await pool.query<{ id: string; name: string }>(
      'SELECT id,name FROM listener_profile WHERE id = ANY($1::uuid[]) ORDER BY id', [[a.profileId, b.profileId]],
    );
    expect(rows.rows).toHaveLength(2);
    expect(rows.rows.find((row) => row.id === a.profileId)?.name).toBe(sqlText);
    expect(rows.rows.find((row) => row.id === b.profileId)?.name).toBe('Synthetic listener B');
    expect((await call('GET', '/api/admin/auth/me', a.user)).statusCode).toBe(401);
  });
});
