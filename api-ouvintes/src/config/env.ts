import "dotenv/config";
import { z } from "zod";
import { validateLocalPublicConfigDemo } from "../services/public-config-local-demo.js";
import { validateLocalDemoMediaConfiguration } from "../services/media-storage/local-demo-media-storage.js";

import {resolve,sep} from 'node:path';
import { parseTrustedProxyCidrs } from './trusted-proxy.js';
import { validateTeamPreview } from './team-preview.js';

const optionalNonEmptyString = z.preprocess(
  (value) => value === "" ? undefined : value,
  z.string().min(1).optional(),
);

const optionalUrl = z.preprocess(
  (value) => value === "" ? undefined : value,
  z.string().url().optional(),
);

const booleanFromString = z
  .enum(["true", "false"])
  .default("false")
  .transform((value) => value === "true");

const envSchema = z.object({
  TEAM_PREVIEW_ENABLED: booleanFromString,
  ACCOUNT88_ENABLED: booleanFromString,
  ACCOUNT88_SIGNUP_ENABLED: booleanFromString,
  ACCOUNT88_LINKING_ENABLED: booleanFromString,
  ACCOUNT88_IDENTIFIED_POLLS_ENABLED: booleanFromString,
  MUSIC_REQUESTS_ENABLED: booleanFromString,
  ACCOUNT88_CLERK_SECRET_KEY: optionalNonEmptyString,
  ACCOUNT88_CLERK_WEBHOOK_SIGNING_SECRET: optionalNonEmptyString,
  ACCOUNT88_CLERK_PUBLISHABLE_KEY: optionalNonEmptyString,
  ACCOUNT88_CLERK_ISSUER: optionalUrl,
  ACCOUNT88_CLERK_ALLOWED_ORIGINS: optionalNonEmptyString,
  SWEEPSTAKES_ENABLED: booleanFromString,
  LISTENER_ACCOUNTS_ENABLED: booleanFromString,
  LISTENER_PROMOTIONS_ENABLED: booleanFromString,
  LISTENER_PROMOTION_DRAWS_ENABLED: booleanFromString,
  LISTENER_PROMOTION_AWARDS_ENABLED: booleanFromString,
  LISTENER_DIRECTORY_ENABLED: booleanFromString,
  LISTENER_APP_BASE_URL: optionalUrl,
  LISTENER_WEB_PROXY_SECRET: optionalNonEmptyString,
  LISTENER_CPF_ENCRYPTION_KEY: optionalNonEmptyString,
  LISTENER_CPF_HMAC_KEY: optionalNonEmptyString,
  GOOGLE_CALENDAR_ENABLED: booleanFromString,
  GOOGLE_CALENDAR_AUTO_SYNC_INTERVAL_SECONDS: z.coerce.number().int().min(0).max(86_400).default(0),
  GOOGLE_CALENDAR_CRON_ENABLED: booleanFromString,
  GOOGLE_CALENDAR_CLIENT_ID: optionalNonEmptyString,
  GOOGLE_CALENDAR_CLIENT_SECRET: optionalNonEmptyString,
  GOOGLE_CALENDAR_REDIRECT_URI: optionalUrl,
  GOOGLE_CALENDAR_ALLOWED_ID: optionalNonEmptyString,
  GOOGLE_CALENDAR_TOKEN_ENCRYPTION_KEY: optionalNonEmptyString,
  CRON_SECRET: optionalNonEmptyString,
  POLLS_ENABLED: booleanFromString,
  PUBLIC_POLLS_ENABLED: booleanFromString,
  POLLS_PUBLIC_LOCAL_ENABLED: booleanFromString,
  POLLS_PUBLIC_LOCAL_SNAPSHOT_FILE: optionalNonEmptyString,
  PROGRAMMING_PUBLIC_LOCAL_ENABLED: booleanFromString,
  PROGRAMMING_PUBLIC_LOCAL_FILE: optionalNonEmptyString,
  PROGRAMMING_ENABLED: booleanFromString,
  PROGRAMMING_PUBLICATION_ENABLED: booleanFromString,
  PROGRAMMING_NAMESPACE: z.string().regex(/^(preview|production|development|test)\/radio-88$/).optional(),
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  VERCEL_ENV: z.enum(["development", "preview", "production"]).optional(),
  HOST: z.string().default("0.0.0.0"),
  PORT: z.coerce.number().int().positive().default(3010),
  TRUSTED_PROXY_CIDRS: z.string().default(''),
  DATABASE_URL: z.string().url(),
  DATABASE_SSL: booleanFromString,
  DATABASE_POOL_MAX: z.coerce.number().int().min(1).max(50).default(10),
  JWT_SECRET: z.string().min(32),
  JWT_EXPIRES_IN: z.string().default("2h"),
  CORS_ALLOWED_ORIGINS: z.string().default("http://localhost:8080"),
  REGISTRATION_RATE_LIMIT_PER_MINUTE: z.coerce.number().int().min(1).default(5),
  LOGIN_RATE_LIMIT_PER_MINUTE: z.coerce.number().int().min(1).default(5),
  IP_HASH_SECRET: z.string().min(16),
  DEVICE_TOKEN_SECRET: z.string().min(32).optional(),
  EXPORT_MAX_ROWS: z.coerce.number().int().min(1).max(200_000).default(50_000),
  ADMIN_INITIAL_NAME: z.string().min(2).default("Administrador Radio 88"),
  ADMIN_INITIAL_USERNAME: z.string().min(3).default("admin"),
  ADMIN_INITIAL_PASSWORD: z.string().min(12),
  CAMPAIGN_SLUG: z.string().min(3).default("lancamento-institucional-2026"),
  CAMPAIGN_NAME: z
    .string()
    .min(3)
    .default("Lancamento do Site Institucional - 1 de Agosto"),
  CAMPAIGN_STARTS_AT: z.iso.datetime({ offset: true }),
  CAMPAIGN_ENDS_AT: z.iso.datetime({ offset: true }).optional(),
  PRIVACY_NOTICE_VERSION: z.string().min(1).default("2026-08-01"),
  PRIVACY_NOTICE_URL: z.string().min(1).default("/privacidade"),
  MEDIA_STORAGE_DRIVER: z.enum(["disabled", "r2"]).default("disabled"),
  SWEEPSTAKE_LOCAL_MEDIA_ENABLED: booleanFromString,
  SWEEPSTAKE_LOCAL_MEDIA_ROOT: optionalNonEmptyString,
  SWEEPSTAKE_LOCAL_MEDIA_PUBLIC_BASE_URL: optionalUrl,
  R2_ACCOUNT_ID: optionalNonEmptyString,
  R2_ACCESS_KEY_ID: optionalNonEmptyString,
  R2_SECRET_ACCESS_KEY: optionalNonEmptyString,
  R2_BUCKET_NAME: z.string().default("site-institucional"),
  R2_PUBLIC_BASE_URL: optionalUrl,
  R2_OBJECT_PREFIX: z.string().default("banners-institucional"),
  INSTITUTIONAL_BANNER_MAX_BYTES: z.coerce.number().int().positive().default(10_485_760),
  INSTITUTIONAL_PRIMARY_BANNER_ENABLED: booleanFromString,
  PUBLIC_CONFIG_LOCAL_DEMO_ENABLED: booleanFromString,
  PUBLIC_CONFIG_READ_MODE: z.enum(["database", "r2"]).default("database"),
  PUBLIC_CONFIG_SNAPSHOT_WRITE_ENABLED: booleanFromString,
  PUBLIC_CONFIG_NAMESPACE: optionalNonEmptyString,
  PUBLIC_CONFIG_R2_TIMEOUT_MS: z.coerce.number().int().min(500).max(10_000).default(4_000),
  FEED_ENABLED: booleanFromString,
  FEED_PUBLICATION_ENABLED: booleanFromString,
  FEED_NAMESPACE: optionalNonEmptyString,
  FEED_PRIVATE_BUCKET_NAME: optionalNonEmptyString,
  FEED_DEPLOY_HOOK_URL: optionalUrl,
  FEED_SITE_BASE_URL: optionalUrl,
  FEED_SITE_PROTECTION_BYPASS_SECRET: optionalNonEmptyString,
  FEED_MAX_UPLOAD_BYTES: z.coerce.number().int().positive().max(50 * 1024 * 1024).default(50 * 1024 * 1024),
  RESEND_API_KEY: optionalNonEmptyString,
  RESEND_FROM_EMAIL: optionalNonEmptyString,
  ADMIN_APP_BASE_URL: optionalUrl,
});

const result = envSchema.safeParse(process.env);

if (!result.success) {
  console.error("Variaveis de ambiente invalidas:", z.treeifyError(result.error));
  throw new Error("Configuracao de ambiente invalida.");
}

const trustedProxyCidrs = parseTrustedProxyCidrs(result.data.TRUSTED_PROXY_CIDRS);
if (process.env.VERCEL_GIT_COMMIT_REF === 'codex/plan031-team-preview' && !result.data.TEAM_PREVIEW_ENABLED) {
  throw new Error('Team Preview must be explicitly configured before accepting requests.');
}
validateTeamPreview({
  enabled: result.data.TEAM_PREVIEW_ENABLED,
  environment: result.data.VERCEL_ENV,
  databaseUrl: result.data.DATABASE_URL,
  clerkSecret: result.data.ACCOUNT88_CLERK_SECRET_KEY,
  calendarEnabled: result.data.GOOGLE_CALENDAR_ENABLED,
  publicBucket: result.data.R2_BUCKET_NAME,
  privateBucket: result.data.FEED_PRIVATE_BUCKET_NAME,
});

if (
  result.data.MEDIA_STORAGE_DRIVER === "r2" &&
  (!result.data.R2_ACCOUNT_ID ||
    !result.data.R2_ACCESS_KEY_ID ||
    !result.data.R2_SECRET_ACCESS_KEY ||
    !result.data.R2_PUBLIC_BASE_URL)
) {
  throw new Error(
    "MEDIA_STORAGE_DRIVER=r2 exige Account ID, credenciais R2 e URL publica.",
  );
}

validateLocalDemoMediaConfiguration({
  enabled: result.data.SWEEPSTAKE_LOCAL_MEDIA_ENABLED,
  nodeEnv: result.data.NODE_ENV,
  databaseUrl: result.data.DATABASE_URL,
  rootDirectory: result.data.SWEEPSTAKE_LOCAL_MEDIA_ROOT,
  publicBaseUrl: result.data.SWEEPSTAKE_LOCAL_MEDIA_PUBLIC_BASE_URL,
});

validateLocalPublicConfigDemo({
  enabled: result.data.PUBLIC_CONFIG_LOCAL_DEMO_ENABLED,
  nodeEnv: result.data.NODE_ENV,
  vercelEnv: result.data.VERCEL_ENV,
  databaseUrl: result.data.DATABASE_URL,
  namespace: result.data.PUBLIC_CONFIG_NAMESPACE,
  readMode: result.data.PUBLIC_CONFIG_READ_MODE,
  writeEnabled: result.data.PUBLIC_CONFIG_SNAPSHOT_WRITE_ENABLED,
  mediaDriver: result.data.MEDIA_STORAGE_DRIVER,
  feedEnabled: result.data.FEED_ENABLED,
  r2Configured: Boolean(result.data.R2_ACCOUNT_ID || result.data.R2_ACCESS_KEY_ID ||
    result.data.R2_SECRET_ACCESS_KEY || result.data.R2_PUBLIC_BASE_URL),
});

const publicConfigEnabled =
  result.data.PUBLIC_CONFIG_READ_MODE === "r2" ||
  result.data.PUBLIC_CONFIG_SNAPSHOT_WRITE_ENABLED;
if (
  result.data.PUBLIC_CONFIG_READ_MODE === "r2" &&
  !result.data.PUBLIC_CONFIG_SNAPSHOT_WRITE_ENABLED
) {
  throw new Error(
    "PUBLIC_CONFIG_READ_MODE=r2 exige PUBLIC_CONFIG_SNAPSHOT_WRITE_ENABLED=true para manter o snapshot sincronizado.",
  );
}

if (publicConfigEnabled) {
  const namespace = result.data.PUBLIC_CONFIG_NAMESPACE;
  if (!namespace || !/^(development|test|preview|production)\/radio-88$/.test(namespace)) {
    throw new Error(
      "PUBLIC_CONFIG_NAMESPACE deve identificar explicitamente o ambiente e radio-88.",
    );
  }

  const expectedPrefix = result.data.VERCEL_ENV;
  if (expectedPrefix && !namespace.startsWith(`${expectedPrefix}/`)) {
    throw new Error("PUBLIC_CONFIG_NAMESPACE nao corresponde ao ambiente Vercel.");
  }
  if (namespace.startsWith("production/") && expectedPrefix !== "production") {
    throw new Error("O namespace de producao exige VERCEL_ENV=production.");
  }

  if (!result.data.PUBLIC_CONFIG_LOCAL_DEMO_ENABLED && (
    !result.data.R2_ACCOUNT_ID ||
    !result.data.R2_ACCESS_KEY_ID ||
    !result.data.R2_SECRET_ACCESS_KEY ||
    !result.data.R2_BUCKET_NAME ||
    !result.data.R2_PUBLIC_BASE_URL
  )) {
    throw new Error(
      "A leitura/publicacao da configuracao publica exige credenciais R2 e URL publica.",
    );
  }
}

if (
  result.data.FEED_PUBLICATION_ENABLED &&
  (!result.data.FEED_ENABLED || !result.data.FEED_NAMESPACE ||
    !result.data.FEED_PRIVATE_BUCKET_NAME || !result.data.FEED_DEPLOY_HOOK_URL ||
    !result.data.FEED_SITE_BASE_URL || !result.data.R2_ACCOUNT_ID ||
    !result.data.R2_ACCESS_KEY_ID || !result.data.R2_SECRET_ACCESS_KEY ||
    !result.data.R2_PUBLIC_BASE_URL)
) {
  throw new Error("FEED_PUBLICATION_ENABLED exige configuracao editorial completa por ambiente.");
}

if (result.data.FEED_NAMESPACE && !/^(development|test|preview|production)\/radio-88$/.test(result.data.FEED_NAMESPACE)) {
  throw new Error("FEED_NAMESPACE deve identificar explicitamente o ambiente e radio-88.");
}
if (result.data.FEED_ENABLED && (!result.data.FEED_NAMESPACE || !result.data.FEED_PRIVATE_BUCKET_NAME ||
  !result.data.R2_ACCOUNT_ID || !result.data.R2_ACCESS_KEY_ID || !result.data.R2_SECRET_ACCESS_KEY)) {
  throw new Error("FEED_ENABLED exige namespace isolado, bucket privado e credenciais R2 para upload direto.");
}
if (result.data.FEED_ENABLED && result.data.FEED_PRIVATE_BUCKET_NAME === result.data.R2_BUCKET_NAME) {
  throw new Error("O bucket editorial privado deve ser diferente do bucket publico usado pelo site e banners.");
}
if (
  result.data.FEED_ENABLED && result.data.VERCEL_ENV === "preview" &&
  (result.data.FEED_PRIVATE_BUCKET_NAME !== "radio88-feed-preview-private" ||
    result.data.R2_BUCKET_NAME !== "radio88-feed-preview-public")
) {
  throw new Error("Feed no Vercel Preview exige os buckets isolados radio88-feed-preview-private e radio88-feed-preview-public explicitamente configurados.");
}
if (result.data.FEED_ENABLED && result.data.VERCEL_ENV && !result.data.FEED_NAMESPACE?.startsWith(`${result.data.VERCEL_ENV}/`)) {
  throw new Error("FEED_NAMESPACE nao corresponde ao ambiente Vercel.");
}
if (result.data.FEED_NAMESPACE?.startsWith("production/") && result.data.VERCEL_ENV !== "production") {
  throw new Error("O namespace editorial de producao exige VERCEL_ENV=production.");
}

const calendarCredentials = [result.data.GOOGLE_CALENDAR_CLIENT_ID, result.data.GOOGLE_CALENDAR_CLIENT_SECRET, result.data.GOOGLE_CALENDAR_REDIRECT_URI, result.data.GOOGLE_CALENDAR_TOKEN_ENCRYPTION_KEY];
if (result.data.GOOGLE_CALENDAR_ENABLED) {
  if (calendarCredentials.some(value => !value)) throw new Error("Google Calendar OAuth exige credenciais completas no backend.");
  if (!result.data.GOOGLE_CALENDAR_ALLOWED_ID) throw new Error("Google Calendar exige uma agenda explicitamente permitida.");
  const callback = new URL(result.data.GOOGLE_CALENDAR_REDIRECT_URI!);
  const expectedPath = "/api/admin/calendar-integrations/oauth/callback";
  const localCallback = !result.data.VERCEL_ENV && result.data.NODE_ENV !== "production" &&
    callback.protocol === "http:" && ["localhost", "127.0.0.1"].includes(callback.hostname);
  const vercelCallbackHosts = {
    preview: "gestaoouvintes88fm-api-git-co-04a862-mosaicolabs-4518s-projects.vercel.app",
    production: "gestaoouvintes88fm-api.vercel.app",
  } as const;
  const vercelCallback = result.data.VERCEL_ENV &&
    result.data.VERCEL_ENV in vercelCallbackHosts &&
    callback.protocol === "https:" &&
    callback.hostname === vercelCallbackHosts[result.data.VERCEL_ENV as keyof typeof vercelCallbackHosts];
  if ((!localCallback && !vercelCallback) || callback.pathname !== expectedPath ||
      callback.search || callback.hash || callback.username || callback.password) {
    throw new Error("OAuth do Google exige callback local permitido ou callback HTTPS exato do ambiente Vercel.");
  }
} else if (calendarCredentials.some(Boolean)) {
  throw new Error("Credenciais Calendar presentes com GOOGLE_CALENDAR_ENABLED=false; mantenha o recurso desabilitado ate aprovacao.");
}
if (result.data.GOOGLE_CALENDAR_CRON_ENABLED &&
    (!result.data.GOOGLE_CALENDAR_ENABLED || !result.data.CRON_SECRET)) {
  throw new Error("A sincronizacao agendada do Calendar exige integracao habilitada e CRON_SECRET.");
}
if (result.data.GOOGLE_CALENDAR_AUTO_SYNC_INTERVAL_SECONDS > 0 &&
  (!result.data.GOOGLE_CALENDAR_ENABLED || result.data.NODE_ENV === 'production' || result.data.VERCEL_ENV)) {
  throw new Error('A sincronizacao recorrente local exige Google Calendar habilitado e runtime Docker nao-producao.');
}
if (result.data.PUBLIC_POLLS_ENABLED && (!result.data.POLLS_ENABLED || !result.data.PROGRAMMING_ENABLED)) {
  throw new Error('PUBLIC_POLLS_ENABLED exige enquetes e programacao habilitadas.');
}

const resendConfigured = Boolean(
  result.data.RESEND_API_KEY && result.data.RESEND_FROM_EMAIL && result.data.ADMIN_APP_BASE_URL,
);
if (
  !resendConfigured &&
  (result.data.RESEND_API_KEY || result.data.RESEND_FROM_EMAIL || result.data.ADMIN_APP_BASE_URL)
) {
  throw new Error("Resend exige RESEND_API_KEY, RESEND_FROM_EMAIL e ADMIN_APP_BASE_URL juntos.");
}

const account88FeatureFlags = [
  result.data.ACCOUNT88_SIGNUP_ENABLED,
  result.data.ACCOUNT88_LINKING_ENABLED,
  result.data.ACCOUNT88_IDENTIFIED_POLLS_ENABLED,
  result.data.MUSIC_REQUESTS_ENABLED,
];
if (account88FeatureFlags.some(Boolean) && !result.data.ACCOUNT88_ENABLED) {
  throw new Error('Account88 signup, linking, identified polls and music requests require ACCOUNT88_ENABLED.');
}

let account88ClerkAllowedOrigins: string[] = [];
if (result.data.ACCOUNT88_ENABLED) {
  const issuerValue = result.data.ACCOUNT88_CLERK_ISSUER;
  const originValue = result.data.ACCOUNT88_CLERK_ALLOWED_ORIGINS;
  if (!result.data.ACCOUNT88_CLERK_SECRET_KEY || !result.data.ACCOUNT88_CLERK_PUBLISHABLE_KEY ||
      !issuerValue || !originValue) {
    throw new Error('ACCOUNT88_ENABLED requires Clerk server configuration and an origin allowlist.');
  }

  const issuerUrl = new URL(issuerValue);
  if (issuerValue !== issuerUrl.origin || issuerUrl.protocol !== 'https:' || issuerUrl.username || issuerUrl.password ||
      issuerUrl.search || issuerUrl.hash || issuerUrl.pathname !== '/') {
    throw new Error('ACCOUNT88_CLERK_ISSUER must be an HTTPS issuer origin.');
  }

  const configuredOrigins = originValue.split(',').map((origin) => origin.trim());
  if (configuredOrigins.some((origin) => !origin)) {
    throw new Error('ACCOUNT88_CLERK_ALLOWED_ORIGINS must contain only explicit origins.');
  }
  for (const configuredOrigin of configuredOrigins) {
    let parsed: URL;
    try {
      parsed = new URL(configuredOrigin);
    } catch {
      throw new Error('ACCOUNT88_CLERK_ALLOWED_ORIGINS must contain only valid origins.');
    }
    const localHttpOrigin = parsed.protocol === 'http:' &&
      ['localhost', '127.0.0.1', '[::1]'].includes(parsed.hostname);
    if ((parsed.protocol !== 'https:' && !localHttpOrigin) || parsed.username || parsed.password ||
        parsed.search || parsed.hash || parsed.pathname !== '/' ||
        (localHttpOrigin && (result.data.NODE_ENV === 'production' || result.data.VERCEL_ENV))) {
      throw new Error('Account88 origins must be HTTPS, except loopback origins in a non-hosted environment.');
    }
    account88ClerkAllowedOrigins.push(parsed.origin);
  }
  account88ClerkAllowedOrigins = [...new Set(account88ClerkAllowedOrigins)];
  if (account88ClerkAllowedOrigins.length === 0 || configuredOrigins.length !== account88ClerkAllowedOrigins.length) {
    throw new Error('ACCOUNT88_CLERK_ALLOWED_ORIGINS must be non-empty and unique.');
  }
}

if (result.data.LISTENER_PROMOTIONS_ENABLED && !result.data.LISTENER_ACCOUNTS_ENABLED) {
  throw new Error('Listener promotions require listener accounts.');
}

if (result.data.LISTENER_ACCOUNTS_ENABLED) {
  const { LISTENER_APP_BASE_URL: base, LISTENER_CPF_ENCRYPTION_KEY: enc, LISTENER_CPF_HMAC_KEY: mac } = result.data;
  if (!result.data.LISTENER_WEB_PROXY_SECRET || result.data.LISTENER_WEB_PROXY_SECRET.length < 32 || !base || !enc || !mac || !/^[a-f0-9]{64}$/i.test(enc) || !/^[a-f0-9]{64}$/i.test(mac) || enc === mac || !result.data.RESEND_API_KEY || !result.data.RESEND_FROM_EMAIL) {
    throw new Error('Listener accounts require Resend, app URL and two distinct 32-byte hex keys.');
  }
  const url = new URL(base);
  if ((url.protocol !== 'https:' && !(url.protocol === 'http:' && !result.data.VERCEL_ENV && ['localhost','127.0.0.1'].includes(url.hostname))) || url.username || url.password || url.search || url.hash || url.pathname !== '/') {
    throw new Error('Listener app URL must be an HTTPS origin (HTTP loopback only for local testing).');
  }
}

if (result.data.POLLS_PUBLIC_LOCAL_ENABLED && (!result.data.POLLS_ENABLED || result.data.NODE_ENV === 'production' || result.data.VERCEL_ENV || !['localhost','127.0.0.1','[::1]','db','postgres','host.docker.internal'].includes(new URL(result.data.DATABASE_URL).hostname))) {
  throw new Error('POLLS_PUBLIC_LOCAL_ENABLED exige POLLS_ENABLED, runtime local sem Vercel e banco local.');
}

if (result.data.PROGRAMMING_PUBLIC_LOCAL_ENABLED) {
  const databaseHost = new URL(result.data.DATABASE_URL).hostname;
  const localDatabase = ['localhost', '127.0.0.1', '[::1]', 'db', 'postgres', 'host.docker.internal'].includes(databaseHost);
  const file = result.data.PROGRAMMING_PUBLIC_LOCAL_FILE;
  const localSnapshotRoot = '/var/lib/radio88/local-snapshots';
  const resolvedFile = file ? resolve(file) : '';
  const confinedFile = Boolean(file && file === resolvedFile && resolvedFile.startsWith(`${localSnapshotRoot}${sep}`));
  if (result.data.NODE_ENV !== 'development' || result.data.VERCEL_ENV || !localDatabase ||
      !result.data.PROGRAMMING_ENABLED || !confinedFile) {
    throw new Error('PROGRAMMING_PUBLIC_LOCAL_ENABLED exige Docker local, programacao habilitada e arquivo em /var/lib/radio88/local-snapshots/.');
  }
}

export const env = {
  ...result.data,
  PUBLIC_CONFIG_NAMESPACE: result.data.PUBLIC_CONFIG_NAMESPACE ?? "",
  FEED_NAMESPACE: result.data.FEED_NAMESPACE ?? "",
  account88ClerkAllowedOrigins,
  resendConfigured,
  DEVICE_TOKEN_SECRET: result.data.DEVICE_TOKEN_SECRET ?? result.data.JWT_SECRET,
  corsAllowedOrigins: result.data.CORS_ALLOWED_ORIGINS.split(",")
    .map((origin) => origin.trim())
    .filter(Boolean),
  trustedProxyCidrs,
};

export type AppEnv = typeof env;
