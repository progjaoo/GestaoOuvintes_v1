import { afterEach, describe, expect, it } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { LocalHeaderAdvertisementStorage } from "../../src/services/media-storage/local-header-advertisement-storage.js";

describe("local header advertisement media", () => {
  let root: string | undefined;
  afterEach(async () => { if (root) await rm(root, { recursive: true, force: true }); root = undefined; });

  it("stores only namespaced WebP assets and returns the loopback URL", async () => {
    root = await mkdtemp(join(tmpdir(), "radio88-header-ad-"));
    const storage = new LocalHeaderAdvertisementStorage(root, "banners-institucional");
    const id = "6e58e90f-5f5a-43a5-a10a-5088b86557a1";
    const key = "banners-institucional/header-advertisements/" + id + "-desktop.webp";
    const body = Buffer.from("RIFF----WEBP");
    await storage.put({ key, body, contentType: "image/webp", cacheControl: "no-store" });
    expect(await storage.get(key)).toEqual({ body, contentType: "image/webp" });
    expect(storage.publicUrl(key)).toBe("http://127.0.0.1:3012/api/public/header-advertisement-media/" + id + "/desktop");
    await expect(storage.get("../escape.webp")).rejects.toThrow();
    await expect(storage.put({ key, body, contentType: "image/png", cacheControl: "no-store" })).rejects.toThrow();
    await storage.delete(key);
    expect(await storage.get(key)).toBeNull();
  });
});
