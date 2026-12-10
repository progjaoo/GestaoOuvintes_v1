import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { env } from '../../config/env.js';
import { pool } from '../../database/client.js';
import { AppError } from '../../lib/errors.js';
import { processBannerImage } from '../../services/media-storage/media-image-processor.js';
import { createMediaStorage } from '../../services/media-storage/r2-media-storage.js';
import type { MediaStorage } from '../../services/media-storage/media-storage.js';
import { isLocalDemoMediaStorage } from '../../services/media-storage/local-demo-media-storage.js';
import { authorize, transaction, enabled, type Actor } from './repository.js';
export async function uploadSweepstakeAsset(a: Actor, buffer: Buffer, filename: string, port?: MediaStorage) {
    enabled();
    if (buffer.length > 10 * 1024 * 1024)
        throw new AppError(413, 'IMAGE_TOO_LARGE', 'Limite de 10 MiB.');
    const check = await pool.connect();
    try {
        await authorize(check, a, 'sweepstake.media.upload');
    }
    finally {
        check.release();
    }
    const processed = await processBannerImage(buffer, filename);
    const storage = port ?? createMediaStorage();
    const keys: string[] = [];
    try {
        const variants: {
            url: string;
            width: number;
            height: number;
            key: string;
            bytes: number;
        }[] = [];
        const objectPrefix = isLocalDemoMediaStorage(storage)
            ? 'demo/sweepstakes'
            : `${env.R2_OBJECT_PREFIX.replace(/^\/+|\/+$/g, '')}/sweepstakes`;
        for (const width of [...new Set([Math.min(640, processed.width), Math.min(1280, processed.width), processed.width])]) {
            const output = await sharp(processed.buffer).resize({
                width, withoutEnlargement: true
            }).webp({
                quality: 88
            }).toBuffer({
                resolveWithObject: true
            });
            const key = `${objectPrefix}/${randomUUID()}/${width}.webp`;
            keys.push(key);
            await storage.put({
                key, body: output.data, contentType: 'image/webp', cacheControl: 'public,max-age=31536000,immutable'
            });
            variants.push({
                url: storage.publicUrl(key), width: output.info.width, height: output.info.height, key, bytes: output.data.length
            });
        }
        const largest = variants.at(-1)!;
        return await transaction(a, 'sweepstake.media.upload', async (c) => {
            const id = (await c.query("INSERT INTO media_asset(object_key,original_name,mime_type,byte_size,width,height,status,created_by_admin_user_id) VALUES($1,$2,'image/webp',$3,$4,$5,'ready',$6) RETURNING id", [largest.key, processed.originalName, largest.bytes, largest.width, largest.height, a.adminUserId])).rows[0].id;
            const views = variants.map(v => ({
                url: v.url, width: v.width, height: v.height
            }));
            await c.query('INSERT INTO sweepstake_asset(asset_id,renditions,created_by) VALUES($1,$2::jsonb,$3)', [id, JSON.stringify(views), a.adminUserId]);
            return {
                id, url: largest.url, width: largest.width, height: largest.height, variants: views
            };
        });
    }
    catch (e) {
        await Promise.all(keys.map(key => storage.delete(key).catch(() => {
        })));
        throw e;
    }
}
