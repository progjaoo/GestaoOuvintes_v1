import { createHash, randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../../src/app.js";
import { pool } from "../../src/database/client.js";
import { assertDisposableDatabase } from "../../src/lib/disposable-database.js";

const connectionString = process.env.DATABASE_URL ?? "";
if (process.env.RUN_ADMIN_SESSION_TESTS === "true") assertDisposableDatabase(connectionString);
const suite = process.env.RUN_ADMIN_SESSION_TESTS === "true" ? describe : describe.skip;

suite("admin session security - disposable PostgreSQL", () => {
  let app: FastifyInstance | undefined;

  async function createSession(prefix: string) {
    const userId = randomUUID();
    const username = `${prefix}-${userId}`;
    await pool.query(
      `INSERT INTO admin_user (id, name, username, password_hash, role, active)
       VALUES ($1, 'Synthetic administrator', $2, 'unused-test-hash', 'viewer', true)`,
      [userId, username],
    );
    await pool.query(
      `INSERT INTO admin_user_role (admin_user_id, role_id)
       SELECT $1, id FROM role WHERE key = 'viewer'`,
      [userId],
    );
    const result = await pool.query<{ id: string; authz_version: number }>(
      `INSERT INTO admin_session (admin_user_id, authz_version, expires_at)
       SELECT id, authz_version, now() + interval '1 hour'
       FROM admin_user WHERE id = $1
       RETURNING id, authz_version`,
      [userId],
    );
    const session = result.rows[0];
    if (!session) throw new Error("Fixture de sessão sintética não foi criada.");
    const token = app!.jwt.sign({
      sub: userId,
      role: "viewer",
      name: "Synthetic administrator",
      username,
      sid: session.id,
      authzVersion: Number(session.authz_version),
    });
    return { userId, sessionId: session.id, token };
  }

  beforeAll(async () => {
    app = await buildApp();
    await app.ready();
  });

  afterAll(async () => {
    await app?.close();
    await pool.end();
  });

  it("revoga logout e rejeita o replay, sessões expiradas e sessão pública", async () => {
    const fixture = await createSession("session-replay");
    const active = await app!.inject({
      method: "GET",
      url: "/api/admin/auth/me",
      headers: { authorization: `Bearer ${fixture.token}` },
    });
    expect(active.statusCode).toBe(200);

    const logout = await app!.inject({
      method: "POST",
      url: "/api/admin/auth/logout",
      headers: { authorization: `Bearer ${fixture.token}` },
    });
    const replay = await app!.inject({
      method: "GET",
      url: "/api/admin/auth/me",
      headers: { authorization: `Bearer ${fixture.token}` },
    });
    expect(logout.statusCode).toBe(204);
    expect(replay.statusCode).toBe(401);

    const expired = await createSession("session-expired");
    await pool.query(
      `UPDATE admin_session
       SET created_at = now() - interval '2 hours', expires_at = now() - interval '1 minute'
       WHERE id = $1`,
      [expired.sessionId],
    );
    const expiredReplay = await app!.inject({
      method: "GET",
      url: "/api/admin/auth/me",
      headers: { authorization: `Bearer ${expired.token}` },
    });
    expect(expiredReplay.statusCode).toBe(401);

    const publicToken = `synthetic-public-session-${randomUUID()}`;
    const publicSession = await app!.inject({
      method: "GET",
      url: "/api/admin/auth/me",
      headers: { authorization: `Bearer ${publicToken}` },
    });
    expect(publicSession.statusCode).toBe(401);
  });

  it("revoga todas as sessões administrativas ao redefinir senha e impede replay do link", async () => {
    const fixture = await createSession("session-password-reset");
    const email = `reset-${fixture.userId}@example.test`;
    const token = `synthetic-reset-${randomUUID()}`;
    const tokenHash = createHash("sha256").update(token).digest("hex");
    await pool.query(
      `UPDATE admin_user
       SET email = $2, email_normalized = $3, email_verified_at = now()
       WHERE id = $1`,
      [fixture.userId, email, email.toLowerCase()],
    );
    await pool.query(
      `INSERT INTO admin_identity_token
         (admin_user_id, kind, email_normalized_snapshot, token_hash, expires_at)
       VALUES ($1, 'password_reset', lower($2), $3, now() + interval '30 minutes')`,
      [fixture.userId, email, tokenHash],
    );

    const beforeReset = await app!.inject({
      method: "GET",
      url: "/api/admin/auth/me",
      headers: { authorization: `Bearer ${fixture.token}` },
    });
    expect(beforeReset.statusCode).toBe(200);

    const reset = await app!.inject({
      method: "POST",
      url: "/api/admin/auth/identity/consume",
      payload: { token, password: "new synthetic password 012" },
    });
    const oldSessionReplay = await app!.inject({
      method: "GET",
      url: "/api/admin/auth/me",
      headers: { authorization: `Bearer ${fixture.token}` },
    });
    const resetReplay = await app!.inject({
      method: "POST",
      url: "/api/admin/auth/identity/consume",
      payload: { token, password: "another synthetic password 012" },
    });
    const sessionState = await pool.query<{ revoked_at: Date | null }>(
      "SELECT revoked_at FROM admin_session WHERE id = $1",
      [fixture.sessionId],
    );

    expect(reset.statusCode).toBe(204);
    expect(oldSessionReplay.statusCode).toBe(401);
    expect(resetReplay.statusCode).toBe(400);
    expect(sessionState.rows[0]?.revoked_at).toBeTruthy();
  });
});
