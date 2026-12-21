import { createClerkClient, type ClerkClient } from '@clerk/backend';
import type { FastifyRequest } from 'fastify';
import { env } from '../../config/env.js';
import { createProviderBudget } from '../../services/security/provider-budget.js';
import type { VerifiedClerkIdentity } from './types.js';

const PROVIDER_TIMEOUT_MS = 3_000;
const AUTHENTICATION_ERROR = 'Clerk identity could not be verified.';
const CONFIGURATION_ERROR = 'Clerk identity verification is not configured.';

let clerkClient: ClerkClient | undefined;
const withProviderTimeout = createProviderBudget({
  maxConcurrent: 16,
  timeoutMs: PROVIDER_TIMEOUT_MS,
  errorMessage: AUTHENTICATION_ERROR,
});

function failAuthentication(): never {
  throw new Error(AUTHENTICATION_ERROR);
}

function getClerkClient(): ClerkClient {
  if (!env.ACCOUNT88_ENABLED || !env.ACCOUNT88_CLERK_SECRET_KEY ||
      !env.ACCOUNT88_CLERK_PUBLISHABLE_KEY || !env.ACCOUNT88_CLERK_ISSUER ||
      env.account88ClerkAllowedOrigins.length === 0) {
    throw new Error(CONFIGURATION_ERROR);
  }

  clerkClient ??= createClerkClient({
    secretKey: env.ACCOUNT88_CLERK_SECRET_KEY,
    publishableKey: env.ACCOUNT88_CLERK_PUBLISHABLE_KEY,
    telemetry: { disabled: true },
  });
  return clerkClient;
}

function normalizedEmail(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const email = value.trim().toLowerCase();
  return email.length > 0 ? email : undefined;
}

async function resolveActiveIdentity(subject: string, sessionId: string): Promise<VerifiedClerkIdentity> {
  const client = getClerkClient();
  try {
    const [session, user] = await Promise.all([
      withProviderTimeout(() => client.sessions.getSession(sessionId)),
      withProviderTimeout(() => client.users.getUser(subject)),
    ]);

    if (session.id !== sessionId || session.userId !== subject || session.status !== 'active' ||
        !Number.isFinite(session.expireAt) || session.expireAt <= Date.now() ||
        user.id !== subject || user.banned || user.locked || user.deprovisioned) {
      return failAuthentication();
    }

    const primaryEmail = user.emailAddresses.find((email) => email.id === user.primaryEmailAddressId);
    const verifiedEmail = primaryEmail?.verification?.status === 'verified'
      ? normalizedEmail(primaryEmail.emailAddress)
      : undefined;
    if (!verifiedEmail) return failAuthentication();

    return {
      issuer: env.ACCOUNT88_CLERK_ISSUER!,
      subject,
      sessionId,
      verifiedEmail,
    };
  } catch {
    return failAuthentication();
  }
}

export async function verifyClerkIdentity(request: FastifyRequest): Promise<VerifiedClerkIdentity> {
  const authorization = request.headers.authorization;
  const origin = request.headers.origin;
  if (typeof authorization !== 'string' || typeof origin !== 'string' ||
      !/^Bearer [^\s]+$/i.test(authorization) ||
      !env.account88ClerkAllowedOrigins.includes(origin)) {
    return failAuthentication();
  }

  const client = getClerkClient();
  const bearerToken = authorization.replace(/^Bearer /i, '');
  const providerRequest = new Request('https://account88-auth.invalid/api/public/account88', {
    method: 'GET',
    headers: {
      authorization: `Bearer ${bearerToken}`,
      origin,
    },
  });

  try {
    const state = await withProviderTimeout(() => client.authenticateRequest(providerRequest, {
      issuer: env.ACCOUNT88_CLERK_ISSUER!,
      authorizedParties: env.account88ClerkAllowedOrigins,
      acceptsToken: 'session_token',
    }));
    if (!state.isAuthenticated || state.tokenType !== 'session_token') return failAuthentication();

    const auth = state.toAuth();
    const claims = auth.sessionClaims;
    const now = Math.floor(Date.now() / 1000);
    if (!auth.isAuthenticated || !auth.userId || !auth.sessionId ||
        auth.userId !== claims.sub || auth.sessionId !== claims.sid ||
        claims.iss !== env.ACCOUNT88_CLERK_ISSUER ||
        typeof claims.azp !== 'string' || !env.account88ClerkAllowedOrigins.includes(claims.azp) ||
        typeof claims.exp !== 'number' || !Number.isFinite(claims.exp) || claims.exp <= now) {
      return failAuthentication();
    }

    return await resolveActiveIdentity(auth.userId, auth.sessionId);
  } catch {
    return failAuthentication();
  }
}

export async function revalidateClerkIdentity(identity: VerifiedClerkIdentity): Promise<VerifiedClerkIdentity> {
  if (!env.ACCOUNT88_ENABLED || identity.issuer !== env.ACCOUNT88_CLERK_ISSUER ||
      !identity.subject || !identity.sessionId) {
    return failAuthentication();
  }
  return resolveActiveIdentity(identity.subject, identity.sessionId);
}


export type ClerkUserAccessState='active'|'blocked';
export async function getClerkUserAccessState(subject:string):Promise<ClerkUserAccessState>{
  try{
    const user=await withProviderTimeout(()=>getClerkClient().users.getUser(subject));
    if(user.id!==subject||user.banned||user.locked||user.deprovisioned)return 'blocked';
    return 'active';
  }catch(error){throw new Error('Clerk user access state could not be verified.',{cause:error});}
}
