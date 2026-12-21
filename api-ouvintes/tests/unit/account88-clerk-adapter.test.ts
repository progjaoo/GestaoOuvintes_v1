import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FastifyRequest } from 'fastify';

const clerk = vi.hoisted(() => {
  const client = {
    authenticateRequest: vi.fn(),
    sessions: { getSession: vi.fn() },
    users: { getUser: vi.fn() },
  };
  return { client, createClerkClient: vi.fn(() => client) };
});

vi.mock('@clerk/backend', () => ({ createClerkClient: clerk.createClerkClient }));
vi.mock('dotenv/config', () => ({}));

const issuer = 'https://account88-test.clerk.accounts.dev';
const origin = 'http://localhost:8080';
const subject = 'user_fixture_only';
const sessionId = 'sess_fixture_only';
const emailAddressId = 'idn_fixture_only';
const syntheticSecretKey = 'sk_test_fixture_only_not_a_credential';
const syntheticPublishableKey = 'pk_test_Zml4dHVyZS5jbGVyay5hY2NvdW50cy5kZXY';
const syntheticProfileIdentity = {
  issuer,
  subject,
  sessionId,
  verifiedEmail: 'listener@example.test',
};

type AuthCase = {
  authenticated?: boolean;
  tokenType?: string;
  issuer?: string;
  authorizedParty?: string;
  subject?: string;
  sessionId?: string;
  expiresAt?: number;
};

function setAuthenticatedState(overrides: AuthCase = {}) {
  const claims = {
    iss: overrides.issuer ?? issuer,
    azp: overrides.authorizedParty ?? origin,
    sub: overrides.subject ?? subject,
    sid: overrides.sessionId ?? sessionId,
    exp: overrides.expiresAt ?? Math.floor(Date.now() / 1000) + 300,
  };
  const auth = {
    isAuthenticated: overrides.authenticated ?? true,
    tokenType: overrides.tokenType ?? 'session_token',
    userId: claims.sub,
    sessionId: claims.sid,
    sessionClaims: claims,
  };
  clerk.client.authenticateRequest.mockResolvedValue({
    isAuthenticated: auth.isAuthenticated,
    tokenType: auth.tokenType,
    toAuth: () => auth,
  });
}

function setActiveProviderRecords() {
  clerk.client.sessions.getSession.mockResolvedValue({
    id: sessionId,
    userId: subject,
    status: 'active',
    expireAt: Date.now() + 300_000,
  });
  clerk.client.users.getUser.mockResolvedValue({
    id: subject,
    banned: false,
    locked: false,
    deprovisioned: false,
    primaryEmailAddressId: emailAddressId,
    emailAddresses: [{
      id: emailAddressId,
      emailAddress: 'listener@example.test',
      verification: { status: 'verified' },
    }],
  });
}

function accountRequest(options: { authorization?: string; origin?: string; cookie?: string } = {}) {
  const headers: Record<string, string> = {};
  if (options.authorization !== undefined) headers.authorization = options.authorization;
  if (options.origin !== undefined) headers.origin = options.origin;
  if (options.cookie !== undefined) headers.cookie = options.cookie;
  return { headers } as unknown as FastifyRequest;
}

async function loadAdapter() {
  return import('../../src/modules/account88/clerk-adapter.js');
}

beforeEach(() => {
  vi.resetModules();
  vi.resetAllMocks();
  clerk.createClerkClient.mockReturnValue(clerk.client);

  for (const key of Object.keys(process.env)) {
    if (key.startsWith('ACCOUNT88_')) vi.stubEnv(key, undefined);
  }
  for (const [key, value] of Object.entries({
    NODE_ENV: 'test',
    DATABASE_URL: 'postgresql://127.0.0.1:1/fixture_test',
    JWT_SECRET: 'fixture-jwt-secret-longer-than-32-characters',
    IP_HASH_SECRET: 'fixture-ip-secret',
    ADMIN_INITIAL_PASSWORD: 'synthetic-admin-password',
    CAMPAIGN_STARTS_AT: '2026-01-01T00:00:00Z',
  })) vi.stubEnv(key, value);
});

afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); });

async function enableAccount88() {
  for (const [key, value] of Object.entries({
    ACCOUNT88_ENABLED: 'true',
    ACCOUNT88_SIGNUP_ENABLED: 'true',
    ACCOUNT88_LINKING_ENABLED: 'true',
    ACCOUNT88_IDENTIFIED_POLLS_ENABLED: 'true',
    ACCOUNT88_CLERK_SECRET_KEY: syntheticSecretKey,
    ACCOUNT88_CLERK_PUBLISHABLE_KEY: syntheticPublishableKey,
    ACCOUNT88_CLERK_ISSUER: issuer,
    ACCOUNT88_CLERK_ALLOWED_ORIGINS: origin,
  })) vi.stubEnv(key, value);
  await import('../../src/config/env.js');
}

async function loadEnabledAdapter() {
  await enableAccount88();
  return loadAdapter();
}

describe('Account 88 Clerk adapter', () => {
  it('keeps bootstrap disabled without Clerk keys by default', async () => {
    const { env } = await import('../../src/config/env.js');
    expect(env.ACCOUNT88_ENABLED).toBe(false);
    expect(env.ACCOUNT88_SIGNUP_ENABLED).toBe(false);
    expect(env.ACCOUNT88_LINKING_ENABLED).toBe(false);
    expect(env.ACCOUNT88_IDENTIFIED_POLLS_ENABLED).toBe(false);
  });

  it('requires the main flag before enabling any dependent Account 88 feature', async () => {
    vi.stubEnv('ACCOUNT88_SIGNUP_ENABLED', 'true');
    await expect(import('../../src/config/env.js')).rejects.toThrow('require ACCOUNT88_ENABLED');
  });

  it('requires complete Clerk settings before enabling Account 88', async () => {
    vi.stubEnv('ACCOUNT88_ENABLED', 'true');
    await expect(import('../../src/config/env.js')).rejects.toThrow('requires Clerk server configuration');
  });

  it('accepts only an explicit Bearer session and returns provider-verified identity', async () => {
    await enableAccount88();
    setAuthenticatedState();
    setActiveProviderRecords();
    const { verifyClerkIdentity } = await loadAdapter();

    await expect(verifyClerkIdentity(accountRequest({
      authorization: 'Bearer synthetic-session-token',
      origin,
      cookie: '__session=must-not-be-used',
    }))).resolves.toEqual(syntheticProfileIdentity);

    expect(clerk.createClerkClient).toHaveBeenCalledWith(expect.objectContaining({
      secretKey: syntheticSecretKey,
      publishableKey: syntheticPublishableKey,
    }));
    const [sdkRequest, verifyOptions] = clerk.client.authenticateRequest.mock.calls[0] as [Request, Record<string, unknown>];
    expect(sdkRequest.headers.get('authorization')).toBe('Bearer synthetic-session-token');
    expect(sdkRequest.headers.get('origin')).toBe(origin);
    expect([...sdkRequest.headers.keys()].sort()).toEqual(['authorization', 'origin']);
    expect(verifyOptions).toMatchObject({
      issuer,
      authorizedParties: [origin],
      acceptsToken: 'session_token',
    });
    expect(clerk.client.sessions.getSession).toHaveBeenCalledWith(sessionId);
    expect(clerk.client.users.getUser).toHaveBeenCalledWith(subject);
  });

  it('rejects missing or non-Bearer authorization headers', async () => {
    await enableAccount88();
    const { verifyClerkIdentity } = await loadAdapter();
    await expect(verifyClerkIdentity(accountRequest({ origin }))).rejects.toThrow();
    await expect(verifyClerkIdentity(accountRequest({ authorization: 'Basic synthetic', origin }))).rejects.toThrow();
    expect(clerk.client.authenticateRequest).not.toHaveBeenCalled();
  });

  it('rejects an unapproved or missing Origin before Clerk verification', async () => {
    await enableAccount88();
    const { verifyClerkIdentity } = await loadAdapter();
    await expect(verifyClerkIdentity(accountRequest({
      authorization: 'Bearer synthetic-session-token',
      origin: 'https://attacker.example',
    }))).rejects.toThrow();
    await expect(verifyClerkIdentity(accountRequest({ authorization: 'Bearer synthetic-session-token' }))).rejects.toThrow();
    expect(clerk.client.authenticateRequest).not.toHaveBeenCalled();
    expect(clerk.createClerkClient).not.toHaveBeenCalled();
  });

  it('rejects a token whose verified issuer or authorized party differs from configuration', async () => {
    await enableAccount88();
    const { verifyClerkIdentity } = await loadAdapter();
    setAuthenticatedState({ issuer: 'https://other-instance.clerk.accounts.dev' });
    await expect(verifyClerkIdentity(accountRequest({ authorization: 'Bearer synthetic-token', origin }))).rejects.toThrow();
    expect(clerk.client.sessions.getSession).not.toHaveBeenCalled();

    setAuthenticatedState({ authorizedParty: 'https://other.example' });
    await expect(verifyClerkIdentity(accountRequest({ authorization: 'Bearer synthetic-token', origin }))).rejects.toThrow();
    expect(clerk.client.sessions.getSession).not.toHaveBeenCalled();
  });

  it('rejects subject or session claims that do not match active provider records', async () => {
    await enableAccount88();
    setActiveProviderRecords();
    const { verifyClerkIdentity } = await loadAdapter();

    setAuthenticatedState({ subject: 'user_other_fixture' });
    await expect(verifyClerkIdentity(accountRequest({ authorization: 'Bearer synthetic-token', origin }))).rejects.toThrow();

    setAuthenticatedState({ sessionId: 'sess_other_fixture' });
    await expect(verifyClerkIdentity(accountRequest({ authorization: 'Bearer synthetic-token', origin }))).rejects.toThrow();
  });

  it('rejects an expired or unauthenticated session token', async () => {
    await enableAccount88();
    const { verifyClerkIdentity } = await loadAdapter();
    setAuthenticatedState({ authenticated: false, expiresAt: Math.floor(Date.now() / 1000) - 60 });
    await expect(verifyClerkIdentity(accountRequest({ authorization: 'Bearer expired-token', origin }))).rejects.toThrow();
    expect(clerk.client.sessions.getSession).not.toHaveBeenCalled();
  });

  it('rejects machine tokens even when the provider returns an authenticated state', async () => {
    await enableAccount88();
    setAuthenticatedState({ tokenType: 'api_key' });
    const { verifyClerkIdentity } = await loadAdapter();
    await expect(verifyClerkIdentity(accountRequest({ authorization: 'Bearer synthetic-machine-token', origin }))).rejects.toThrow();
    expect(clerk.client.sessions.getSession).not.toHaveBeenCalled();
  });

  it('rejects revoked, expired, or mismatched backend sessions', async () => {
    await enableAccount88();
    setAuthenticatedState();
    setActiveProviderRecords();
    const { verifyClerkIdentity } = await loadAdapter();

    clerk.client.sessions.getSession.mockResolvedValueOnce({ id: sessionId, userId: subject, status: 'revoked', expireAt: Date.now() + 300_000 });
    await expect(verifyClerkIdentity(accountRequest({ authorization: 'Bearer synthetic-token', origin }))).rejects.toThrow();

    clerk.client.sessions.getSession.mockResolvedValueOnce({ id: sessionId, userId: subject, status: 'active', expireAt: Date.now() - 1 });
    await expect(verifyClerkIdentity(accountRequest({ authorization: 'Bearer synthetic-token', origin }))).rejects.toThrow();

    clerk.client.sessions.getSession.mockResolvedValueOnce({ id: sessionId, userId: 'user_other_fixture', status: 'active', expireAt: Date.now() + 300_000 });
    await expect(verifyClerkIdentity(accountRequest({ authorization: 'Bearer synthetic-token', origin }))).rejects.toThrow();
  });

  it('rejects an unverified primary email or an inactive Clerk user', async () => {
    await enableAccount88();
    setAuthenticatedState();
    setActiveProviderRecords();
    const { verifyClerkIdentity } = await loadAdapter();

    clerk.client.users.getUser.mockResolvedValueOnce({
      id: subject,
      banned: false,
      locked: false,
      deprovisioned: false,
      primaryEmailAddressId: emailAddressId,
      emailAddresses: [{ id: emailAddressId, emailAddress: 'listener@example.test', verification: { status: 'unverified' } }],
    });
    await expect(verifyClerkIdentity(accountRequest({ authorization: 'Bearer synthetic-token', origin }))).rejects.toThrow();

    clerk.client.users.getUser.mockResolvedValueOnce({
      id: subject,
      banned: true,
      locked: false,
      deprovisioned: false,
      primaryEmailAddressId: emailAddressId,
      emailAddresses: [{ id: emailAddressId, emailAddress: 'listener@example.test', verification: { status: 'verified' } }],
    });
    await expect(verifyClerkIdentity(accountRequest({ authorization: 'Bearer synthetic-token', origin }))).rejects.toThrow();
  });

  it('revalidates a previously verified identity against current provider state', async () => {
    await enableAccount88();
    setActiveProviderRecords();
    const { revalidateClerkIdentity } = await loadAdapter();

    await expect(revalidateClerkIdentity(syntheticProfileIdentity)).resolves.toEqual(syntheticProfileIdentity);
    expect(clerk.client.sessions.getSession).toHaveBeenCalledWith(sessionId);
    expect(clerk.client.users.getUser).toHaveBeenCalledWith(subject);
  });

  it('fails closed when provider state lookup exceeds the explicit timeout', async () => {
    await enableAccount88();
    clerk.client.sessions.getSession.mockImplementation(() => new Promise(() => {}));
    const { revalidateClerkIdentity } = await loadAdapter();
    vi.useFakeTimers();

    const pending = revalidateClerkIdentity(syntheticProfileIdentity);
    const rejection = expect(pending).rejects.toThrow();
    await vi.advanceTimersByTimeAsync(3_000);
    await rejection;
  });
});
