import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { config } from '../config.ts';

export const rid = (prefix: string, bytes = 12) => `${prefix}_${randomBytes(bytes).toString('base64url').replace(/[-_]/g, (c) => (c === '-' ? 'x' : 'z'))}`;
export const token = (bytes = 32) => randomBytes(bytes).toString('base64url');
export const sha256 = (s: string | Buffer) => createHash('sha256').update(s).digest('hex');
export const hmacHex = (key: string | Buffer, data: string | Buffer) => createHmac('sha256', key).update(data).digest('hex');

export function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(String(a)), y = Buffer.from(String(b));
  return x.length === y.length && timingSafeEqual(x, y);
}

/** Purpose-bound keys derived from the master key (form tokens, audit chain, IP hashing...). */
export const subkey = (purpose: string) => createHmac('sha256', config.masterKey).update('aiw:' + purpose).digest();

/**
 * AES-256-GCM with associated data: a ciphertext copied into another row (different AAD) fails to decrypt.
 * Format: v1.<iv>.<tag>.<ciphertext> (base64url).
 */
export function encrypt(plain: string, aad = ''): string {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', config.masterKey, iv);
  c.setAAD(Buffer.from(aad));
  const ct = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
  return ['v1', iv.toString('base64url'), c.getAuthTag().toString('base64url'), ct.toString('base64url')].join('.');
}

export function decrypt(enc: string, aad = ''): string {
  const [v, iv, tag, ct] = String(enc).split('.');
  if (v !== 'v1' || !iv || !tag || ct === undefined) throw new Error('Bad ciphertext');
  const d = createDecipheriv('aes-256-gcm', config.masterKey, Buffer.from(iv, 'base64url'));
  d.setAAD(Buffer.from(aad));
  d.setAuthTag(Buffer.from(tag, 'base64url'));
  return Buffer.concat([d.update(Buffer.from(ct, 'base64url')), d.final()]).toString('utf8');
}

/** One-way, keyed hash for IP addresses (stored for abuse control without keeping the raw IP). */
export const ipHash = (ip: string) => hmacHex(subkey('ip'), ip || '').slice(0, 32);

/** Signed, time-limited token (e.g. form time-trap). */
export function signToken(payload: string, purpose: string): string {
  const ts = Date.now().toString(36);
  return `${ts}.${hmacHex(subkey(purpose), `${ts}.${payload}`).slice(0, 32)}`;
}
export function checkToken(tok: string, payload: string, purpose: string, minMs: number, maxMs: number): boolean {
  const [ts, sig] = String(tok ?? '').split('.');
  if (!ts || !sig) return false;
  const t = parseInt(ts, 36);
  const age = Date.now() - t;
  if (!Number.isFinite(t) || age < minMs || age > maxMs) return false;
  return safeEqual(sig, hmacHex(subkey(purpose), `${ts}.${payload}`).slice(0, 32));
}
