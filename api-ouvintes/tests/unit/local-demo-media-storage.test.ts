import { afterEach, describe, expect, it } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { LocalDemoMediaStorage, validateLocalDemoMediaConfiguration } from '../../src/services/media-storage/local-demo-media-storage.js';

describe('local demo sweepstake media storage', () => {
  let root: string | undefined;
  afterEach(async () => { if (root) await rm(root, { recursive: true, force: true }); root = undefined; });

  it('writes and serves only WebP files in the demo sweepstakes namespace', async () => {
    root = await mkdtemp(join(tmpdir(), 'radio88-demo-media-'));
    const storage = new LocalDemoMediaStorage(root, 'http://127.0.0.1:3012');
    const key = 'demo/sweepstakes/6e58e90f-5f5a-43a5-a10a-5088b86557a1/640.webp';
    const body = Buffer.from('RIFF----WEBP');
    await storage.put({ key, body, contentType: 'image/webp', cacheControl: 'public,max-age=31536000,immutable' });
    expect(await storage.read(key)).toEqual(body);
    expect(await storage.get(key)).toEqual({ body, contentType: "image/webp" });
    expect(storage.publicUrl(key)).toBe(`http://127.0.0.1:3012/api/public/demo-media/${key}`);
    await expect(storage.put({ key: 'banners-institucional/evil.webp', body, contentType: 'image/webp', cacheControl: 'no-store' })).rejects.toThrow();
    await expect(storage.put({ key: 'demo/sweepstakes/../escape.webp', body, contentType: 'image/webp', cacheControl: 'no-store' })).rejects.toThrow();
    await expect(storage.put({ key, body, contentType: 'image/png', cacheControl: 'no-store' })).rejects.toThrow();
  });

  it('enables only with explicit flag, non-production mode, internal preview DB, and local public base URL', () => {
    const valid = { enabled: true, nodeEnv: 'development', databaseUrl: 'postgres://user:pass@postgres/radio88_feed_preview', rootDirectory: '/var/lib/radio88/demo-media', publicBaseUrl: 'http://127.0.0.1:3012' };
    expect(validateLocalDemoMediaConfiguration(valid)).toBe(true);
    expect(validateLocalDemoMediaConfiguration({ ...valid, enabled: false })).toBe(false);
    expect(() => validateLocalDemoMediaConfiguration({ ...valid, nodeEnv: 'production' })).toThrow();
    expect(() => validateLocalDemoMediaConfiguration({ ...valid, databaseUrl: 'postgres://user:pass@remote.example/radio88_feed_preview' })).toThrow();
    expect(() => validateLocalDemoMediaConfiguration({ ...valid, publicBaseUrl: 'https://media.example' })).toThrow();
  });
});
