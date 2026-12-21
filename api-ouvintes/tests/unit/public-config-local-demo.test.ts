import { describe, expect, it } from "vitest";
import { validateLocalPublicConfigDemo } from "../../src/services/public-config-local-demo.js";

const local = {
  enabled: true,
  nodeEnv: "development",
  vercelEnv: undefined,
  databaseUrl: "postgresql://local:local@postgres:5432/radio88_feed_preview",
  namespace: "development/radio-88",
  readMode: "database",
  writeEnabled: true,
  mediaDriver: "disabled",
  feedEnabled: false,
  r2Configured: false,
};

describe("public config local demo", () => {
  it("allows the explicitly isolated Docker development database", () => {
    expect(validateLocalPublicConfigDemo(local)).toBe(true);
    expect(validateLocalPublicConfigDemo({ ...local, enabled: false })).toBe(false);
  });

  it.each([
    { nodeEnv: "production" },
    { vercelEnv: "preview" },
    { databaseUrl: "postgresql://local:local@example.com/radio88_feed_preview" },
    { databaseUrl: "postgresql://local:local@postgres/radio88" },
    { namespace: "production/radio-88" },
    { readMode: "r2" },
    { writeEnabled: false },
    { mediaDriver: "r2" },
    { feedEnabled: true },
    { r2Configured: true },
  ])("rejects unsafe local demo configuration %j", (override) => {
    expect(() => validateLocalPublicConfigDemo({ ...local, ...override })).toThrow();
  });
});
