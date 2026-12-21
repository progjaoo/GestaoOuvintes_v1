import { isIP } from 'node:net';
import type { FastifyPluginAsync, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { env } from '../../config/env.js';
import { AppError } from '../../lib/errors.js';
import { csrfForToken, sameSecret } from '../../lib/listener-security.js';
import { createLegacyAuthProof } from '../../services/listener-auth-proof.js';
import { verifyClerkIdentity } from './clerk-adapter.js';
import { createClerkAuthProof, resolveAccount88 } from './repository.js';
import { confirmLinkIntent, createLinkIntent } from './link-service.js';
import { enrollPromotionWithProof, promotionEntryInput, promotionSlug } from '../../services/promotion-service.js';
import { listPromotionEntriesWithProof } from '../../services/public-promotion-query-service.js';
import { pollSubmissionInput } from '../../schemas/public-poll.js';
import { requireDeviceToken } from '../../services/public-session-service.js';
import { submitIdentifiedPoll } from '../../services/public-poll-service.js';
import { promotionPageQuery } from '../../schemas/promotion-query.js';
import {
  completeAccount88Profile,
  completeAccount88ProfileSchema,
  updateAccount88Profile,
  updateAccount88ProfileSchema,
} from './profile-service.js';
import { trustedAccount88ClientIp } from '../../services/security/account88-client-ip.js';
import { createRequestBudgetEnforcer, type RequestBudgetInput } from '../../services/security/request-budget.js';
import { recordSecurityEvent } from '../../services/security/audit-event.js';
import { createMusicRequest, listOwnMusicRequests } from '../music-requests/service.js';
import { musicRequestInput, musicRequestOwnListQuery } from '../music-requests/schema.js';

const requestBudget = createRequestBudgetEnforcer();
type IdentityBudget = Pick<RequestBudgetInput, 'bucket' | 'ip'> & { principal: { limit: number; windowSeconds: number } };
const budgets = {
  read: { bucket: 'account88.read', ip: { limit: 60, windowSeconds: 60 }, principal: { limit: 30, windowSeconds: 60 } },
  profile: { bucket: 'account88.profile', ip: { limit: 10, windowSeconds: 900 }, principal: { limit: 5, windowSeconds: 900 } },
  linkStart: { bucket: 'account88.link.start', ip: { limit: 10, windowSeconds: 900 }, principal: { limit: 5, windowSeconds: 900 } },
  linkConfirm: { bucket: 'account88.link.confirm', ip: { limit: 10, windowSeconds: 900 }, principal: { limit: 5, windowSeconds: 900 } },
  promotion: { bucket: 'account88.promotion-entry', ip: { limit: 20, windowSeconds: 60 }, principal: { limit: 5, windowSeconds: 60 } },
  poll: { bucket: 'account88.identified-poll', ip: { limit: 60, windowSeconds: 60 }, principal: { limit: 10, windowSeconds: 60 } },
  musicRequest: { bucket: 'account88.music-request', ip: { limit: 30, windowSeconds: 60 }, principal: { limit: 5, windowSeconds: 60 } },
} satisfies Record<string, IdentityBudget>;

const authRequired = () => new AppError(401, 'ACCOUNT88_AUTH_REQUIRED', 'Entre novamente para acessar sua Conta 88.');
const listenerTokenSchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
const challengeSchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/);

function linkLegacySessionToken(request: FastifyRequest): string {
  const secret = env.LISTENER_WEB_PROXY_SECRET;
  const forwardedIp = request.headers['x-listener-client-ip'];
  const origin = request.headers.origin;
  if (request.headers['x-listener-client'] !== 'web' || !secret ||
      !sameSecret(String(request.headers['x-listener-proxy-authorization'] ?? ''), secret) ||
      typeof forwardedIp !== 'string' || !isIP(forwardedIp) ||
      typeof origin !== 'string' || !env.LISTENER_APP_BASE_URL ||
      origin !== new URL(env.LISTENER_APP_BASE_URL).origin) {
    throw new AppError(403, 'ACCOUNT88_LINK_TRANSPORT_INVALID', 'Origem nao autorizada.');
  }

  const cookies = (request.headers.cookie ?? '').split(';').map((value) => value.trim())
    .filter((value) => value.startsWith('radio88_listener='));
  const candidate = cookies.length === 1 ? cookies[0]!.slice('radio88_listener='.length) : '';
  const parsed = listenerTokenSchema.safeParse(candidate);
  if (!parsed.success) throw new AppError(401, 'LISTENER_SESSION_INVALID', 'Entre novamente.');
  if (!sameSecret(String(request.headers['x-csrf-token'] ?? ''), csrfForToken(parsed.data))) {
    throw new AppError(403, 'LISTENER_CSRF_INVALID', 'Atualize a pagina e tente novamente.');
  }
  return parsed.data;
}

async function identityFor(request: Parameters<typeof verifyClerkIdentity>[0]) {
  try {
    return await verifyClerkIdentity(request);
  } catch {
    throw authRequired();
  }
}

async function identityForBudgeted(request: Parameters<typeof verifyClerkIdentity>[0], policy: IdentityBudget) {
  const ipKey = trustedAccount88ClientIp(request, {
    proxySecret: env.LISTENER_WEB_PROXY_SECRET,
    expectedOrigins: env.account88ClerkAllowedOrigins,
  });
  const input = { bucket: policy.bucket, ipKey, ip: policy.ip };
  await requestBudget.enforceIp(input);
  const identity = await identityFor(request);
  await requestBudget.enforcePrincipal({ ...input, principal: { key: identity.subject, ...policy.principal } });
  return identity;
}

export const account88Routes: FastifyPluginAsync = async (app) => {
  app.addHook('onRequest', async (_request, reply) => {
    reply.header('Cache-Control', 'private, no-store').header('Pragma', 'no-cache').header('X-Robots-Tag', 'noindex, nofollow');
  });

  app.get('/me', async (request) => {
    z.object({}).strict().parse(request.query);
    const identity = await identityForBudgeted(request, budgets.read);
    const state = await resolveAccount88(identity);
    if (state.profile) recordSecurityEvent(request.log, {
      type: 'privacy.data.read', actorId: state.profile.id, resourceType: 'listener_profile',
      resourceId: state.profile.id, outcome: 'success', requestId: request.id,
      fieldNames: ['name', 'neighborhood', 'city', 'phone', 'email', 'cpf'],
    });
    return state;
  });

  app.get('/promotion-entries', async (request) => {
    const filters = promotionPageQuery.parse(request.query);
    const identity = await identityForBudgeted(request, budgets.read);
    return listPromotionEntriesWithProof(await createClerkAuthProof(identity), filters);
  });

  app.post('/promotions/:slug/entries', async (request, reply) => {
    const { slug } = z.object({ slug: promotionSlug }).strict().parse(request.params);
    const input = promotionEntryInput.parse(request.body);
    const identity = await identityForBudgeted(request, budgets.promotion);
    const result = await enrollPromotionWithProof(await createClerkAuthProof(identity), slug, input);
    return reply.code(result.created ? 201 : 200).send(result);
  });

  app.post('/polls/:id/submit', { bodyLimit: 16*1024 }, async(request)=>{
    const {id}=z.object({id:z.uuid()}).strict().parse(request.params);
    const input=pollSubmissionInput.extend({identified:z.literal(true)}).parse(request.body);
    const deviceToken=requireDeviceToken(request.headers['x-device-token']);
    const identity=await identityForBudgeted(request,budgets.poll);
    return submitIdentifiedPoll(await createClerkAuthProof(identity),id,deviceToken,input);
  });

  app.get('/music-requests', async (request) => {
    if (!env.MUSIC_REQUESTS_ENABLED) throw new AppError(404, 'MUSIC_REQUESTS_DISABLED', 'Pedidos de música indisponíveis.');
    const filters = musicRequestOwnListQuery.parse(request.query);
    const identity = await identityForBudgeted(request, budgets.read);
    return listOwnMusicRequests(await createClerkAuthProof(identity), filters);
  });

  app.post('/music-requests', { bodyLimit: 8 * 1024 }, async (request, reply) => {
    if (!env.MUSIC_REQUESTS_ENABLED) throw new AppError(404, 'MUSIC_REQUESTS_DISABLED', 'Pedidos de música indisponíveis.');
    const input = musicRequestInput.parse(request.body);
    const key = z.uuid().safeParse(request.headers['idempotency-key']);
    if (!key.success) throw new AppError(400, 'IDEMPOTENCY_KEY_REQUIRED', 'Envie uma chave de tentativa válida.');
    const identity = await identityForBudgeted(request, budgets.musicRequest);
    const result = await createMusicRequest(await createClerkAuthProof(identity), input, key.data);
    return reply.code(result.replayed ? 200 : 201).send(result);
  });

  app.post('/link-intents', async (request, reply) => {
    if (!env.ACCOUNT88_LINKING_ENABLED) {
      throw new AppError(403, 'ACCOUNT88_LINKING_DISABLED', 'O vinculo da Conta 88 esta temporariamente indisponivel.');
    }
    z.object({}).strict().parse(request.body);
    const legacyToken = linkLegacySessionToken(request);
    const identity = await identityForBudgeted(request, budgets.linkStart);
    const proof = await createLegacyAuthProof(legacyToken, 'web');
    const intent = await createLinkIntent(identity, proof);
    return reply.code(201).send(intent);
  });

  app.post('/link-intents/confirm', async (request, reply) => {
    if (!env.ACCOUNT88_LINKING_ENABLED) {
      throw new AppError(403, 'ACCOUNT88_LINKING_DISABLED', 'O vinculo da Conta 88 esta temporariamente indisponivel.');
    }
    const input = z.object({ challenge: challengeSchema }).strict().parse(request.body);
    const legacyToken = linkLegacySessionToken(request);
    const identity = await identityForBudgeted(request, budgets.linkConfirm);
    const proof = await createLegacyAuthProof(legacyToken, 'web');
    const profile = await confirmLinkIntent(identity, proof, input.challenge);
    return reply.send(profile);
  });

  app.post('/profile/complete', async (request) => {
    if (!env.ACCOUNT88_SIGNUP_ENABLED) {
      throw new AppError(403, 'ACCOUNT88_SIGNUP_DISABLED', 'O cadastro da Conta 88 esta temporariamente indisponivel.');
    }
    const input = completeAccount88ProfileSchema.parse(request.body);
    const identity = await identityForBudgeted(request, budgets.profile);
    const profile = await completeAccount88Profile(identity, input);
    recordSecurityEvent(request.log, {
      type: 'privacy.data.created', actorId: profile.id, resourceType: 'listener_profile',
      resourceId: profile.id, outcome: 'success', requestId: request.id,
      fieldNames: ['name', 'neighborhood', 'city', 'phone', 'email', 'cpf'],
    });
    return profile;
  });

  app.patch('/profile', async (request) => {
    const changes = updateAccount88ProfileSchema.parse(request.body);
    const identity = await identityForBudgeted(request, budgets.profile);
    const proof = await createClerkAuthProof(identity);
    const profile = await updateAccount88Profile(proof, changes);
    recordSecurityEvent(request.log, {
      type: 'privacy.data.updated', actorId: profile.id, resourceType: 'listener_profile',
      resourceId: profile.id, outcome: 'success', requestId: request.id,
      fieldNames: ['name', 'neighborhood', 'city', 'phone'],
    });
    return profile;
  });
};
