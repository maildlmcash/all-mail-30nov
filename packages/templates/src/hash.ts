import { hash32 } from '@aiw/renderer';

/** murmur3 finaliser: spreads FNV hash bits so nearby seeds give different picks. */
export const fmix = (x: number) => {
  x ^= x >>> 16;
  x = Math.imul(x, 0x85ebca6b);
  x ^= x >>> 13;
  x = Math.imul(x, 0xc2b2ae35);
  x ^= x >>> 16;
  return x >>> 0;
};

/** Stable 32-bit number for any string key. */
export const hkey = (s: string) => fmix(hash32(s));

/** Deterministic shuffle (Fisher–Yates driven by a seed). */
export function shuffle<T>(arr: readonly T[], seed: number): T[] {
  const a = [...arr];
  let s = seed >>> 0 || 1;
  for (let i = a.length - 1; i > 0; i--) {
    s = fmix(s + 0x9e3779b9);
    const j = s % (i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
