// Escaping and small helpers. Every string that reaches HTML goes through esc() or a safe* function.

const ESC: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (s: unknown): string => String(s ?? '').replace(/[&<>"']/g, (c) => ESC[c]);

/** Links: only http(s), mailto, tel, sms, upi, same-site paths, fragments. Everything else becomes the fallback. */
export function safeUrl(u: unknown, fallback = '#'): string {
  let s = String(u ?? '').trim();
  if (!s) return fallback;
  s = s.replace(/[\u0000-\u001F\u007F]/g, '');
  if (s.includes('\\')) return fallback;
  if (/^(https?:\/\/|mailto:|tel:|sms:|upi:\/\/)/i.test(s)) return s;
  if (s.startsWith('/') && !s.startsWith('//')) return s;
  if (s.startsWith('#') || s.startsWith('?')) return s;
  if (/^[a-z0-9-]+(\.[a-z0-9-]+)+(\/|$)/i.test(s)) return 'https://' + s;
  return fallback;
}

/** Image sources: https, same-site /media/ paths, or raster/svg data URIs (never executed inside <img>). */
export function safeImg(u: unknown): string | null {
  const s = String(u ?? '').trim();
  if (!s) return null;
  if (/^https?:\/\//i.test(s) && !s.includes('\\') && !/[\s"'<>]/.test(s)) return s;
  if (/^\/media\/[A-Za-z0-9._\/-]+$/.test(s)) return s;
  if (/^data:image\/(png|jpe?g|gif|webp|avif|svg\+xml)[;,]/i.test(s) && s.length < 400_000) return s;
  return null;
}

/** For CSS url('...') inside a style attribute. */
export const cssUrl = (u: string) => u.replace(/['()\\\s]/g, (c) => '%' + c.charCodeAt(0).toString(16).padStart(2, '0'));

/** Close-tag safe content for <style> and <script type="application/ld+json">. */
export const styleSafe = (css: string) => String(css ?? '').replace(/<\/(style)/gi, '<\\/$1').replace(/<!--/g, '<\\!--');
const LS = String.fromCharCode(0x2028), PS = String.fromCharCode(0x2029);
export const jsonSafe = (v: unknown) => JSON.stringify(v).replace(/</g, '\\u003c').split(LS).join('\\u2028').split(PS).join('\\u2029');

export function hash32(str: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** Deterministic PRNG (mulberry32) seeded from a string. */
export function rng(seed: string) {
  let a = hash32(seed) || 1;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const B36 = 'abcdefghijklmnopqrstuvwxyz0123456789';
export function uid(prefix = 'b', len = 10): string {
  const bytes = new Uint8Array(len);
  globalThis.crypto.getRandomValues(bytes);
  let s = '';
  for (const b of bytes) s += B36[b % 36];
  return `${prefix}_${s}`;
}

export function slugify(s: unknown, max = 48): string {
  return String(s ?? '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, max)
    .replace(/-+$/g, '');
}

export const plain = (s: unknown) =>
  String(s ?? '')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[*_`#>]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

export function truncate(s: string, n: number): string {
  if (s.length <= n) return s;
  const cut = s.slice(0, n - 1);
  const sp = cut.lastIndexOf(' ');
  return (sp > n * 0.6 ? cut.slice(0, sp) : cut).replace(/[\s,.;:–-]+$/, '') + '…';
}

/** Read a value by dotted path: "items.0.title". */
export function getPath(obj: any, path: string): any {
  return path.split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj);
}

/** Immutable set by dotted path. */
export function setPath<T>(obj: T, path: string, value: any): T {
  const keys = path.split('.');
  const rec = (o: any, i: number): any => {
    const k = keys[i];
    const isIdx = /^\d+$/.test(k);
    const base = Array.isArray(o) ? [...o] : { ...(o ?? (isIdx ? [] : {})) };
    base[k] = i === keys.length - 1 ? value : rec(o?.[k], i + 1);
    return base;
  };
  return rec(obj, 0);
}

/** Mini-markdown: paragraphs, ## headings, - lists, 1. lists, > quotes, **bold**, *italic*, `code`, [text](url). Input is escaped first. */
export function md(src: unknown, mapHref?: (href: string) => string): string {
  const lines = String(src ?? '').replace(/\r/g, '').split('\n');
  const out: string[] = [];
  let para: string[] = [];
  let list: { tag: 'ul' | 'ol'; items: string[] } | null = null;
  const inline = (t: string) =>
    esc(t)
      .replace(/`([^`]+)`/g, '<code>$1</code>')
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
      .replace(/(^|[^*])\*([^*\s][^*]*)\*/g, '$1<em>$2</em>')
      .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_m, text, url) => {
        const safe = safeUrl(url.replace(/&amp;/g, '&'));
        const href = mapHref ? mapHref(safe) : safe;
        const ext = /^https?:/i.test(href);
        return `<a href="${esc(href)}"${ext ? ' rel="noopener" target="_blank"' : ''}>${text}</a>`;
      });
  const flushPara = () => {
    if (para.length) out.push(`<p>${para.map(inline).join('<br>')}</p>`);
    para = [];
  };
  const flushList = () => {
    if (list) out.push(`<${list.tag}>${list.items.map((i) => `<li>${inline(i)}</li>`).join('')}</${list.tag}>`);
    list = null;
  };
  for (const raw of lines) {
    const line = raw.trimEnd();
    let m: RegExpMatchArray | null;
    if (!line.trim()) {
      flushPara();
      flushList();
    } else if ((m = line.match(/^(#{2,3})\s+(.*)$/))) {
      flushPara();
      flushList();
      out.push(`<h${m[1].length + 1}>${inline(m[2])}</h${m[1].length + 1}>`);
    } else if ((m = line.match(/^\s*[-*•]\s+(.*)$/))) {
      flushPara();
      if (!list || list.tag !== 'ul') {
        flushList();
        list = { tag: 'ul', items: [] };
      }
      list.items.push(m[1]);
    } else if ((m = line.match(/^\s*\d+[.)]\s+(.*)$/))) {
      flushPara();
      if (!list || list.tag !== 'ol') {
        flushList();
        list = { tag: 'ol', items: [] };
      }
      list.items.push(m[1]);
    } else if ((m = line.match(/^>\s?(.*)$/))) {
      flushPara();
      flushList();
      out.push(`<blockquote>${inline(m[1])}</blockquote>`);
    } else {
      flushList();
      para.push(line.trim());
    }
  }
  flushPara();
  flushList();
  return out.join('');
}

export function formatPrice(v: unknown, currency = 'INR'): string {
  const s = String(v ?? '').trim();
  if (!s) return '';
  if (/^\d+(\.\d{1,2})?$/.test(s)) {
    const n = Number(s);
    try {
      return new Intl.NumberFormat(currency === 'INR' ? 'en-IN' : 'en-US', {
        style: 'currency',
        currency,
        maximumFractionDigits: Number.isInteger(n) ? 0 : 2,
      }).format(n);
    } catch {
      return s;
    }
  }
  return s;
}

export const clampStr = (v: unknown, max: number) => String(v ?? '').slice(0, max);
