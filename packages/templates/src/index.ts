import { newBlock, normSite, slugify, hash32, type SiteDoc, type Block, type Business, type Theme } from '@aiw/renderer';
import { PALETTES, FONTS, STYLES, HEROES, MOODS, type Mood, type HeroVariant } from './design';
import { INDUSTRIES, INDUSTRY_MAP, GENERIC_STATS, GENERIC_TESTIMONIALS, type Industry, type ContentPack } from './industries';

export { PALETTES, FONTS, STYLES, HEROES, MOODS, INDUSTRIES, INDUSTRY_MAP };
export type { Mood, HeroVariant, Industry, ContentPack };

const PAL = Object.fromEntries(PALETTES.map((p, i) => [p.id, i]));
const FON = Object.fromEntries(FONTS.map((f, i) => [f.id, i]));
const STY = Object.fromEntries(STYLES.map((s, i) => [s.id, i]));
const IND = Object.fromEntries(INDUSTRIES.map((x, i) => [x.id, i]));

export const COUNTS = { industries: INDUSTRIES.length, palettes: PALETTES.length, fonts: FONTS.length, styles: STYLES.length, heroes: HEROES.length };
/** 30 x 48 x 30 x 8 x 4 = 1,382,400 distinct template variations. */
export const TOTAL_TEMPLATES = Object.values(COUNTS).reduce((a, b) => a * b, 1);

export interface TemplateRef { industry: string; palette: string; font: string; style: string; hero: HeroVariant }
export interface TemplateMeta extends TemplateRef {
  id: string;
  title: string;
  industryName: string;
  emoji: string;
  mood: Mood;
  colors: (typeof PALETTES)[number]['colors'];
  fonts: { heading: string; body: string; kind: string; hw?: string; bw?: string; hwt: number };
  styleName: string;
  paletteName: string;
  heroTitle: string;
}

export const templateId = (r: TemplateRef) => `${r.industry}.${r.palette}.${r.font}.${r.style}.${r.hero}`;

export function parseTemplateId(id: string): TemplateRef | null {
  const [industry, palette, font, style, hero] = String(id ?? '').split('.');
  if (IND[industry] === undefined || PAL[palette] === undefined || FON[font] === undefined || STY[style] === undefined || !HEROES.includes(hero as HeroVariant)) return null;
  return { industry, palette, font, style, hero: hero as HeroVariant };
}

export function templateMeta(r: TemplateRef): TemplateMeta {
  const ind = INDUSTRY_MAP[r.industry], pal = PALETTES[PAL[r.palette]], f = FONTS[FON[r.font]], st = STYLES[STY[r.style]];
  return {
    ...r,
    id: templateId(r),
    title: `${ind.name} · ${pal.name} · ${f.name}`,
    industryName: ind.name,
    emoji: ind.emoji,
    mood: pal.mood,
    colors: pal.colors,
    fonts: { heading: f.heading, body: f.body, kind: f.kind, hw: f.hw, bw: f.bw, hwt: f.hwt },
    styleName: st.name,
    paletteName: pal.name,
    heroTitle: ind.hero[1].replace(/\{\{name\}\}/g, ind.name).replace(/\{\{city\}\}/g, 'your city'),
  };
}

const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);
/** murmur3 finaliser: spreads FNV hash bits so nearby seeds give different picks. */
const fmix = (x: number) => {
  x ^= x >>> 16; x = Math.imul(x, 0x85ebca6b); x ^= x >>> 13; x = Math.imul(x, 0xc2b2ae35); x ^= x >>> 16;
  return x >>> 0;
};

export interface ListQuery { industry?: string; mood?: string; fontKind?: string; style?: string; hero?: string; page?: number; pageSize?: number; seed?: string }

/** Lists the template space without storing it: filters shrink each dimension, a coprime stride spreads results. */
export function listTemplates(q: ListQuery = {}) {
  const inds = q.industry ? INDUSTRIES.filter((i) => i.id === q.industry) : INDUSTRIES;
  const pals = q.mood ? PALETTES.filter((p) => p.mood === q.mood) : PALETTES;
  const fonts = q.fontKind ? FONTS.filter((f) => f.kind === q.fontKind) : FONTS;
  const styles = q.style ? STYLES.filter((s) => s.id === q.style) : STYLES;
  const heroes = q.hero ? HEROES.filter((h) => h === q.hero) : [...HEROES];
  const dims = [inds.length, pals.length, fonts.length, styles.length, heroes.length];
  const total = dims.reduce((a, b) => a * b, 1);
  const pageSize = Math.max(1, Math.min(60, q.pageSize ?? 24));
  const page = Math.max(1, Math.min(Math.ceil(total / pageSize) || 1, q.page ?? 1));
  if (!total) return { total: 0, page, pageSize, pages: 0, items: [] as TemplateMeta[] };
  let stride = Math.max(1, Math.floor(total * 0.6180339887)) | 0;
  while (gcd(stride, total) !== 1) stride++;
  const off = hash32(q.seed ?? 'aiw') % total;
  const items: TemplateMeta[] = [];
  for (let k = (page - 1) * pageSize; k < Math.min(total, page * pageSize); k++) {
    let idx = Number((BigInt(k) * BigInt(stride) + BigInt(off)) % BigInt(total));
    const h = idx % dims[4]; idx = Math.floor(idx / dims[4]);
    const s = idx % dims[3]; idx = Math.floor(idx / dims[3]);
    const f = idx % dims[2]; idx = Math.floor(idx / dims[2]);
    const p = idx % dims[1]; idx = Math.floor(idx / dims[1]);
    const i = idx % dims[0];
    items.push(templateMeta({ industry: inds[i].id, palette: pals[p].id, font: fonts[f].id, style: styles[s].id, hero: heroes[h] }));
  }
  return { total, page, pageSize, pages: Math.ceil(total / pageSize), items };
}

/** Best-matching combinations for an industry (preferred moods and fonts first). */
export function recommend(industry: string, count = 12, seed = ''): TemplateMeta[] {
  const ind = INDUSTRY_MAP[industry] ?? INDUSTRIES[0];
  const pals = PALETTES.filter((p) => ind.moods.includes(p.mood));
  const out: TemplateMeta[] = [];
  const seen = new Set<string>();
  for (let k = 0; out.length < count && k < count * 5; k++) {
    const h = fmix(hash32(`${ind.id}:${seed}:${k}`));
    const r: TemplateRef = { industry: ind.id, palette: pals[h % pals.length].id, font: ind.fonts[(h >>> 7) % ind.fonts.length], style: STYLES[(h >>> 13) % STYLES.length].id, hero: HEROES[(h >>> 19) % HEROES.length] };
    const id = templateId(r);
    if (!seen.has(id)) {
      seen.add(id);
      out.push(templateMeta(r));
    }
  }
  return out;
}

export interface BuildInput extends Partial<Business> {
  name: string;
  lang?: string;
}

function themeFor(r: TemplateRef): Theme {
  const pal = PALETTES[PAL[r.palette]], f = FONTS[FON[r.font]], st = STYLES[STY[r.style]];
  return { colors: { ...pal.colors }, fonts: { heading: f.heading, body: f.body, hw: f.hw, bw: f.bw, hwt: f.hwt }, ...st.theme, mode: pal.mood === 'dark' ? 'dark' : 'light' };
}

/** Builds a complete multi-page site from a template id and the customer's business details. */
export function buildSite(tid: string, input: BuildInput, override?: Partial<ContentPack>): SiteDoc {
  const r = parseTemplateId(tid) ?? recommend('consultant', 1)[0];
  const base = INDUSTRY_MAP[r.industry];
  const ind: Industry = { ...base, ...(override ?? {}) } as Industry;
  const city = (input.city ?? '').trim();
  const name = (input.name ?? '').trim() || base.name;
  const T = (s: string) => String(s ?? '').replace(/\{\{name\}\}/g, name).replace(/\{\{city\}\}/g, city || 'town');
  const stats = (ind.stats ?? GENERIC_STATS).map(([value, label]) => ({ value: T(value), label: T(label) }));
  const testimonials = (ind.testimonials ?? GENERIC_TESTIMONIALS).map(([quote, who]) => ({ quote: T(quote), name: T(who), role: city || 'Verified customer', avatar: '', rating: '5' }));
  const servicesSlug = slugify(ind.servicesPage) || 'services';
  const svcItems = ind.services.map(([title, text, price], i) => ({ image: `art:svc${i}`, title: T(title), text: T(text), price }));

  const nav = () => newBlock('navbar', { ctaText: T(ind.hero[3]), ctaLink: '/contact' });
  const foot = () => newBlock('footer', { social: [{ label: 'Instagram', url: '' }, { label: 'Facebook', url: '' }, { label: 'YouTube', url: '' }, { label: 'WhatsApp', url: input.whatsapp ? `https://wa.me/${String(input.whatsapp).replace(/[^0-9]/g, '')}` : '' }] });
  const cta = () => newBlock('cta', { title: T(ind.cta[0]), text: T(ind.cta[1]), primaryText: T(ind.cta[2]), primaryLink: '/contact' });
  const faq = () => newBlock('faq', { title: 'Frequently asked questions', items: ind.faq.map(([q, a]) => ({ q: T(q), a: T(a) })) });
  const hero = newBlock('hero', {
    variant: r.hero,
    eyebrow: T(ind.hero[0]),
    title: T(ind.hero[1]),
    text: T(ind.hero[2]),
    primaryText: T(ind.hero[3]),
    primaryLink: '/contact',
    secondaryText: T(ind.hero[4]),
    secondaryLink: '/' + (ind.extra === 'gallery' && /work|portfolio|weddings|projects/i.test(ind.hero[4]) ? 'gallery' : ind.extra === 'shop' && /shop|bestsellers|arrivals|collection/i.test(ind.hero[4]) ? 'shop' : ind.extra === 'pricing' && /plans|pricing/i.test(ind.hero[4]) ? 'plans' : servicesSlug),
    image: 'art:hero',
    trust: stats.slice(0, 3),
  });
  const features = newBlock('features', { eyebrow: 'Why us', title: T(ind.featuresTitle ?? `Why choose ${name}`), items: ind.features.map(([icon, title, text]) => ({ icon, title: T(title), text: T(text) })) });
  const aboutShort = newBlock('about', { eyebrow: 'About us', title: T(ind.about[0]), text: T(ind.about[1]), points: ind.about[2].map((t) => ({ text: T(t) })), image: 'art:about', buttonText: 'Read our story', buttonLink: '/about' }, );
  aboutShort.style = { bg: 'surface' };
  const services = newBlock('services', { eyebrow: T(ind.servicesPage), title: ind.id === 'restaurant' || ind.id === 'cafe' ? 'Signature dishes' : `Our ${ind.servicesPage.toLowerCase()}`, items: svcItems });
  const statsB = newBlock('stats', { items: stats });
  statsB.style = { bg: 'gradient', padY: 'm' };
  const reviews = testimonials.length ? newBlock('testimonials', { items: testimonials }) : null;
  const products = ind.products ? newBlock('products', { eyebrow: 'Shop', title: 'Bestsellers', items: ind.products.map(([pn, price, mrp, text, badge], i) => ({ image: `art:p${i}`, name: T(pn), price, mrp, text: T(text), badge, buttonText: 'Buy now' })) }) : null;
  const pricing = ind.pricing ? newBlock('pricing', { eyebrow: 'Plans', title: 'Choose your plan', items: ind.pricing.map(([pn, price, period, feats], i) => ({ name: pn, price, period, features: feats, buttonText: 'Get started', buttonLink: '/contact', featured: i === 1, tag: i === 1 ? 'Most popular' : '' })) }) : null;
  const disclaimer = ind.disclaimer ? newBlock('text', { title: 'Disclaimer', body: T(ind.disclaimer) }) : null;
  if (disclaimer) disclaimer.style = { width: 'narrow', padY: 's' };
  const gallery = newBlock('gallery', { title: 'Gallery', layout: r.style === 'editorial' || r.style === 'glass' ? 'masonry' : 'grid', items: Array.from({ length: 9 }, (_, i) => ({ image: `art:gal${i}`, caption: '' })) });
  const contact = newBlock('contact', { title: 'Get in touch', text: T(`Call, WhatsApp or send a message – the ${name} team will get back to you quickly.`) });
  const team = newBlock('team', {});

  const page = (slug: string, title: string, blocks: (Block | null)[]) => ({ id: `p_${slug || 'home'}`, slug, title, inNav: true, seo: {}, blocks: blocks.filter(Boolean) as Block[] });
  const pages = [
    page('', 'Home', [nav(), hero, features, aboutShort, services, products, statsB.props.items.length ? statsB : null, reviews, cta(), disclaimer, foot()]),
    page('about', 'About', [nav(), newBlock('about', { eyebrow: 'About us', title: T(ind.about[0]), text: T(ind.about[1]), points: ind.about[2].map((t) => ({ text: T(t) })), image: 'art:about2' }), stats.length ? newBlock('stats', { items: stats }) : null, ['law', 'ca'].includes(ind.id) ? null : team, cta(), foot()]),
    page(servicesSlug, ind.servicesPage, [nav(), newBlock('services', { eyebrow: T(ind.servicesPage), title: `Our ${ind.servicesPage.toLowerCase()}`, items: svcItems }), ind.extra === 'pricing' ? null : pricing, faq(), cta(), foot()]),
  ];
  if (ind.extra === 'gallery') pages.push(page('gallery', 'Gallery', [nav(), gallery, cta(), foot()]));
  if (ind.extra === 'shop' && products) pages.push(page('shop', 'Shop', [nav(), newBlock('products', { ...products.props, title: 'Shop all' }), faq(), foot()]));
  if (ind.extra === 'pricing' && pricing) pages.push(page('plans', 'Plans', [nav(), pricing, faq(), cta(), foot()]));
  pages.push(page('contact', 'Contact', [nav(), contact, foot()]));

  return normSite({
    version: 1,
    name,
    business: { name, industry: ind.id, tagline: input.tagline || T(ind.tagline), phone: input.phone ?? '', email: input.email ?? '', whatsapp: input.whatsapp ?? '', address: input.address ?? '', city, country: input.country ?? 'IN', hours: input.hours ?? '', currency: input.currency ?? 'INR' },
    theme: themeFor(r),
    pages,
    settings: { lang: input.lang ?? 'en', plugins: input.whatsapp ? { whatsapp: { enabled: true, phone: String(input.whatsapp).replace(/[^0-9+]/g, ''), message: `Hi ${name}!`, position: 'right' } } : {}, pwa: { enabled: true } },
  });
}

export interface InstantInput extends BuildInput {
  industry: string;
  mood?: Mood;
  style?: string;
  hero?: HeroVariant;
  fontKind?: string;
}

/** Instant website: picks a matching design for the business in milliseconds. */
export function instantSite(input: InstantInput, override?: Partial<ContentPack>): { templateId: string; site: SiteDoc } {
  const ind = INDUSTRY_MAP[input.industry] ?? INDUSTRY_MAP.consultant;
  const h = fmix(hash32(`${input.name}|${ind.id}|${input.city ?? ''}`));
  const moodList = input.mood && MOODS.includes(input.mood) ? [input.mood] : ind.moods;
  const pals = PALETTES.filter((p) => moodList.includes(p.mood));
  const fonts = input.fontKind ? FONTS.filter((f) => f.kind === input.fontKind).map((f) => f.id) : ind.fonts;
  const r: TemplateRef = {
    industry: ind.id,
    palette: (pals.length ? pals : PALETTES)[h % (pals.length || PALETTES.length)].id,
    font: (fonts.length ? fonts : ind.fonts)[(h >>> 8) % (fonts.length || ind.fonts.length)],
    style: input.style && STY[input.style] !== undefined ? input.style : STYLES[(h >>> 16) % STYLES.length].id,
    hero: input.hero && HEROES.includes(input.hero) ? input.hero : HEROES[(h >>> 4) % HEROES.length],
  };
  const tid = templateId(r);
  return { templateId: tid, site: buildSite(tid, input, override) };
}

/** Re-theme an existing site with another palette/font/style without touching its content. */
export function applyDesign(site: SiteDoc, d: { palette?: string; font?: string; style?: string }): SiteDoc {
  const next = structuredClone(site);
  if (d.palette && PAL[d.palette] !== undefined) {
    const p = PALETTES[PAL[d.palette]];
    next.theme.colors = { ...p.colors };
    next.theme.mode = p.mood === 'dark' ? 'dark' : next.theme.mode === 'dark' ? 'light' : next.theme.mode;
  }
  if (d.font && FON[d.font] !== undefined) {
    const f = FONTS[FON[d.font]];
    next.theme.fonts = { heading: f.heading, body: f.body, hw: f.hw, bw: f.bw, hwt: f.hwt };
  }
  if (d.style && STY[d.style] !== undefined) Object.assign(next.theme, STYLES[STY[d.style]].theme);
  return normSite(next);
}
