import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pool } from '../../src/database/client.js';
import { assertDisposableDatabase } from '../../src/lib/disposable-database.js';

assertDisposableDatabase(process.env.DATABASE_URL ?? '');

type IndexRow = { table_name: string; indexdef: string; is_unique: boolean; predicate: string | null };

describe('Account 88 security indexes - disposable PostgreSQL', () => {
  let indexes: IndexRow[];

  beforeAll(async () => {
    indexes = (await pool.query<IndexRow>(`
      SELECT table_class.relname AS table_name, pg_get_indexdef(index_class.oid) AS indexdef,
        index_meta.indisunique AS is_unique, pg_get_expr(index_meta.indpred,index_meta.indrelid) AS predicate
      FROM pg_index index_meta
      JOIN pg_class index_class ON index_class.oid=index_meta.indexrelid
      JOIN pg_class table_class ON table_class.oid=index_meta.indrelid
      JOIN pg_namespace schema_name ON schema_name.oid=table_class.relnamespace
      WHERE schema_name.nspname='public'
    `)).rows.map((row) => ({ ...row, indexdef: row.indexdef.toLowerCase().replaceAll('"', ''), predicate: row.predicate?.toLowerCase().replaceAll('"', '') ?? null }));
  });

  afterAll(async () => { await pool.end(); });

  function expectIndex(table: string, columns: string, unique?: boolean, predicate?: string) {
    const found = indexes.find((index) => index.table_name === table && index.indexdef.includes('(' + columns.toLowerCase() + ')') &&
      (unique === undefined || index.is_unique === unique) && (predicate === undefined || index.predicate?.includes(predicate)));
    expect(found, table + ' index on ' + columns).toBeDefined();
  }

  it('keeps ownership, credential, receipt and replay uniqueness in database constraints', async () => {
    expectIndex('listener_account', 'email_normalized', true);
    expectIndex('listener_account', 'cpf_lookup', true);
    expectIndex('listener_account', 'public_account_id', true);
    expectIndex('listener_account_token', 'token_hash', true);
    expectIndex('listener_account_token', 'account_id', false);
    expectIndex('listener_account_session', 'token_hash', true);
    expectIndex('listener_account_session', 'account_id', false);
    expectIndex('listener_account_event', 'account_id, created_at', false);
    expectIndex('public_account_credential', 'issuer, subject', true);
    expectIndex('public_account_credential', 'public_account_id, status', false);
    expectIndex('public_account_link_intent', 'issuer, subject, created_at DESC', false);
    expectIndex('public_account_link_intent', 'listener_account_id, legacy_session_id, created_at DESC', false);
    expectIndex('public_account_webhook_event', 'event_id', true);
    expectIndex('public_account_webhook_event', 'issuer, subject, event_timestamp DESC', false, 'subject is not null');
    expectIndex('promotion_entry', 'campaign_id, listener_profile_id', true);
    expectIndex('promotion_entry', 'campaign_id, registration_number', true);
    expectIndex('promotion_entry', 'participation_id', true);
    expectIndex('radio_poll_submission', 'radio_key, poll_id, listener_profile_id', true, 'account88');
    expectIndex('listener_account_rate', 'started_at', false);
    expect(indexes.some((index) => index.indexdef.includes('cpf_ciphertext'))).toBe(false);
  });

  it('uses the rate cleanup index for a representative disposable batch', async () => {
    await pool.query(`INSERT INTO listener_account_rate(key_hash,started_at,attempts)
      SELECT md5('plan026-index-fixture:' || n::text), clock_timestamp() - n * interval '10 minutes', 1
      FROM generate_series(1,50000) AS n`);
    await pool.query('ANALYZE listener_account_rate');

    const result = await pool.query(`EXPLAIN (ANALYZE,BUFFERS,FORMAT JSON)
      SELECT key_hash FROM listener_account_rate
      WHERE started_at < clock_timestamp() - interval '1 day'
      ORDER BY started_at LIMIT 1000`);
    const root = (result.rows[0]['QUERY PLAN'] as Array<{ Plan: Record<string, unknown> }>)[0]!.Plan;
    const nodes: Array<Record<string, unknown>> = [];
    const visit = (node: Record<string, unknown>) => {
      nodes.push(node);
      for (const child of (node.Plans as Array<Record<string, unknown>> | undefined) ?? []) visit(child);
    };
    visit(root);
    expect(nodes.some((node) => String(node['Node Type']).includes('Index') && node['Relation Name'] === 'listener_account_rate')).toBe(true);
  });
});
