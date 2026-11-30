import type { Theme, ThemeColors } from './types';
import { rng, esc } from './util';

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

function vars(c: ThemeColors) {
  const muted = ensureContrast(c.muted, c.bg, 4.5);
  return `--p:${c.primary};--s:${c.secondary};--a:${c.accent};--bg:${c.bg};--sf:${c.surface};--tx:${c.text};--mu:${muted};--on-p:${onColor(c.primary)};--on-a:${onColor(c.accent)};--bd:${mix(c.bg, c.text, 0.13)};`;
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
export function artUri(seed: string, c: ThemeColors, kind: 'hero' | 'card' | 'square' | 'portrait' = 'card'): string {
  const r = rng(seed);
  const [w, h] = kind === 'hero' ? [1200, 900] : kind === 'square' ? [800, 800] : kind === 'portrait' ? [720, 900] : [1200, 800];
  const cols = [c.accent, c.secondary, c.primary, c.surface, '#FFFFFF'];
  const blobs = cols
    .map((col, i) => `<circle cx="${(r() * w) | 0}" cy="${(r() * h) | 0}" r="${(h * (0.18 + r() * 0.32)) | 0}" fill="${col}" opacity="${(i === 4 ? 0.35 : 0.55 + r() * 0.4).toFixed(2)}"/>`)
    .join('');
  const shapes = Array.from({ length: 3 }, () => {
    const x = (r() * w) | 0, y = (r() * h) | 0, s = (40 + r() * 120) | 0;
    return r() > 0.5
      ? `<rect x="${x}" y="${y}" width="${s}" height="${s}" rx="${(s / 4) | 0}" fill="#FFFFFF" opacity=".16" transform="rotate(${(r() * 40 - 20) | 0} ${x} ${y})"/>`
      : `<circle cx="${x}" cy="${y}" r="${(s / 2) | 0}" fill="none" stroke="#FFFFFF" stroke-width="3" opacity=".3"/>`;
  }).join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" preserveAspectRatio="xMidYMid slice"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${c.primary}"/><stop offset="1" stop-color="${c.secondary}"/></linearGradient><filter id="b" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="${(h / 10) | 0}"/></filter><pattern id="d" width="26" height="26" patternUnits="userSpaceOnUse"><circle cx="2" cy="2" r="1.3" fill="#FFFFFF" opacity=".22"/></pattern></defs><rect width="100%" height="100%" fill="url(#g)"/><g filter="url(#b)">${blobs}</g><rect width="100%" height="100%" fill="url(#d)"/>${shapes}</svg>`;
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
}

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
  return root + auto + BASE_CSS;
}

/* Static part of the stylesheet. Fluid type (clamp), container queries, dvh, safe areas,
   foldables, reduced motion, high contrast and scroll-driven animations. */
const BASE_CSS = `*,*::before,*::after{box-sizing:border-box}html{-webkit-text-size-adjust:100%;text-size-adjust:100%;scroll-behavior:smooth;scroll-padding-top:5.5rem}body{margin:0;background:var(--bg);color:var(--tx);font-family:var(--fb);font-size:clamp(1rem,.95rem + .25vw,1.0625rem);line-height:1.65;-webkit-font-smoothing:antialiased;overflow-x:clip}img,svg,video,iframe{max-width:100%;display:block}img{height:auto}a{color:var(--p);text-underline-offset:.2em}h1,h2,h3,h4{font-family:var(--fh);font-weight:var(--fhw);line-height:1.12;letter-spacing:-.015em;margin:0 0 .55em;text-wrap:balance}h1{font-size:clamp(2.3rem,1.5rem + 3.8vw,4.6rem)}h2{font-size:clamp(1.75rem,1.3rem + 2vw,3rem)}h3{font-size:clamp(1.12rem,1.05rem + .45vw,1.38rem)}p{margin:0 0 1em;text-wrap:pretty}:focus-visible{outline:3px solid color-mix(in srgb,var(--p) 55%,transparent);outline-offset:3px}
.wrap{width:min(100% - 2.5rem,1180px);margin-inline:auto}.w-narrow{width:min(100% - 2.5rem,780px)}.w-wide{width:min(100% - 2.5rem,1380px)}.w-full{width:100%}
.blk{position:relative;container-type:inline-size;padding-block:calc(var(--py,5.5rem)*var(--sp))}.py-none{--py:0rem}.py-s{--py:2.75rem}.py-m{--py:4.75rem}.py-l{--py:6.25rem}.py-xl{--py:9rem}
.bg-surface{background:var(--sf);--cardbg:var(--bg)}.bg-primary{background:var(--p);color:var(--on-p)}.bg-dark{background:#0B0D12;color:#EEF1F6;--bd:rgb(255 255 255/.12);--mu:#B4BCCB;--tx:#EEF1F6;--cardbg:rgb(255 255 255/.05)}.bg-gradient{background:linear-gradient(135deg,var(--p),var(--s));color:var(--on-p)}.bg-image{background-size:cover;background-position:center;color:#fff;isolation:isolate}.bg-image::before{content:"";position:absolute;inset:0;z-index:-1;background:linear-gradient(180deg,rgb(5 8 15/.62),rgb(5 8 15/.4))}
:is(.bg-primary,.bg-gradient,.bg-image){--bd:rgb(255 255 255/.24);--cardbg:rgb(255 255 255/.12);--tx:currentColor}:is(.bg-primary,.bg-gradient,.bg-dark,.bg-image) :is(.sub,.muted,.feat p,.ans){color:inherit;opacity:.86}:is(.bg-primary,.bg-gradient,.bg-image) .eyebrow{background:rgb(255 255 255/.16);color:inherit}:is(.bg-primary,.bg-gradient) .btn:not(.ghost){background:var(--bg);color:var(--p);border-color:var(--bg)}:is(.bg-primary,.bg-gradient,.bg-image,.bg-dark) .btn.ghost{color:inherit;border-color:currentColor}:is(.bg-primary,.bg-gradient,.bg-image) .price{color:inherit}
.al-center{text-align:center}.al-center :is(.sub,.head){margin-inline:auto}.al-center .btns{justify-content:center}.head{max-width:760px;margin-bottom:clamp(2rem,1.5rem + 2vw,3.25rem)}.head>:last-child{margin-bottom:0}
.eyebrow{display:inline-flex;align-items:center;gap:.5em;font:700 .74rem/1 var(--fb);letter-spacing:.14em;text-transform:uppercase;color:var(--p);background:color-mix(in srgb,var(--p) 11%,transparent);padding:.62em 1em;border-radius:999px;margin-bottom:1.1rem}.sub{font-size:clamp(1.02rem,.98rem + .3vw,1.2rem);color:var(--mu);max-width:64ch}.muted{color:var(--mu)}
.btns{display:flex;flex-wrap:wrap;gap:.8rem;margin-top:1.9rem}.btn{display:inline-flex;align-items:center;justify-content:center;gap:.55em;min-height:3rem;padding:.8em 1.55em;border-radius:var(--rb,var(--rs));border:2px solid var(--p);background:var(--p);color:var(--on-p);font:650 1rem/1.1 var(--fb);text-decoration:none;cursor:pointer;transition:transform .18s ease,box-shadow .18s ease,filter .18s}.btn:hover{transform:translateY(-2px);box-shadow:var(--sh2);filter:saturate(1.1)}.btn.ghost{background:transparent;color:var(--p)}.bs-outline .btn:not(.ghost){background:transparent;color:var(--p)}.bs-pill{--rb:999px}.bs-gradient .btn:not(.ghost){background:linear-gradient(135deg,var(--p),var(--s));border-color:transparent;color:var(--on-p)}
.card{position:relative;background:var(--cardbg,var(--sf));border:1px solid var(--bd);border-radius:var(--r);padding:clamp(1.25rem,1rem + 1vw,1.9rem);box-shadow:var(--sh2)}.st-glass .card{background:color-mix(in srgb,var(--cardbg,var(--sf)) 72%,transparent);backdrop-filter:blur(14px) saturate(1.4);-webkit-backdrop-filter:blur(14px) saturate(1.4)}
.grid{display:grid;gap:clamp(1rem,.8rem + 1vw,1.6rem);grid-template-columns:repeat(auto-fit,minmax(min(100%,var(--min,250px)),1fr))}.ico{display:grid;place-items:center;width:3.1rem;height:3.1rem;border-radius:calc(var(--r)*.8);background:color-mix(in srgb,var(--p) 13%,transparent);font-size:1.45rem;margin-bottom:1rem}
.media{border-radius:var(--r);overflow:hidden;background:var(--sf);box-shadow:var(--sh)}.media img{width:100%;height:100%;object-fit:cover}
.nav{position:sticky;top:0;z-index:60;padding-top:env(safe-area-inset-top);background:color-mix(in srgb,var(--bg) 84%,transparent);backdrop-filter:saturate(1.7) blur(14px);-webkit-backdrop-filter:saturate(1.7) blur(14px);border-bottom:1px solid var(--bd)}.nav-static{position:relative}.navin{display:flex;align-items:center;gap:1.25rem;min-height:4.25rem;padding-inline:env(safe-area-inset-left) env(safe-area-inset-right)}.brand{display:flex;align-items:center;gap:.6rem;font:var(--fhw) 1.22rem/1 var(--fh);color:var(--tx);text-decoration:none;margin-right:auto}.brand img{height:2.25rem;width:auto}.brand .dot{width:.7rem;height:.7rem;border-radius:50%;background:linear-gradient(135deg,var(--p),var(--a))}.links{display:flex;align-items:center;gap:.3rem}.links a{color:var(--tx);text-decoration:none;font-weight:550;padding:.55rem .8rem;border-radius:var(--rs)}.links a:hover,.links a[aria-current]{color:var(--p);background:color-mix(in srgb,var(--p) 9%,transparent)}.links a.btn{color:var(--on-p);background:var(--p);margin-left:.4rem;min-height:2.6rem;padding:.6em 1.15em}.bs-outline .links a.btn{background:transparent;color:var(--p)}.bs-gradient .links a.btn{background:linear-gradient(135deg,var(--p),var(--s))}.nt{position:absolute;opacity:0;width:1px;height:1px}.burger{display:none;width:2.75rem;height:2.75rem;border-radius:var(--rs);border:1px solid var(--bd);place-items:center;cursor:pointer}.burger i,.burger i::before,.burger i::after{display:block;width:1.15rem;height:2px;background:var(--tx);border-radius:2px;position:relative;transition:.2s}.burger i::before,.burger i::after{content:"";position:absolute;left:0}.burger i::before{top:-6px}.burger i::after{top:6px}
@media (max-width:820px){.burger{display:grid}.links{position:absolute;inset:100% 0 auto;flex-direction:column;align-items:stretch;padding:.75rem 1.25rem 1.25rem;background:var(--bg);border-bottom:1px solid var(--bd);box-shadow:var(--sh);display:none}.nt:checked~.links{display:flex}.nt:focus-visible+.burger{outline:3px solid color-mix(in srgb,var(--p) 55%,transparent)}.links a.btn{margin:.5rem 0 0}.nt:checked+.burger i{background:transparent}.nt:checked+.burger i::before{top:0;transform:rotate(45deg)}.nt:checked+.burger i::after{top:0;transform:rotate(-45deg)}}
.hero h1{margin-bottom:.4em}.hero .sub{font-size:clamp(1.08rem,1rem + .45vw,1.32rem)}.hero-img{border-radius:calc(var(--r)*1.4);overflow:hidden;box-shadow:var(--sh);aspect-ratio:16/9;background:var(--sf)}.hero-img img{width:100%;height:100%;object-fit:cover}.hero-centered .hero-img{margin-top:clamp(2.5rem,2rem + 2vw,4rem)}.split{display:grid;gap:clamp(2rem,1.5rem + 3vw,4.5rem);align-items:center}@container (min-width:860px){.split{grid-template-columns:1.05fr .95fr}.split.rev>:first-child{order:2}}@media (horizontal-viewport-segments:2){.split{grid-template-columns:1fr 1fr}}.hero-split .hero-img{aspect-ratio:1/1.05}
.hero-cover{min-height:min(88dvh,880px);display:grid;align-items:center;color:#fff;isolation:isolate}.hero-cover .bgimg{position:absolute;inset:0;z-index:-2}.hero-cover .bgimg img{width:100%;height:100%;object-fit:cover}.hero-cover::after{content:"";position:absolute;inset:0;z-index:-1;background:linear-gradient(110deg,rgb(5 8 15/.8),rgb(5 8 15/.3))}.hero-cover .sub,.hero-cover .trust{color:rgb(255 255 255/.88)}.hero-cover .trust b{color:#fff}.hero-cover .eyebrow{background:rgb(255 255 255/.14);color:#fff}.hero-cover .btn.ghost{color:#fff;border-color:rgb(255 255 255/.7)}.hero-cover h1{max-width:18ch}
.hero-minimal{isolation:isolate;overflow:clip}.hero-minimal h1{font-size:clamp(2.6rem,1.4rem + 5.4vw,6rem);max-width:15ch}.blob{position:absolute;width:44rem;aspect-ratio:1;right:-14rem;top:-16rem;background:radial-gradient(closest-side,color-mix(in srgb,var(--a) 42%,transparent),transparent);z-index:-1;pointer-events:none}.blob.b2{left:-18rem;right:auto;top:auto;bottom:-22rem;background:radial-gradient(closest-side,color-mix(in srgb,var(--p) 30%,transparent),transparent)}
.trust{display:flex;flex-wrap:wrap;gap:1.25rem 2.25rem;margin-top:2.25rem;color:var(--mu);font-size:.92rem}.trust b{color:var(--tx);font:var(--fhw) 1.3rem/1.2 var(--fh);display:block}.al-center .trust{justify-content:center}
.feat h3{margin-bottom:.35em}.feat p{color:var(--mu);margin:0}.svc{padding:0;overflow:hidden;display:flex;flex-direction:column}.svc .media{border-radius:0;box-shadow:none;aspect-ratio:16/10}.svc .body{padding:1.25rem 1.4rem 1.5rem;display:flex;flex-direction:column;gap:.4rem;flex:1}.svc .body h3,.svc .body p{margin:0}.svc .body p{color:var(--mu)}.price{font:700 1.15rem/1.2 var(--fh);color:var(--p)}.price s{color:var(--mu);font-weight:400;font-size:.85em;margin-left:.35em}
.points{list-style:none;padding:0;margin:1.25rem 0 0;display:grid;gap:.6rem}.points li{display:flex;gap:.65rem;align-items:flex-start}.points li::before{content:"✓";flex:none;display:grid;place-items:center;width:1.45rem;height:1.45rem;border-radius:50%;background:color-mix(in srgb,var(--p) 14%,transparent);color:var(--p);font-weight:800;font-size:.8rem;margin-top:.15rem}.prose>:last-child{margin-bottom:0}.prose ul,.prose ol{padding-left:1.2rem}.prose blockquote{margin:1.2rem 0;padding:.2rem 0 .2rem 1rem;border-left:3px solid var(--p);color:var(--mu)}.about .media{aspect-ratio:4/3.6}
.gal{display:grid;gap:.9rem;grid-template-columns:repeat(auto-fill,minmax(min(100%,220px),1fr))}.gal figure{margin:0;border-radius:var(--r);overflow:hidden;position:relative;aspect-ratio:1;background:var(--sf)}.gal img{width:100%;height:100%;object-fit:cover;transition:transform .5s ease}.gal figure:hover img{transform:scale(1.05)}.gal figcaption{position:absolute;inset:auto 0 0;padding:1.6rem .9rem .7rem;color:#fff;font-size:.9rem;background:linear-gradient(transparent,rgb(0 0 0/.66))}.gal.masonry{display:block;columns:3 240px;column-gap:.9rem}.gal.masonry figure{margin-bottom:.9rem;break-inside:avoid}.gal.masonry figure:nth-child(3n+1){aspect-ratio:3/4}.gal.masonry figure:nth-child(3n){aspect-ratio:4/3}
.quote{display:flex;flex-direction:column;gap:1rem}.quote blockquote{margin:0;font-size:1.04rem}.stars{color:#F5A524;letter-spacing:.12em}.who{display:flex;align-items:center;gap:.75rem;margin-top:auto}.who img{width:2.75rem;height:2.75rem;border-radius:50%;object-fit:cover}.who b{display:block;line-height:1.2}.who span{color:var(--mu);font-size:.9rem}
.plans{--min:240px;align-items:stretch}.plan{display:flex;flex-direction:column;gap:.9rem}.plan h3{margin:0}.plan .amt{font:800 clamp(2rem,1.6rem + 1.5vw,2.75rem)/1 var(--fh)}.plan .amt small{font:500 .95rem var(--fb);color:var(--mu)}.plan ul{list-style:none;padding:0;margin:0 0 .5rem;display:grid;gap:.55rem}.plan li::before{content:"✓";color:var(--p);font-weight:800;margin-right:.55rem}.plan .btn{margin-top:auto}.plan.hot{border:2px solid var(--p);box-shadow:var(--sh)}@container (min-width:760px){.plan.hot{transform:translateY(-8px)}}.tag{position:absolute;top:-.85rem;left:50%;translate:-50% 0;background:var(--p);color:var(--on-p);font:700 .72rem/1 var(--fb);letter-spacing:.08em;text-transform:uppercase;padding:.5em .9em;border-radius:999px;white-space:nowrap}
.faq{display:grid;gap:.75rem;max-width:860px}.al-center .faq{margin-inline:auto;text-align:left}.faq details{border:1px solid var(--bd);border-radius:var(--r);background:var(--cardbg,var(--sf));padding:0 1.25rem}.faq summary{cursor:pointer;list-style:none;display:flex;justify-content:space-between;gap:1rem;padding:1.1rem 0;font-weight:650}.faq summary::-webkit-details-marker{display:none}.faq summary::after{content:"+";font-size:1.4rem;line-height:1;color:var(--p);transition:transform .2s}.faq details[open] summary::after{transform:rotate(45deg)}.ans{padding:0 0 1.1rem;color:var(--mu)}.ans>:last-child{margin-bottom:0}
.cta .box{border-radius:calc(var(--r)*1.6);padding:clamp(2rem,1.5rem + 3vw,4rem);background:linear-gradient(135deg,var(--p),var(--s));color:var(--on-p);text-align:center;position:relative;overflow:hidden;isolation:isolate}.cta .box::before{content:"";position:absolute;z-index:-1;width:30rem;aspect-ratio:1;border-radius:50%;background:radial-gradient(closest-side,rgb(255 255 255/.24),transparent);top:-12rem;right:-8rem}.cta .box .sub{color:inherit;opacity:.88;margin-inline:auto}.cta .box .btns{justify-content:center}.cta .box .btn:not(.ghost){background:var(--bg);color:var(--p);border-color:var(--bg)}.cta .box .btn.ghost{color:inherit;border-color:currentColor}
.info{display:grid;gap:1rem;margin:1.5rem 0}.info div{display:flex;gap:.8rem;align-items:flex-start}.info i{font-style:normal;flex:none;display:grid;place-items:center;width:2.4rem;height:2.4rem;border-radius:var(--rs);background:color-mix(in srgb,var(--p) 12%,transparent)}.info a{color:inherit}.map{border:0;width:100%;aspect-ratio:16/10;border-radius:var(--r);background:var(--sf);margin-top:1rem}
.form{display:grid;gap:.9rem}.form label{display:grid;gap:.35rem;font-weight:600;font-size:.92rem}.form input,.form textarea{font:inherit;color:var(--tx);background:var(--bg);border:1px solid var(--bd);border-radius:var(--rs);padding:.8rem .95rem;width:100%}.form textarea{min-height:8rem;resize:vertical}.form input:focus,.form textarea:focus{outline:none;border-color:var(--p);box-shadow:0 0 0 4px color-mix(in srgb,var(--p) 18%,transparent)}.hp{position:absolute;left:-9999px;width:1px;height:1px;overflow:hidden}.ok{padding:1rem 1.2rem;border-radius:var(--rs);background:color-mix(in srgb,#16A34A 14%,transparent);border:1px solid color-mix(in srgb,#16A34A 45%,transparent);font-weight:600}.row2{display:grid;gap:.9rem}@container (min-width:520px){.row2{grid-template-columns:1fr 1fr}}
.stats{display:grid;gap:1.25rem;grid-template-columns:repeat(auto-fit,minmax(min(100%,170px),1fr));text-align:center}.stat b{display:block;font:800 clamp(2rem,1.5rem + 2.2vw,3.25rem)/1.05 var(--fh);background:linear-gradient(135deg,var(--p),var(--s));-webkit-background-clip:text;background-clip:text;color:transparent;margin-bottom:.35rem}:is(.bg-primary,.bg-gradient,.bg-dark,.bg-image) .stat b{background:none;color:inherit}.stat span{color:var(--mu)}
.team .card{padding:0;overflow:hidden;text-align:center}.team .media{border-radius:0;box-shadow:none;aspect-ratio:1}.team .body{padding:1rem 1rem 1.3rem}.team b{display:block;font-size:1.05rem}.team span{color:var(--mu);font-size:.92rem}
.logos{display:flex;flex-wrap:wrap;justify-content:center;align-items:center;gap:1.25rem 2.75rem}.logos img{height:2.25rem;width:auto;filter:grayscale(1);opacity:.75}.logos span{font:var(--fhw) 1.25rem/1 var(--fh);color:var(--mu);opacity:.85}
.video{aspect-ratio:16/9;border-radius:var(--r);overflow:hidden;box-shadow:var(--sh);background:#000}.video iframe{width:100%;height:100%;border:0}
.prod .media{aspect-ratio:1}.prod .btn{margin-top:auto;width:100%}.badge{position:absolute;z-index:1;top:.8rem;left:.8rem;background:var(--a);color:var(--on-a);font:700 .72rem/1 var(--fb);padding:.45em .7em;border-radius:999px}
.nl form{display:flex;flex-wrap:wrap;gap:.6rem;max-width:540px;margin:1.5rem auto 0}.nl input{flex:1 1 220px;font:inherit;padding:.8rem 1rem;border-radius:var(--rs);border:1px solid var(--bd);background:var(--bg);color:var(--tx)}
.imgblk figure{margin:0}.imgblk img{border-radius:var(--r);margin-inline:auto}.imgblk figcaption{text-align:center;color:var(--mu);font-size:.9rem;margin-top:.6rem}.sp-s{height:1.5rem}.sp-m{height:3.5rem}.sp-l{height:6rem}.sp hr{border:0;border-top:1px solid var(--bd);margin:0;position:relative;top:50%}
.foot{padding-block:calc(4rem*var(--sp)) 0;background:var(--sf);border-top:1px solid var(--bd);padding-bottom:env(safe-area-inset-bottom)}.foot .cols{display:grid;gap:2rem;grid-template-columns:repeat(auto-fit,minmax(min(100%,200px),1fr))}.foot h4{font-size:1rem;margin-bottom:.9rem}.foot ul{list-style:none;padding:0;margin:0;display:grid;gap:.5rem}.foot a{color:var(--mu);text-decoration:none}.foot a:hover{color:var(--p)}.foot .brand{margin-bottom:.8rem}.social{display:flex;flex-wrap:wrap;gap:.5rem;margin-top:1rem}.social a{border:1px solid var(--bd);border-radius:999px;padding:.4em .85em;font-size:.85rem;color:var(--tx)}.copy{display:flex;flex-wrap:wrap;justify-content:space-between;gap:1rem;margin-top:3rem;padding-block:1.4rem;border-top:1px solid var(--bd);color:var(--mu);font-size:.88rem}
.aiw-badge{position:fixed;right:.75rem;bottom:calc(.75rem + env(safe-area-inset-bottom));z-index:70;background:#0B0D12;color:#fff;font:600 12px/1 system-ui,sans-serif;padding:.65em .9em;border-radius:999px;text-decoration:none;box-shadow:0 6px 20px -8px rgb(0 0 0/.6)}
@media (max-width:640px){.hide-m{display:none!important}}@media (min-width:641px) and (max-width:1024px){.hide-t{display:none!important}}@media (min-width:1025px){.hide-d{display:none!important}}
@supports (animation-timeline:view()){@media (prefers-reduced-motion:no-preference){.an-fade{animation:aiw-fade linear both;animation-timeline:view();animation-range:entry 0% cover 25%}.an-rise{animation:aiw-rise linear both;animation-timeline:view();animation-range:entry 0% cover 30%}.an-zoom{animation:aiw-zoom linear both;animation-timeline:view();animation-range:entry 0% cover 30%}}}@keyframes aiw-fade{from{opacity:0}to{opacity:1}}@keyframes aiw-rise{from{opacity:0;translate:0 2.5rem}to{opacity:1;translate:0 0}}@keyframes aiw-zoom{from{opacity:0;scale:.94}to{opacity:1;scale:1}}
@media (prefers-reduced-motion:reduce){html{scroll-behavior:auto}*,*::before,*::after{animation:none!important;transition:none!important}}@media (prefers-contrast:more){:root{--bd:color-mix(in srgb,var(--tx) 50%,transparent)}.sub,.muted{color:var(--tx)}}@media print{.nav,.burger,.aiw-badge,.social{display:none!important}.blk{padding-block:1.5rem}}`;

/** Extra CSS used only inside the editor preview (selection outlines are toggled by the editor). */
export const PREVIEW_CSS = `[data-bid]{transition:outline-color .12s}.aiw-hov{outline:2px dashed rgb(99 102 241/.7)!important;outline-offset:-2px}.aiw-sel{outline:2px solid #6366F1!important;outline-offset:-2px}[data-edit]{cursor:text}[contenteditable]:not([contenteditable=false]){outline:2px solid #22C55E!important;outline-offset:2px;border-radius:4px;cursor:text}a,button{pointer-events:auto}.an-fade,.an-rise,.an-zoom{animation:none!important}`;
