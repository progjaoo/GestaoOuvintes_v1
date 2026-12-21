import { createHash } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { isAbsolute, join } from "node:path";
import type { MediaStorage } from "./media-storage.js";

const uuid = "[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}";
const publicOrigin = "http://127.0.0.1:3012/api/public/header-advertisement-media";

export class LocalHeaderAdvertisementStorage implements MediaStorage {
  private readonly pattern: RegExp;

  constructor(private readonly root: string, private readonly prefix: string) {
    if (!isAbsolute(root) || root === "/" || !/^[a-z0-9_-]+(?:\/[a-z0-9_-]+)*$/i.test(prefix))
      throw new Error("Invalid local header media configuration.");
    this.pattern = new RegExp("^" + prefix + "/header-advertisements/(" + uuid + ")-(desktop|mobile)\\.webp$", "i");
  }

  private parts(key: string) {
    const match = this.pattern.exec(key);
    if (!match) throw new Error("Invalid local header media key.");
    return { id: match[1], variant: match[2], filename: match[1] + "-" + match[2] + ".webp" };
  }

  keyFor(id: string, variant: string) {
    const key = this.prefix + "/header-advertisements/" + id + "-" + variant + ".webp";
    this.parts(key);
    return key;
  }

  publicUrl(key: string) {
    const { id, variant } = this.parts(key);
    return publicOrigin + "/" + id + "/" + variant;
  }

  async put(input: { key: string; body: Buffer; contentType: string; cacheControl: string }) {
    const { filename } = this.parts(input.key);
    if (input.contentType !== "image/webp" || input.body.length < 12 ||
        input.body.toString("ascii", 0, 4) !== "RIFF" || input.body.toString("ascii", 8, 12) !== "WEBP")
      throw new Error("Local header media accepts WebP images only.");
    await mkdir(this.root, { recursive: true, mode: 0o700 });
    await writeFile(join(this.root, filename), input.body, { flag: "wx", mode: 0o600 });
    return { etag: createHash("sha256").update(input.body).digest("hex") };
  }

  async get(key: string) {
    const { filename } = this.parts(key);
    try { return { body: await readFile(join(this.root, filename)), contentType: "image/webp" }; }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw error;
    }
  }

  async delete(key: string) {
    const { filename } = this.parts(key);
    await rm(join(this.root, filename), { force: true });
  }
}
