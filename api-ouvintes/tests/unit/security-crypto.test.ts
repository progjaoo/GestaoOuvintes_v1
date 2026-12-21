import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

vi.mock('dotenv/config', () => ({}));

describe('listener personal-data encryption', () => {
  let security: typeof import('../../src/lib/listener-security.js');

  beforeAll(async () => {
    vi.stubEnv('NODE_ENV', 'test');
    vi.stubEnv('DATABASE_URL', 'postgresql://127.0.0.1:1/account88_crypto_test');
    vi.stubEnv('DATABASE_SSL', 'false');
    vi.stubEnv('JWT_SECRET', 'plan026-security-crypto-test-jwt-secret-32');
    vi.stubEnv('IP_HASH_SECRET', 'plan026-security-crypto-test-ip-hash');
    vi.stubEnv('ADMIN_INITIAL_PASSWORD', 'synthetic-security-crypto-admin-password');
    vi.stubEnv('CAMPAIGN_STARTS_AT', '2026-01-01T00:00:00Z');
    vi.stubEnv('LISTENER_CPF_ENCRYPTION_KEY', '11'.repeat(32));
    vi.stubEnv('LISTENER_CPF_HMAC_KEY', '22'.repeat(32));
    vi.resetModules();
    security = await import('../../src/lib/listener-security.js');
  });

  afterAll(() => { vi.unstubAllEnvs(); });

  it('encrypts with authenticated AES-GCM and random nonce', () => {
    const value = '12345678909';
    const first = security.protectListenerData(value);
    const second = security.protectListenerData(value);
    expect(first).not.toContain(value);
    expect(second).not.toBe(first);
    expect(security.unprotectListenerData(first)).toBe(value);
  });

  it('rejects changed ciphertext and a value encrypted with a different key', async () => {
    const encrypted = security.protectListenerData('synthetic private value');
    const parts = encrypted.split('.');
    parts[2] = (parts[2]![0] === 'A' ? 'B' : 'A') + parts[2]!.slice(1);
    expect(() => security.unprotectListenerData(parts.join('.'))).toThrow();

    vi.stubEnv('LISTENER_CPF_ENCRYPTION_KEY', '33'.repeat(32));
    vi.resetModules();
    const wrongKey = await import('../../src/lib/listener-security.js');
    expect(() => wrongKey.unprotectListenerData(encrypted)).toThrow();
  });
});
