import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

vi.mock('dotenv/config', () => ({}));

describe('HTTP security baseline', () => {
  let app: Awaited<ReturnType<(typeof import('../../src/app.js'))['buildApp']>>;
  let pool: (typeof import('../../src/database/client.js'))['pool'];

  beforeAll(async () => {
    vi.stubEnv('NODE_ENV', 'test');
    vi.stubEnv('DATABASE_URL', 'postgresql://127.0.0.1:1/account88_security_test');
    vi.stubEnv('DATABASE_SSL', 'false');
    vi.stubEnv('JWT_SECRET', 'plan026-security-config-test-jwt-secret-32');
    vi.stubEnv('IP_HASH_SECRET', 'plan026-security-config-test-ip-hash');
    vi.stubEnv('ADMIN_INITIAL_PASSWORD', 'synthetic-security-config-admin-password');
    vi.stubEnv('CAMPAIGN_STARTS_AT', '2026-01-01T00:00:00Z');
    vi.stubEnv('CORS_ALLOWED_ORIGINS', 'http://localhost:8080');
    vi.resetModules();
    const application = await import('../../src/app.js');
    const database = await import('../../src/database/client.js');
    app = await application.buildApp();
    pool = database.pool;
    await app.ready();
  });

  afterAll(async () => {
    await app?.close();
    await pool?.end();
    vi.unstubAllEnvs();
  });

  it('sends safe baseline headers without persisting HSTS on local HTTP', async () => {
    const response = await app.inject('/health');
    expect(response.statusCode).toBe(200);
    expect(response.headers['x-content-type-options']).toBe('nosniff');
    expect(response.headers['x-frame-options']).toBe('DENY');
    expect(response.headers['referrer-policy']).toBe('strict-origin-when-cross-origin');
    expect(response.headers['strict-transport-security']).toBeUndefined();
    expect(response.headers['content-security-policy']).toBeUndefined();
  });

  it('allows only the configured browser origin and does not expose stack traces on failure', async () => {
    const allowed = await app.inject({
      method: 'OPTIONS', url: '/api/public/account88/me',
      headers: { origin: 'http://localhost:8080', 'access-control-request-method': 'GET' },
    });
    expect(allowed.statusCode).toBe(204);
    expect(allowed.headers['access-control-allow-origin']).toBe('http://localhost:8080');

    const denied = await app.inject({
      method: 'OPTIONS', url: '/api/public/account88/me',
      headers: { origin: 'https://untrusted.example.test', 'access-control-request-method': 'GET' },
    });
    expect(denied.statusCode).toBe(403);
    expect(denied.headers['access-control-allow-origin']).toBeUndefined();

    const failed = await app.inject('/ready');
    expect(failed.statusCode).toBe(500);
    expect(failed.body).not.toContain('stack');
    expect(failed.body).not.toContain('postgresql://');
  });
});
