import { randomUUID } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import argon2 from 'argon2';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
const clerkProvider = vi.hoisted(() => ({ revalidate: vi.fn() }));
vi.mock('../../src/modules/account88/clerk-adapter.js', () => ({
  revalidateClerkIdentity: clerkProvider.revalidate,
}));
import { pool } from '../../src/database/client.js';
import { assertDisposableDatabase } from '../../src/lib/disposable-database.js';
import { createClerkAuthProof, requireAccount88Principal, resolveAccount88 } from '../../src/modules/account88/repository.js';
import type { VerifiedClerkIdentity } from '../../src/modules/account88/types.js';
import { hashListenerToken } from '../../src/lib/listener-security.js';
import { getListenerSession, loginListener } from '../../src/services/listener-account-service.js';
import { listenerSessionSummary } from '../../src/services/listener-session-summary-service.js';
import { createLegacyAuthProof } from '../../src/services/listener-auth-proof.js';
import { enrollPromotion } from '../../src/services/promotion-service.js';
import { listOwnPromotionEntries } from '../../src/services/public-promotion-query-service.js';

const migrationDirectory = join(process.cwd(), 'database/migrations');
const identityMigration = '0042_account88_identity.sql';
const identityMigrationSequence = Number(identityMigration.slice(0, 4));

function migrationSequence(file: string): number {
  const prefix = /^(\d{4})_/.exec(file)?.[1];
  return prefix ? Number(prefix) : Number.MAX_SAFE_INTEGER;
}

interface LegacyFixture {
  profileId: string;
  accountId: string;
  email: string;
  cpfLookup: string;
  passwordHash: string;
  campaignId: string;
  participationId: string;
  receipt: string;
  registrationNumber: string;
  acceptedAt: Date;
  clerkProfileId: string;
  clerkAccountId: string;
  clerkEmail: string;
  clerkSubject: string;
  clerkCpfLookup: string;
}

async function applyBaselineBeforeIdentityMigration(): Promise<void> {
  await pool.query(`CREATE TABLE IF NOT EXISTS schema_migration (
    id varchar(255) PRIMARY KEY,
    applied_at timestamptz NOT NULL DEFAULT now()
  )`);

  const files = (await readdir(migrationDirectory))
    .filter((file) => file.endsWith('.sql') && migrationSequence(file) < identityMigrationSequence)
    .sort();

  for (const file of files) {
    const existing = await pool.query('SELECT 1 FROM schema_migration WHERE id=$1', [file]);
    if (existing.rowCount) continue;
    const sql = await readFile(join(migrationDirectory, file), 'utf8');
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(sql);
      await client.query('INSERT INTO schema_migration(id) VALUES($1)', [file]);
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }
}

async function prepareLegacyFixture(): Promise<LegacyFixture> {
  const legacyProfileId = randomUUID();
  const legacyAccountId = randomUUID();
  const clerkProfileId = randomUUID();
  const clerkAccountId = randomUUID();
  const campaignId = randomUUID();
  const participationId = randomUUID();
  const receipt = randomUUID();
  const email = `legacy-${randomUUID()}@example.test`;
  const clerkEmail = `clerk-${randomUUID()}@example.test`;
  const clerkSubject = `user_${randomUUID()}`;
  const passwordHash = await argon2.hash('synthetic legacy password');
  const cpfLookup = `synthetic-cpf-${randomUUID()}`;
  const clerkCpfLookup = `synthetic-cpf-${randomUUID()}`;
  const acceptedAt = new Date('2026-11-18T15:45:00.000Z');

  await pool.query(
    `INSERT INTO listener_profile(id,name,neighborhood,city,phone,phone_normalized)
     VALUES($1,'Synthetic Legacy Listener','Centro','Test City','24990000001','24990000001'),
           ($2,'Synthetic Clerk Listener','Centro','Test City','24990000002','24990000002')`,
    [legacyProfileId, clerkProfileId],
  );
  await pool.query(
    `INSERT INTO listener_account(id,listener_profile_id,email_normalized,password_hash,email_verified_at,
       cpf_ciphertext,cpf_lookup,cpf_last_two,origin,status)
     VALUES($1,$2,$3,$4,now(),'encrypted synthetic CPF',$5,'42','web','active'),
           ($6,$7,$8,$4,now(),'encrypted second synthetic CPF',$9,'43','web','active')`,
    [legacyAccountId, legacyProfileId, email, passwordHash, cpfLookup, clerkAccountId, clerkProfileId,
      clerkEmail, clerkCpfLookup],
  );

  const adminId = randomUUID();
  await pool.query(
    `INSERT INTO admin_user(id,name,username,password_hash,role)
     VALUES($1,'Synthetic schema admin',$2,'unused synthetic hash','admin')`,
    [adminId, `schema-${randomUUID()}`],
  );
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query("SET LOCAL radio88.sweepstake_writer='1'");
    await client.query(
      `INSERT INTO campaign(id,slug,name,title,description,type,starts_at,privacy_notice_version,privacy_notice_url)
       VALUES($1,$2,'Synthetic campaign','Synthetic campaign','Fixture campaign for migration preservation',
         'sweepstake',now(),'fixture-v1','/privacy')`,
      [campaignId, `schema-${randomUUID()}`],
    );
    await client.query(
      `INSERT INTO campaign_participation(id,campaign_id,listener_profile_id,source,status,created_at)
       VALUES($1,$2,$3,'web','entered',$4)`,
      [participationId, campaignId, clerkProfileId, acceptedAt],
    );
    await client.query(
      `INSERT INTO promotion_policy(campaign_id,current_version,enrollment_enabled,next_number)
       VALUES($1,1,false,73)`, [campaignId],
    );
    await client.query(
      `INSERT INTO promotion_rule(campaign_id,version,regulation,external_requirements,created_by)
       VALUES($1,1,'Synthetic regulation text longer than twenty characters','', $2)`, [campaignId, adminId],
    );
    await client.query(
      `INSERT INTO promotion_entry(receipt,campaign_id,listener_profile_id,participation_id,rule_version,
        registration_number,accepted_at)
       VALUES($1,$2,$3,$4,1,72,$5)`,
      [receipt, campaignId, clerkProfileId, participationId, acceptedAt],
    );
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }

  return {
    profileId: legacyProfileId,
    accountId: legacyAccountId,
    email,
    cpfLookup,
    passwordHash,
    campaignId,
    participationId,
    receipt,
    registrationNumber: '72',
    acceptedAt,
    clerkProfileId,
    clerkAccountId,
    clerkEmail,
    clerkSubject,
    clerkCpfLookup,
  };
}

describe('Account 88 identity schema - disposable PostgreSQL', () => {
  let fixture: LegacyFixture;
  let snapshotBefore: unknown;
  let snapshotAfter: unknown;
  let hasIdentityMigration = false;
  let hasPostIdentityMigrations = false;
  let identity: VerifiedClerkIdentity;
  let pendingIdentity: VerifiedClerkIdentity;
  let publicAccountId: string;

  beforeAll(async () => {
    const connectionString = process.env.DATABASE_URL;
    if (!connectionString) throw new Error('Account 88 schema tests require a declared disposable database.');
    assertDisposableDatabase(connectionString);
    const databaseUrl = new URL(connectionString);

    await applyBaselineBeforeIdentityMigration();
    fixture = await prepareLegacyFixture();
    const before = await pool.query(
      `SELECT a.id AS account_id,a.listener_profile_id,a.email_normalized,a.password_hash,a.cpf_lookup,
         p.id AS profile_id,e.receipt,e.registration_number,e.accepted_at,cp.id AS participation_id
       FROM listener_account a JOIN listener_profile p ON p.id=a.listener_profile_id
       JOIN promotion_entry e ON e.listener_profile_id=p.id
       JOIN campaign_participation cp ON cp.id=e.participation_id
       WHERE a.id=$1`, [fixture.clerkAccountId],
    );
    snapshotBefore = before.rows[0];

    const migrationFiles = await readdir(migrationDirectory);
    hasIdentityMigration = migrationFiles.includes(identityMigration);
    if (!hasIdentityMigration) return;

    const migration = await readFile(join(migrationDirectory, identityMigration), 'utf8');
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(migration);
      await client.query('INSERT INTO schema_migration(id) VALUES($1)', [identityMigration]);
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }

    const postIdentityMigrations = migrationFiles
      .filter((file) => file.endsWith('.sql') && migrationSequence(file) > identityMigrationSequence)
      .sort();
    hasPostIdentityMigrations = postIdentityMigrations.length > 0;
    for (const file of postIdentityMigrations) {
      const existing = await pool.query('SELECT 1 FROM schema_migration WHERE id=$1', [file]);
      if (existing.rowCount) continue;
      const postIdentityMigration = await readFile(join(migrationDirectory, file), 'utf8');
      const postIdentityClient = await pool.connect();
      try {
        await postIdentityClient.query('BEGIN');
        await postIdentityClient.query(postIdentityMigration);
        await postIdentityClient.query('INSERT INTO schema_migration(id) VALUES($1)', [file]);
        await postIdentityClient.query('COMMIT');
      } catch (error) {
        await postIdentityClient.query('ROLLBACK');
        throw error;
      } finally {
        postIdentityClient.release();
      }
    }

    const after = await pool.query(
      `SELECT a.id AS account_id,a.listener_profile_id,a.email_normalized,a.password_hash,a.cpf_lookup,
         a.auth_mode,p.id AS profile_id,e.receipt,e.registration_number,e.accepted_at,cp.id AS participation_id
       FROM listener_account a JOIN listener_profile p ON p.id=a.listener_profile_id
       JOIN promotion_entry e ON e.listener_profile_id=p.id
       JOIN campaign_participation cp ON cp.id=e.participation_id
       WHERE a.id=$1`, [fixture.clerkAccountId],
    );
    snapshotAfter = after.rows[0];

    publicAccountId = randomUUID();
    await pool.query("INSERT INTO public_account(id,state) VALUES($1,'active')", [publicAccountId]);
    await pool.query(
      `INSERT INTO public_account_credential(public_account_id,issuer,subject,status)
       VALUES($1,$2,$3,'active')`,
      [publicAccountId, process.env.ACCOUNT88_CLERK_ISSUER!, fixture.clerkSubject],
    );
    await pool.query(
      `UPDATE listener_account SET public_account_id=$2,auth_mode='clerk',password_hash=NULL WHERE id=$1`,
      [fixture.clerkAccountId, publicAccountId],
    );
    identity = {
      issuer: process.env.ACCOUNT88_CLERK_ISSUER!,
      subject: fixture.clerkSubject,
      sessionId: `sess_${randomUUID()}`,
      verifiedEmail: fixture.clerkEmail,
    };
    pendingIdentity = { ...identity, subject: `user_${randomUUID()}`, verifiedEmail: `pending-${randomUUID()}@example.test` };
  });

  afterAll(async () => {
    await pool.end();
  });

  it('applies the additive link-intent schema after the identity migration', async () => {
    expect(hasPostIdentityMigrations).toBe(true);
    const columns = await pool.query<{ column_name: string }>(
      `SELECT column_name FROM information_schema.columns
       WHERE table_schema=current_schema() AND table_name='public_account_link_intent'`,
    );
    expect(columns.rows.map((row) => row.column_name)).toEqual(expect.arrayContaining([
      'public_account_id', 'issuer', 'subject', 'listener_account_id', 'listener_profile_id',
      'legacy_session_id', 'challenge_hash', 'expires_at', 'consumed_at',
    ]));
    const constraints = await pool.query<{ constraint_name: string }>(
      `SELECT constraint_name FROM information_schema.table_constraints
       WHERE table_schema=current_schema() AND table_name='public_account_link_intent'`,
    );
    expect(constraints.rows.map((row) => row.constraint_name)).toEqual(expect.arrayContaining([
      'public_account_link_intent_pkey', 'public_account_link_intent_challenge_hash_key',
    ]));
  });

  it('applies identity migration after preserving real legacy profile and promotion fixtures', async () => {
    expect(hasIdentityMigration).toBe(true);
    expect(snapshotBefore).toMatchObject({
      account_id: fixture.clerkAccountId,
      listener_profile_id: fixture.clerkProfileId,
      profile_id: fixture.clerkProfileId,
      receipt: fixture.receipt,
      registration_number: fixture.registrationNumber,
      participation_id: fixture.participationId,
    });
    expect(snapshotAfter).toMatchObject({ ...(snapshotBefore as Record<string, unknown>), auth_mode: 'legacy' });

    const legacyAfter = await pool.query(
      `SELECT id,listener_profile_id,email_normalized,password_hash,cpf_lookup,auth_mode
       FROM listener_account WHERE id=$1`, [fixture.accountId],
    );
    expect(legacyAfter.rows[0]).toMatchObject({
      id: fixture.accountId,
      listener_profile_id: fixture.profileId,
      email_normalized: fixture.email,
      password_hash: fixture.passwordHash,
      cpf_lookup: fixture.cpfLookup,
      auth_mode: 'legacy',
    });
  });

  it('resolves concurrent requests for one Clerk subject to the same existing profile', async () => {
    const before = await resolveAccount88(identity);
    const states = await Promise.all(Array.from({ length: 8 }, () => resolveAccount88(identity)));
    expect(before.state).toBe('active');
    expect(states.map((state) => state.state)).toEqual(Array(8).fill('active'));
    expect(states[0]?.profile?.id).toBe(before.profile?.id);
    expect(new Set(states.map((state) => state.profile?.id))).toEqual(new Set([fixture.clerkProfileId]));
    expect(new Set(states.map((state) => state.publicAccountId))).toEqual(new Set([publicAccountId]));

    const counts = await pool.query(
      `SELECT (SELECT count(*)::int FROM public_account p JOIN public_account_credential c
          ON c.public_account_id=p.id WHERE c.issuer=$1 AND c.subject=$2) AS accounts,
         (SELECT count(*)::int FROM public_account_credential
          WHERE issuer=$1 AND subject=$2) AS matching_credentials,
         (SELECT count(*)::int FROM public_account p LEFT JOIN public_account_credential c
          ON c.public_account_id=p.id WHERE c.id IS NULL) AS orphan_accounts`,
      [identity.issuer, identity.subject],
    );
    expect(counts.rows[0]).toEqual({ accounts: 1, matching_credentials: 1, orphan_accounts: 0 });
  });

  it('preserves one CPF authority and enforces the legacy/Clerk credential checks', async () => {
    await expect(pool.query(
      `INSERT INTO listener_account(email_normalized,password_hash,cpf_lookup,origin)
       VALUES($1,$2,$3,'web')`,
      [`duplicate-${randomUUID()}@example.test`, fixture.passwordHash, fixture.clerkCpfLookup],
    )).rejects.toMatchObject({ code: '23505' });
    await expect(pool.query('UPDATE listener_account SET password_hash=$2 WHERE id=$1', [fixture.clerkAccountId, fixture.passwordHash]))
      .rejects.toMatchObject({ code: '23514' });
    await expect(pool.query('UPDATE listener_account SET password_hash=NULL WHERE id=$1', [fixture.accountId]))
      .rejects.toMatchObject({ code: '23514' });
  });

  it('creates only one onboarding identity under concurrent resolution, without a listener profile', async () => {
    clerkProvider.revalidate.mockReset().mockImplementation((candidate) => Promise.resolve(candidate));
    const before = await pool.query(
      'SELECT (SELECT count(*)::int FROM listener_account) AS accounts,(SELECT count(*)::int FROM listener_profile) AS profiles',
    );
    const states = await Promise.all(Array.from({ length: 8 }, () => resolveAccount88(pendingIdentity)));
    const after = await pool.query(
      'SELECT (SELECT count(*)::int FROM listener_account) AS accounts,(SELECT count(*)::int FROM listener_profile) AS profiles',
    );
    const publicAccountIds = new Set(states.map((state) => state.publicAccountId));
    const linkedRows = await pool.query(
      `SELECT count(*)::int AS credentials,count(DISTINCT p.id)::int AS accounts,
         (SELECT count(*)::int FROM public_account p LEFT JOIN public_account_credential c
          ON c.public_account_id=p.id WHERE c.id IS NULL) AS orphan_accounts
       FROM public_account_credential c JOIN public_account p ON p.id=c.public_account_id
       WHERE c.issuer=$1 AND c.subject=$2`, [pendingIdentity.issuer, pendingIdentity.subject],
    );

    expect(states.map((state) => state.state)).toEqual(Array(8).fill('onboarding'));
    expect(publicAccountIds.size).toBe(1);
    expect([...publicAccountIds][0]).not.toBeNull();
    expect(states.every((state) => state.profile === null)).toBe(true);
    expect(linkedRows.rows[0]).toEqual({ credentials: 1, accounts: 1, orphan_accounts: 0 });
    expect(after.rows[0]).toEqual(before.rows[0]);
  });

  it('does not issue a business principal for an onboarding-only identity', async () => {
    clerkProvider.revalidate.mockReset().mockResolvedValue(pendingIdentity);
    await expect(requireAccount88Principal(pendingIdentity)).rejects.toMatchObject({ code: 'ACCOUNT88_AUTH_REQUIRED' });
    const counts = await pool.query(
      `SELECT (SELECT count(*)::int FROM listener_account) AS accounts,
         (SELECT count(*)::int FROM listener_profile) AS profiles`,
    );
    expect(counts.rows[0]).toEqual({ accounts: 2, profiles: 2 });
  });

  it('revalidates Clerk with the provider helper before reusing a proof', async () => {
    clerkProvider.revalidate.mockReset().mockResolvedValue(identity);
    const proof = await createClerkAuthProof(identity);
    expect(proof.principal).toMatchObject({
      listenerAccountId: fixture.clerkAccountId,
      profileId: fixture.clerkProfileId,
      publicAccountId,
      source: 'clerk',
    });

    const revokedSession = new Error('synthetic provider session revoked');
    clerkProvider.revalidate.mockRejectedValueOnce(revokedSession);
    await expect(proof.revalidate()).rejects.toMatchObject({ code: 'ACCOUNT88_AUTH_REQUIRED' });
    expect(clerkProvider.revalidate).toHaveBeenCalledTimes(2);
  });

  it('rechecks blocked local account state when revalidating a Clerk proof', async () => {
    clerkProvider.revalidate.mockReset().mockResolvedValue(identity);
    const proof = await createClerkAuthProof(identity);
    await pool.query("UPDATE public_account SET state='blocked' WHERE id=$1", [publicAccountId]);
    try {
      clerkProvider.revalidate.mockResolvedValue(identity);
      await expect(proof.revalidate()).rejects.toMatchObject({ code: 'ACCOUNT88_AUTH_REQUIRED' });
    } finally {
      await pool.query("UPDATE public_account SET state='active' WHERE id=$1", [publicAccountId]);
    }
  });

  it('keeps the legacy password/session path usable and binds a proof to its exact DB session', async () => {
    const session = await loginListener(fixture.email, 'synthetic legacy password', 'web');
    const proof = await createLegacyAuthProof(session.token, 'web');
    const row = await pool.query(
      `SELECT s.id,s.account_id,a.auth_mode,a.password_hash FROM listener_account_session s
       JOIN listener_account a ON a.id=s.account_id WHERE s.token_hash=$1`,
      [hashListenerToken(session.token)],
    );

    expect(row.rowCount).toBe(1);
    expect(row.rows[0]).toMatchObject({
      id: proof.legacySessionId,
      account_id: fixture.accountId,
      auth_mode: 'legacy',
      password_hash: fixture.passwordHash,
    });
    expect(proof.principal).toMatchObject({
      listenerAccountId: fixture.accountId,
      profileId: fixture.profileId,
      source: 'legacy',
    });
    expect(proof).not.toHaveProperty('token');
    expect((await getListenerSession(session.token, 'web')).profile_id).toBe(fixture.profileId);
    expect((await listenerSessionSummary(session.token, 'web')).subject).toBe(fixture.profileId);

    await pool.query('UPDATE listener_account_session SET revoked_at=now() WHERE id=$1', [proof.legacySessionId]);
    await expect(proof.revalidate()).rejects.toMatchObject({ code: 'LISTENER_SESSION_INVALID' });
  });

  it('rejects Clerk accounts with nullable password hashes from all legacy auth readers', async () => {
    await expect(loginListener(fixture.clerkEmail, 'synthetic legacy password', 'web'))
      .rejects.toMatchObject({ code: 'LISTENER_LOGIN_INVALID' });

    const staleToken = `synthetic-stale-legacy-session-${randomUUID()}`;
    await pool.query(
      `INSERT INTO listener_account_session(account_id,token_hash,transport,expires_at)
       VALUES($1,$2,'web',now()+interval '1 hour')`,
      [fixture.clerkAccountId, hashListenerToken(staleToken)],
    );
    await expect(createLegacyAuthProof(staleToken, 'web'))
      .rejects.toMatchObject({ code: 'LISTENER_SESSION_INVALID' });
    await expect(getListenerSession(staleToken, 'web')).rejects.toMatchObject({ code: 'LISTENER_SESSION_INVALID' });
    await expect(listenerSessionSummary(staleToken, 'web')).rejects.toMatchObject({ code: 'LISTENER_SESSION_INVALID' });
    await expect(enrollPromotion(staleToken, 'web', 'synthetic-sweepstake', { ruleVersion: 1, accepted: true }))
      .rejects.toMatchObject({ code: 'LISTENER_SESSION_INVALID' });
    await expect(listOwnPromotionEntries(staleToken, 'web', { page: 1, pageSize: 20 }))
      .rejects.toMatchObject({ code: 'LISTENER_SESSION_INVALID' });
  });
});
