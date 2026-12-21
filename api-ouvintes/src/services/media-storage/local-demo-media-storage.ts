import { createHash } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { isAbsolute, resolve, sep } from 'node:path';
import type { MediaStorage } from './media-storage.js';

const DEMO_PREFIX = 'demo/sweepstakes/';
const PUBLIC_BASE_URL = 'http://127.0.0.1:3012';
const API_PATH = '/api/public/demo-media/';

type LocalDemoMediaConfiguration = {
  enabled: boolean;
  nodeEnv: string;
  databaseUrl: string;
  rootDirectory: string | undefined;
  publicBaseUrl: string | undefined;
};

export function validateLocalDemoMediaConfiguration(config: LocalDemoMediaConfiguration): boolean {
  if (!config.enabled) return false;
  if (config.nodeEnv === 'production') throw new Error('Local demo media is disabled in production.');
  let database: URL;
  try { database = new URL(config.databaseUrl); } catch { throw new Error('Local demo media requires a local preview database.'); }
  if (!['postgres:', 'postgresql:'].includes(database.protocol) || database.hostname !== 'postgres' || database.pathname !== '/radio88_feed_preview')
    throw new Error('Local demo media requires the radio88_feed_preview database on the internal postgres host.');
  if (!config.rootDirectory || !isAbsolute(config.rootDirectory) || config.rootDirectory === '/')
    throw new Error('Local demo media requires an absolute dedicated storage directory.');
  if (config.publicBaseUrl !== PUBLIC_BASE_URL)
    throw new Error('Local demo media must be served only from the local API origin.');
  return true;
}

function keySegments(key: string): string[] {
  if (typeof key !== 'string' || key.includes('\\') || key.includes('\0')) throw new Error('Invalid demo media key.');
  const parts = key.split('/');
  const [namespace, collection, objectId, filename] = parts;
  if (parts.length !== 4 || namespace !== 'demo' || collection !== 'sweepstakes' ||
      !objectId || !filename ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(objectId) ||
      !/^\d{2,4}\.webp$/.test(filename)) throw new Error('Invalid demo media key.');
  return [namespace, collection, objectId, filename];
}

export class LocalDemoMediaStorage implements MediaStorage {
  readonly localDemoMedia = true;
  private readonly root: string;
  private readonly publicBaseUrl: string;

  constructor(rootDirectory: string, publicBaseUrl: string) {
    if (!isAbsolute(rootDirectory) || rootDirectory === '/') throw new Error('Invalid local demo media root.');
    if (publicBaseUrl !== PUBLIC_BASE_URL) throw new Error('Invalid local demo media base URL.');
    this.root = resolve(rootDirectory);
    this.publicBaseUrl = publicBaseUrl;
  }

  private filePath(key: string): string {
    const parts = keySegments(key);
    const target = resolve(this.root, ...parts);
    if (!target.startsWith(this.root + sep)) throw new Error('Invalid demo media path.');
    return target;
  }

  async put(input: { key: string; body: Buffer; contentType: string; cacheControl: string }) {
    const target = this.filePath(input.key);
    if (input.contentType !== 'image/webp' || input.body.length < 12 ||
        input.body.toString('ascii', 0, 4) !== 'RIFF' || input.body.toString('ascii', 8, 12) !== 'WEBP')
      throw new Error('Local demo media accepts WebP images only.');
    await mkdir(resolve(target, '..'), { recursive: true, mode: 0o700 });
    await writeFile(target, input.body, { flag: 'wx', mode: 0o600 });
    return { etag: createHash('sha256').update(input.body).digest('hex') };
  }

  async delete(key: string): Promise<void> {
    await rm(this.filePath(key), { force: true });
  }

  publicUrl(key: string): string {
    const parts = keySegments(key);
    return `${this.publicBaseUrl}${API_PATH}${parts.map(encodeURIComponent).join('/')}`;
  }

  async read(key: string): Promise<Buffer | null> {
    try { return await readFile(this.filePath(key)); }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw error;
    }
  }

  async get(key: string): Promise<{ body: Buffer; contentType: string } | null> {
    const body = await this.read(key);
    return body ? { body, contentType: 'image/webp' } : null;
  }
}

export function isLocalDemoMediaStorage(storage: MediaStorage): storage is LocalDemoMediaStorage {
  return storage instanceof LocalDemoMediaStorage;
}
