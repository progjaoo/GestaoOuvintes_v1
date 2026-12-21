import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { access, readFile, readdir, writeFile } from 'node:fs/promises';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const API_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const GESTAO_ROOT = resolve(API_ROOT, '..');
const INSTITUTIONAL_ROOT = resolve(GESTAO_ROOT, '../institucional');
const OPERATIONAL_APPLIED_HIGH_WATERMARK = 41;
const ACCOUNT88_MIGRATIONS = [
  ['identity', 'account88_identity.sql'],
  ['linkIntent', 'account88_link_intents.sql'],
  ['pollIdentity', 'poll_account_identity.sql'],
  ['webhook', 'account88_webhook_events.sql'],
] as const;
const AGGREGATE_REHEARSAL = {
  listenerAccounts: 1,
  listenerProfiles: 2,
  promotionEntries: 0,
  pollSubmissions: 5,
  source: 'Project lead supplied counts from a protected read-only restoration rehearsal on 2026-12-12; this generator did not connect to the operational database.',
} as const;
const CLERK_CANDIDATES = {
  '@clerk/react': { version: '6.22.1', status: 'proposed; not installed', minimumApiDate: '2026-11-18' },
  '@clerk/fastify': { version: '3.1.119', status: 'proposed; not installed' },
  '@clerk/backend': { version: '3.39.0', status: 'proposed only if directly needed; not installed' },
  checkedOn: '2026-12-12',
  evidence: 'Official Clerk docs via Context7 plus npm registry peer metadata; recheck exact package compatibility in the consuming task.',
} as const;

export interface InventoryManifest {
  generatedAt: string;
  revisions: {
    gestao: { commit: string; dirty: boolean };
    institutional: { commit: string | null; dirty: boolean | null };
  };
  sourceHashes: Record<string, string>;
  migrations: {
    availableInIsolatedCheckout: string[];
    operationalAppliedThrough: string;
    operationalAuditSource: string;
    nextFreeSequence: number;
    plannedFilesAreReservedOnly: true;
  };
  schemaFiles: Record<'identity' | 'linkIntent' | 'pollIdentity' | 'webhook', string>;
  aggregateCounts: typeof AGGREGATE_REHEARSAL;
  clerkCandidates: typeof CLERK_CANDIDATES;
  mobileIdentityInventory: {
    version: string;
    listenerRegistrationIdentity: string;
    accountContinuity: string;
    pollParticipation: string;
    distributionStatus: string;
  };
}

function gitOutput(cwd: string, args: string[]): string | null {
  try {
    return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return null;
  }
}

async function isReadable(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

async function hashSelectedFiles(
  root: string,
  prefix: string,
  files: string[],
  output: Record<string, string>,
): Promise<void> {
  for (const file of files) {
    const fullPath = join(root, file);
    if (!(await isReadable(fullPath))) continue;
    const bytes = await readFile(fullPath);
    output[`${prefix}/${file}`] = createHash('sha256').update(bytes).digest('hex');
  }
}

function fourDigits(value: number): string {
  return String(value).padStart(4, '0');
}

async function readReservedSchemaFiles(): Promise<InventoryManifest['schemaFiles'] | null> {
  const manifestPath = join(INSTITUTIONAL_ROOT, 'docs/conta-88/schema-manifest.json');
  try {
    const previous = JSON.parse(await readFile(manifestPath, 'utf8')) as { schemaFiles?: Record<string, string> };
    const assigned = previous.schemaFiles;
    if (!assigned) return null;
    const result = {} as InventoryManifest['schemaFiles'];
    for (const [key, suffix] of ACCOUNT88_MIGRATIONS) {
      const candidate = assigned[key];
      if (!candidate || !new RegExp(`^database/migrations/\\d{4}_${suffix.replaceAll('.', '\\.')}$$`).test(candidate)) return null;
      result[key] = candidate;
    }
    return result;
  } catch {
    return null;
  }
}

export async function buildAccount88Inventory(options: { additionalMigrationNames?: string[] } = {}): Promise<InventoryManifest> {
  const migrationsDir = join(API_ROOT, 'database/migrations');
  const availableMigrations = (await readdir(migrationsDir))
    .filter((name) => /^\d{4}_[a-z0-9_]+\.sql$/i.test(name))
    .sort();
  const migrationUniverse = [...new Set([...availableMigrations, ...(options.additionalMigrationNames ?? [])])];
  const maxAvailable = migrationUniverse.reduce((max, name) => Math.max(max, Number(name.slice(0, 4))), 0);
  const previouslyReserved = await readReservedSchemaFiles();
  let nextFreeSequence: number;
  let schemaFiles: InventoryManifest['schemaFiles'];
  if (previouslyReserved) {
    schemaFiles = previouslyReserved;
    nextFreeSequence = Math.min(...Object.values(schemaFiles).map((path) => Number(path.slice('database/migrations/'.length, 'database/migrations/'.length + 4))));
    for (const reservedPath of Object.values(schemaFiles)) {
      const sequence = reservedPath.slice('database/migrations/'.length, 'database/migrations/'.length + 4);
      // Both files were already applied independently; the runner records full filenames.
      const knownSharedSequence = sequence === '0042' ? '0042_header_advertisements.sql' : undefined;
      const competingMigration = migrationUniverse.find((name) => name.slice(0, 4) === sequence && name !== reservedPath.split('/').at(-1) && name !== knownSharedSequence);
      if (competingMigration) {
        throw new Error(`Reserved Account 88 migration sequence ${sequence} collides with ${competingMigration}; reconcile the contract explicitly before implementation.`);
      }
    }
  } else {
    nextFreeSequence = Math.max(OPERATIONAL_APPLIED_HIGH_WATERMARK, maxAvailable) + 1;
    schemaFiles = Object.fromEntries(
      ACCOUNT88_MIGRATIONS.map(([key, suffix], offset) => [
        key,
        `database/migrations/${fourDigits(nextFreeSequence + offset)}_${suffix}`,
      ]),
    ) as InventoryManifest['schemaFiles'];
  }

  const institutionalCommit = gitOutput(INSTITUTIONAL_ROOT, ['rev-parse', '--short=12', 'HEAD']);
  const institutionalStatus = institutionalCommit === null
    ? null
    : Boolean(gitOutput(INSTITUTIONAL_ROOT, ['status', '--porcelain']));
  const sourceHashes: Record<string, string> = {};
  const gFiles = [
    'api-ouvintes/package.json',
    'api-ouvintes/package-lock.json',
    'api-ouvintes/.env.example',
    'api-ouvintes/src/app.ts',
    'api-ouvintes/src/config/env.ts',
    'api-ouvintes/src/services/authorization-service.ts',
    'api-ouvintes/src/services/public-poll-service.ts',
    'api-ouvintes/src/routes/public-polls.ts',
    'api-ouvintes/src/services/listener-account-service.ts',
    'api-ouvintes/src/services/registration-service.ts',
    'api-ouvintes/src/services/public-session-service.ts',
    'api-ouvintes/src/services/promotion-service.ts',
    'api-ouvintes/src/routes/admin-listeners.ts',
    'api-ouvintes/src/services/promotion-operations-service.ts',
    'api-ouvintes/src/services/promotion-award-service.ts',
    'api-ouvintes/src/services/reception-policy.ts',
    'api-ouvintes/src/schemas/promotion-award.ts',
    'api-ouvintes/src/lib/disposable-database.ts',
    'api-ouvintes/src/scripts/account88-inventory.ts',
    'api-ouvintes/src/scripts/account88-test-runner.ts',
    'api-ouvintes/scripts/test-account88.sh',
    'api-ouvintes/tests/unit/account88-inventory.test.ts',
    ...availableMigrations.filter((name) => Number(name.slice(0, 4)) >= 21).map((name) => `api-ouvintes/database/migrations/${name}`),
  ];
  await hashSelectedFiles(GESTAO_ROOT, 'gestao', gFiles, sourceHashes);

  if (institutionalCommit) {
    await hashSelectedFiles(INSTITUTIONAL_ROOT, 'institucional', [
      'package.json',
      'package-lock.json',
      'src/App.tsx',
      'src/entry-client.tsx',
      'src/entry-server.tsx',
    ], sourceHashes);
  }

  return {
    generatedAt: new Date().toISOString(),
    revisions: {
      gestao: {
        commit: gitOutput(GESTAO_ROOT, ['rev-parse', '--short=12', 'HEAD']) ?? 'unknown',
        dirty: Boolean(gitOutput(GESTAO_ROOT, ['status', '--porcelain'])),
      },
      institutional: { commit: institutionalCommit, dirty: institutionalStatus },
    },
    sourceHashes: Object.fromEntries(Object.entries(sourceHashes).sort(([a], [b]) => a.localeCompare(b))),
    migrations: {
      availableInIsolatedCheckout: availableMigrations,
      operationalAppliedThrough: `${fourDigits(OPERATIONAL_APPLIED_HIGH_WATERMARK)}`,
      operationalAuditSource: 'Read-only migration inventory supplied by the project lead after audit of the local deployment on 2026-12-12; operational database was not queried by this generator.',
      nextFreeSequence,
      plannedFilesAreReservedOnly: true,
    },
    schemaFiles,
    aggregateCounts: AGGREGATE_REHEARSAL,
    clerkCandidates: CLERK_CANDIDATES,
    mobileIdentityInventory: {
      version: '8.0.0 (source package metadata)',
      listenerRegistrationIdentity: 'Device token persisted in AsyncStorage under radio88.listener-registration.v1.*; API headers use X-Device-Token.',
      accountContinuity: 'Optional Clerk Expo continuity exists in the current source; it is separate from public poll voting.',
      pollParticipation: 'No public poll API or poll-voting feature was found in the current Radio88App source tree inspected on 2026-12-12.',
      distributionStatus: 'The repository documents iOS/Android builds and store submission, but the exact binaries currently distributed were not verified; gate mobile changes until release inventory is confirmed.',
    },
  };
}

async function writeInstitutionalManifest(manifest: InventoryManifest): Promise<void> {
  const output = join(INSTITUTIONAL_ROOT, 'docs/conta-88/schema-manifest.json');
  await writeFile(output, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  const displayPath = relative(resolve(GESTAO_ROOT, '..'), output);
  process.stdout.write(`Wrote safe Account 88 inventory: ${displayPath}\n`);
}

if (process.argv.includes('--write-institutional-docs')) {
  const manifest = await buildAccount88Inventory();
  await writeInstitutionalManifest(manifest);
} else if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.stdout.write(`${JSON.stringify(await buildAccount88Inventory(), null, 2)}\n`);
}
