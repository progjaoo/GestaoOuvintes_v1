import { describe, expect, it } from 'vitest';
import {
  createRequestBudgetEnforcer,
  RequestBudgetExceeded,
  RequestBudgetUnavailable,
} from '../../src/services/security/request-budget.js';

type Entry = { count: number; resetAt: number };

function createStore() {
  const rows = new Map<string, Entry>();
  let now = 1_000;
  const reserve = async (identifier: string, limit: number, windowSeconds: number) => {
    const windowMs = windowSeconds * 1_000;
    const prior = rows.get(identifier);
    const row = !prior || prior.resetAt <= now
      ? { count: 1, resetAt: now + windowMs }
      : { ...prior, count: prior.count + 1 };
    rows.set(identifier, row);
    return {
      allowed: row.count <= limit,
      retryAfterSeconds: Math.max(1, Math.ceil((row.resetAt - now) / 1_000)),
    };
  };
  return { reserve, rows, advance: (milliseconds: number) => { now += milliseconds; } };
}

describe('request budget enforcer', () => {
  it('allows N requests and denies N+1 with a retry delay', async () => {
    const store = createStore();
    const budget = createRequestBudgetEnforcer(store.reserve);
    const input = { bucket: 'account88.me', ipKey: '192.0.2.1', ip: { limit: 2, windowSeconds: 60 } };

    await expect(budget.enforceIp(input)).resolves.toBeUndefined();
    await expect(budget.enforceIp(input)).resolves.toBeUndefined();
    await expect(budget.enforceIp(input)).rejects.toMatchObject({
      statusCode: 429,
      code: 'REQUEST_RATE_LIMITED',
      retryAfterSeconds: 60,
    });
  });

  it('opens a new fixed window after expiry', async () => {
    const store = createStore();
    const budget = createRequestBudgetEnforcer(store.reserve);
    const input = { bucket: 'account88.me', ipKey: '192.0.2.1', ip: { limit: 1, windowSeconds: 60 } };

    await budget.enforceIp(input);
    await expect(budget.enforceIp(input)).rejects.toBeInstanceOf(RequestBudgetExceeded);
    store.advance(60_000);
    await expect(budget.enforceIp(input)).resolves.toBeUndefined();
  });

  it('keeps separate principals in separate buckets on a shared IP', async () => {
    const store = createStore();
    const budget = createRequestBudgetEnforcer(store.reserve);
    const input = {
      bucket: 'account88.poll',
      ipKey: '192.0.2.1',
      ip: { limit: 20, windowSeconds: 60 },
      principal: { key: 'user-a', limit: 1, windowSeconds: 60 },
    };

    await budget.enforcePrincipal(input);
    await expect(budget.enforcePrincipal(input)).rejects.toBeInstanceOf(RequestBudgetExceeded);
    await expect(budget.enforcePrincipal({ ...input, principal: { ...input.principal, key: 'user-b' } }))
      .resolves.toBeUndefined();
  });

  it('does not let one principal consume another listener’s budget on a shared network', async () => {
    const store = createStore();
    const budget = createRequestBudgetEnforcer(store.reserve);
    const base = {
      bucket: 'account88.read',
      ipKey: '192.0.2.1',
      ip: { limit: 10, windowSeconds: 60 },
    };

    await budget.enforce({ ...base, principal: { key: 'listener-a', limit: 1, windowSeconds: 60 } });
    await expect(budget.enforce({ ...base, principal: { key: 'listener-a', limit: 1, windowSeconds: 60 } }))
      .rejects.toBeInstanceOf(RequestBudgetExceeded);
    await expect(budget.enforce({ ...base, principal: { key: 'listener-b', limit: 1, windowSeconds: 60 } }))
      .resolves.toBeUndefined();
  });

  it('fails closed with a generic service error when the store is unavailable', async () => {
    const budget = createRequestBudgetEnforcer(async () => { throw new Error('database detail'); });

    await expect(budget.enforceIp({
      bucket: 'account88.me', ipKey: '192.0.2.1', ip: { limit: 2, windowSeconds: 60 },
    })).rejects.toMatchObject({
      statusCode: 503,
      code: 'REQUEST_BUDGET_UNAVAILABLE',
      message: 'Servico temporariamente indisponivel.',
    });
  });

  it('uses independent HMAC input keys for IP and principal buckets', async () => {
    const keys: string[] = [];
    const budget = createRequestBudgetEnforcer(async (key) => {
      keys.push(key);
      return { allowed: true, retryAfterSeconds: 0 };
    });

    await budget.enforce({
      bucket: 'account88.me',
      ipKey: '198.51.100.12',
      ip: { limit: 60, windowSeconds: 60 },
      principal: { key: 'user-123', limit: 30, windowSeconds: 60 },
    });

    expect(keys).toEqual([
      'request-budget:v1:account88.me:ip:198.51.100.12',
      'request-budget:v1:account88.me:principal:user-123',
    ]);
  });
});
