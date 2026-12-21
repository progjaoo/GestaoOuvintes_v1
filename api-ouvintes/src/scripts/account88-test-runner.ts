import { spawnSync } from 'node:child_process';
import { access } from 'node:fs/promises';
import { Client } from 'pg';
import { resolve } from 'node:path';
import { assertDisposableDatabase } from '../lib/disposable-database.js';

const apiRoot = process.cwd();
const protectedPorts = new Set([5432, 5434, 55471]);
type Job = { file: string; database: string; runFlag?: string; features?: string[]; skipPreMigration?: boolean; env?: Record<string,string> };

const jobsBySuite: Record<string, Job[]> = {
  music: [{ file: 'tests/integration/music-requests.test.ts', database: 'music_requests_test', features: ['account88','accounts'], env: { MUSIC_REQUESTS_ENABLED: 'true' } }],
  schema: [{ file: 'tests/integration/account88-schema.test.ts', database: 'account88_schema_test', features: ['account88', 'accounts', 'promotions', 'sweepstakes'], skipPreMigration: true }],
  profile: [
    { file: 'tests/integration/account88-profile.test.ts', database: 'account88_profile_test', features: ['account88', 'accounts'] },
    { file: 'tests/integration/listener-accounts.test.ts', database: 'listener_account_test', runFlag: 'RUN_LISTENER_ACCOUNT_TESTS', features: ['accounts', 'directory'] },
  ],
  link: [{ file: 'tests/integration/account88-link.test.ts', database: 'account88_link_test', features: ['account88'] }],
  promotions: [
    { file: 'tests/integration/account88-promotions.test.ts', database: 'account88_promotions_test', features: ['account88', 'accounts', 'promotions', 'sweepstakes'] },
    { file: 'tests/integration/promotion-entry.test.ts', database: 'plan016_promotions_test', runFlag: 'RUN_PROMOTION_TESTS', features: ['accounts', 'promotions', 'sweepstakes'] },
  ],
  polls: [
    { file: 'tests/integration/account88-polls.test.ts', database: 'account88_polls_test', features: ['account88', 'polls'] },
    { file: 'tests/integration/public-poll.test.ts', database: 'radio88_public_polls_test', runFlag: 'RUN_PUBLIC_POLL_TESTS', features: ['polls'] },
  ],
  webhook: [{ file: 'tests/integration/account88-webhook.test.ts', database: 'account88_webhook_test', features: ['account88','accounts','promotions','sweepstakes'] }],
  abuse: [{ file: 'tests/integration/account88-abuse.test.ts', database: 'account88_abuse_test', runFlag: 'RUN_ACCOUNT88_ABUSE_TESTS', features: ['accounts'], env: { LOGIN_RATE_LIMIT_PER_MINUTE: '20' } }],
  'privacy-evidence': [{ file: 'tests/integration/privacy-evidence.test.ts', database: 'privacy_evidence_test', features: ['account88', 'accounts'] }],
  sessions: [{ file: 'tests/integration/admin-session-security.test.ts', database: 'admin_session_security_test', runFlag: 'RUN_ADMIN_SESSION_TESTS', features: ['accounts'] }],
  security: [
    { file: 'tests/integration/security-ownership.test.ts', database: 'security_ownership_test', features: ['account88'] },
    { file: 'tests/integration/participation-admin.test.ts', database: 'participation_admin_security_test', runFlag: 'RUN_PARTICIPATION_TESTS', features: ['accounts', 'polls'] },
    { file: 'tests/integration/security-database-indexes.test.ts', database: 'security_database_indexes_test', features: ['account88', 'accounts', 'promotions', 'sweepstakes', 'polls'] },
  ],
};
const suiteNames = ['music', 'schema', 'profile', 'link', 'promotions', 'polls', 'webhook', 'abuse', 'privacy-evidence', 'sessions', 'security'] as const;
const baselineJobs: Job[] = [
  { file: 'tests/integration/listener-accounts.test.ts', database: 'listener_account_test', runFlag: 'RUN_LISTENER_ACCOUNT_TESTS', features: ['accounts', 'directory'] },
  { file: 'tests/integration/promotion-entry.test.ts', database: 'plan016_promotions_test', runFlag: 'RUN_PROMOTION_TESTS', features: ['accounts', 'promotions', 'sweepstakes'] },
  { file: 'tests/integration/public-poll.test.ts', database: 'radio88_public_polls_test', runFlag: 'RUN_PUBLIC_POLL_TESTS', features: ['polls'] },
];

function fail(message: string): never {
  process.stderr.write(`${message}\n`);
  process.exit(1);
}

function requireTestCluster(): URL {
  const connectionString = process.env.ACCOUNT88_TEST_DATABASE_URL;
  if (!connectionString) fail('Set ACCOUNT88_TEST_DATABASE_URL to the dedicated disposable cluster.');

  // Guard first. Never read DATABASE_URL or connect before this validation.
  try {
    assertDisposableDatabase(connectionString);
  } catch {
    fail('Account 88 tests require a guarded local disposable cluster URL.');
  }
  const baseUrl = new URL(connectionString);
  const port = Number(baseUrl.port || '5432');
  const declaredPort = Number(process.env.ACCOUNT88_TEST_CLUSTER_PORT);
  if (!declaredPort || declaredPort !== port || protectedPorts.has(port)) {
    fail('The disposable test cluster must use its declared dynamic loopback port.');
  }
  return baseUrl;
}

function databaseUrl(baseUrl: URL, database: string): string {
  const url = new URL(baseUrl.toString());
  url.pathname = `/${database}`;
  url.search = '';
  url.hash = '';
  assertDisposableDatabase(url.toString());
  return url.toString();
}

async function ensureDatabase(baseUrl: URL, database: string): Promise<void> {
  // The supplied base database is itself a disposable *_test database, so the
  // cluster administrator can create the dedicated per-suite databases there.
  const client = new Client({ connectionString: baseUrl.toString() });
  try {
    await client.connect();
    const exists = await client.query('SELECT 1 FROM pg_database WHERE datname = $1', [database]);
    if (exists.rowCount) fail(`Disposable test database already exists: ${database}. Use a fresh task container.`);
    await client.query(`CREATE DATABASE "${database}"`);
  } catch (error) {
    if (error instanceof Error && error.message.startsWith('Disposable test database already exists:')) throw error;
    fail('Could not prepare the explicitly supplied disposable test cluster.');
  } finally {
    await client.end().catch(() => undefined);
  }
}

function testEnvironment(url: string, job: Job, validatedClusterPort: number): NodeJS.ProcessEnv {
  const features = new Set(job.features ?? []);
  const env: NodeJS.ProcessEnv = {
    PATH: process.env.PATH ?? '',
    TMPDIR: process.env.TMPDIR,
    NODE_ENV: 'test',
    DOTENV_CONFIG_PATH: '/dev/null',
    DATABASE_URL: url,
    DATABASE_SSL: 'false',
    DATABASE_POOL_MAX: '5',
    JWT_SECRET: 'plan026-task0-test-jwt-secret-000000000000',
    DEVICE_TOKEN_SECRET: 'plan026-task0-test-device-secret-000000000000',
    ADMIN_INITIAL_PASSWORD: 'plan026-task0-test-admin-password',
    CAMPAIGN_STARTS_AT: '2026-01-01T00:00:00+00:00',
    IP_HASH_SECRET: 'plan026-task0-test-ip-hash-secret-00000000',
    CORS_ALLOWED_ORIGINS: 'http://127.0.0.1:8086,http://localhost:8080',
    LISTENER_WEB_PROXY_SECRET: 'plan026-task0-local-proxy-secret-00000000',
    LISTENER_CPF_ENCRYPTION_KEY: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
    LISTENER_CPF_HMAC_KEY: 'abcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789',
    LISTENER_APP_BASE_URL: 'http://127.0.0.1:8086/',
    ADMIN_APP_BASE_URL: 'http://127.0.0.1:5181/',
    RESEND_API_KEY: 're_test_only_plan026_task0',
    RESEND_FROM_EMAIL: 'Task 0 Test <noreply@example.test>',
    ACCOUNT88_TEST_DATABASE_URL: undefined,
    ACCOUNT88_TEST_CLUSTER_PORT: String(validatedClusterPort),
    ACCOUNT88_ENABLED: features.has('account88') ? 'true' : 'false',
    ACCOUNT88_SIGNUP_ENABLED: features.has('account88') ? 'true' : 'false',
    ACCOUNT88_LINKING_ENABLED: features.has('account88') ? 'true' : 'false',
    ACCOUNT88_IDENTIFIED_POLLS_ENABLED: features.has('account88') ? 'true' : 'false',
    ACCOUNT88_CLERK_SECRET_KEY: 'sk_test_fixture_only_not_a_credential',
    ACCOUNT88_CLERK_WEBHOOK_SIGNING_SECRET: 'whsec_cGxhbjAyNi1maXh0dXJlLXNpZ25pbmctc2VjcmV0',
    ACCOUNT88_CLERK_PUBLISHABLE_KEY: 'pk_test_Zml4dHVyZS5jbGVyay5hY2NvdW50cy5kZXY',
    ACCOUNT88_CLERK_ISSUER: 'https://account88-test.clerk.accounts.dev',
    ACCOUNT88_CLERK_ALLOWED_ORIGINS: 'http://127.0.0.1:8086,http://localhost:8080',
    LISTENER_ACCOUNTS_ENABLED: features.has('accounts') ? 'true' : 'false',
    LISTENER_DIRECTORY_ENABLED: features.has('directory') ? 'true' : 'false',
    LISTENER_PROMOTIONS_ENABLED: features.has('promotions') ? 'true' : 'false',
    LISTENER_PROMOTION_DRAWS_ENABLED: 'false',
    LISTENER_PROMOTION_AWARDS_ENABLED: 'false',
    SWEEPSTAKES_ENABLED: features.has('sweepstakes') ? 'true' : 'false',
    POLLS_ENABLED: features.has('polls') ? 'true' : 'false',
    PUBLIC_POLLS_ENABLED: features.has('polls') ? 'true' : 'false',
    POLLS_PUBLIC_LOCAL_ENABLED: features.has('polls') ? 'true' : 'false',
    PROGRAMMING_ENABLED: features.has('polls') ? 'true' : 'false',
    PROGRAMMING_PUBLICATION_ENABLED: 'false',
    PROGRAMMING_NAMESPACE: 'development/radio-88',
    GOOGLE_CALENDAR_ENABLED: 'false',
    GOOGLE_CALENDAR_CRON_ENABLED: 'false',
    GOOGLE_CALENDAR_AUTO_SYNC_INTERVAL_SECONDS: '0',
    GOOGLE_CALENDAR_CLIENT_ID: '',
    GOOGLE_CALENDAR_CLIENT_SECRET: '',
    GOOGLE_CALENDAR_REDIRECT_URI: '',
    GOOGLE_CALENDAR_ALLOWED_ID: '',
    GOOGLE_CALENDAR_TOKEN_ENCRYPTION_KEY: '',
    FEED_ENABLED: 'false',
    FEED_PUBLICATION_ENABLED: 'false',
    FEED_NAMESPACE: '',
    FEED_PRIVATE_BUCKET_NAME: '',
    FEED_DEPLOY_HOOK_URL: '',
    FEED_SITE_BASE_URL: '',
    FEED_SITE_PROTECTION_BYPASS_SECRET: '',
    MEDIA_STORAGE_DRIVER: 'disabled',
    SWEEPSTAKE_LOCAL_MEDIA_ENABLED: 'false',
    SWEEPSTAKE_LOCAL_MEDIA_ROOT: '',
    SWEEPSTAKE_LOCAL_MEDIA_PUBLIC_BASE_URL: '',
    PUBLIC_CONFIG_READ_MODE: 'database',
    PUBLIC_CONFIG_SNAPSHOT_WRITE_ENABLED: 'false',
    PUBLIC_CONFIG_NAMESPACE: '',
    R2_ACCOUNT_ID: '',
    R2_ACCESS_KEY_ID: '',
    R2_SECRET_ACCESS_KEY: '',
    R2_PUBLIC_BASE_URL: '',
  };
  if (job.runFlag) env[job.runFlag] = 'true';
  Object.assign(env,job.env??{});
  return env;
}

function validateTestEnvironment(baseUrl: URL, job: Job): void {
  const tsx = resolve(apiRoot, 'node_modules/tsx/dist/cli.mjs');
  const result = spawnSync(process.execPath, [tsx, '-e', "import('./src/config/env.ts')"], {
    cwd: apiRoot,
    env: testEnvironment(databaseUrl(baseUrl, job.database), job, Number(baseUrl.port)),
    stdio: 'pipe',
    encoding: 'utf8',
  });
  if (result.status !== 0) {
    fail(`Synthetic environment validation failed for ${job.file}; no database was opened.`);
  }
}

async function runJob(baseUrl: URL, job: Job): Promise<void> {
  const dbUrl = databaseUrl(baseUrl, job.database);
  await ensureDatabase(baseUrl, job.database);
  const env = testEnvironment(dbUrl, job, Number(baseUrl.port));
  const tsx = resolve(apiRoot, 'node_modules/tsx/dist/cli.mjs');
  const vitest = resolve(apiRoot, 'node_modules/vitest/vitest.mjs');
  if (!job.skipPreMigration) {
    const migration = spawnSync(process.execPath, [tsx, 'src/database/migrate.ts'], { cwd: apiRoot, env, stdio: 'inherit' });
    if (migration.status !== 0) process.exit(migration.status ?? 1);
  }
  const result = spawnSync(process.execPath, [vitest, 'run', job.file], { cwd: apiRoot, env, stdio: 'inherit' });
  if (result.status !== 0) process.exit(result.status ?? 1);
}

const selectedSuite = process.argv[2];
if (!selectedSuite || ![...suiteNames, 'all', 'baseline'].includes(selectedSuite)) {
  fail('Usage: sh scripts/test-account88.sh schema|profile|link|promotions|polls|webhook|abuse|privacy-evidence|sessions|security|all|baseline');
}
const selectedJobs: Job[] = selectedSuite === 'baseline'
  ? baselineJobs
  : selectedSuite === 'all'
    ? suiteNames.flatMap((name) => jobsBySuite[name] ?? [])
    : jobsBySuite[selectedSuite] ?? [];
if (!selectedJobs.length) fail(`No tests are mapped for suite ${selectedSuite}.`);

const baseUrl = requireTestCluster();
const missingFiles: string[] = [];
for (const job of selectedJobs) {
  try {
    await access(resolve(apiRoot, job.file));
  } catch {
    missingFiles.push(job.file);
  }
}
if (missingFiles.length) fail(`Required suite files are missing; no database was opened: ${missingFiles.join(', ')}.`);
for (const job of selectedJobs) validateTestEnvironment(baseUrl, job);

for (const job of selectedJobs) await runJob(baseUrl, job);
process.stdout.write(`Completed ${selectedSuite} against isolated databases in the declared disposable cluster.\n`);
