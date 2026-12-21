import { check, index, integer, pgTable, smallint, timestamp, uuid, varchar } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { adminUsers, listenerProfiles } from './schema.js';

export const musicRequestPolicy = pgTable('music_request_policy', {
  id: smallint('id').primaryKey(),
  requestsPerWindow: integer('requests_per_window').notNull().default(1),
  windowSeconds: integer('window_seconds').notNull().default(3600),
  updatedByAdminUserId: uuid('updated_by_admin_user_id').references(() => adminUsers.id, { onDelete: 'set null' }),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  check('music_request_policy_singleton_check', sql`${table.id} = 1`),
  check('music_request_policy_count_check', sql`${table.requestsPerWindow} BETWEEN 1 AND 5`),
  check('music_request_policy_window_check', sql`${table.windowSeconds} BETWEEN 900 AND 86400`),
]);

export const musicRequests = pgTable('music_request', {
  id: uuid('id').primaryKey().defaultRandom(),
  receipt: varchar('receipt', { length: 11 }).notNull().unique(),
  listenerAccountId: uuid('listener_account_id').notNull(),
  listenerProfileId: uuid('listener_profile_id').notNull().references(() => listenerProfiles.id, { onDelete: 'restrict' }),
  idempotencyKey: uuid('idempotency_key').notNull(),
  payloadHash: varchar('payload_hash', { length: 64 }).notNull(),
  songTitle: varchar('song_title', { length: 120 }).notNull(),
  artist: varchar('artist', { length: 120 }).notNull(),
  message: varchar('message', { length: 280 }),
  programName: varchar('program_name', { length: 160 }),
  status: varchar('status', { length: 20 }).notNull().default('received'),
  statusChangedByAdminUserId: uuid('status_changed_by_admin_user_id').references(() => adminUsers.id, { onDelete: 'set null' }),
  statusChangedAt: timestamp('status_changed_at', { withTimezone: true }).notNull().defaultNow(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  index('music_request_profile_created_idx').on(table.listenerProfileId, table.createdAt),
  index('music_request_queue_idx').on(table.status, table.createdAt),
]);
