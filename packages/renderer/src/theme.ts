import type { Theme, ThemeColors } from './types';
import { rng, esc } from './util';
import { ICONS, INDUSTRY_MOTIFS, DEFAULT_MOTIFS } from './motifs';

export const DEFAULT_THEME: Theme = {
  colors: { primary: '#4F46E5', secondary: '#7C3AED', accent: '#F43F5E', bg: '#FFFFFF', surface: '#F5F7FF', text: '#0F172A', muted: '#55607A' },
  fonts: { heading: 'Plus Jakarta Sans', body: 'Inter', hw: '700;800', bw: '400;600', hwt: 700 },
  radius: 14,
  spacing: 'cozy',
  buttonStyle: 'solid',
  shadow: 'soft',
  mode: 'light',
  anim: 'subtle',
  glass: false,
};

const HEX = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;
export const isHex = (c: unknown): c is string => typeof c === 'string' && HEX.test(c);
const oneOf = <T extends string>(v: unknown, list: readonly T[], d: T): T => (list.includes(v as T) ? (v as T) : d);
const FONT_NAME = /^[A-Za-z0-9 ]{2,40}$/;
const WEIGHTS = /^\d{3}(;\d{3}){0,8}$/;

export function normTheme(t: any): Theme {
  const c = t?.colors ?? {};
  const d = DEFAULT_THEME;
  const colors = Object.fromEntries(
    (Object.keys(d.colors) as (keyof ThemeColors)[]).map((k) => [k, isHex(c[k]) ? expand(c[k]) : d.colors[k]]),
  ) as unknown as ThemeColors;
  const f = t?.fonts ?? {};
  return {
    colors,
    fonts: {
      heading: FONT_NAME.test(f.heading ?? '') ? f.heading : d.fonts.heading,
      body: FONT_NAME.test(f.body ?? '') ? f.body : d.fonts.body,
      hw: WEIGHTS.test(f.hw ?? '') ? f.hw : undefined,
      bw: WEIGHTS.test(f.bw ?? '') ? f.bw : undefined,
      hwt: [400, 500, 600, 700, 800, 900].includes(f.hwt) ? f.hwt : 700,
    },
    radius: Math.max(0, Math.min(40, Number.isFinite(+t?.radius) ? +t.radius : d.radius)),
    spacing: oneOf(t?.spacing, ['compact', 'cozy', 'airy'] as const, 'cozy'),
    buttonStyle: oneOf(t?.buttonStyle, ['solid', 'outline', 'pill', 'gradient'] as const, 'solid'),
    shadow: oneOf(t?.shadow, ['none', 'soft', 'bold'] as const, 'soft'),
    mode: oneOf(t?.mode, ['light', 'dark', 'auto'] as const, 'light'),
    anim: oneOf(t?.anim, ['none', 'subtle', 'lively'] as const, 'subtle'),
    glass: !!t?.glass,
    art: oneOf(t?.art, ['blobs', 'mesh', 'arches', 'grid', 'waves', 'geo'] as const, 'blobs'),
  };
}

// ---------- colour maths (WCAG) ----------
function expand(h: string) {
  return h.length === 4 ? '#' + [...h.slice(1)].map((x) => x + x).join('') : h.toUpperCase();
}
export function rgb(h: string): [number, number, number] {
  const x = expand(h).slice(1);
  return [parseInt(x.slice(0, 2), 16), parseInt(x.slice(2, 4), 16), parseInt(x.slice(4, 6), 16)];
}
export const toHex = (c: number[]) => '#' + c.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('').toUpperCase();
export function mix(a: string, b: string, t: number) {
  const x = rgb(a), y = rgb(b);
  return toHex(x.map((v, i) => v + (y[i] - v) * t));
}
export function luminance(h: string) {
  const [r, g, b] = rgb(h).map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
export function contrast(a: string, b: string) {
  const [l1, l2] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (l1 + 0.05) / (l2 + 0.05);
}
/** Readable text colour on top of a background (auto-contrast). */
export const onColor = (bg: string) => (contrast(bg, '#FFFFFF') >= contrast(bg, '#0B0D12') ? '#FFFFFF' : '#0B0D12');
export const isDark = (bg: string) => luminance(bg) < 0.18;

function ensureContrast(fg: string, bg: string, min: number) {
  let c = fg;
  const toward = isDark(bg) ? '#FFFFFF' : '#000000';
  for (let i = 0; i < 12 && contrast(c, bg) < min; i++) c = mix(c, toward, 0.12);
  return c;
}

/** Dark variant of a light palette, used by mode "dark" and "auto". */
export function darkVariant(c: ThemeColors): ThemeColors {
  const bg = mix('#0A0C12', c.primary, 0.06);
  const surface = mix('#131722', c.primary, 0.1);
  return {
    primary: ensureContrast(c.primary, bg, 4.5),
    secondary: ensureContrast(c.secondary, bg, 3),
    accent: ensureContrast(c.accent, bg, 3),
    bg,
    surface,
    text: '#E8EBF2',
    muted: '#A3ABBA',
  };
}

/** Moves a background colour away from `text` until the pair reaches `min` contrast. */
function fitBg(c: string, text: string, min: number) {
  let x = c;
  const toward = luminance(text) > 0.4 ? '#000000' : '#FFFFFF';
  for (let i = 0; i < 16 && contrast(x, text) < min; i++) x = mix(x, toward, 0.08);
  return x;
}

/** Colour variables. Text uses of the brand colour go through --pt, which always reads at AA on the page,
 *  its surfaces and tinted chips; gradients get stops that keep their text (--on-g) at AA end to end. */
export function colorVars(c: ThemeColors) {
  const muted = ensureContrast(ensureContrast(c.muted, c.bg, 4.5), c.surface, 4.5);
  let pt = c.primary;
  for (const b of [c.bg, c.surface, mix(c.bg, c.primary, 0.14), mix(c.surface, c.primary, 0.14)]) pt = ensureContrast(pt, b, 4.6);
  let st = c.secondary;
  for (const b of [c.bg, c.surface]) st = ensureContrast(st, b, 3.2);
  const white = '#FFFFFF', ink = '#0B0D12';
  const onG = Math.min(contrast(c.primary, white), contrast(c.secondary, white)) >= Math.min(contrast(c.primary, ink), contrast(c.secondary, ink)) ? white : ink;
  return {
    '--p': c.primary, '--s': c.secondary, '--a': c.accent, '--bg': c.bg, '--sf': c.surface, '--tx': ensureContrast(ensureContrast(c.text, c.bg, 7), c.surface, 7), '--mu': muted,
    '--pt': pt, '--st': st, '--ptd': ensureContrast(c.primary, '#0B0D12', 4.6),
    '--on-p': onColor(c.primary), '--on-a': onColor(c.accent), '--ab': fitBg(c.accent, onColor(c.accent), 4.6),
    '--g1': fitBg(c.primary, onG, 4.6), '--g2': fitBg(c.secondary, onG, 4.6), '--on-g': onG,
    '--bd': mix(c.bg, c.text, 0.13),
  } as Record<string, string>;
}
function vars(c: ThemeColors) {
  return Object.entries(colorVars(c)).map(([k, v]) => `${k}:${v};`).join('');
}

export const fontStack = (name: string, kind: 'h' | 'b') =>
  name === 'system'
    ? 'system-ui,-apple-system,"Segoe UI",Roboto,"Noto Sans","Noto Sans Devanagari",sans-serif'
    : `"${name}",system-ui,-apple-system,"Segoe UI",Roboto,"Noto Sans Devanagari",sans-serif`;

export function fontsHref(t: Theme): string | null {
  const fams = new Map<string, Set<string>>();
  const add = (name: string, w?: string) => {
    if (!name || name === 'system') return;
    const set = fams.get(name) ?? new Set<string>();
    (w ?? '').split(';').filter(Boolean).forEach((x) => set.add(x));
    fams.set(name, set);
  };
  add(t.fonts.heading, t.fonts.hw);
  add(t.fonts.body, t.fonts.bw);
  if (!fams.size) return null;
  const q = [...fams]
    .map(([n, w]) => `family=${encodeURIComponent(n).replace(/%20/g, '+')}${w.size ? ':wght@' + [...w].sort().join(';') : ''}`)
    .join('&');
  return `https://fonts.googleapis.com/css2?${q}&display=swap`;
}

// ---------- generated artwork (no external images needed) ----------
// Six art directions, each drawn with the theme colours and the industry's line icons, so every
// template looks complete before the owner uploads a single photo. Pure SVG: no requests, no licences.
export type ArtStyle = 'blobs' | 'mesh' | 'arches' | 'grid' | 'waves' | 'geo';
export const ART_STYLES: ArtStyle[] = ['blobs', 'mesh', 'arches', 'grid', 'waves', 'geo'];
type ArtKind = 'hero' | 'card' | 'square' | 'portrait';

const f1 = (n: number) => (Math.round(n * 10) / 10).toString();
/** A Lucide icon drawn at (x, y) with size `s` (px), stroked in `col`. */
function glyph(name: string, x: number, y: number, s: number, col: string, op = 1, sw = 1.6): string {
  const d = ICONS[name] ?? ICONS.sparkles;
  return `<g transform="translate(${f1(x)} ${f1(y)}) scale(${f1(s / 24)})" fill="none" stroke="${col}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round" opacity="${op}">${d}</g>`;
}

function backdrop(style: ArtStyle, r: () => number, w: number, h: number, c: ThemeColors, kind: ArtKind): { svg: string; ink: string; glassFill: string; glassLine: string } {
  const dark = { ink: '#FFFFFF', glassFill: 'rgba(255,255,255,.16)', glassLine: 'rgba(255,255,255,.45)' };
  const grad = `<linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${c.primary}"/><stop offset="1" stop-color="${c.secondary}"/></linearGradient>`;
  if (style === 'mesh') {
    const spots = [c.accent, c.secondary, c.primary, mix(c.accent, '#FFFFFF', 0.35)]
      .map((col, i) => `<circle cx="${(r() * w) | 0}" cy="${(r() * h) | 0}" r="${(Math.max(w, h) * (0.32 + r() * 0.28)) | 0}" fill="${col}" opacity="${(0.55 + i * 0.1).toFixed(2)}"/>`)
      .join('');
    return { ...dark, svg: `<defs>${grad}<filter id="b" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="${(h / 7) | 0}"/></filter><pattern id="n" width="6" height="6" patternUnits="userSpaceOnUse"><circle cx="1" cy="1" r=".7" fill="#FFFFFF" opacity=".14"/></pattern></defs><rect width="100%" height="100%" fill="${mix(c.primary, '#05060A', 0.35)}"/><g filter="url(#b)">${spots}</g><rect width="100%" height="100%" fill="url(#n)"/>` };
  }
  if (style === 'arches') {
    const base = mix(c.surface, c.primary, 0.1);
    const cx = kind === 'hero' ? w * 0.62 : kind === 'portrait' || kind === 'card' ? w / 2 : w * (0.3 + r() * 0.4);
    const arches = [0.95, 0.72, 0.5]
      .map((k, i) => {
        const aw = w * k * 0.8, ah = h * k;
        const x = cx - aw / 2, y = h - ah;
        const col = [mix(c.primary, c.surface, 0.55), mix(c.secondary, c.surface, 0.3), c.primary][i];
        return `<path d="M${f1(x)} ${h}V${f1(y + aw / 2)}A${f1(aw / 2)} ${f1(aw / 2)} 0 0 1 ${f1(x + aw)} ${f1(y + aw / 2)}V${h}Z" fill="${col}"/>`;
      })
      .join('');
    return { ink: onColor(c.primary), glassFill: 'rgba(255,255,255,.18)', glassLine: 'rgba(255,255,255,.5)', svg: `<rect width="100%" height="100%" fill="${base}"/><circle cx="${f1(w * (0.1 + r() * 0.8))}" cy="${f1(h * 0.18)}" r="${f1(h * 0.07)}" fill="${c.accent}" opacity=".85"/>${arches}` };
  }
  if (style === 'grid') {
    const bg = mix(c.primary, '#04060C', 0.62);
    const step = Math.round(Math.min(w, h) / 9);
    const glow = `<radialGradient id="r" cx="${f1(0.3 + r() * 0.4)}" cy="${f1(0.3 + r() * 0.4)}" r=".7"><stop offset="0" stop-color="${c.accent}" stop-opacity=".55"/><stop offset=".45" stop-color="${c.primary}" stop-opacity=".35"/><stop offset="1" stop-color="${bg}" stop-opacity="0"/></radialGradient>`;
    const nodes = Array.from({ length: 7 }, () => `<circle cx="${Math.round((r() * w) / step) * step}" cy="${Math.round((r() * h) / step) * step}" r="3.2" fill="${c.accent}"/>`).join('');
    return { ...dark, svg: `<defs>${glow}<pattern id="p" width="${step}" height="${step}" patternUnits="userSpaceOnUse"><path d="M${step} 0H0V${step}" fill="none" stroke="#FFFFFF" stroke-opacity=".1"/></pattern></defs><rect width="100%" height="100%" fill="${bg}"/><rect width="100%" height="100%" fill="url(#r)"/><rect width="100%" height="100%" fill="url(#p)"/>${nodes}` };
  }
  if (style === 'waves') {
    const layers = [0.45, 0.6, 0.75]
      .map((k, i) => {
        const y0 = h * k, a = h * (0.05 + r() * 0.06), ph = r() * w;
        let d = `M0 ${f1(y0)}`;
        for (let x = 0; x <= w; x += w / 12) d += ` L${f1(x)} ${f1(y0 + Math.sin((x + ph) / (w / 3.2)) * a)}`;
        return `<path d="${d} L${w} ${h} L0 ${h}Z" fill="${['#FFFFFF', c.accent, mix(c.secondary, '#000000', 0.15)][i]}" opacity="${['.16', '.55', '.9'][i]}"/>`;
      })
      .join('');
    return { ...dark, svg: `<defs>${grad}</defs><rect width="100%" height="100%" fill="url(#g)"/>${layers}` };
  }
  if (style === 'geo') {
    const bg = c.surface;
    const cols = [c.primary, c.secondary, c.accent, mix(c.primary, c.surface, 0.5)];
    const shapes = Array.from({ length: 6 }, (_, i) => {
      const col = cols[i % cols.length], x = r() * w, y = r() * h, s = Math.min(w, h) * (0.18 + r() * 0.3);
      const k = (r() * 4) | 0;
      if (k === 0) return `<circle cx="${f1(x)}" cy="${f1(y)}" r="${f1(s / 2)}" fill="${col}"/>`;
      if (k === 1) return `<path d="M${f1(x - s / 2)} ${f1(y)}A${f1(s / 2)} ${f1(s / 2)} 0 0 1 ${f1(x + s / 2)} ${f1(y)}Z" fill="${col}"/>`;
      if (k === 2) return `<rect x="${f1(x - s / 2)}" y="${f1(y - s / 2)}" width="${f1(s)}" height="${f1(s)}" rx="${f1(s * 0.12)}" fill="${col}" transform="rotate(${((r() * 30) | 0) - 15} ${f1(x)} ${f1(y)})"/>`;
      return `<path d="M${f1(x)} ${f1(y - s / 2)}L${f1(x + s / 2)} ${f1(y + s / 2)}L${f1(x - s / 2)} ${f1(y + s / 2)}Z" fill="${col}"/>`;
    }).join('');
    return { ink: onColor(c.primary), glassFill: c.primary, glassLine: 'rgba(255,255,255,.6)', svg: `<rect width="100%" height="100%" fill="${bg}"/>${shapes}` };
  }
  // blobs (the original look)
  const blobs = [c.accent, c.secondary, c.primary, c.surface, '#FFFFFF']
    .map((col, i) => `<circle cx="${(r() * w) | 0}" cy="${(r() * h) | 0}" r="${(h * (0.18 + r() * 0.32)) | 0}" fill="${col}" opacity="${(i === 4 ? 0.35 : 0.55 + r() * 0.4).toFixed(2)}"/>`)
    .join('');
  return { ...dark, svg: `<defs>${grad}<filter id="b" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="${(h / 10) | 0}"/></filter><pattern id="d" width="26" height="26" patternUnits="userSpaceOnUse"><circle cx="2" cy="2" r="1.3" fill="#FFFFFF" opacity=".22"/></pattern></defs><rect width="100%" height="100%" fill="url(#g)"/><g filter="url(#b)">${blobs}</g><rect width="100%" height="100%" fill="url(#d)"/>` };
}

/**
 * Generated artwork. `seed` keeps it stable per image slot; `style` is the template's art direction;
 * `motifs` are the industry's icons (first = most characteristic).
 */
export function artUri(seed: string, c: ThemeColors, kind: ArtKind = 'card', style: ArtStyle = 'blobs', motifs: string[] = []): string {
  const r = rng(seed + style);
  const [w, h] = kind === 'hero' ? [1200, 900] : kind === 'square' ? [800, 800] : kind === 'portrait' ? [720, 900] : [1200, 800];
  const bd = backdrop(ART_STYLES.includes(style) ? style : 'blobs', r, w, h, c, kind);
  const icons = motifs.length ? motifs : DEFAULT_MOTIFS;
  const pick = (k: number) => icons[Math.abs(k) % icons.length];
  const slot = parseInt(seed.replace(/\D+/g, '').slice(-2) || '0', 10) || 0;
  let fg = '';
  if (motifs.length || style !== 'blobs') {
    const m = Math.min(w, h);
    if (kind === 'card') {
      const s = m * 0.3, x = w / 2 - s / 2 - m * 0.06, y = h / 2 - s / 2 - m * 0.06, box = s + m * 0.12;
      fg = `<rect x="${f1(x)}" y="${f1(y)}" width="${f1(box)}" height="${f1(box)}" rx="${f1(box * 0.24)}" fill="${bd.glassFill}" stroke="${bd.glassLine}" stroke-width="2"/>${glyph(pick(slot), w / 2 - s / 2, h / 2 - s / 2, s, bd.ink, 0.95, 1.4)}`;
    } else if (kind === 'square') {
      const v = (r() * 3) | 0;
      if (v === 0) fg = glyph(pick(slot), w * 0.42, h * 0.38, m * 0.78, bd.ink, 0.28, 1) + `<circle cx="${f1(w * 0.3)}" cy="${f1(h * 0.32)}" r="${f1(m * 0.15)}" fill="${bd.glassFill}" stroke="${bd.glassLine}" stroke-width="2"/>` + glyph(pick(slot + 1), w * 0.3 - m * 0.08, h * 0.32 - m * 0.08, m * 0.16, bd.ink, 0.95, 1.5);
      else if (v === 1) fg = Array.from({ length: 9 }, (_, i) => glyph(pick(slot + i), w * (0.12 + (i % 3) * 0.3), h * (0.12 + ((i / 3) | 0) * 0.3), m * 0.16, bd.ink, i === 4 ? 0.95 : 0.3, 1.4)).join('');
      else fg = `<circle cx="${w / 2}" cy="${h / 2}" r="${f1(m * 0.26)}" fill="${bd.glassFill}" stroke="${bd.glassLine}" stroke-width="2"/><circle cx="${w / 2}" cy="${h / 2}" r="${f1(m * 0.38)}" fill="none" stroke="${bd.glassLine}" stroke-width="1.5" stroke-dasharray="4 10"/>` + glyph(pick(slot), w / 2 - m * 0.15, h / 2 - m * 0.15, m * 0.3, bd.ink, 0.95, 1.3);
    } else {
      // hero / portrait: a large framed motif and two floating chips
      const s = m * 0.34, cx = w * (kind === 'hero' ? 0.62 : 0.5), cy = h * 0.47;
      const frame = style === 'arches'
        ? `<path d="M${f1(cx - s * 0.95)} ${f1(cy + s * 1.05)}V${f1(cy - s * 0.1)}A${f1(s * 0.95)} ${f1(s * 0.95)} 0 0 1 ${f1(cx + s * 0.95)} ${f1(cy - s * 0.1)}V${f1(cy + s * 1.05)}Z" fill="${bd.glassFill}" stroke="${bd.glassLine}" stroke-width="2.5"/>`
        : `<circle cx="${f1(cx)}" cy="${f1(cy)}" r="${f1(s * 0.95)}" fill="${bd.glassFill}" stroke="${bd.glassLine}" stroke-width="2.5"/>`;
      const chip = (x: number, y: number, k: number) => `<g><rect x="${f1(x)}" y="${f1(y)}" width="${f1(m * 0.3)}" height="${f1(m * 0.1)}" rx="${f1(m * 0.05)}" fill="${bd.glassFill}" stroke="${bd.glassLine}" stroke-width="1.5"/>${glyph(pick(k), x + m * 0.025, y + m * 0.02, m * 0.06, bd.ink, 0.95, 1.8)}<rect x="${f1(x + m * 0.11)}" y="${f1(y + m * 0.035)}" width="${f1(m * 0.15)}" height="${f1(m * 0.012)}" rx="2" fill="${bd.ink}" opacity=".7"/><rect x="${f1(x + m * 0.11)}" y="${f1(y + m * 0.058)}" width="${f1(m * 0.1)}" height="${f1(m * 0.01)}" rx="2" fill="${bd.ink}" opacity=".4"/></g>`;
      fg = frame + glyph(pick(slot), cx - s / 2, cy - s / 2 - (style === 'arches' ? s * 0.05 : 0), s, bd.ink, 0.95, 1.25) + chip(w * 0.08, h * 0.16, slot + 1) + chip(w - m * 0.38, h * 0.78, slot + 2);
    }
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" preserveAspectRatio="xMidYMid slice">${bd.svg}${fg}</svg>`;
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
}

/** Inline SVG icon for blocks (chips, contact rows). */
export function iconTag(name: string, cls = 'ic'): string {
  const d = ICONS[name];
  return d ? `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>` : '';
}

export const motifsFor = (industry: string | undefined) => INDUSTRY_MOTIFS[industry ?? ''] ?? [];

export function avatarUri(name: string, c: ThemeColors): string {
  const initials = String(name || '?').trim().split(/\s+/).slice(0, 2).map((p) => [...p][0] ?? '').join('').toUpperCase();
  const hue = rng(name)();
  const bg = mix(c.primary, c.secondary, hue);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><rect width="120" height="120" fill="${bg}"/><text x="60" y="74" font-family="system-ui,sans-serif" font-size="46" font-weight="700" fill="${onColor(bg)}" text-anchor="middle">${esc(initials)}</text></svg>`;
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
}

export function iconSvg(name: string, c: ThemeColors): string {
  const letter = esc(([...String(name || 'A').trim()][0] ?? 'A').toUpperCase());
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${c.primary}"/><stop offset="1" stop-color="${c.secondary}"/></linearGradient></defs><rect width="512" height="512" rx="112" fill="url(#g)"/><text x="256" y="336" font-family="system-ui,sans-serif" font-size="260" font-weight="800" fill="${onColor(c.primary)}" text-anchor="middle">${letter}</text></svg>`;
}

// ---------- stylesheet ----------
export function buildCss(t: Theme): string {
  const light = t.colors;
  const darkPalette = isDark(light.bg);
  const base = t.mode === 'dark' && !darkPalette ? darkVariant(light) : light;
  const sp = { compact: 0.78, cozy: 1, airy: 1.28 }[t.spacing];
  const sh =
    t.shadow === 'none'
      ? '--sh:none;--sh2:none;'
      : t.shadow === 'bold'
        ? '--sh:0 30px 60px -28px rgb(10 14 30/.55);--sh2:0 10px 24px -12px rgb(10 14 30/.35);'
        : '--sh:0 22px 48px -28px rgb(15 23 42/.42);--sh2:0 4px 14px -8px rgb(15 23 42/.22);';
  const root = `:root{${vars(base)}--fh:${fontStack(t.fonts.heading, 'h')};--fb:${fontStack(t.fonts.body, 'b')};--fhw:${t.fonts.hwt ?? 700};--r:${t.radius}px;--rs:${Math.round(t.radius * 0.62)}px;--sp:${sp};${sh}color-scheme:${isDark(base.bg) ? 'dark' : 'light'}}`;
  const auto = t.mode === 'auto' && !darkPalette ? `@media (prefers-color-scheme:dark){:root{${vars(darkVariant(light))}color-scheme:dark}}` : '';
  return root + auto + BASE_CSS + V2_CSS;
}

/* Static part of the stylesheet. Fluid type (clamp), container queries, dvh, safe areas,
   foldables, reduced motion, high contrast and scroll-driven animations. */
const BASE_CSS = `*,*::before,*::after{box-sizing:border-box}html{-webkit-text-size-adjust:100%;text-size-adjust:100%;scroll-behavior:smooth;scroll-padding-top:5.5rem}body{margin:0;background:var(--bg);color:var(--tx);font-family:var(--fb);font-size:clamp(1rem,.95rem + .25vw,1.0625rem);line-height:1.65;-webkit-font-smoothing:antialiased;overflow-x:clip}img,svg,video,iframe{max-width:100%;display:block}img{height:auto}a{color:var(--pt);text-underline-offset:.2em}h1,h2,h3,h4{font-family:var(--fh);font-weight:var(--fhw);line-height:1.12;letter-spacing:-.015em;margin:0 0 .55em;text-wrap:balance}h1{font-size:clamp(2.3rem,1.5rem + 3.8vw,4.6rem)}h2{font-size:clamp(1.75rem,1.3rem + 2vw,3rem)}h3{font-size:clamp(1.12rem,1.05rem + .45vw,1.38rem)}p{margin:0 0 1em;text-wrap:pretty}:focus-visible{outline:3px solid color-mix(in srgb,var(--p) 55%,transparent);outline-offset:3px}
.wrap{width:min(100% - 2.5rem,1180px);margin-inline:auto}.w-narrow{width:min(100% - 2.5rem,780px)}.w-wide{width:min(100% - 2.5rem,1380px)}.w-full{width:100%}
.blk{position:relative;container-type:inline-size;padding-block:calc(var(--py,5.5rem)*var(--sp))}.py-none{--py:0rem}.py-s{--py:2.75rem}.py-m{--py:4.75rem}.py-l{--py:6.25rem}.py-xl{--py:9rem}
.bg-surface{background:var(--sf);--cardbg:var(--bg)}.bg-primary{background:var(--p);color:var(--on-p)}.bg-dark{background:#0B0D12;color:#EEF1F6;--bd:rgb(255 255 255/.12);--mu:#B4BCCB;--tx:#EEF1F6;--cardbg:rgb(255 255 255/.05);--pt:var(--ptd)}.bg-gradient{background:linear-gradient(135deg,var(--g1),var(--g2));color:var(--on-g)}.bg-image{background-size:cover;background-position:center;color:#fff;isolation:isolate}.bg-image::before{content:"";position:absolute;inset:0;z-index:-1;background:linear-gradient(180deg,rgb(5 8 15/.62),rgb(5 8 15/.4))}
:is(.bg-primary,.bg-gradient,.bg-image){--bd:rgb(255 255 255/.24);--cardbg:rgb(255 255 255/.12);--tx:currentColor}:is(.bg-primary,.bg-gradient,.bg-dark,.bg-image) :is(.sub,.muted,.feat p,.ans){color:inherit;opacity:.86}:is(.bg-primary,.bg-gradient,.bg-image) .eyebrow{background:rgb(255 255 255/.16);color:inherit}:is(.bg-primary,.bg-gradient) .btn:not(.ghost){background:var(--bg);color:var(--pt);border-color:var(--bg)}:is(.bg-primary,.bg-gradient,.bg-image,.bg-dark) .btn.ghost{color:inherit;border-color:currentColor}:is(.bg-primary,.bg-gradient,.bg-image) .price{color:inherit}
.al-center{text-align:center}.al-center :is(.sub,.head){margin-inline:auto}.al-center .btns{justify-content:center}.head{max-width:760px;margin-bottom:clamp(2rem,1.5rem + 2vw,3.25rem)}.head>:last-child{margin-bottom:0}
.eyebrow{display:inline-flex;align-items:center;gap:.5em;font:700 .74rem/1 var(--fb);letter-spacing:.14em;text-transform:uppercase;color:var(--pt);background:color-mix(in srgb,var(--p) 11%,transparent);padding:.62em 1em;border-radius:999px;margin-bottom:1.1rem}.sub{font-size:clamp(1.02rem,.98rem + .3vw,1.2rem);color:var(--mu);max-width:64ch}.muted{color:var(--mu)}
.btns{display:flex;flex-wrap:wrap;gap:.8rem;margin-top:1.9rem}.btn{display:inline-flex;align-items:center;justify-content:center;gap:.55em;min-height:3rem;padding:.8em 1.55em;border-radius:var(--rb,var(--rs));border:2px solid var(--p);background:var(--p);color:var(--on-p);font:650 1rem/1.1 var(--fb);text-decoration:none;cursor:pointer;transition:transform .18s ease,box-shadow .18s ease,filter .18s}.btn:hover{transform:translateY(-2px);box-shadow:var(--sh2);filter:saturate(1.1)}.btn.ghost{background:transparent;color:var(--pt)}.bs-outline .btn:not(.ghost){background:transparent;color:var(--pt)}.bs-pill{--rb:999px}.bs-gradient .btn:not(.ghost){background:linear-gradient(135deg,var(--g1),var(--g2));border-color:transparent;color:var(--on-g)}
.card{position:relative;background:var(--cardbg,var(--sf));border:1px solid var(--bd);border-radius:var(--r);padding:clamp(1.25rem,1rem + 1vw,1.9rem);box-shadow:var(--sh2)}.st-glass .card{background:color-mix(in srgb,var(--cardbg,var(--sf)) 72%,transparent);backdrop-filter:blur(14px) saturate(1.4);-webkit-backdrop-filter:blur(14px) saturate(1.4)}
.grid{display:grid;gap:clamp(1rem,.8rem + 1vw,1.6rem);grid-template-columns:repeat(auto-fit,minmax(min(100%,var(--min,250px)),1fr))}.ico{display:grid;place-items:center;width:3.1rem;height:3.1rem;border-radius:calc(var(--r)*.8);background:color-mix(in srgb,var(--p) 13%,transparent);font-size:1.45rem;margin-bottom:1rem}
.media{border-radius:var(--r);overflow:hidden;background:var(--sf);box-shadow:var(--sh)}.media img{width:100%;height:100%;object-fit:cover}
.nav{position:sticky;top:0;z-index:60;padding-top:env(safe-area-inset-top);background:color-mix(in srgb,var(--bg) 84%,transparent);backdrop-filter:saturate(1.7) blur(14px);-webkit-backdrop-filter:saturate(1.7) blur(14px);border-bottom:1px solid var(--bd)}.nav-static{position:relative}.navin{display:flex;align-items:center;gap:1.25rem;min-height:4.25rem;padding-inline:env(safe-area-inset-left) env(safe-area-inset-right)}.brand{display:flex;align-items:center;gap:.6rem;font:var(--fhw) 1.22rem/1 var(--fh);color:var(--tx);text-decoration:none;margin-right:auto}.brand img{height:2.25rem;width:auto}.brand .dot{width:.7rem;height:.7rem;border-radius:50%;background:linear-gradient(135deg,var(--p),var(--a))}.links{display:flex;align-items:center;gap:.3rem}.links a{color:var(--tx);text-decoration:none;font-weight:550;padding:.55rem .8rem;border-radius:var(--rs)}.links a:hover,.links a[aria-current]{color:var(--pt);background:color-mix(in srgb,var(--p) 9%,transparent)}.links a.btn{color:var(--on-p);background:var(--p);margin-left:.4rem;min-height:2.6rem;padding:.6em 1.15em}.bs-outline .links a.btn{background:transparent;color:var(--pt)}.bs-gradient .links a.btn{background:linear-gradient(135deg,var(--g1),var(--g2))}.nt{position:absolute;opacity:0;width:1px;height:1px}.burger{display:none;width:2.75rem;height:2.75rem;border-radius:var(--rs);border:1px solid var(--bd);place-items:center;cursor:pointer}.burger i,.burger i::before,.burger i::after{display:block;width:1.15rem;height:2px;background:var(--tx);border-radius:2px;position:relative;transition:.2s}.burger i::before,.burger i::after{content:"";position:absolute;left:0}.burger i::before{top:-6px}.burger i::after{top:6px}
@media (max-width:820px){.burger{display:grid}.links{position:absolute;inset:100% 0 auto;flex-direction:column;align-items:stretch;padding:.75rem 1.25rem 1.25rem;background:var(--bg);border-bottom:1px solid var(--bd);box-shadow:var(--sh);display:none}.nt:checked~.links{display:flex}.nt:focus-visible+.burger{outline:3px solid color-mix(in srgb,var(--p) 55%,transparent)}.links a.btn{margin:.5rem 0 0}.nt:checked+.burger i{background:transparent}.nt:checked+.burger i::before{top:0;transform:rotate(45deg)}.nt:checked+.burger i::after{top:0;transform:rotate(-45deg)}}
.hero h1{margin-bottom:.4em}.hero .sub{font-size:clamp(1.08rem,1rem + .45vw,1.32rem)}.hero-img{border-radius:calc(var(--r)*1.4);overflow:hidden;box-shadow:var(--sh);aspect-ratio:16/9;background:var(--sf)}.hero-img img{width:100%;height:100%;object-fit:cover}.hero-centered .hero-img{margin-top:clamp(2.5rem,2rem + 2vw,4rem)}.split{display:grid;gap:clamp(2rem,1.5rem + 3vw,4.5rem);align-items:center}@container (min-width:860px){.split{grid-template-columns:1.05fr .95fr}.split.rev>:first-child{order:2}}@media (horizontal-viewport-segments:2){.split{grid-template-columns:1fr 1fr}}.hero-split .hero-img{aspect-ratio:1/1.05}
.hero-cover{min-height:min(88dvh,880px);display:grid;align-items:center;color:#fff;isolation:isolate}.hero-cover .bgimg{position:absolute;inset:0;z-index:-2}.hero-cover .bgimg img{width:100%;height:100%;object-fit:cover}.hero-cover::after{content:"";position:absolute;inset:0;z-index:-1;background:linear-gradient(110deg,rgb(5 8 15/.8),rgb(5 8 15/.3))}.hero-cover .sub,.hero-cover .trust{color:rgb(255 255 255/.88)}.hero-cover .trust b{color:#fff}.hero-cover .eyebrow{background:rgb(255 255 255/.14);color:#fff}.hero-cover .btn.ghost{color:#fff;border-color:rgb(255 255 255/.7)}.hero-cover h1{max-width:18ch}
.hero-minimal{isolation:isolate;overflow:clip}.hero-minimal h1{font-size:clamp(2.6rem,1.4rem + 5.4vw,6rem);max-width:15ch}.blob{position:absolute;width:44rem;aspect-ratio:1;right:-14rem;top:-16rem;background:radial-gradient(closest-side,color-mix(in srgb,var(--a) 42%,transparent),transparent);z-index:-1;pointer-events:none}.blob.b2{left:-18rem;right:auto;top:auto;bottom:-22rem;background:radial-gradient(closest-side,color-mix(in srgb,var(--p) 30%,transparent),transparent)}
.trust{display:flex;flex-wrap:wrap;gap:1.25rem 2.25rem;margin-top:2.25rem;color:var(--mu);font-size:.92rem}.trust b{color:var(--tx);font:var(--fhw) 1.3rem/1.2 var(--fh);display:block}.al-center .trust{justify-content:center}
.feat h3{margin-bottom:.35em}.feat p{color:var(--mu);margin:0}.svc{padding:0;overflow:hidden;display:flex;flex-direction:column}.svc .media{border-radius:0;box-shadow:none;aspect-ratio:16/10}.svc .body{padding:1.25rem 1.4rem 1.5rem;display:flex;flex-direction:column;gap:.4rem;flex:1}.svc .body h3,.svc .body p{margin:0}.svc .body p{color:var(--mu)}.price{font:700 1.15rem/1.2 var(--fh);color:var(--pt)}.price s{color:var(--mu);font-weight:400;font-size:.85em;margin-left:.35em}
.points{list-style:none;padding:0;margin:1.25rem 0 0;display:grid;gap:.6rem}.points li{display:flex;gap:.65rem;align-items:flex-start}.points li::before{content:"✓";flex:none;display:grid;place-items:center;width:1.45rem;height:1.45rem;border-radius:50%;background:color-mix(in srgb,var(--p) 14%,transparent);color:var(--pt);font-weight:800;font-size:.8rem;margin-top:.15rem}.prose>:last-child{margin-bottom:0}.prose ul,.prose ol{padding-left:1.2rem}.prose blockquote{margin:1.2rem 0;padding:.2rem 0 .2rem 1rem;border-left:3px solid var(--p);color:var(--mu)}.about .media{aspect-ratio:4/3.6}
.gal{display:grid;gap:.9rem;grid-template-columns:repeat(auto-fill,minmax(min(100%,220px),1fr))}.gal figure{margin:0;border-radius:var(--r);overflow:hidden;position:relative;aspect-ratio:1;background:var(--sf)}.gal img{width:100%;height:100%;object-fit:cover;transition:transform .5s ease}.gal figure:hover img{transform:scale(1.05)}.gal figcaption{position:absolute;inset:auto 0 0;padding:1.6rem .9rem .7rem;color:#fff;font-size:.9rem;background:linear-gradient(transparent,rgb(0 0 0/.66))}.gal.masonry{display:block;columns:3 240px;column-gap:.9rem}.gal.masonry figure{margin-bottom:.9rem;break-inside:avoid}.gal.masonry figure:nth-child(3n+1){aspect-ratio:3/4}.gal.masonry figure:nth-child(3n){aspect-ratio:4/3}
.quote{display:flex;flex-direction:column;gap:1rem}.quote blockquote{margin:0;font-size:1.04rem}.stars{color:#F5A524;letter-spacing:.12em}.who{display:flex;align-items:center;gap:.75rem;margin-top:auto}.who img{width:2.75rem;height:2.75rem;border-radius:50%;object-fit:cover}.who b{display:block;line-height:1.2}.who span{color:var(--mu);font-size:.9rem}
.plans{--min:240px;align-items:stretch}.plan{display:flex;flex-direction:column;gap:.9rem}.plan h3{margin:0}.plan .amt{font:800 clamp(2rem,1.6rem + 1.5vw,2.75rem)/1 var(--fh)}.plan .amt small{font:500 .95rem var(--fb);color:var(--mu)}.plan ul{list-style:none;padding:0;margin:0 0 .5rem;display:grid;gap:.55rem}.plan li::before{content:"✓";color:var(--pt);font-weight:800;margin-right:.55rem}.plan .btn{margin-top:auto}.plan.hot{border:2px solid var(--p);box-shadow:var(--sh)}@container (min-width:760px){.plan.hot{transform:translateY(-8px)}}.tag{position:absolute;top:-.85rem;left:50%;translate:-50% 0;background:var(--p);color:var(--on-p);font:700 .72rem/1 var(--fb);letter-spacing:.08em;text-transform:uppercase;padding:.5em .9em;border-radius:999px;white-space:nowrap}
.faq{display:grid;gap:.75rem;max-width:860px}.al-center .faq{margin-inline:auto;text-align:left}.faq details{border:1px solid var(--bd);border-radius:var(--r);background:var(--cardbg,var(--sf));padding:0 1.25rem}.faq summary{cursor:pointer;list-style:none;display:flex;justify-content:space-between;gap:1rem;padding:1.1rem 0;font-weight:650}.faq summary::-webkit-details-marker{display:none}.faq summary::after{content:"+";font-size:1.4rem;line-height:1;color:var(--pt);transition:transform .2s}.faq details[open] summary::after{transform:rotate(45deg)}.ans{padding:0 0 1.1rem;color:var(--mu)}.ans>:last-child{margin-bottom:0}
.cta .box{border-radius:calc(var(--r)*1.6);padding:clamp(2rem,1.5rem + 3vw,4rem);background:linear-gradient(135deg,var(--g1),var(--g2));color:var(--on-g);text-align:center;position:relative;overflow:hidden;isolation:isolate}.cta .box::before{content:"";position:absolute;z-index:-1;width:30rem;aspect-ratio:1;border-radius:50%;background:radial-gradient(closest-side,rgb(255 255 255/.24),transparent);top:-12rem;right:-8rem}.cta .box .sub{color:inherit;opacity:.88;margin-inline:auto}.cta .box .btns{justify-content:center}.cta .box .btn:not(.ghost){background:var(--bg);color:var(--pt);border-color:var(--bg)}.cta .box .btn.ghost{color:inherit;border-color:currentColor}
.info{display:grid;gap:1rem;margin:1.5rem 0}.info div{display:flex;gap:.8rem;align-items:flex-start}.info i{font-style:normal;flex:none;display:grid;place-items:center;width:2.4rem;height:2.4rem;border-radius:var(--rs);background:color-mix(in srgb,var(--p) 12%,transparent)}.info a{color:inherit}.map{border:0;width:100%;aspect-ratio:16/10;border-radius:var(--r);background:var(--sf);margin-top:1rem}
.form{display:grid;gap:.9rem}.form label{display:grid;gap:.35rem;font-weight:600;font-size:.92rem}.form input,.form textarea{font:inherit;color:var(--tx);background:var(--bg);border:1px solid var(--bd);border-radius:var(--rs);padding:.8rem .95rem;width:100%}.form textarea{min-height:8rem;resize:vertical}.form input:focus,.form textarea:focus{outline:none;border-color:var(--p);box-shadow:0 0 0 4px color-mix(in srgb,var(--p) 18%,transparent)}.hp{position:absolute;left:-9999px;width:1px;height:1px;overflow:hidden}.ok{padding:1rem 1.2rem;border-radius:var(--rs);background:color-mix(in srgb,#16A34A 14%,transparent);border:1px solid color-mix(in srgb,#16A34A 45%,transparent);font-weight:600}.row2{display:grid;gap:.9rem}@container (min-width:520px){.row2{grid-template-columns:1fr 1fr}}
.stats{display:grid;gap:1.25rem;grid-template-columns:repeat(auto-fit,minmax(min(100%,140px),1fr));text-align:center}.stat b{display:block;font:800 clamp(2rem,1.5rem + 2.2vw,3.25rem)/1.05 var(--fh);background:linear-gradient(135deg,var(--pt),var(--st));-webkit-background-clip:text;background-clip:text;color:transparent;margin-bottom:.35rem}:is(.bg-primary,.bg-gradient,.bg-dark,.bg-image) .stat b{background:none;color:inherit}.stat span{color:var(--mu)}
.team .card{padding:0;overflow:hidden;text-align:center}.team .media{border-radius:0;box-shadow:none;aspect-ratio:1}.team .body{padding:1rem 1rem 1.3rem}.team b{display:block;font-size:1.05rem}.team span{color:var(--mu);font-size:.92rem}
.logos{display:flex;flex-wrap:wrap;justify-content:center;align-items:center;gap:1.25rem 2.75rem}.logos img{height:2.25rem;width:auto;filter:grayscale(1);opacity:.75}.logos span{font:var(--fhw) 1.25rem/1 var(--fh);color:var(--mu);opacity:.85}
.video{aspect-ratio:16/9;border-radius:var(--r);overflow:hidden;box-shadow:var(--sh);background:#000}.video iframe{width:100%;height:100%;border:0}.video-still{position:relative;display:grid;place-items:center;align-content:center;gap:.6rem;background:#111 center/cover no-repeat;color:#fff}.video-still .play{width:4.2rem;height:4.2rem;border-radius:50%;display:grid;place-items:center;background:rgb(0 0 0/.62)}.video-still .play .ic{width:1.6rem;height:1.6rem}.video-still small{background:rgb(0 0 0/.62);padding:.2rem .6rem;border-radius:99px;font-size:.8rem}.map-still{display:grid;place-content:center;justify-items:center;gap:.45rem;padding:1.25rem;text-align:center;color:var(--tx);background-color:var(--sf);background-image:linear-gradient(90deg,color-mix(in srgb,var(--tx) 7%,transparent) 1px,transparent 1px),linear-gradient(color-mix(in srgb,var(--tx) 7%,transparent) 1px,transparent 1px);background-size:30px 30px;border:1px solid color-mix(in srgb,var(--tx) 12%,transparent)}.map-still .pin{width:2.8rem;height:2.8rem;border-radius:50%;display:grid;place-items:center;background:var(--p);color:var(--on-p)}.map-still small{color:var(--mu);font-size:.8rem}
.prod .media{aspect-ratio:1}.prod .btn{margin-top:auto;width:100%}.badge{position:absolute;z-index:1;top:.8rem;left:.8rem;background:var(--ab);color:var(--on-a);font:700 .72rem/1 var(--fb);padding:.45em .7em;border-radius:999px}
.nl form{display:flex;flex-wrap:wrap;gap:.6rem;max-width:540px;margin:1.5rem auto 0}.nl input{flex:1 1 220px;font:inherit;padding:.8rem 1rem;border-radius:var(--rs);border:1px solid var(--bd);background:var(--bg);color:var(--tx)}
.imgblk figure{margin:0}.imgblk img{border-radius:var(--r);margin-inline:auto}.imgblk figcaption{text-align:center;color:var(--mu);font-size:.9rem;margin-top:.6rem}.sp-s{height:1.5rem}.sp-m{height:3.5rem}.sp-l{height:6rem}.sp hr{border:0;border-top:1px solid var(--bd);margin:0;position:relative;top:50%}
.foot{padding-block:calc(4rem*var(--sp)) 0;background:var(--sf);border-top:1px solid var(--bd);padding-bottom:env(safe-area-inset-bottom)}.foot .cols{display:grid;gap:2rem;grid-template-columns:repeat(auto-fit,minmax(min(100%,200px),1fr))}.foot h4{font-size:1rem;margin-bottom:.9rem}.foot ul{list-style:none;padding:0;margin:0;display:grid;gap:.5rem}.foot a{color:var(--mu);text-decoration:none}.foot a:hover{color:var(--pt)}.foot .brand{margin-bottom:.8rem}.social{display:flex;flex-wrap:wrap;gap:.5rem;margin-top:1rem}.social a{border:1px solid var(--bd);border-radius:999px;padding:.4em .85em;font-size:.85rem;color:var(--tx)}.copy{display:flex;flex-wrap:wrap;justify-content:space-between;gap:1rem;margin-top:3rem;padding-block:1.4rem;border-top:1px solid var(--bd);color:var(--mu);font-size:.88rem}
.aiw-badge{position:fixed;right:.75rem;bottom:calc(.75rem + env(safe-area-inset-bottom));z-index:70;background:#0B0D12;color:#fff;font:600 12px/1 system-ui,sans-serif;padding:.65em .9em;border-radius:999px;text-decoration:none;box-shadow:0 6px 20px -8px rgb(0 0 0/.6)}
@media (max-width:640px){.hide-m{display:none!important}}@media (min-width:641px) and (max-width:1024px){.hide-t{display:none!important}}@media (min-width:1025px){.hide-d{display:none!important}}
@supports (animation-timeline:view()){@media (prefers-reduced-motion:no-preference){.an-fade{animation:aiw-fade linear both;animation-timeline:view();animation-range:entry 0% cover 25%}.an-rise{animation:aiw-rise linear both;animation-timeline:view();animation-range:entry 0% cover 30%}.an-zoom{animation:aiw-zoom linear both;animation-timeline:view();animation-range:entry 0% cover 30%}}}@keyframes aiw-fade{from{opacity:0}to{opacity:1}}@keyframes aiw-rise{from{opacity:0;translate:0 2.5rem}to{opacity:1;translate:0 0}}@keyframes aiw-zoom{from{opacity:0;scale:.94}to{opacity:1;scale:1}}
.skip{position:absolute;left:-9999px;top:.5rem;z-index:100;background:var(--bg);color:var(--tx);padding:.6rem 1rem;border-radius:var(--rs);box-shadow:var(--sh2);font-weight:600}.skip:focus{left:.75rem}main{display:block}@media (prefers-reduced-motion:reduce){html{scroll-behavior:auto}*,*::before,*::after{animation:none!important;transition:none!important}}@media (prefers-contrast:more){:root{--bd:color-mix(in srgb,var(--tx) 50%,transparent)}.sub,.muted{color:var(--tx)}}@media print{.nav,.burger,.aiw-badge,.social{display:none!important}.blk{padding-block:1.5rem}}`;

/* v2 layouts: bento, booking, arch and marquee heroes; menus, tabs and lists; steps; spotlight reviews; hours; offers; action bar. */
const V2_CSS = `.ic{width:1.1em;height:1.1em;flex:none;vertical-align:-.15em}.ic.big{width:2.4rem;height:2.4rem}.info i .ic{width:1.15rem;height:1.15rem;color:var(--pt)}.sr-only{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
.pill{display:inline-flex;align-items:center;font:650 .72rem/1 var(--fb);padding:.42em .72em;border-radius:999px;background:color-mix(in srgb,var(--a) 22%,transparent);color:var(--tx);white-space:nowrap}.chips{display:flex;flex-wrap:wrap;gap:.4rem;margin-top:.45rem}.dur{display:inline-flex;align-items:center;gap:.3em;font-size:.84rem;color:var(--mu)}.row-b{display:flex;justify-content:space-between;align-items:baseline;gap:.75rem}.fine{font-size:.85rem;color:var(--mu);margin:.25rem 0 0}.err{padding:.85rem 1.1rem;border-radius:var(--rs);background:color-mix(in srgb,#DC2626 12%,transparent);border:1px solid color-mix(in srgb,#DC2626 45%,transparent);font-weight:600;margin:0}
.form select{font:inherit;color:var(--tx);background:var(--bg);border:1px solid var(--bd);border-radius:var(--rs);padding:.8rem .95rem;width:100%}.form select:focus{outline:none;border-color:var(--p);box-shadow:0 0 0 4px color-mix(in srgb,var(--p) 18%,transparent)}.form h3{margin:0 0 .25rem}.btn-sm{min-height:2.45rem;padding:.5em 1.1em;font-size:.92rem}
.bento{display:grid;grid-template-columns:1.15fr .85fr;grid-auto-rows:minmax(7.2rem,auto);gap:.9rem}.bt{border-radius:var(--r);padding:1.1rem 1.2rem;background:var(--sf);border:1px solid var(--bd);display:flex;flex-direction:column;justify-content:flex-end;gap:.2rem;min-width:0}.bt b{font:var(--fhw) clamp(1.35rem,1.1rem + 1vw,2rem)/1.1 var(--fh)}.bt span{color:var(--mu);font-size:.9rem}.bt-img{grid-row:span 3;padding:0;overflow:hidden;min-height:21rem;box-shadow:var(--sh)}.bt-img img{width:100%;height:100%;object-fit:cover}.bt-b{background:linear-gradient(135deg,var(--g1),var(--g2));color:var(--on-g);border:0}.bt-b span{color:inherit;opacity:.86}.bt-c .ic{width:1.6rem;height:1.6rem;color:var(--pt);margin-bottom:auto}@container (max-width:600px){.bento{grid-template-columns:1fr 1fr}.bt-img{grid-column:1/-1;grid-row:auto;min-height:15rem}}
.hero-form .form{box-shadow:var(--sh)}.arch-wrap{position:relative;max-width:30rem;width:100%;margin-inline:auto}.arch{aspect-ratio:3/4;border-radius:999px 999px var(--r) var(--r);overflow:hidden;box-shadow:var(--sh);background:var(--sf)}.arch img{width:100%;height:100%;object-fit:cover}.arch-badge{position:absolute;left:-.75rem;bottom:2rem;display:grid;gap:.15rem;padding:.9rem 1.15rem}.arch-badge b{font:var(--fhw) 1.5rem/1 var(--fh)}.arch-badge span{color:var(--mu);font-size:.88rem}@container (max-width:600px){.arch-badge{left:.5rem}}
.hero-marquee{overflow:clip;isolation:isolate}.hero-marquee h1{font-size:clamp(2.7rem,1.4rem + 6vw,6.4rem);max-width:16ch;margin-inline:auto}.mq-copy{position:relative}
.mq{overflow:hidden;-webkit-mask-image:linear-gradient(90deg,transparent,#000 7%,#000 93%,transparent);mask-image:linear-gradient(90deg,transparent,#000 7%,#000 93%,transparent)}.mq-in{display:flex;width:max-content;gap:2.75rem;animation:aiw-mq 40s linear infinite}.mq:hover .mq-in{animation-play-state:paused}.mq-in>span{display:inline-flex;align-items:center;gap:2.75rem;font:var(--fhw) clamp(1.2rem,1rem + 1.3vw,2.1rem)/1.2 var(--fh);white-space:nowrap}.mq-in>span::after{content:"✦";color:var(--a);font-size:.65em}.mq-hero{margin-top:clamp(2.5rem,2rem + 2vw,4rem)}.mq-band .mq-in>span{font-size:clamp(1.05rem,.95rem + .7vw,1.5rem)}.sp-slow .mq-in{animation-duration:65s}.sp-fast .mq-in{animation-duration:22s}:is(.bg-primary,.bg-gradient,.bg-dark) .mq-in>span::after{color:inherit;opacity:.7}@keyframes aiw-mq{to{transform:translateX(-50%)}}
.mq-cards .mq-in{gap:1.25rem;animation-duration:70s;padding-block:.5rem}.mq-cards .quote{width:min(22rem,82vw);flex:none}.mq-dup{display:flex;gap:1.25rem}
@media (prefers-reduced-motion:reduce){.mq-in{flex-wrap:wrap;width:auto;justify-content:center;row-gap:1rem}.mq-in>span.d,.mq-dup{display:none}.mq{-webkit-mask-image:none;mask-image:none}}
.steps{list-style:none;padding:0;margin:0;display:grid;gap:1.6rem 1.25rem;grid-template-columns:repeat(auto-fit,minmax(min(100%,220px),1fr))}.step{position:relative;padding-top:3.5rem}.step .num{position:absolute;top:0;left:0;display:grid;place-items:center;width:2.7rem;height:2.7rem;border-radius:50%;font:800 1rem/1 var(--fh);color:var(--on-g);background:linear-gradient(135deg,var(--g1),var(--g2))}.step::before{content:"";position:absolute;top:1.33rem;left:3.2rem;right:-.6rem;height:2px;background:linear-gradient(90deg,color-mix(in srgb,var(--p) 60%,transparent),transparent)}.step:last-child::before{display:none}.step h3{margin:0 0 .35rem}.step p{color:var(--mu);margin:0}
.feat-list{display:grid;gap:1.5rem 2.5rem;grid-template-columns:repeat(auto-fit,minmax(min(100%,320px),1fr))}.feat-row{display:flex;gap:1rem;align-items:flex-start}.feat-row .ico{margin:0;flex:none}.feat-row h3{margin:.15rem 0 .3rem}.feat-row p{margin:0;color:var(--mu)}
.bento-grid{display:grid;gap:clamp(1rem,.8rem + 1vw,1.6rem);grid-template-columns:repeat(auto-fit,minmax(min(100%,240px),1fr))}@container (min-width:900px){.bento-grid{grid-template-columns:repeat(4,1fr)}.card.feat-big,.st-glass .card.feat-big{grid-column:span 2;grid-row:span 2;display:flex;flex-direction:column;justify-content:flex-end;background:linear-gradient(135deg,var(--g1),var(--g2));color:var(--on-g);border:0;backdrop-filter:none;-webkit-backdrop-filter:none}.feat-big p{color:inherit!important;opacity:.88}.feat-big .ico{background:rgb(255 255 255/.18);width:3.6rem;height:3.6rem;font-size:1.7rem}.feat-big h3{font-size:clamp(1.4rem,1.1rem + 1vw,2rem)}}
.menu-cols{display:grid;gap:2.25rem 3.5rem;grid-template-columns:repeat(auto-fit,minmax(min(100%,380px),1fr));text-align:left}.mcat{display:inline-block;font-size:1.12rem;padding-bottom:.5rem;border-bottom:2px solid var(--p);margin-bottom:.35rem}.menu{list-style:none;margin:0;padding:0;display:grid}.menu li{padding:.85rem 0;border-bottom:1px dashed var(--bd)}.mrow{display:flex;align-items:baseline;gap:.6rem}.mt{display:inline-flex;align-items:center;gap:.5rem;flex-wrap:wrap;min-width:0}.mt b{font-weight:650}.dots{flex:1;min-width:1.5rem;border-bottom:2px dotted color-mix(in srgb,var(--mu) 45%,transparent);transform:translateY(-.3em)}.mrow .price{font-size:1.05rem;white-space:nowrap}.md{margin:.25rem 0 0;color:var(--mu);font-size:.93rem}
.stabs{display:grid;gap:1.5rem;text-align:left}.stabs .tr{position:absolute;opacity:0;pointer-events:none}.tl{display:flex;flex-wrap:wrap;gap:.5rem}.al-center .tl{justify-content:center}.tl label{cursor:pointer;padding:.6rem 1.15rem;border-radius:999px;border:1px solid var(--bd);font-weight:600;background:var(--bg);color:var(--tx)}.tp>div{display:none}.tr:nth-of-type(1):checked~.tp>div:nth-child(1),.tr:nth-of-type(2):checked~.tp>div:nth-child(2),.tr:nth-of-type(3):checked~.tp>div:nth-child(3),.tr:nth-of-type(4):checked~.tp>div:nth-child(4),.tr:nth-of-type(5):checked~.tp>div:nth-child(5),.tr:nth-of-type(6):checked~.tp>div:nth-child(6),.tr:nth-of-type(7):checked~.tp>div:nth-child(7),.tr:nth-of-type(8):checked~.tp>div:nth-child(8){display:grid} .tr:nth-of-type(1):checked~.tl label:nth-child(1),.tr:nth-of-type(2):checked~.tl label:nth-child(2),.tr:nth-of-type(3):checked~.tl label:nth-child(3),.tr:nth-of-type(4):checked~.tl label:nth-child(4),.tr:nth-of-type(5):checked~.tl label:nth-child(5),.tr:nth-of-type(6):checked~.tl label:nth-child(6),.tr:nth-of-type(7):checked~.tl label:nth-child(7),.tr:nth-of-type(8):checked~.tl label:nth-child(8){background:var(--p);color:var(--on-p);border-color:var(--p)} .tr:nth-of-type(1):focus-visible~.tl label:nth-child(1),.tr:nth-of-type(2):focus-visible~.tl label:nth-child(2),.tr:nth-of-type(3):focus-visible~.tl label:nth-child(3),.tr:nth-of-type(4):focus-visible~.tl label:nth-child(4),.tr:nth-of-type(5):focus-visible~.tl label:nth-child(5),.tr:nth-of-type(6):focus-visible~.tl label:nth-child(6),.tr:nth-of-type(7):focus-visible~.tl label:nth-child(7),.tr:nth-of-type(8):focus-visible~.tl label:nth-child(8){outline:3px solid color-mix(in srgb,var(--p) 55%,transparent);outline-offset:2px}
.svc-c{display:flex;flex-direction:column;gap:.35rem}.svc-c h3,.svc-c p{margin:0}.svc-c p{color:var(--mu)}.svc .media{position:relative}.svc .row-b{margin-top:auto;padding-top:.35rem}
.slist{display:grid;gap:.9rem;text-align:left}.srow{display:flex;align-items:center;gap:1.1rem}.srow .grow{flex:1;min-width:0}.srow h3{margin:0 0 .2rem}.srow p{margin:0;color:var(--mu)}.sico{display:grid;place-items:center;flex:none;width:3rem;height:3rem;border-radius:calc(var(--r)*.8);background:color-mix(in srgb,var(--p) 12%,transparent);color:var(--pt)}.sico .ic{width:1.45rem;height:1.45rem}.srow .meta{display:flex;flex-direction:column;align-items:flex-end;gap:.5rem;text-align:right}@container (max-width:560px){.srow{flex-wrap:wrap}.srow .meta{flex-direction:row;align-items:center;justify-content:space-between;width:100%}}
.gal.bento{grid-template-columns:repeat(4,1fr);grid-auto-rows:minmax(9rem,14vw)}.gal.bento figure{aspect-ratio:auto}.gal.bento figure:nth-child(6n+1){grid-column:span 2;grid-row:span 2}.gal.bento figure:nth-child(6n+4){grid-row:span 2}@container (max-width:700px){.gal.bento{grid-template-columns:repeat(2,1fr);grid-auto-rows:10rem}}.gal.strip{display:grid;grid-template-columns:none;grid-auto-flow:column;grid-auto-columns:min(78%,320px);overflow-x:auto;scroll-snap-type:x mandatory;padding-bottom:.6rem;scrollbar-width:thin}.gal.strip figure{aspect-ratio:3/4;scroll-snap-align:start}
.rsum{display:flex;flex-wrap:wrap;align-items:center;justify-content:center;gap:.5rem 1rem;margin:0 auto 2rem}.rsum b{font:800 clamp(2rem,1.6rem + 1.6vw,3rem)/1 var(--fh)}.spot{display:grid;gap:1.25rem;text-align:left}@container (min-width:900px){.spot{grid-template-columns:.75fr 1.45fr}.spot-m{grid-column:1/-1}}.spot-r{display:grid;place-items:center}.spot-r .rsum{flex-direction:column;margin:0;text-align:center}.spot-big blockquote{font:var(--fhw) clamp(1.15rem,1rem + .7vw,1.55rem)/1.45 var(--fh)}.spot-m{display:grid;gap:1.25rem;grid-template-columns:repeat(auto-fit,minmax(min(100%,280px),1fr))}
.st-band{border-block:1px solid var(--bd);padding-block:1.6rem}.st-band .stat+.stat{border-left:1px solid var(--bd)}@container (max-width:640px){.st-band .stat+.stat{border-left:0}}.stats .stat.card{padding:1.6rem 1.25rem}
.team p.bio{color:var(--mu);font-size:.9rem;margin:.5rem 0 0}.team .chips{justify-content:center}.member{display:flex;gap:1.1rem;align-items:flex-start}.member img{width:5rem;height:5rem;border-radius:calc(var(--r)*.8);object-fit:cover;flex:none}.member b{display:block;font-size:1.1rem}.member p{margin:.5rem 0 0;color:var(--mu);font-size:.95rem}
.box-split{display:grid;gap:2rem;align-items:center;text-align:left}@container (min-width:820px){.box-split{grid-template-columns:1.25fr .75fr}}.box-split .media{aspect-ratio:4/3;box-shadow:none}.cta .box-split .btns{justify-content:flex-start}.cta .box-split .sub{margin-inline:0}.band{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:1.5rem}.band :is(h1,h2){margin:0 0 .3rem}.band .sub{margin:0;opacity:.88;color:inherit}.band .btns{margin:0}
.hours{display:grid;padding:.4rem 1.5rem}.hrow{display:flex;justify-content:space-between;gap:1rem;padding:.85rem 0;border-bottom:1px solid var(--bd)}.hrow:last-of-type{border-bottom:0}.hrow b{font-weight:650;text-align:right}.hours .fine{padding:.75rem 0 .6rem;border-top:1px dashed var(--bd);margin:0}
.coupon{display:grid;gap:1.5rem;align-items:center;border:2px dashed color-mix(in srgb,var(--p) 55%,transparent);border-radius:calc(var(--r)*1.2);padding:clamp(1.5rem,1.2rem + 2vw,2.75rem);background:color-mix(in srgb,var(--p) 6%,var(--bg));text-align:left}@container (min-width:760px){.coupon{grid-template-columns:1.6fr 1fr}}.coupon :is(h1,h2){font-size:clamp(1.5rem,1.2rem + 1.4vw,2.3rem)}.cp-r{display:grid;justify-items:center;gap:.9rem;text-align:center}.cp-r .ic.big{color:var(--pt)}.cp-r .btns,.cp-r .btn{margin:0}.code{display:inline-block;font:800 1.25rem/1 var(--fb);letter-spacing:.14em;padding:.75rem 1.2rem;border:2px solid var(--p);border-radius:var(--rs);background:var(--bg);color:var(--pt)}.offer-band{display:flex;flex-wrap:wrap;align-items:center;gap:.8rem 1.25rem;padding:1rem 1.25rem;border-radius:var(--r);background:color-mix(in srgb,var(--a) 16%,var(--bg));border:1px solid color-mix(in srgb,var(--a) 42%,transparent);text-align:left}.offer-band .grow{flex:1;min-width:12rem;display:grid;gap:.15rem}.offer-band>.ic{width:1.6rem;height:1.6rem;color:var(--pt)}.offer-band .muted{color:var(--tx)}.offer-band .code{font-size:1rem;padding:.5rem .8rem}
.ann{background:var(--tx);color:var(--bg);font-size:.88rem;text-align:center;padding:.55rem 0}.ann a{color:inherit;font-weight:700;text-underline-offset:.2em}
.abar{display:none}@media (max-width:640px){.abar{position:fixed;left:0;right:0;bottom:0;z-index:80;display:grid;grid-auto-flow:column;grid-auto-columns:1fr;gap:.5rem;padding:.55rem .75rem calc(.55rem + env(safe-area-inset-bottom));background:color-mix(in srgb,var(--bg) 93%,transparent);-webkit-backdrop-filter:blur(12px);backdrop-filter:blur(12px);border-top:1px solid var(--bd)}.abar a{display:flex;align-items:center;justify-content:center;gap:.4rem;min-height:2.9rem;border-radius:var(--rs);font-weight:650;font-size:.95rem;text-decoration:none;border:1px solid var(--bd);color:var(--tx);background:var(--bg)}.abar a.pri{background:var(--p);color:var(--on-p);border-color:var(--p)}body.has-abar{padding-bottom:calc(4.4rem + env(safe-area-inset-bottom))}body.has-abar .aiw-badge{bottom:calc(4.9rem + env(safe-area-inset-bottom))}body.has-abar .aiw-wa{display:none!important}}
@media print{.abar,.ann,.mq{display:none!important}}`;

/** Extra CSS used only inside the editor preview (selection outlines are toggled by the editor). */
export const PREVIEW_CSS = `[data-bid]{transition:outline-color .12s}.aiw-hov{outline:2px dashed rgb(99 102 241/.7)!important;outline-offset:-2px}.aiw-sel{outline:2px solid #6366F1!important;outline-offset:-2px}[data-edit]{cursor:text}[contenteditable]:not([contenteditable=false]){outline:2px solid #22C55E!important;outline-offset:2px;border-radius:4px;cursor:text}a,button{pointer-events:auto}.an-fade,.an-rise,.an-zoom{animation:none!important}.mq-in{animation:none!important;flex-wrap:wrap;width:auto;justify-content:center;row-gap:1rem}.mq-in>span.d,.mq-dup{display:none}.is-sample{position:relative;outline:2px dashed #D97706;outline-offset:-4px}.aiw-drag{position:absolute;z-index:2147483000;display:none;font:600 12px/1 system-ui,sans-serif;color:#fff;background:#6366F1;border:0;border-radius:8px;padding:7px 10px;cursor:grab;box-shadow:0 4px 14px rgb(15 23 42/.25);touch-action:none}.aiw-drag:focus-visible{outline:3px solid #A5B4FC;outline-offset:2px}.aiw-dragging,.aiw-dragging *{cursor:grabbing!important;user-select:none}.aiw-drop{position:absolute;left:0;right:0;height:4px;background:#6366F1;box-shadow:0 0 0 3px rgb(99 102 241/.25);z-index:2147482999;display:none;pointer-events:none}.is-sample::after{content:"Sample content · hidden on your live site until you confirm it";position:absolute;top:8px;right:8px;z-index:5;font:600 11px/1.3 system-ui,sans-serif;background:#FEF3C7;color:#78350F;border:1px solid #F59E0B;border-radius:6px;padding:4px 8px;pointer-events:none;max-width:70%}`;
