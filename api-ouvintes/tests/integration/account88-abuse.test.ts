import { randomUUID, createHmac } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
const authState = vi.hoisted(() => ({ attempts: 0 }));
vi.mock('../../src/services/auth-service.js', async (importOriginal) => ({
  ...await importOriginal<typeof import('../../src/services/auth-service.js')>(),
  authenticateAdmin: vi.fn(async () => {
    authState.attempts += 1;
    throw Object.assign(new Error('synthetic invalid credentials'), { statusCode: 401 });
  }),
}));
import { env } from '../../src/config/env.js';
import { closeDatabase, pool } from '../../src/database/client.js';
import { assertDisposableDatabase } from '../../src/lib/disposable-database.js';
import { cleanupListenerIdentity } from '../../src/services/listener-email-outbox.js';
import { reserveListenerRequest } from '../../src/services/listener-account-service.js';
import type { FastifyInstance } from 'fastify';

const runDisposableSuite = process.env.RUN_ACCOUNT88_ABUSE_TESTS === 'true';
const suite = runDisposableSuite ? describe : describe.skip;
if (runDisposableSuite) assertDisposableDatabase(process.env.DATABASE_URL ?? '');

suite('Account88 shared abuse budget (disposable database only)', () => {
  let app: FastifyInstance | undefined;
  beforeAll(async () => {
    const { buildApp } = await import('../../src/app.js');
    app = await buildApp();
  });
  afterAll(async () => {
    await app?.close();
    await closeDatabase();
  });

  it('blocks the ninth administrative login for one identifier before credential verification', async () => {
    authState.attempts = 0;
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const response = await app!.inject({
        method: 'POST',
        url: '/api/admin/auth/login',
        payload: { identifier: 'synthetic-admin@example.test', password: 'synthetic invalid password' },
      });
      expect(response.statusCode).toBe(401);
    }
    const blocked = await app!.inject({
      method: 'POST',
      url: '/api/admin/auth/login',
      payload: { identifier: 'synthetic-admin@example.test', password: 'synthetic invalid password' },
    });
    expect(blocked.statusCode).toBe(429);
    expect(blocked.headers['retry-after']).toMatch(/^\d+$/);
    expect(authState.attempts).toBe(8);
  });

  it('shares an atomic fixed-window budget across concurrent PostgreSQL connections', async () => {
    const key = `plan026-abuse-concurrency:${randomUUID()}`;
    const results = await Promise.all(Array.from({ length: 12 }, () => reserveListenerRequest(key, 3, 60)));
    expect(results.filter((result) => result.allowed)).toHaveLength(3);
    expect(results.filter((result) => !result.allowed)).toHaveLength(9);
    expect(results.filter((result) => !result.allowed).every((result) => result.retryAfterSeconds > 0)).toBe(true);
  });

  it('opens a new budget after the selected window expires', async () => {
    const key = `plan026-abuse-expiry:${randomUUID()}`;
    expect((await reserveListenerRequest(key, 1, 1)).allowed).toBe(true);
    expect((await reserveListenerRequest(key, 1, 1)).allowed).toBe(false);
    await new Promise((resolve) => setTimeout(resolve, 1_100));
    expect((await reserveListenerRequest(key, 1, 1)).allowed).toBe(true);
  });

  it('keeps identifier material out of the rate table and has an expiry index', async () => {
    const email = `synthetic-${randomUUID()}@example.test`;
    const hash = createHmac('sha256', env.IP_HASH_SECRET).update(`listener-rate:admin-login-id:${email}`).digest('hex');
    await reserveListenerRequest(`admin-login-id:${email}`, 1, 900);
    const row = (await pool.query<{ key_hash: string }>('SELECT key_hash FROM listener_account_rate WHERE key_hash=$1', [hash])).rows[0];
    expect(row?.key_hash).toBe(hash);
    const indexes = await pool.query<{ indexname: string }>(`SELECT indexname FROM pg_indexes WHERE tablename='listener_account_rate'`);
    expect(indexes.rows.map((item) => item.indexname)).toContain('listener_account_rate_started_at_idx');
  });

  it('cleans expired rate entries in bounded batches', async () => {
    const marker = randomUUID();
    const hashes = Array.from({ length: 1_001 }, (_, index) => createHmac('sha256', env.IP_HASH_SECRET)
      .update(`listener-rate:plan026-cleanup:${marker}:${index}`).digest('hex'));
    await pool.query(
      `INSERT INTO listener_account_rate(key_hash,started_at,attempts)
       SELECT generated.key_hash,clock_timestamp()-interval '2 days',1 FROM unnest($1::text[]) AS generated(key_hash)
       ON CONFLICT(key_hash) DO NOTHING`,
      [hashes],
    );
    await cleanupListenerIdentity();
    const remaining = await pool.query<{ count: string }>(
      'SELECT count(*)::text AS count FROM listener_account_rate WHERE key_hash::text=ANY($1::text[])', [hashes],
    );
    expect(Number(remaining.rows[0]?.count)).toBe(1);
  });
});
