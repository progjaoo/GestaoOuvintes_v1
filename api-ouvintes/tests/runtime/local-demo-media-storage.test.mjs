import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { randomUUID } from 'node:crypto';

const { LocalDemoMediaStorage, validateLocalDemoMediaConfiguration } = await import('../../dist/src/services/media-storage/local-demo-media-storage.js');

test('demo storage writes and serves WebP only under demo/sweepstakes', async () => {
  const root = await mkdtemp(join(tmpdir(), 'radio88-demo-media-'));
  try {
    const storage = new LocalDemoMediaStorage(root, 'http://127.0.0.1:3012');
    const key = 'demo/sweepstakes/6e58e90f-5f5a-43a5-a10a-5088b86557a1/640.webp';
    const body = Buffer.from('RIFF----WEBP');
    await storage.put({ key, body, contentType: 'image/webp', cacheControl: 'public,max-age=31536000,immutable' });
    assert.deepEqual(await storage.read(key), body);
    assert.equal(storage.publicUrl(key), `http://127.0.0.1:3012/api/public/demo-media/${key}`);
    await assert.rejects(storage.put({ key: 'banners-institucional/evil.webp', body, contentType: 'image/webp', cacheControl: 'no-store' }));
    await assert.rejects(storage.put({ key: 'demo/sweepstakes/../escape.webp', body, contentType: 'image/webp', cacheControl: 'no-store' }));
    await assert.rejects(storage.put({ key, body, contentType: 'image/png', cacheControl: 'no-store' }));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('demo storage requires explicit opt-in, non-production mode, internal preview DB and local URL', () => {
  const valid = { enabled: true, nodeEnv: 'development', databaseUrl: 'postgres://user:pass@postgres/radio88_feed_preview', rootDirectory: '/var/lib/radio88/demo-media', publicBaseUrl: 'http://127.0.0.1:3012' };
  assert.equal(validateLocalDemoMediaConfiguration(valid), true);
  assert.equal(validateLocalDemoMediaConfiguration({ ...valid, enabled: false }), false);
  assert.throws(() => validateLocalDemoMediaConfiguration({ ...valid, nodeEnv: 'production' }));
  assert.throws(() => validateLocalDemoMediaConfiguration({ ...valid, databaseUrl: 'postgres://user:pass@remote.example/radio88_feed_preview' }));
  assert.throws(() => validateLocalDemoMediaConfiguration({ ...valid, publicBaseUrl: 'https://media.example' }));
});

test('running API serves a file from the mounted local demo directory as WebP', async () => {
  const storage = new LocalDemoMediaStorage(process.env.SWEEPSTAKE_LOCAL_MEDIA_ROOT, process.env.SWEEPSTAKE_LOCAL_MEDIA_PUBLIC_BASE_URL);
  const key = `demo/sweepstakes/${randomUUID()}/640.webp`;
  const body = Buffer.from('RIFF----WEBP');
  await storage.put({ key, body, contentType: 'image/webp', cacheControl: 'public,max-age=31536000,immutable' });
  try {
    const response = await fetch(`http://127.0.0.1:3010/api/public/demo-media/${key}`);
    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-type') ?? '', /^image\/webp/);
    assert.equal(response.headers.get('cross-origin-resource-policy'), 'cross-origin');
    assert.deepEqual(Buffer.from(await response.arrayBuffer()), body);
    const forbidden = await fetch('http://127.0.0.1:3010/api/public/demo-media/demo/other/path/640.webp');
    assert.equal(forbidden.status, 404);
  } finally {
    await storage.delete(key);
  }
});
