import { describe, expect, it, vi } from 'vitest';

describe('music request HTTP quota', () => {
  it('preserves the domain quota while keeping abuse errors generic', async () => {
    const values = { NODE_ENV: 'test', DATABASE_URL: 'postgresql://synthetic:synthetic@127.0.0.1:1/music_request_test', JWT_SECRET: 'plan029-synthetic-secret-longer-than-32-characters', IP_HASH_SECRET: 'plan029-synthetic-hash-secret', ADMIN_INITIAL_PASSWORD: 'plan029-synthetic-password', CAMPAIGN_STARTS_AT: '2026-01-01T00:00:00Z' };
    for (const [key, value] of Object.entries(values)) vi.stubEnv(key, value);
    const { buildApp } = await import('../../src/app.js');
    const { AppError } = await import('../../src/lib/errors.js');
    const app = await buildApp();
    const nextAllowedAt = '2026-12-18T01:00:00.000Z';
    app.get('/quota-test', () => { throw new AppError(429, 'MUSIC_REQUEST_QUOTA_REACHED', 'Quota', { nextAllowedAt }); });
    app.get('/abuse-test', () => { throw new AppError(429, 'INTERNAL_ABUSE', 'Internal'); });
    try {
      const quota = await app.inject('/quota-test');
      expect(quota.statusCode).toBe(429);
      expect(quota.json()).toMatchObject({ code: 'MUSIC_REQUEST_QUOTA_REACHED', details: { nextAllowedAt } });
      expect((await app.inject('/abuse-test')).json().code).toBe('RATE_LIMIT_EXCEEDED');
    } finally { await app.close(); vi.unstubAllEnvs(); }
  });
});
