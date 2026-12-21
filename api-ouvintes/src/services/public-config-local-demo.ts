import { randomUUID } from "node:crypto";
import { readFile, rename, rm, writeFile } from "node:fs/promises";

const snapshotFile = "/var/lib/radio88/plan027/public-config.json";
const maxSnapshotBytes = 2_000_000;

type LocalDemoConfiguration = {
  enabled: boolean;
  nodeEnv: string;
  vercelEnv: string | undefined;
  databaseUrl: string;
  namespace: string | undefined;
  readMode: string;
  writeEnabled: boolean;
  mediaDriver: string;
  feedEnabled: boolean;
  r2Configured: boolean;
};

export function validateLocalPublicConfigDemo(config: LocalDemoConfiguration) {
  if (!config.enabled) return false;
  let database: URL;
  try {
    database = new URL(config.databaseUrl);
  } catch {
    throw new Error("O snapshot local exige um banco Docker local valido.");
  }
  if (
    config.nodeEnv !== "development" || config.vercelEnv !== undefined ||
    !["postgres:", "postgresql:"].includes(database.protocol) ||
    database.hostname !== "postgres" || database.pathname !== "/radio88_feed_preview" ||
    config.namespace !== "development/radio-88" || config.readMode !== "database" ||
    !config.writeEnabled || config.mediaDriver !== "disabled" || config.feedEnabled ||
    config.r2Configured
  ) {
    throw new Error("O snapshot local exige o banco Docker de desenvolvimento isolado e nenhuma configuracao R2.");
  }
  return true;
}

export async function writeLocalPublicConfigSnapshot(body: Buffer) {
  if (body.length > maxSnapshotBytes) throw new Error("Snapshot exceeds maximum size");
  const temporaryFile = snapshotFile + "." + randomUUID();
  try {
    await writeFile(temporaryFile, body, { flag: "wx", mode: 0o600 });
    await rename(temporaryFile, snapshotFile);
  } finally {
    await rm(temporaryFile, { force: true });
  }
}

export async function readLocalPublicConfigSnapshot() {
  const body = await readFile(snapshotFile);
  if (body.length > maxSnapshotBytes) throw new Error("Snapshot exceeds maximum size");
  return body.toString("utf8");
}
