import { sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  jsonb,
  pgTable,
  serial,
  timestamp,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import type {
  HeaderAdvertisementDraftContent,
  HeaderAdvertisementPublic,
} from "../schemas/header-advertisement.js";
import { adminUsers } from "./schema.js";

export const headerAdvertisementDrafts = pgTable(
  "institutional_header_advertisement_draft",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    title: varchar("title", { length: 160 }).notNull(),
    contentType: varchar("content_type", { length: 8 }).notNull(),
    publicationState: varchar("publication_state", { length: 16 }).notNull().default("draft"),
    displayOrder: integer("display_order").notNull(),
    startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
    endsAt: timestamp("ends_at", { withTimezone: true }),
    content: jsonb("content").$type<HeaderAdvertisementDraftContent>().notNull(),
    createdByAdminUserId: uuid("created_by_admin_user_id").references(() => adminUsers.id, { onDelete: "set null" }),
    updatedByAdminUserId: uuid("updated_by_admin_user_id").references(() => adminUsers.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check("institutional_header_advertisement_content_type_check", sql`${table.contentType} IN ('image', 'text')`),
    check("institutional_header_advertisement_state_check", sql`${table.publicationState} IN ('draft', 'active', 'paused', 'archived')`),
    check("institutional_header_advertisement_order_check", sql`${table.displayOrder} > 0`),
    check("institutional_header_advertisement_window_check", sql`${table.endsAt} IS NULL OR ${table.endsAt} > ${table.startsAt}`),
    index("institutional_header_advertisement_state_order_idx").on(table.publicationState, table.displayOrder),
  ],
);

export const headerAdvertisementReleases = pgTable(
  "institutional_header_advertisement_release",
  {
    revision: serial("revision").primaryKey(),
    draftRevision: integer("draft_revision").notNull(),
    items: jsonb("items").$type<HeaderAdvertisementPublic[]>().notNull(),
    createdByAdminUserId: uuid("created_by_admin_user_id").references(() => adminUsers.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check("institutional_header_advertisement_release_draft_revision_check", sql`${table.draftRevision} >= 0`),
    check("institutional_header_advertisement_release_items_check", sql`jsonb_typeof(${table.items}) = 'array'`),
  ],
);

export const headerAdvertisementState = pgTable(
  "institutional_header_advertisement_state",
  {
    id: integer("id").primaryKey(),
    draftRevision: integer("draft_revision").notNull().default(0),
    publishedRevision: integer("published_revision").references(() => headerAdvertisementReleases.revision, { onDelete: "restrict" }),
    pendingRevision: integer("pending_revision").references(() => headerAdvertisementReleases.revision, { onDelete: "restrict" }),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check("institutional_header_advertisement_state_singleton_check", sql`${table.id} = 1`),
    check("institutional_header_advertisement_state_draft_revision_check", sql`${table.draftRevision} >= 0`),
    index("institutional_header_advertisement_state_published_idx").on(table.publishedRevision),
  ],
);
