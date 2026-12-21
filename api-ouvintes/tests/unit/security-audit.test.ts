import { describe, expect, it, vi } from 'vitest';
import {
  recordSecurityEvent,
  safeErrorMetadata,
  securityActorReference,
} from '../../src/services/security/audit-event.js';

const logger = () => ({ info: vi.fn(), warn: vi.fn() });

describe('redacted security audit events', () => {
  it('logs only allowlisted fields and opaque references', () => {
    const log = logger();
    const email = 'synthetic@example.test';
    const actorId = securityActorReference('fixture-key', 'login', email);
    recordSecurityEvent(log as never, {
      type: 'privacy.data.updated',
      actorId,
      resourceType: 'listener_profile',
      resourceId: '550e8400-e29b-41d4-a716-446655440000',
      outcome: 'success',
      requestId: 'req-security-test',
      fieldNames: ['name', 'email', 'cpf', 'password', 'token', 'cpf_ciphertext'],
    });

    const logged = JSON.stringify(log.info.mock.calls);
    expect(logged).toContain('privacy.data.updated');
    expect(logged).toContain('550e8400-e29b-41d4-a716-446655440000');
    expect(logged).toContain('hmac:');
    expect(logged).not.toContain(email);
    expect(logged).not.toContain('password');
    expect(logged).not.toContain('token');
    expect(logged).not.toContain('cpf_ciphertext');
  });

  it('emits one observation alert after more than 20 failures for one opaque principal', () => {
    const log = logger();
    const actorId = securityActorReference('fixture-key', 'login', 'listener@example.test')!;
    for (let index = 0; index < 21; index += 1) {
      recordSecurityEvent(log as never, {
        type: 'auth.login', actorId, outcome: 'denied', requestId: 'req-' + index,
      });
    }
    expect(log.warn.mock.calls.filter(([data]) => typeof data === 'object' && data !== null && 'securityAlert' in data)).toHaveLength(1);
    expect(JSON.stringify(log.warn.mock.calls)).not.toContain('listener@example.test');
  });

  it('emits one global observation alert after more than 100 denied requests', () => {
    const log = logger();
    for (let index = 0; index < 101; index += 1) {
      recordSecurityEvent(log as never, {
        type: 'access.denied', outcome: 'denied', requestId: 'global-' + index,
      });
    }
    expect(log.warn.mock.calls.filter(([data]) => typeof data === 'object' && data !== null && 'securityAlert' in data)).toHaveLength(1);
    expect(JSON.stringify(log.warn.mock.calls)).not.toContain('actorId');
  });

  it('never serializes error messages, causes, stack traces or URLs into audit fields', () => {
    const error = new Error('email=private@example.test password=secret-token CPF=12345678909 https://url.test?token=secret');
    error.cause = new Error('provider token=upstream-secret');
    const safe = JSON.stringify(safeErrorMetadata(error));
    expect(safe).toContain('Error');
    for (const secret of ['private@example.test', 'password=secret-token', '12345678909', 'upstream-secret', 'https://url.test']) {
      expect(safe).not.toContain(secret);
    }
  });

  it('drops unknown resource types and malformed field lists instead of logging caller data', () => {
    const log = logger();
    recordSecurityEvent(log as never, {
      type: 'privacy.data.read',
      resourceType: 'unknown-sensitive-value' as never,
      outcome: 'success',
      requestId: 'req-safe',
      fieldNames: 'cpf=12345678909' as never,
    });
    const logged = JSON.stringify(log.info.mock.calls);
    expect(logged).not.toContain('unknown-sensitive-value');
    expect(logged).not.toContain('12345678909');
  });
});
