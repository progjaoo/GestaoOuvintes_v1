import { afterEach, beforeEach, expect, it, vi } from "vitest";

vi.mock("dotenv/config", () => ({}));

const plan025Branch = "codex/plan025-vercel-preview-20261210";
const sharedPreviewDatabase = "postgresql://preview:preview@127.0.0.1/shared_preview";
const isolatedPlan025Database = "postgresql://plan025:plan025@127.0.0.1/plan025_preview";

const baseEnvironment: Record<string, string> = {
  NODE_ENV: "test",
  DATABASE_URL: sharedPreviewDatabase,
  JWT_SECRET: "synthetic-plan025-jwt-secret-longer-than-32-characters",
  IP_HASH_SECRET: "synthetic-plan025-ip-secret",
  ADMIN_INITIAL_PASSWORD: "synthetic-plan025-admin-password",
  CAMPAIGN_STARTS_AT: "2026-01-01T00:00:00Z",
};

beforeEach(() => {
  vi.resetModules();
  vi.unstubAllEnvs();
  for (const [key, value] of Object.entries(baseEnvironment)) vi.stubEnv(key, value);
});

afterEach(() => vi.unstubAllEnvs());

async function readEnvironment(extra: Record<string, string> = {}) {
  vi.resetModules();
  for (const [key, value] of Object.entries(extra)) vi.stubEnv(key, value);
  return (await import("../../src/config/env.js")).env;
}

it("requires a dedicated database URL on the Plan 025 Preview branch", async () => {
  await expect(readEnvironment({
    VERCEL_ENV: "preview",
    VERCEL_GIT_COMMIT_REF: plan025Branch,
  })).rejects.toThrow("PLAN025_PREVIEW_DATABASE_URL");
});

it("uses the isolated database only on the exact Plan 025 Preview branch", async () => {
  const env = await readEnvironment({
    VERCEL_ENV: "preview",
    VERCEL_GIT_COMMIT_REF: plan025Branch,
    PLAN025_PREVIEW_DATABASE_URL: isolatedPlan025Database,
  });
  expect(env.DATABASE_URL).toBe(isolatedPlan025Database);
});

it("keeps the shared Preview database on every other Preview branch", async () => {
  const env = await readEnvironment({
    VERCEL_ENV: "preview",
    VERCEL_GIT_COMMIT_REF: "codex/plan023-calendar-reliability",
    PLAN025_PREVIEW_DATABASE_URL: isolatedPlan025Database,
  });
  expect(env.DATABASE_URL).toBe(sharedPreviewDatabase);
});

it("never selects the Plan 025 Preview database in Production", async () => {
  const env = await readEnvironment({
    VERCEL_ENV: "production",
    VERCEL_GIT_COMMIT_REF: "main",
    PLAN025_PREVIEW_DATABASE_URL: isolatedPlan025Database,
  });
  expect(env.DATABASE_URL).toBe(sharedPreviewDatabase);
});
