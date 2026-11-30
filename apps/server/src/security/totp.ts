// RFC 6238 TOTP (SHA-1, 30 s, 6 digits) compatible with Google Authenticator, Microsoft Authenticator, Authy, 1Password.
import { createHmac, randomBytes } from 'node:crypto';
import { safeEqual, sha256 } from './crypto.ts';

const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function b32encode(buf: Buffer): string {
  let bits = 0, value = 0, out = '';
  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += A[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += A[(value << (5 - bits)) & 31];
  return out;
}

export function b32decode(s: string): Buffer {
  const clean = s.toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0, value = 0;
  const out: number[] = [];
  for (const ch of clean) {
    value = (value << 5) | A.indexOf(ch);
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

export const newTotpSecret = () => b32encode(randomBytes(20));

export function totpAt(secret: string, step: number, digits = 6): string {
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(step));
  const h = createHmac('sha1', b32decode(secret)).update(msg).digest();
  const o = h[h.length - 1] & 15;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 10 ** digits).padStart(digits, '0');
}

/** Returns the matched time step (store it to block replay) or null. Accepts ±1 step of clock drift. */
export function verifyTotp(secret: string, code: string, lastStep: number, nowMs = Date.now()): number | null {
  const c = String(code ?? '').replace(/\s/g, '');
  if (!/^\d{6}$/.test(c)) return null;
  const step = Math.floor(nowMs / 30_000);
  for (const d of [0, -1, 1]) {
    const s = step + d;
    if (s <= lastStep) continue;
    if (safeEqual(totpAt(secret, s), c)) return s;
  }
  return null;
}

export const otpauthUri = (secret: string, account: string, issuer: string) =>
  `otpauth://totp/${encodeURIComponent(issuer)}:${encodeURIComponent(account)}?secret=${secret}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=30`;

/** 8 single-use backup codes; only their hashes are stored. */
export function makeBackupCodes(n = 8) {
  const plain = Array.from({ length: n }, () => {
    const s = b32encode(randomBytes(6)).slice(0, 8).toLowerCase();
    return `${s.slice(0, 4)}-${s.slice(4)}`;
  });
  return { plain, hashed: plain.map((c) => sha256('bc:' + c)) };
}
export const hashBackupCode = (c: string) => sha256('bc:' + String(c).trim().toLowerCase());
