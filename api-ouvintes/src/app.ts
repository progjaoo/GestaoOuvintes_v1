import {commercialRoutes} from './modules/commercial/routes.js';
import { listenerEmailCronRoutes } from './routes/cron-listener-email.js';
import {registerSweepstakeEditorial} from './routes/admin-sweepstake-editorial.js';
import {publicSweepstakeEditorialRoutes} from './routes/public-sweepstake-editorial.js';
import type {MediaStorage} from './services/media-storage/media-storage.js';
import { LocalDemoMediaStorage } from './services/media-storage/local-demo-media-storage.js';
import { publicDemoMediaRoutes } from './routes/public-demo-media.js';
import { listenerAccountRoutes } from './routes/listener-accounts.js';
import { adminListenerRoutes } from './routes/admin-listeners.js';
import { adminPromotionOperationsRoutes } from './routes/admin-promotion-operations.js';
import { adminReceptionRoutes } from './routes/admin-reception.js';
import { adminReceptionPollRoutes } from './routes/admin-reception-polls.js';
import { account88WebhookRoutes } from './modules/account88/webhook-routes.js';
import { publicPromotionCatalogRoutes } from './routes/public-promotion-catalog.js';
import {publicPollRoutes} from './routes/public-polls.js';
import { publicProgrammingRoutes } from "./routes/public-programming.js";
import cors from "@fastify/cors";
import { adminParticipationRoutes } from "./routes/admin-participations.js";
import { adminPollRoutes } from "./routes/admin-polls.js";
import { adminProgramRoutes } from "./routes/admin-programs.js";
import helmet from "@fastify/helmet";
import multipart from "@fastify/multipart";
import jwt from "@fastify/jwt";
import rateLimit from "@fastify/rate-limit";
import Fastify, { type FastifyInstance } from "fastify";
import { z } from "zod";
import { env } from "./config/env.js";
import { AppError } from "./lib/errors.js";
import { RequestBudgetExceeded } from "./services/security/request-budget.js";
import { recordSecurityEvent, safeErrorMetadata, securityActorReference } from './services/security/audit-event.js';
import { fastifyTrustProxy } from './config/trusted-proxy.js';
import { adminAuthRoutes } from "./routes/admin-auth.js";
import { adminCampaignRoutes } from "./routes/admin-campaigns.js";
import { adminRegistrationRoutes } from "./routes/admin-registrations.js";
import { adminSweepstakeRoutes } from "./routes/admin-sweepstakes.js";
import { adminInstitutionalBannerRoutes } from "./routes/admin-institutional-banners.js";
import { adminHeaderAdvertisementRoutes } from "./routes/admin-header-advertisements.js";
import { publicHeaderAdvertisementRoutes } from "./routes/public-header-advertisements.js";
import { publicHeaderAdvertisementMediaRoutes } from "./routes/public-header-advertisement-media.js";
import { localHeaderAdvertisementStorage } from "./services/header-advertisement-service.js";
import { healthRoutes } from "./routes/health.js";
import { publicRoutes } from "./routes/public.js";
import { publicInstitutionalBannerRoutes } from "./routes/public-institutional-banners.js";
import { adminPublicConfigRoutes } from "./routes/admin-public-config.js";
import { adminFeedRoutes } from "./routes/admin-feed.js";
import { adminUserRoutes } from "./routes/admin-users.js";
import { adminRoleRoutes } from "./routes/admin-roles.js";
import { adminPermissionRoutes } from "./routes/admin-permissions.js";
import { adminCalendarOAuthRoutes } from "./routes/admin-calendar-oauth.js";
import { calendarCronRoutes } from "./routes/cron-calendar-polls.js";
import { account88Routes } from "./modules/account88/routes.js";
import { adminMusicRequestRoutes } from "./routes/admin-music-requests.js";
import { musicRequestRetentionCronRoutes } from "./routes/cron-music-request-retention.js";

function isDevelopmentLocalOrigin(origin: string) {
  if (env.NODE_ENV !== "development") return false;

  try {
    const { protocol, hostname } = new URL(origin);
    if (protocol !== "http:" && protocol !== "https:") return false;
    if (hostname === "localhost" || hostname === "127.0.0.1" || hostname === "192.168.70.87") return true;
    if (/^192\.168\.\d{1,3}\.\d{1,3}$/.test(hostname)) return true;
    if (/^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(hostname)) return true;

    const private172 = hostname.match(/^172\.(\d{1,2})\.\d{1,3}\.\d{1,3}$/);
    if (private172) {
      const secondOctet = Number(private172[1]);
      return secondOctet >= 16 && secondOctet <= 31;
    }
  } catch {
    return false;
  }

  return false;
}

function isErrorRecord(error: unknown): error is Record<string, unknown> {
  return typeof error === "object" && error !== null;
}

function getPostgresErrorCode(error: unknown): string | undefined {
  if (!isErrorRecord(error)) return undefined;

  if (typeof error.code === "string") {
    return error.code;
  }

  return getPostgresErrorCode(error.cause);
}

export async function buildApp(options: {sweepstakeStorage?:MediaStorage} = {}): Promise<FastifyInstance> {
  if(options.sweepstakeStorage){const dbUrl=new URL(env.DATABASE_URL);if(env.NODE_ENV!=='test'||!dbUrl.pathname.endsWith('_test')||!['127.0.0.1','localhost','[::1]','host.docker.internal','db','postgres'].includes(dbUrl.hostname))throw new Error('Storage injection requires isolated test runtime.');}
  const localDemoStorage = env.SWEEPSTAKE_LOCAL_MEDIA_ENABLED
    ? new LocalDemoMediaStorage(env.SWEEPSTAKE_LOCAL_MEDIA_ROOT!, env.SWEEPSTAKE_LOCAL_MEDIA_PUBLIC_BASE_URL!)
    : undefined;
  const app = Fastify({
    logger:
      env.NODE_ENV === "test"
        ? false
        : {
            level: env.NODE_ENV === "production" ? "info" : "debug",
            redact: {
              paths: [
                "req.headers.authorization",
                "req.body.name", "req.body.contact", "req.body.campaign",
                "req.body.winnerName", "req.body.winnerCpf",
                "req.body.email", "req.body.cpf", "req.body.token", "req.headers.cookie", 'req.headers["x-csrf-token"]', 'req.headers["x-listener-proxy-authorization"]', 'req.headers["x-listener-client-ip"]', 'res.headers["set-cookie"]',
                "req.headers[\"x-device-token\"]",
                "req.body.message",
                "req.body.neighborhood",
                "req.body.city",
                "res.body.displayName",
                "res.body.neighborhood",
                "res.body.optionText",
                "res.body.message",
                "req.body.phone",
                "req.body.password",
                "res.body.accessToken",
              ],
              censor: "[REDACTED]",
            },
          },
    bodyLimit: 32 * 1024,
    trustProxy: fastifyTrustProxy(env.trustedProxyCidrs),
    routerOptions: { ignoreTrailingSlash: true },
  });
  app.decorateRequest("authz", null);

  app.setNotFoundHandler((_request, reply) =>
    reply.code(404).send({
      statusCode: 404,
      code: "ROUTE_NOT_FOUND",
      message: "Rota nao encontrada.",
    }),
  );

  app.setErrorHandler((error, request, reply) => {
    const routePath = request.url.split('?')[0] ?? request.url;
    const errorStatusCode = isErrorRecord(error) ? Number(error.statusCode) : Number.NaN;
    const loginRoute = request.method === 'POST' &&
      (routePath === '/api/admin/auth/login' || routePath === '/api/public/listener-account/login');
    if (loginRoute && [401, 403, 429].includes(errorStatusCode)) {
      const body = typeof request.body === 'object' && request.body !== null ? request.body as Record<string, unknown> : {};
      const identifier = typeof body.email === 'string' ? body.email : typeof body.identifier === 'string' ? body.identifier : '';
      recordSecurityEvent(request.log, {
        type: 'auth.login',
        actorId: securityActorReference(env.IP_HASH_SECRET, 'login', identifier),
        outcome: 'denied',
        requestId: request.id,
      });
    } else if ([401, 403, 429].includes(errorStatusCode) &&
      (routePath.startsWith('/api/admin/') || routePath.startsWith('/api/public/listener-account/') || routePath.startsWith('/api/public/account88/'))) {
      recordSecurityEvent(request.log, {
        type: 'access.denied',
        actorId: request.authz?.adminUserId,
        outcome: 'denied',
        requestId: request.id,
      });
    }
    if (routePath === '/api/webhooks/account88' && [400, 401, 403].includes(errorStatusCode)) {
      recordSecurityEvent(request.log, { type: 'webhook.rejected', outcome: 'denied', requestId: request.id });
    }

    if (request.url.startsWith('/api/public/polls') && isErrorRecord(error) && [400,413,415].includes(Number(error.statusCode))) {
      return reply.code(Number(error.statusCode)).send({statusCode:Number(error.statusCode),code:'INVALID_REQUEST',message:'Requisicao invalida.'});
    }
    if (isErrorRecord(error) && error.statusCode === 429 && !(error instanceof AppError && error.code === 'MUSIC_REQUEST_QUOTA_REACHED')) {
      if (error instanceof RequestBudgetExceeded) reply.header('Retry-After', String(error.retryAfterSeconds));
      return reply.code(429).send({statusCode:429,code:'RATE_LIMIT_EXCEEDED',message:'Muitas tentativas. Aguarde antes de tentar novamente.'});
    }

    if (error instanceof z.ZodError) {
      return reply.code(400).send({
        statusCode: 400,
        code: "VALIDATION_ERROR",
        message: "Dados invalidos.",
        fields: error.issues.map((issue) => ({
          path: issue.path.join("."),
          message: issue.message,
        })),
      });
    }

    if (error instanceof AppError) {
      if (error instanceof RequestBudgetExceeded) reply.header('Retry-After', String(error.retryAfterSeconds));
      const cause = error.cause instanceof Error ? error.cause : undefined;
      const safe = safeErrorMetadata(error);
      request.log.warn(
        {
          requestId: request.id,
          code: error.code,
          statusCode: error.statusCode,
          ...safe,
          ...(cause ? { causeName: safeErrorMetadata(cause).errorName } : {}),
        },
        "Erro operacional tratado.",
      );
      return reply.code(error.statusCode).send({
        statusCode: error.statusCode,
        code: error.code,
        message: error.message,
        requestId: request.id,
        ...(error.details !== undefined && { details: error.details }),
      });
    }

    if (request.url.startsWith('/api/public/listener-account')) {
      const status = isErrorRecord(error) && [400,413,415,429].includes(Number(error.statusCode)) ? Number(error.statusCode) : 500;
      request.log.warn({requestId:request.id,statusCode:status},'Listener account request failed.');
      return reply.code(status).send({statusCode:status,code:'LISTENER_REQUEST_FAILED',message:'Nao foi possivel concluir a solicitacao.'});
    }
    if (getPostgresErrorCode(error) === "23505") {
      return reply.code(409).send({
        statusCode: 409,
        code: "RESOURCE_CONFLICT",
        message: "Ja existe um registro com esses dados unicos. Verifique o slug informado.",
      });
    }

    if (isErrorRecord(error) && error.statusCode === 401) {
      return reply.code(401).send({
        statusCode: 401,
        code: "UNAUTHORIZED",
        message: "Autenticacao necessaria ou token invalido.",
      });
    }

    if (request.url.startsWith('/api/public/polls')) {
      request.log.error({errorName: error instanceof Error ? error.name : 'Error'}, 'Public poll request failed.');
      return reply.code(500).send({statusCode:500,code:'INTERNAL_ERROR',message:'Erro interno do servidor.'});
    }

    const safe = safeErrorMetadata(error);
    request.log.error(
      {
        requestId: request.id,
        ...safe,
      },
      "Erro nao tratado.",
    );

    return reply.code(500).send({
      statusCode: 500,
      code: "INTERNAL_ERROR",
      message: "Erro interno do servidor.",
    });
  });

  await app.register(helmet, {
    contentSecurityPolicy: false,
    frameguard: { action: 'deny' },
    hsts: false,
    referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
  });

  await app.register(cors, {
    origin(origin, callback) {
      if (
        !origin ||
        env.corsAllowedOrigins.includes(origin) ||
        (env.LISTENER_ACCOUNTS_ENABLED && origin === new URL(env.LISTENER_APP_BASE_URL!).origin) ||
        isDevelopmentLocalOrigin(origin)
      ) {
        callback(null, true);
        return;
      }

      callback(new AppError(403, "ORIGIN_NOT_ALLOWED", "Origem nao autorizada."), false);
    },
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: [
      "Content-Type",
      "Authorization",
      "X-Device-Token",
      "X-Platform",
      "Idempotency-Key",
      "X-Listener-Client",
      "X-Listener-Proxy-Authorization",
      "X-Listener-Client-IP",
      "X-CSRF-Token",
    ],
    exposedHeaders: ["X-Public-Config-Sync", "X-Public-Config-Revision", "Retry-After"],
  });

  await app.register(multipart, {
    limits: { files: 1, fileSize: env.INSTITUTIONAL_BANNER_MAX_BYTES },
  });

  await app.register(rateLimit, {
    global: false,
    hook: "onRequest",
    errorResponseBuilder: () => ({
      statusCode: 429,
      code: "RATE_LIMIT_EXCEEDED",
      message: "Muitas tentativas. Aguarde antes de tentar novamente.",
    }),
  });

  await app.register(jwt, {
    secret: env.JWT_SECRET,
  });

  if (env.LISTENER_ACCOUNTS_ENABLED) {
    await app.register(listenerAccountRoutes,{prefix:'/api/public/listener-account'});
    await app.register(listenerEmailCronRoutes,{prefix:'/api/cron'});
  }
  if (env.ACCOUNT88_ENABLED) {
    await app.register(account88Routes, { prefix: '/api/public/account88' });
    await app.register(account88WebhookRoutes, { prefix: '/api/webhooks/account88' });
  }
  if (env.MUSIC_REQUESTS_ENABLED) {
    await app.register(adminMusicRequestRoutes, { prefix: '/api/admin/music-requests' });
  }
  await app.register(musicRequestRetentionCronRoutes, { prefix: '/api/cron' });
  if (env.LISTENER_ACCOUNTS_ENABLED || env.LISTENER_DIRECTORY_ENABLED) await app.register(adminListenerRoutes,{prefix:'/api/admin/listeners'});
  await app.register(healthRoutes);
  await app.register(publicRoutes, { prefix: "/api/public" });
  await app.register(publicPromotionCatalogRoutes, { prefix: '/api/public/promotions' });
  await app.register(adminPromotionOperationsRoutes, { prefix: '/api/admin/promotion-operations' });
  await app.register(adminReceptionRoutes, { prefix: '/api/admin/reception' });
  if (env.POLLS_ENABLED) await app.register(adminReceptionPollRoutes, { prefix: '/api/admin/reception' });
  await app.register(publicInstitutionalBannerRoutes, {
    prefix: "/api/public/institutional-banners",
  });
  await app.register(publicHeaderAdvertisementRoutes, { prefix: "/api/public/header-advertisements" });
  await app.register(adminAuthRoutes, { prefix: "/api/admin/auth" });
  await app.register(adminCampaignRoutes, { prefix: "/api/admin/campaigns" });
  await app.register(adminRegistrationRoutes, {
    prefix: "/api/admin/listener-registrations",
  });
  await app.register(adminSweepstakeRoutes, {
    prefix: "/api/admin/sweepstakes",
  });
  await registerSweepstakeEditorial(app,options.sweepstakeStorage ?? localDemoStorage);
  if (localDemoStorage) await publicDemoMediaRoutes(app, localDemoStorage);
  if (env.PUBLIC_CONFIG_LOCAL_DEMO_ENABLED) await publicHeaderAdvertisementMediaRoutes(app, localHeaderAdvertisementStorage());
  await app.register(publicSweepstakeEditorialRoutes,{prefix:'/api/public/sweepstakes'});
  await app.register(adminInstitutionalBannerRoutes, {
    prefix: "/api/admin/institutional-banners",
  });
  await app.register(adminHeaderAdvertisementRoutes, { prefix: "/api/admin/header-advertisements" });
  await app.register(adminPublicConfigRoutes, { prefix: "/api/admin/public-config" });
  await app.register(adminFeedRoutes, { prefix: "/api/admin/feed" });
  await app.register(adminUserRoutes, { prefix: "/api/admin/users" });
  await app.register(adminRoleRoutes, { prefix: "/api/admin/roles" });
  await app.register(adminPermissionRoutes, { prefix: "/api/admin/permissions" });

  if (env.GOOGLE_CALENDAR_ENABLED) await app.register(adminCalendarOAuthRoutes, { prefix: "/api/admin/calendar-integrations" });
  if (env.GOOGLE_CALENDAR_CRON_ENABLED) await app.register(calendarCronRoutes, { prefix: "/api/cron" });
  if (env.PUBLIC_POLLS_ENABLED || env.POLLS_PUBLIC_LOCAL_ENABLED) await app.register(publicPollRoutes,{prefix:'/api/public/polls'});
  if (env.POLLS_ENABLED) await app.register(adminPollRoutes, { prefix: "/api/admin" });
  if (env.POLLS_ENABLED) await app.register(adminParticipationRoutes, { prefix: "/api/admin" });
  if (env.PROGRAMMING_ENABLED) {
 await app.register(adminProgramRoutes, { prefix: "/api/admin" });
 await app.register(publicProgrammingRoutes, { prefix: "/api/public/programming" });
 }
  if (process.env.COMMERCIAL_ENABLED === 'true') await app.register(commercialRoutes, {prefix: '/api'});
  return app;
}
