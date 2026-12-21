import { afterEach, describe, expect, it, vi } from 'vitest';
import { assertDisposableDatabase } from '../../src/lib/disposable-database.js';
import { buildAccount88Inventory } from '../../src/scripts/account88-inventory.js';

describe('Account 88 disposable database guard', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('rejects remote and persistent database URLs without echoing them', () => {
    vi.stubEnv('ACCOUNT88_TEST_CLUSTER_PORT', '55432');
    const remoteUrl = 'postgresql://user:private@db.example.com:5432/account88_test';
    expect(() => assertDisposableDatabase(remoteUrl)).toThrow();
    expect(() => assertDisposableDatabase('postgresql://user:private@localhost:5434/radio88_cadastros')).toThrow();
    expect(() => assertDisposableDatabase('postgresql://user:private@127.0.0.1:55471/account88_test')).toThrow();
    expect(() => assertDisposableDatabase('postgresql://user:private@localhost:5432/account88_test?host=db.example.com')).toThrow();
  });

  it('requires a declared dynamic port and rejects a mismatched declaration', () => {
    const validUrl = 'postgresql://user:private@127.0.0.1:55432/account88_task0_test';
    vi.stubEnv('ACCOUNT88_TEST_CLUSTER_PORT', '');
    expect(() => assertDisposableDatabase(validUrl)).toThrow();
    vi.stubEnv('ACCOUNT88_TEST_CLUSTER_PORT', '55432');
    expect(() => assertDisposableDatabase('postgresql://user:private@127.0.0.1:55433/account88_task0_test')).toThrow();
  });

  it('accepts a local test database on its declared dynamic port', () => {
    vi.stubEnv('ACCOUNT88_TEST_CLUSTER_PORT', '55432');
    expect(() => assertDisposableDatabase('postgresql://user:private@127.0.0.1:55432/account88_task0_test')).not.toThrow();
  });

  it('rejects a protected port even when it is declared', () => {
    vi.stubEnv('ACCOUNT88_TEST_CLUSTER_PORT', '55471');
    expect(() => assertDisposableDatabase('postgresql://user:private@127.0.0.1:55471/account88_test')).toThrow();
  });
});

describe('Account 88 inventory manifest', () => {
  it('assigns migration files after the applied local sequence', async () => {
    const inventory = await buildAccount88Inventory();
    expect(inventory.schemaFiles).toEqual({
      identity: 'database/migrations/0042_account88_identity.sql',
      linkIntent: 'database/migrations/0043_account88_link_intents.sql',
      pollIdentity: 'database/migrations/0044_poll_account_identity.sql',
      webhook: 'database/migrations/0045_account88_webhook_events.sql',
    });
  });


  it('keeps reserved migration contracts stable and reports a real sequence collision', async () => {
    const current = await buildAccount88Inventory();
    const reservedNames = Object.values(current.schemaFiles).map((path) => path.split('/').at(-1)!);
    const stable = await buildAccount88Inventory({ additionalMigrationNames: reservedNames });
    expect(stable.schemaFiles).toEqual(current.schemaFiles);
    await expect(buildAccount88Inventory({ additionalMigrationNames: ['0042_unrelated_migration.sql'] }))
      .rejects.toThrow(/collides with 0042_unrelated_migration\.sql/);
  });

  it('does not serialize credentials, CPF field values, or bearer tokens', async () => {
    const serializedInventory = JSON.stringify(await buildAccount88Inventory());
    expect(serializedInventory).not.toMatch(/password_hash|passwordHash|cpf_ciphertext|cpfCiphertext|Bearer /i);
    expect(serializedInventory).not.toMatch(/DATABASE_URL|secret_key|token_secret/i);
  });
});
