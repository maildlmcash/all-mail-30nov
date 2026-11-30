import { randomBytes, scrypt as scryptCb, timingSafeEqual } from 'node:crypto';
import { config } from '../config.ts';

// scrypt with OWASP-recommended cost (N=2^17, r=8, p=1, ~128 MiB). A small semaphore caps memory under load.
const R = 8, P = 1, KEYLEN = 32, MAXMEM = 288 * 1024 * 1024;
let active = 0;
const waiting: (() => void)[] = [];
async function slot<T>(fn: () => Promise<T>): Promise<T> {
  if (active >= 2) await new Promise<void>((res) => waiting.push(res));
  active++;
  try {
    return await fn();
  } finally {
    active--;
    waiting.shift()?.();
  }
}
const scrypt = (pw: string, salt: Buffer, logN: number) =>
  new Promise<Buffer>((res, rej) => scryptCb(pw.normalize('NFKC'), salt, KEYLEN, { N: 2 ** logN, r: R, p: P, maxmem: MAXMEM }, (e, k) => (e ? rej(e) : res(k))));

export async function hashPassword(pw: string): Promise<string> {
  const salt = randomBytes(16);
  const logN = config.scryptLogN;
  const k = await slot(() => scrypt(pw, salt, logN));
  return `scrypt$${logN}$${R}$${P}$${salt.toString('base64url')}$${k.toString('base64url')}`;
}

export async function verifyPassword(pw: string, stored: string): Promise<boolean> {
  const [alg, ln, , , s, h] = String(stored).split('$');
  if (alg !== 'scrypt' || !s || !h) return false;
  const logN = Math.min(20, Math.max(10, Number(ln)));
  const k = await slot(() => scrypt(pw, Buffer.from(s, 'base64url'), logN));
  const want = Buffer.from(h, 'base64url');
  return k.length === want.length && timingSafeEqual(k, want);
}

let dummy: string | null = null;
/** Runs a full hash for unknown accounts so response time does not reveal which emails exist. */
export async function burnTime(pw: string) {
  dummy ??= await hashPassword('dummy-password-for-timing');
  await verifyPassword(pw, dummy);
}

export const needsRehash = (stored: string) => Number(String(stored).split('$')[1]) < config.scryptLogN;

const COMMON = new Set(
  'password password1 password123 passw0rd 123456789 1234567890 12345678 qwerty123 qwertyuiop iloveyou admin123 welcome123 letmein123 abc123456 football baseball sunshine princess dragon123 monkey123 india@123 india123 password@123 admin@123 welcome@123 changeme123 zaq12wsx 1q2w3e4r5t 11111111 00000000 asdfghjkl'.split(' '),
);

export function passwordProblem(pw: unknown, email?: string): string | null {
  if (typeof pw !== 'string') return 'Password is required';
  if (pw.length < 10) return 'Use at least 10 characters';
  if (pw.length > 200) return 'Password is too long';
  if (COMMON.has(pw.toLowerCase())) return 'This password is too common – choose another';
  if (/^(.)\1+$/.test(pw)) return 'Password cannot be one repeated character';
  const local = String(email ?? '').split('@')[0].toLowerCase();
  if (local.length >= 4 && pw.toLowerCase().includes(local)) return 'Password must not contain your email name';
  return null;
}
