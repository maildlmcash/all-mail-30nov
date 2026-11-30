import { createReadStream, existsSync, promises as fs } from 'node:fs';
import path from 'node:path';
import type { FastifyReply } from 'fastify';
import { config } from '../config.ts';
import type { DB } from '../db/index.ts';
import { now } from '../db/index.ts';
import { fail } from '../core.ts';
import { rid } from '../security/crypto.ts';
import { stripMetadata } from './image-meta.ts';

/** Accept only raster images whose bytes match their type (SVG is refused: it can carry script). */
export function sniffImage(b: Buffer): { mime: string; ext: string } | null {
  if (b.length < 12) return null;
  if (b[0] === 0x89 && b.toString('ascii', 1, 4) === 'PNG') return { mime: 'image/png', ext: 'png' };
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { mime: 'image/jpeg', ext: 'jpg' };
  if (b.toString('ascii', 0, 4) === 'GIF8') return { mime: 'image/gif', ext: 'gif' };
  if (b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP') return { mime: 'image/webp', ext: 'webp' };
  const ftyp = b.toString('ascii', 4, 12);
  if (ftyp === 'ftypavif' || ftyp === 'ftypavis') return { mime: 'image/avif', ext: 'avif' };
  return null;
}

export const MAX_UPLOAD = 8 * 1024 * 1024;

export async function saveUpload(db: DB, ownerId: string, siteId: string | null, filename: string, upload: Buffer, quotaMb: number) {
  const kind = sniffImage(upload);
  if (!kind) fail(415, 'Only PNG, JPG, WebP, GIF and AVIF images are allowed');
  // Location, camera and editing metadata never reach the public website.
  const data = stripMetadata(upload, kind!.mime);
  const used = Number((await db.get('SELECT COALESCE(SUM(size), 0) AS n FROM media WHERE owner_id = ?', [ownerId]))?.n ?? 0);
  if (used + data.length > quotaMb * 1024 * 1024) fail(402, 'Storage limit reached for your plan');
  const id = rid('m', 12);
  const file = `${id}.${kind!.ext}`;
  let stored = file;
  if (config.blobToken) {
    // Vercel Blob: public, unguessable URL on its own domain, cached for a year.
    const { put } = await import('@vercel/blob');
    const r = await put(`media/${file}`, data, { access: 'public', contentType: kind!.mime, token: config.blobToken, addRandomSuffix: false, cacheControlMaxAge: 31536000 });
    stored = r.url;
  } else await fs.writeFile(path.join(config.mediaDir, file), data, { mode: 0o640 });
  await db.run('INSERT INTO media (id, owner_id, site_id, filename, mime, size, path, created_at) VALUES (?,?,?,?,?,?,?,?)', [id, ownerId, siteId, String(filename).slice(0, 200), kind!.mime, data.length, stored, now()]);
  return { id, url: mediaUrl(stored), mime: kind!.mime, size: data.length };
}

/** Stored path → public URL (local file or Blob URL). */
export const mediaUrl = (stored: string) => (/^https:\/\//.test(stored) ? stored : `/media/${stored}`);

export async function removeMedia(stored: string) {
  if (/^https:\/\//.test(stored)) {
    if (!config.blobToken) return;
    const { del } = await import('@vercel/blob');
    await del(stored, { token: config.blobToken }).catch(() => undefined);
  } else await fs.unlink(path.join(config.mediaDir, stored)).catch(() => undefined);
}

const MIME: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif' };

/** Serves /media/<file> with headers that stop browsers from ever treating it as HTML or script. */
export function serveMedia(name: string, reply: FastifyReply) {
  if (!/^m_[A-Za-z0-9]{8,40}\.(png|jpg|gif|webp|avif)$/.test(name)) return reply.code(404).send('Not found');
  const file = path.join(config.mediaDir, name);
  if (!existsSync(file)) return reply.code(404).send('Not found');
  return reply
    .header('content-type', MIME[name.split('.').pop()!])
    .header('cache-control', 'public, max-age=31536000, immutable')
    .header('x-content-type-options', 'nosniff')
    .header('content-security-policy', "default-src 'none'; sandbox")
    .header('cross-origin-resource-policy', 'cross-origin')
    .header('content-disposition', 'inline')
    .send(createReadStream(file));
}
