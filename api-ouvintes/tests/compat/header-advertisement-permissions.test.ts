import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";

const migrationUrl = new URL("../../database/migrations/0042_header_advertisements.sql", import.meta.url);

describe("header advertisement permission migration", () => {
  it("registers dedicated permissions without automatically granting any role or user", async () => {
    const sql = await readFile(migrationUrl, "utf8");
    const executableSql = sql.replace(/--.*$/gm, "");

    for (const permission of [
      "header_advertisement.read",
      "header_advertisement.edit",
      "header_advertisement.upload",
      "header_advertisement.publish",
    ]) {
      expect(executableSql).toContain(permission);
    }

    expect(executableSql).not.toMatch(/\b(?:INSERT|UPDATE|DELETE)\s+(?:INTO|FROM)\s+(?:role_permission|role_permission_scope|admin_user_permission)\b/i);
  });

  it("keeps pending and published release pointers separately", async () => {
    const sql = await readFile(migrationUrl, "utf8");
    expect(sql).toMatch(/pending_revision\s+integer\s+REFERENCES\s+institutional_header_advertisement_release\(revision\)/i);
    expect(sql).toMatch(/published_revision\s+integer\s+REFERENCES\s+institutional_header_advertisement_release\(revision\)/i);
  });

  it("protects published release history from updates and deletes", async () => {
    const sql = await readFile(migrationUrl, "utf8");
    const executableSql = sql.replace(/--.*$/gm, "");

    expect(executableSql).toMatch(/CREATE\s+TRIGGER\s+institutional_header_advertisement_release_immutable\b/i);
    expect(executableSql).toMatch(/BEFORE\s+UPDATE\s+OR\s+DELETE\s+ON\s+institutional_header_advertisement_release/i);
  });
});
