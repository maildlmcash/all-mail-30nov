// Designer catalogue: 150 named templates per industry (4,500 in all), each a complete multi-page website.
// A template = one of ten layout families × a colour palette × a type pair × a style preset × an art direction,
// filled with the industry's hand-written content bank. Nothing is written by AI at runtime: every line comes
// from content/*.ts and is combined deterministically, so the same template always produces the same site.
import { newBlock, normSite, slugify, isDark, type SiteDoc, type Block, type BlockStyle, type Theme, type ThemeColors, type ArtStyle } from '@aiw/renderer';
import { PALETTES, FONTS, STYLES, type Mood, type Palette, type FontPair } from './design';
import { INDUSTRIES, INDUSTRY_MAP, type Industry, type ContentPack } from './industries';
import { CONTENT, type ContentBank, type Service, type Hero, type Offer } from './content';
import { hkey, shuffle } from './hash';

export type Archetype = 'classic' | 'editorial' | 'bento' | 'express' | 'showcase' | 'minimal' | 'story' | 'bold' | 'signature' | 'local';
export type HeroLayout = 'split' | 'centered' | 'cover' | 'minimal' | 'bento' | 'booking' | 'arch' | 'marquee';

export interface ArchetypeDef {
  id: Archetype;
  name: string;
  summary: string;
  heroes: HeroLayout[];
  styles: string[];
  arts: ArtStyle[];
  fontKind?: FontPair['kind'];
  /** Only for businesses that take appointments (the content bank has booking slots). */
  needsBooking?: boolean;
  /** Palette moods that suit this layout best (higher = earlier in the catalogue). */
  moods: Partial<Record<Mood, number>>;
  actionBar: boolean;
}

export const ARCHETYPES: ArchetypeDef[] = [
  { id: 'classic', name: 'Classic', summary: 'Picture hero, feature cards, services with photos, reviews and questions', heroes: ['split', 'centered'], styles: ['soft', 'pill', 'outline', 'gradient'], arts: ['blobs', 'mesh', 'waves', 'geo'], moods: { light: 3, pastel: 2, earthy: 2, festive: 2 }, actionBar: true },
  { id: 'editorial', name: 'Editorial', summary: 'Arched hero, moving words, a price menu and a masonry gallery', heroes: ['arch', 'minimal'], styles: ['editorial', 'sharp', 'outline'], arts: ['arches', 'geo'], fontKind: 'serif', moods: { earthy: 3, luxury: 3, minimal: 3, pastel: 2 }, actionBar: false },
  { id: 'bento', name: 'Bento', summary: 'Tiled hero and feature grid, compact services, a moving wall of reviews', heroes: ['bento'], styles: ['soft', 'glass', 'pill', 'gradient'], arts: ['mesh', 'blobs', 'grid'], fontKind: 'sans', moods: { vibrant: 3, pastel: 3, dark: 2, light: 2 }, actionBar: true },
  { id: 'express', name: 'Express', summary: 'Booking form right in the hero, a bookable service list and opening hours', heroes: ['booking'], styles: ['soft', 'pill', 'compact'], arts: ['blobs', 'waves', 'geo'], fontKind: 'sans', needsBooking: true, moods: { light: 3, vibrant: 2, pastel: 2 }, actionBar: true },
  { id: 'showcase', name: 'Showcase', summary: 'Full-screen photo hero, a bento gallery and services with photos', heroes: ['cover'], styles: ['sharp', 'soft', 'editorial'], arts: ['mesh', 'waves', 'grid'], moods: { dark: 3, luxury: 3, vibrant: 2 }, actionBar: false },
  { id: 'minimal', name: 'Minimal', summary: 'Big type without pictures, simple lists and plenty of white space', heroes: ['minimal'], styles: ['outline', 'sharp', 'compact', 'editorial'], arts: ['geo', 'arches'], fontKind: 'sans', moods: { minimal: 3, light: 3, pastel: 2 }, actionBar: false },
  { id: 'story', name: 'Story', summary: 'Your story first: how it works, the team with short bios, reviews', heroes: ['centered', 'arch', 'split'], styles: ['soft', 'pill', 'outline'], arts: ['arches', 'blobs', 'waves'], fontKind: 'serif', moods: { earthy: 3, pastel: 2, light: 2, festive: 2 }, actionBar: false },
  { id: 'bold', name: 'Bold', summary: 'Huge type with moving words, services in tabs, a dark band of numbers', heroes: ['marquee'], styles: ['gradient', 'sharp', 'glass'], arts: ['grid', 'mesh', 'geo'], fontKind: 'display', moods: { vibrant: 3, dark: 3, festive: 2 }, actionBar: true },
  { id: 'signature', name: 'Signature', summary: 'Quiet luxury: photo hero, a price menu and a swipeable gallery', heroes: ['cover', 'arch'], styles: ['editorial', 'sharp', 'outline', 'soft'], arts: ['arches', 'mesh', 'waves'], fontKind: 'serif', moods: { luxury: 3, dark: 3, earthy: 2 }, actionBar: false },
  { id: 'local', name: 'Neighbourhood', summary: 'Offer bar, coupon, opening hours, map and call buttons on phones', heroes: ['split', 'centered'], styles: ['soft', 'compact', 'pill'], arts: ['blobs', 'geo', 'waves'], moods: { festive: 3, light: 2, earthy: 2, vibrant: 2 }, actionBar: true },
];
export const ARCHETYPE_MAP = Object.fromEntries(ARCHETYPES.map((a) => [a.id, a])) as Record<Archetype, ArchetypeDef>;

export const PER_INDUSTRY = 150;

/** Example business names for gallery previews; the owner's own name replaces them. */
export const SAMPLE_NAMES: Record<string, string> = {
  restaurant: 'Saffron Table', cafe: 'Brew & Bloom', bakery: 'Sugar Studio', tiffin: 'Ghar Ka Khana', salon: 'Glow Studio', gym: 'Iron Republic',
  yoga: 'Prana Yoga', clinic: 'Mehta Family Clinic', dentist: 'Smile Dental Care', coaching: 'Pinnacle Academy', realestate: 'Keystone Realty',
  interior: 'Nest Interiors', law: 'Iyer & Verma Associates', ca: 'Gupta & Co.', consultant: 'Clearpath Consulting', agency: 'Pixel Pulse',
  itservices: 'CodeCraft Solutions', saas: 'TaskFlow', photographer: 'Aman Verma Photography', portfolio: 'Riya Sharma', wedding: 'Shubh Vivah Planners',
  events: 'Spotlight Events', travel: 'Wanderlust Holidays', hotel: 'Pine View Homestay', fashion: 'Kora Clothing', jewellery: 'Soni Jewellers',
  repair: 'FixIt Mobile Care', garage: 'Speedway Car Care', construction: 'Strongbuild Constructions', ngo: 'Asha Foundation',
};

export interface DesignSpec {
  industry: string;
  palette: string;
  font: string;
  style: string;
  archetype: Archetype;
  art: ArtStyle;
  hero: HeroLayout;
  /** Drives which hand-written lines are combined. */
  seed: number;
}

export interface CatalogTemplate extends DesignSpec {
  id: string;
  num: number;
  name: string;
  industryName: string;
  emoji: string;
  group: string;
  archetypeName: string;
  summary: string;
  paletteName: string;
  mood: Mood;
  colors: ThemeColors;
  fontName: string;
  fonts: { heading: string; body: string; kind: string; hwt: number };
  styleName: string;
  pages: string[];
}

const PAL = Object.fromEntries(PALETTES.map((p) => [p.id, p]));
const FON = Object.fromEntries(FONTS.map((f) => [f.id, f]));
const STY = Object.fromEntries(STYLES.map((s) => [s.id, s]));
const titleCase = (s: string) => s.replace(/(^|\s)(\p{L})/gu, (_, sp, c) => sp + c.toUpperCase());

/** Palettes a business type can wear: its own moods, topped up with quiet light/minimal ones if needed. */
export function palettePool(ind: Industry): Palette[] {
  let pool = PALETTES.filter((p) => ind.moods.includes(p.mood));
  for (const m of ['light', 'minimal'] as Mood[]) if (pool.length < 20 && !ind.moods.includes(m)) pool = pool.concat(PALETTES.filter((p) => p.mood === m));
  return pool;
}

export const archetypesFor = (industry: string) => ARCHETYPES.filter((a) => !a.needsBooking || !!CONTENT[industry]?.booking);

/** Fills in the derived design choices (type, style, art, hero) for a palette × layout pair. */
function specFor(ind: Industry, a: ArchetypeDef, pal: Palette, key: string): DesignSpec {
  const h = hkey(key);
  const own = ind.fonts.map((id) => FON[id]).filter(Boolean);
  const kind = a.fontKind ? own.filter((f) => f.kind === a.fontKind) : own;
  const fonts = kind.length ? kind : own;
  const dark = isDark(pal.colors.bg);
  // Light line art (arches, geo) sits on pale surfaces; on dark palettes use the glowing directions instead.
  const arts = dark ? a.arts.filter((x) => x !== 'arches' && x !== 'geo') : a.arts;
  const artList = arts.length ? arts : (['mesh', 'grid'] as ArtStyle[]);
  return {
    industry: ind.id,
    palette: pal.id,
    font: fonts[h % fonts.length].id,
    style: a.styles[(h >>> 5) % a.styles.length],
    archetype: a.id,
    art: artList[(h >>> 9) % artList.length],
    hero: a.heroes[(h >>> 13) % a.heroes.length],
    seed: h,
  };
}

let CATALOG: CatalogTemplate[] | null = null;
let BY_ID: Map<string, CatalogTemplate> | null = null;

function makeMeta(spec: DesignSpec, id: string, num: number, name: string): CatalogTemplate {
  const ind = INDUSTRY_MAP[spec.industry], a = ARCHETYPE_MAP[spec.archetype], pal = PAL[spec.palette], f = FON[spec.font], st = STY[spec.style];
  return {
    ...spec,
    id,
    num,
    name,
    industryName: ind.name,
    emoji: ind.emoji,
    group: ind.group,
    archetypeName: a.name,
    summary: a.summary,
    paletteName: pal.name,
    mood: pal.mood,
    colors: pal.colors,
    fontName: f.name,
    fonts: { heading: f.heading, body: f.body, kind: f.kind, hwt: f.hwt },
    styleName: st.name,
    pages: pageTitles(spec),
  };
}

/** The whole catalogue, built once on first use (about 4,500 small objects). */
export function catalog(): CatalogTemplate[] {
  if (CATALOG) return CATALOG;
  const out: CatalogTemplate[] = [];
  for (const ind of INDUSTRIES) {
    const arcs = archetypesFor(ind.id);
    const pool = palettePool(ind);
    const ranked = arcs.map((a) =>
      pool
        // layout fit counts twice, the business type's own mood order once, then a stable shuffle
        .map((p) => ({ p, s: ((a.moods[p.mood] ?? 1) * 2 + Math.max(0, ind.moods.length - ind.moods.indexOf(p.mood)) * (ind.moods.includes(p.mood) ? 1 : 0)) * 10_000 + (hkey(`${ind.id}|${a.id}|${p.id}`) % 10_000) }))
        .sort((x, y) => y.s - x.s)
        .map((x) => x.p),
    );
    for (let k = 0; k < PER_INDUSTRY; k++) {
      const ai = k % arcs.length;
      const pal = ranked[ai][Math.floor(k / arcs.length)];
      if (!pal) throw new Error(`Not enough palettes for ${ind.id}/${arcs[ai].id}`);
      const spec = specFor(ind, arcs[ai], pal, `${ind.id}#${arcs[ai].id}#${pal.id}`);
      const num = k + 1;
      out.push(makeMeta(spec, `${ind.id}-${String(num).padStart(3, '0')}`, num, `${titleCase(pal.name)} ${arcs[ai].name}`));
    }
  }
  CATALOG = out;
  BY_ID = new Map(out.map((t) => [t.id, t]));
  return out;
}

export const catalogTemplate = (id: string) => (catalog(), BY_ID!.get(String(id ?? '')) ?? null);

export interface CatalogQuery { industry?: string; archetype?: string; mood?: string; q?: string; page?: number; pageSize?: number }

/** Filtered, paged catalogue. Without an industry, the first page interleaves all businesses. */
export function listCatalog(q: CatalogQuery = {}) {
  let items = catalog();
  if (q.industry) items = items.filter((t) => t.industry === q.industry);
  if (q.archetype) items = items.filter((t) => t.archetype === q.archetype);
  if (q.mood) items = items.filter((t) => t.mood === q.mood);
  if (q.q) {
    const words = String(q.q).toLowerCase().split(/\s+/).filter(Boolean).slice(0, 6);
    items = items.filter((t) => {
      const hay = `${t.name} ${t.industryName} ${t.archetypeName} ${t.paletteName} ${t.fontName} ${t.styleName} ${t.id}`.toLowerCase();
      return words.every((w) => hay.includes(w));
    });
  }
  if (!q.industry) items = [...items].sort((x, y) => x.num - y.num || INDUSTRIES.findIndex((i) => i.id === x.industry) - INDUSTRIES.findIndex((i) => i.id === y.industry));
  const pageSize = Math.max(1, Math.min(60, q.pageSize ?? 24));
  const pages = Math.max(1, Math.ceil(items.length / pageSize));
  const page = Math.max(1, Math.min(pages, q.page ?? 1));
  return { total: items.length, page, pageSize, pages, items: items.slice((page - 1) * pageSize, page * pageSize) };
}

// ---------------------------------------------------------------- mixer IDs: industry.palette.font.style.layout
export const mixId = (s: Pick<DesignSpec, 'industry' | 'palette' | 'font' | 'style' | 'archetype'>) => `${s.industry}.${s.palette}.${s.font}.${s.style}.${s.archetype}`;

export function parseMixId(id: string): DesignSpec | null {
  const [industry, palette, font, style, archetype] = String(id ?? '').split('.');
  const ind = INDUSTRY_MAP[industry], pal = PAL[palette], a = ARCHETYPE_MAP[archetype as Archetype];
  if (!ind || !pal || !FON[font] || !STY[style] || !a) return null;
  if (a.needsBooking && !CONTENT[industry]?.booking) return null;
  const s = specFor(ind, a, pal, String(id));
  return { ...s, font, style };
}

/** A catalogue template or a mixer combination, as a buildable design. */
export function resolveDesign(id: string): (DesignSpec & { name?: string }) | null {
  const t = catalogTemplate(id);
  if (t) return t;
  return parseMixId(id);
}

/** Metadata for any designed template id (catalogue or mixer). */
export function designMeta(id: string): CatalogTemplate | null {
  const t = catalogTemplate(id);
  if (t) return t;
  const s = parseMixId(id);
  return s ? makeMeta(s, id, 0, `${titleCase(PAL[s.palette].name)} ${ARCHETYPE_MAP[s.archetype].name}`) : null;
}

// ---------------------------------------------------------------- the site builder
export interface DesignInput {
  name: string;
  city?: string;
  phone?: string;
  email?: string;
  whatsapp?: string;
  address?: string;
  tagline?: string;
  lang?: string;
  hours?: string;
  country?: string;
  currency?: string;
}

const OFFICE = new Set(['law', 'ca', 'consultant', 'agency', 'itservices', 'saas', 'portfolio', 'events', 'wedding', 'travel', 'construction', 'realestate', 'interior', 'ngo', 'photographer']);
const WHO: Record<string, string> = {
  restaurant: 'guests', cafe: 'guests', hotel: 'guests', bakery: 'customers', tiffin: 'customers', salon: 'clients', gym: 'members', yoga: 'students',
  coaching: 'students', realestate: 'clients', interior: 'clients', consultant: 'clients', agency: 'clients', itservices: 'clients', saas: 'customers',
  photographer: 'couples and clients', portfolio: 'clients', wedding: 'couples', events: 'clients', travel: 'travellers', fashion: 'customers',
  jewellery: 'customers', repair: 'customers', garage: 'customers', construction: 'clients', ngo: 'donors and volunteers',
};
const GALLERY_TITLE: Record<string, string> = {
  restaurant: 'A look inside', cafe: 'A look inside', bakery: 'Fresh from the oven', salon: 'A look inside', hotel: 'Around the property', realestate: 'Properties and sites',
  interior: 'Recent projects', construction: 'Recent projects', photographer: 'Selected work', portfolio: 'Selected work', wedding: 'Weddings we have planned',
  events: 'Recent events', travel: 'Destinations', gym: 'Inside the gym', yoga: 'Inside the studio', ngo: 'From the field',
};

interface Links { book: boolean; shop: boolean; plans: boolean; gallery: boolean; svc: string }

/** Where a button with this wording should go, given the pages the site has. */
export function linkFor(text: string, L: Links, fallback = '/contact'): string {
  const t = String(text ?? '').toLowerCase();
  if (/\bmenu\b/.test(t)) return '/' + L.svc;
  if (L.plans && /\bstart\b.*\bfree trial\b/.test(t)) return '/plans';
  if (/\b(how it works|our process|process)\b/.test(t)) return '/about';
  if (L.shop && /\b(shop|buy|order|bestsellers?|arrivals|collections?|festive)\b/.test(t)) return '/shop';
  if (L.plans && /\b(plans?|pricing|membership)\b/.test(t)) return '/plans';
  if (L.gallery && /\b(portfolio|gallery|work|weddings|films|lookbook|projects|case studies|events|photos|destinations)\b/.test(t)) return '/gallery';
  if (/\b(about|our story|the firm)\b/.test(t)) return '/about';
  if (L.book && /\b(book|reserve|appointment|consultation|visit|schedule|trial|demo|availability|plan my wedding|call)\b/.test(t)) return '/book';
  if (/\b(services|treatments|courses|classes|programs|packages|features|practice areas|repairs|rooms|properties|prices|price list|our work|collections)\b/.test(t)) return '/' + L.svc;
  return fallback;
}

/** Page titles a design will have (shown in the gallery before building). */
export function pageTitles(spec: Pick<DesignSpec, 'industry' | 'archetype'>): string[] {
  const ind = INDUSTRY_MAP[spec.industry], bank = CONTENT[spec.industry];
  const out = ['Home', 'About', ind.servicesPage];
  if (hasGallery(ind, bank, spec.archetype)) out.push('Gallery');
  if (ind.extra === 'shop' && ind.products?.length) out.push('Shop');
  if (ind.extra === 'pricing' && ind.pricing?.length) out.push('Plans');
  if (bank?.booking) out.push(bookTitle(bank));
  out.push('Contact');
  return out;
}
const hasGallery = (ind: Industry, bank: ContentBank | undefined, a: Archetype) => (bank?.gallery.length ?? 0) >= 4 && (ind.extra === 'gallery' || a === 'showcase' || a === 'editorial' || a === 'signature');
const bookTitle = (bank: ContentBank) => (/table/i.test(bank.booking?.title ?? '') ? 'Reserve' : 'Book');

/** Builds the full website for a design. `override` carries optional AI-written copy (only when the owner asks for it). */
export function buildDesigned(spec: DesignSpec, input: DesignInput, override?: Partial<ContentPack>): SiteDoc {
  const ind = INDUSTRY_MAP[spec.industry] ?? INDUSTRY_MAP.consultant;
  const bank = CONTENT[ind.id];
  const a = ARCHETYPE_MAP[spec.archetype] ?? ARCHETYPES[0];
  const pal = PAL[spec.palette] ?? PALETTES[0];
  const font = FON[spec.font] ?? FONTS[0];
  const style = STY[spec.style] ?? STYLES[0];
  const name = String(input.name ?? '').trim() || ind.name;
  const city = String(input.city ?? '').trim();
  const regulated = !!bank.regulated;
  const seed = spec.seed >>> 0;
  const pick = <T>(list: readonly T[], salt: string): T => list[hkey(`${seed}:${salt}`) % list.length];

  // {{name}} and {{city}}: with no city, phrases like "in {{city}}" are dropped instead of reading "in town".
  const T = (s: string) => {
    let x = String(s ?? '');
    if (!city) x = x.replace(/\s+(?:in|across|around|from|throughout)\s+(?:the heart of\s+)?\{\{city\}\}/g, '').replace(/\boutside \{\{city\}\}/g, 'outside the city').replace(/\{\{city\}\}/g, 'the city');
    return x.replace(/\{\{name\}\}/g, name).replace(/\{\{city\}\}/g, city);
  };

  // ---- pages this site will have
  const svcSlug = slugify(ind.servicesPage) || 'services';
  const L: Links = { book: !!bank.booking, shop: ind.extra === 'shop' && !!ind.products?.length, plans: ind.extra === 'pricing' && !!ind.pricing?.length, gallery: hasGallery(ind, bank, a.id), svc: svcSlug };
  const go = (text: string, fallback?: string) => linkFor(text, L, fallback);

  // ---- content picks (all hand-written; the seed only decides which lines and in what order)
  // Regulated professions use only their bank lines, which were written to the BCI / ICAI / NMC advertising rules.
  const own = <T>(orig: T[]) => (regulated ? [] : orig);
  const heroes: Hero[] = override?.hero ? [override.hero as Hero] : [...own([ind.hero as Hero]), ...bank.heroes];
  const hero = heroes[seed % heroes.length];
  const abouts: [string, string, string[]][] = [...(override?.about ? [override.about] : []), ...own([ind.about]), ...bank.abouts];
  const aIdx = hkey(`${seed}:about`) % abouts.length;
  const aboutHome = abouts[aIdx], aboutPage = abouts[(aIdx + 1) % abouts.length];
  const feats = shuffle([...(override?.features ?? []), ...own(ind.features), ...bank.features], hkey(`${seed}:feat`)).slice(0, 6);
  const ctas = [...(override?.cta ? [override.cta] : []), ...own([ind.cta]), ...bank.ctas];
  const ctaA = ctas[hkey(`${seed}:cta`) % ctas.length], ctaB = ctas[(hkey(`${seed}:cta`) + 1) % ctas.length];
  const services: Service[] = mergeServices(override?.services, bank.services, ind.servicesPage);
  const reviews = regulated ? [] : shuffle(bank.reviews, hkey(`${seed}:rev`));
  const stats = override?.stats?.length ? override.stats : bank.stats;
  const offer: Offer | undefined = regulated || !bank.offers.length ? undefined : pick(bank.offers, 'offer');
  // The bank's questions only: they were checked against its hours, prices and policies (older v0.1 answers could contradict them).
  const faqs: [string, string][] = [...(override?.faq ?? []), ...bank.faq];
  const tagline = input.tagline || T(override?.tagline || pick([...own([ind.tagline]), ...bank.taglines], 'tag'));
  const who = WHO[ind.id] ?? 'customers';

  // ---- block helpers
  const blk = (type: string, props: Record<string, any>, st?: BlockStyle): Block => {
    const b = newBlock(type, props);
    if (st) b.style = { ...(b.style ?? {}), ...st };
    return b;
  };
  const art = (k: string) => `art:${k}`;
  const svcItems = (list: Service[], img = true) => list.map((s, i) => ({ image: img ? art(`svc${i}`) : '', title: T(s[1]), text: T(s[2]), price: s[3] ?? '', category: s[0] ?? '', duration: s[4] ?? '', badge: s[5] ?? '' }));
  const priced = services.some((s) => !!s[3]);
  const homeSvc = (n: number) => balanced(services, n);
  const svcHomeTitle = regulated || /^our\b/i.test(ind.servicesPage) ? ind.servicesPage : pick([`Popular ${ind.servicesPage.toLowerCase()}`, ind.id === 'restaurant' || ind.id === 'cafe' ? 'From our kitchen' : `Our ${ind.servicesPage.toLowerCase()}`], 'svct');
  const bookingServices = bookingOptions(ind.id, services).join('\n');
  const action = bank.action;

  const nav = () => blk('navbar', { ctaText: action, ctaLink: go(action) });
  const foot = () =>
    blk('footer', {
      text: tagline,
      social: [{ label: 'Instagram', url: '' }, { label: 'Facebook', url: '' }, { label: 'YouTube', url: '' }, ...(input.whatsapp ? [{ label: 'WhatsApp', url: `https://wa.me/${String(input.whatsapp).replace(/[^0-9]/g, '')}` }] : [])],
      links: [{ label: 'Privacy policy', href: '/privacy' }],
    });
  const heroBlock = () => {
    const v = spec.hero;
    const f0 = feats[5] ?? feats[0]; // the bento highlight tile uses a reason not shown in the feature grid
    const props: Record<string, any> = {
      variant: v,
      eyebrow: T(hero[0]),
      title: T(hero[1]),
      text: T(hero[2]),
      primaryText: T(hero[3]),
      primaryLink: go(hero[3]),
      secondaryText: T(hero[4]),
      secondaryLink: go(hero[4], '/' + svcSlug),
      image: art('hero'),
      imageSide: hkey(`${seed}:side`) % 3 === 0 ? 'left' : 'right',
      trust: stats.slice(0, 3).map(([value, label]) => ({ value: T(value), label: T(label) })),
      trustSample: true,
      keywords: bank.keywords.join('\n'),
      highlightTitle: f0 ? T(f0[1]) : '',
      highlightText: f0 ? T(f0[2]) : '',
    };
    if (v === 'booking' && bank.booking) Object.assign(props, { formTitle: bank.booking.title, services: bookingServices, times: bank.booking.times.join('\n'), submitText: /table/i.test(bank.booking.title) ? 'Request a table' : 'Request booking', successText: 'Thank you! We will call or message you to confirm.' });
    return blk('hero', props);
  };
  const featuresBlock = (layout: string, n: number, st?: BlockStyle) =>
    blk('features', { layout, eyebrow: regulated ? 'Our approach' : 'Why us', title: T(ind.featuresTitle ?? `Why choose ${name}`), items: feats.slice(0, n).map(([icon, title, text]) => ({ icon, title: T(title), text: T(text) })) }, st);
  const aboutBlock = (ab: [string, string, string[]], st: BlockStyle | undefined, home: boolean, side?: 'left' | 'right') =>
    blk('about', { eyebrow: 'About us', title: T(ab[0]), text: T(ab[1]), points: ab[2].map((t) => ({ text: T(t) })), image: art(home ? 'about' : 'about2'), imageSide: side ?? (hkey(`${seed}:aside`) % 2 ? 'left' : 'right'), buttonText: home ? 'Our story' : '', buttonLink: home ? '/about' : '' }, st);
  const servicesBlock = (layout: string, list: Service[], title: string, st?: BlockStyle, intro = '') => {
    const lay = !priced && layout === 'menu' ? 'compact' : layout;
    return blk('services', { layout: lay, eyebrow: ind.servicesPage, title, text: intro, showImages: lay === 'cards', bookText: lay === 'list' && L.book && ind.id !== 'restaurant' ? bookTitle(bank) : '', bookLink: '/book', items: svcItems(list, lay === 'cards') }, st);
  };
  const statsBlock = (layout: string, st?: BlockStyle) => (stats.length ? blk('stats', { layout, sample: true, items: stats.map(([value, label]) => ({ value: T(value), label: T(label) })) }, st) : null);
  const reviewsBlock = (layout: string, n: number, st?: BlockStyle) =>
    reviews.length
      ? blk('testimonials', {
          layout,
          sample: true,
          eyebrow: 'Reviews',
          title: `What our ${who} say`,
          ratingValue: bank.rating?.[0] ?? '',
          ratingCount: bank.rating?.[1] ?? '',
          ratingSource: bank.rating ? 'Google' : '',
          items: reviews.slice(0, n).map(([quote, who2, area]) => ({ quote: T(quote), name: T(who2), role: T(area), avatar: '', rating: '5' })),
        }, st)
      : null;
  const faqBlock = (n: number, st?: BlockStyle) => blk('faq', { eyebrow: 'FAQ', title: pick(['Frequently asked questions', 'Questions, answered', 'Good to know'], 'faqt'), items: faqs.slice(0, n).map(([q, ans]) => ({ q: T(q), a: T(ans) })) }, st);
  const ctaBlock = (layout: string, c: [string, string, string], st?: BlockStyle) => blk('cta', { layout, title: T(c[0]), text: T(c[1]), primaryText: T(c[2]), primaryLink: go(c[2]), image: layout === 'split' ? art('cta') : '' }, st);
  const galleryBlock = (layout: string, n: number, st?: BlockStyle, title?: string) =>
    bank.gallery.length ? blk('gallery', { eyebrow: 'Gallery', title: title ?? GALLERY_TITLE[ind.id] ?? 'Gallery', layout, items: bank.gallery.slice(0, n).map((c, i) => ({ image: art(`gal${i}`), caption: T(c) })) }, st) : null;
  const teamBlock = (layout: string, st?: BlockStyle) =>
    bank.team.length ? blk('team', { layout, sample: true, eyebrow: 'Our team', title: ind.id === 'law' ? 'Advocates of the firm' : bank.team.length === 1 ? 'Who you will work with' : `The people behind ${name}`, items: bank.team.map(([n2, role, bio, tags]) => ({ photo: '', name: T(n2), role: T(role), bio: T(bio), tags: T(tags) })) }, st) : null;
  const processBlock = (st?: BlockStyle) => (bank.process.length ? blk('features', { layout: 'steps', eyebrow: 'How it works', title: pick(['Simple from start to finish', 'What to expect', 'How it works, step by step'], 'proc'), items: bank.process.map(([title, text]) => ({ icon: '', title: T(title), text: T(text) })) }, st) : null);
  const hoursBlock = (st?: BlockStyle) =>
    bank.hours.length ? blk('hours', { sample: true, eyebrow: OFFICE.has(ind.id) ? 'Find us' : 'Visit us', title: ind.id === 'hotel' ? 'Timings' : OFFICE.has(ind.id) ? 'Office hours' : 'Opening hours', items: bank.hours.map(([day, time]) => ({ day: T(day), time: T(time) })), note: 'On public holidays, please call ahead.', buttonText: 'Get directions' }, st) : null;
  const offerBlock = (layout: string, st?: BlockStyle) =>
    offer ? blk('offer', { layout, sample: true, badge: T(offer[0]), title: T(offer[1]), text: T(offer[2]), code: offer[3], validity: T(offer[4]), buttonText: action, buttonLink: go(action) }, st) : null;
  const announcement = () => {
    if (offer) return blk('announcement', { sample: true, text: `${T(offer[1])} · Code ${offer[3]}`, linkText: action, link: go(action) });
    const h0 = bank.hours[0];
    return h0 ? blk('announcement', { sample: true, text: `${T(h0[0])}: ${T(h0[1])}`, linkText: 'Contact us', link: '/contact' }) : null;
  };
  const marqueeBlock = (st?: BlockStyle) => blk('marquee', { items: bank.keywords.join('\n'), speed: 'slow' }, st ?? { bg: 'primary', padY: 's' });
  const contactBlock = () =>
    blk('contact', {
      eyebrow: 'Contact',
      title: regulated ? pick(['Contact the office', 'Office details'], 'ct') : pick(['Get in touch', 'Visit or message us', 'Talk to us'], 'ct'),
      text: regulated ? 'Contact the office by phone or email, or leave a message below.' : `Call, WhatsApp or send a message and the ${name} team will get back to you.`,
    });
  const disclaimer = () => (ind.disclaimer ? blk('text', { title: 'Disclaimer', body: T(ind.disclaimer) }, { width: 'narrow', padY: 's' }) : null);
  const productsBlock = (title: string) => (ind.products?.length ? blk('products', { eyebrow: 'Shop', title, items: ind.products.map(([pn, price, mrp, text, badge], i) => ({ image: art(`p${i}`), name: T(pn), price, mrp, text: T(text), badge, buttonText: 'Buy now' })) }) : null);
  const pricingBlock = () =>
    ind.pricing?.length ? blk('pricing', { eyebrow: 'Plans', title: pick(['Choose your plan', 'Simple, clear plans'], 'plan'), items: ind.pricing.map(([pn, price, period, f], i) => ({ name: pn, price, period, features: f, buttonText: i === 1 ? 'Choose this plan' : 'Get started', buttonLink: '/contact', featured: i === 1, tag: i === 1 ? 'Most popular' : '' })) }) : null;
  const bookingBlock = () =>
    bank.booking
      ? blk('booking', { eyebrow: bookTitle(bank) === 'Reserve' ? 'Reservations' : 'Bookings', title: bank.booking.title, text: 'Choose a service, a date and a time. We will call or message you to confirm.', services: bookingServices, times: bank.booking.times.join('\n'), submitText: bookTitle(bank) === 'Reserve' ? 'Request a table' : 'Request booking', successText: 'Thank you! We will call or message you to confirm.', note: '', formTitle: '' })
      : null;

  const S: BlockStyle = { bg: 'surface' };
  const rev = (n: number, layout: string, st?: BlockStyle) => reviewsBlock(layout, n, st);

  // ---- home page: one composition per layout family
  let home: (Block | null)[];
  switch (a.id) {
    case 'editorial':
      home = [nav(), heroBlock(), marqueeBlock(), aboutBlock(aboutHome, undefined, true, 'left'), servicesBlock('menu', homeSvc(8), svcHomeTitle, S), galleryBlock('masonry', 6), rev(3, 'spotlight', S), ctaBlock('split', ctaA)];
      break;
    case 'bento':
      home = [nav(), heroBlock(), featuresBlock('bento', 5), servicesBlock('compact', homeSvc(6), svcHomeTitle, S), statsBlock('cards'), rev(8, 'marquee', S), offerBlock('coupon'), ctaBlock('band', ctaA)];
      break;
    case 'express':
      home = [announcement(), nav(), heroBlock(), servicesBlock('list', homeSvc(6), svcHomeTitle, S), rev(3, 'spotlight'), hoursBlock(S), faqBlock(5)];
      break;
    case 'showcase':
      home = [nav(), heroBlock(), galleryBlock('bento', 6), servicesBlock('cards', homeSvc(3), svcHomeTitle, S), statsBlock('band', { bg: 'dark', padY: 'm' }), rev(3, 'grid'), ctaBlock('band', ctaA, { bg: 'gradient' })];
      break;
    case 'minimal':
      home = [nav(), heroBlock(), featuresBlock('list', 4), servicesBlock('menu', homeSvc(8), svcHomeTitle), rev(2, 'grid', { bg: 'default', align: 'center' }), ctaBlock('box', ctaA)];
      break;
    case 'story':
      home = [nav(), heroBlock(), aboutBlock(aboutHome, S, true), processBlock(), teamBlock('list', S), rev(3, 'spotlight'), faqBlock(4, S), ctaBlock('box', ctaA)];
      break;
    case 'bold':
      home = [nav(), heroBlock(), featuresBlock('cards', 6), servicesBlock('tabs', services, svcHomeTitle, S), statsBlock('band', { bg: 'dark', padY: 'm' }), rev(8, 'marquee'), offerBlock('banner'), ctaBlock('band', ctaA, { bg: 'gradient' })];
      break;
    case 'signature':
      home = [nav(), heroBlock(), aboutBlock(aboutHome, S, true, 'left'), servicesBlock('menu', homeSvc(8), svcHomeTitle), galleryBlock('strip', 8, S), rev(3, 'spotlight'), ctaBlock('split', ctaA)];
      break;
    case 'local':
      home = [announcement(), nav(), heroBlock(), offerBlock('coupon'), servicesBlock('list', homeSvc(6), svcHomeTitle, S), hoursBlock(), rev(3, 'grid', S), faqBlock(5), contactBlock()];
      break;
    default: // classic
      home = [nav(), heroBlock(), featuresBlock('cards', 6), aboutBlock(aboutHome, S, true), servicesBlock(priced ? 'cards' : 'compact', homeSvc(6), svcHomeTitle), statsBlock('band', { bg: 'gradient', padY: 'm' }), rev(3, 'grid', S), faqBlock(4), ctaBlock('box', ctaA)];
  }
  if (ind.products?.length && ind.extra === 'shop' && a.id !== 'minimal') home.splice(home.length - 1, 0, productsBlock('Bestsellers'));
  home.push(disclaimer(), foot());

  // ---- inner pages
  const svcLayout: Record<Archetype, string> = { classic: 'tabs', editorial: 'menu', bento: 'tabs', express: 'list', showcase: 'cards', minimal: 'menu', story: 'list', bold: 'tabs', signature: 'menu', local: 'list' };
  const catCount = new Set(services.map((s) => s[0])).size;
  const innerSvcLayout = svcLayout[a.id] === 'tabs' && catCount < 2 ? 'compact' : svcLayout[a.id];
  const svcTitle = /^our\b/i.test(ind.servicesPage) ? ind.servicesPage : `Our ${ind.servicesPage.toLowerCase()}`;
  const priceNote = priced ? (regulated ? 'Fees depend on the work involved; the office will confirm them before you proceed.' : 'Prices are a guide and may vary; we always confirm the final price before we start.') : '';

  const page = (slug: string, title: string, blocks: (Block | null)[], description: string, inNav = true) => ({
    id: `p_${slug || 'home'}`,
    slug,
    title,
    inNav,
    seo: { description: clip(description, 158) },
    blocks: blocks.filter(Boolean) as Block[],
  });
  const where = city ? ` in ${city}` : '';
  const pages = [
    page('', 'Home', home, describe(T(hero[2]), `${name}${where}: ${tagline}`)),
    page('about', 'About', [nav(), aboutBlock(aboutPage, undefined, false), statsBlock(a.id === 'minimal' ? 'plain' : 'cards', S), processBlock(), teamBlock(a.id === 'story' ? 'cards' : 'list', S), ctaBlock(a.id === 'signature' || a.id === 'editorial' ? 'split' : 'box', ctaB), foot()], describe(T(aboutPage[1]), `${name}${where}: ${tagline}`)),
    page(svcSlug, ind.servicesPage, [nav(), servicesBlock(innerSvcLayout, services, svcTitle, undefined, priceNote), ind.extra === 'pricing' ? null : pricingBlock(), faqBlock(faqs.length, S), ctaBlock('band', ctaB, { bg: 'gradient' }), foot()], describe(`${ind.servicesPage} at ${name}${where}: ${services.slice(0, 4).map((s) => T(s[1])).join(', ')} and more`, tagline)),
  ];
  if (L.gallery) pages.push(page('gallery', 'Gallery', [nav(), galleryBlock(a.id === 'signature' ? 'grid' : a.id === 'showcase' ? 'bento' : 'masonry', 12, undefined, GALLERY_TITLE[ind.id] ?? 'Gallery'), ctaBlock('box', ctaA), foot()], describe(`Photos from ${name}${where}: ${bank.gallery.slice(0, 4).map(T).join(', ').toLowerCase()}`, tagline)));
  if (L.shop) pages.push(page('shop', 'Shop', [nav(), productsBlock('Shop all'), faqBlock(4, S), foot()], describe(`Shop ${ind.products!.slice(0, 3).map((p) => T(p[0])).join(', ')} and more from ${name}${where}`, tagline)));
  if (L.plans) pages.push(page('plans', 'Plans', [nav(), pricingBlock(), faqBlock(5, S), ctaBlock('box', ctaB), foot()], describe(`Plans and prices at ${name}${where}: ${ind.pricing!.map((p) => p[0]).join(', ')}`, tagline)));
  if (L.book) pages.push(page('book', bookTitle(bank), [nav(), bookingBlock(), hoursBlock(S), faqBlock(3), foot()], `${bank.booking!.title} at ${name}${where}. Choose a service, a date and a time; we will call or message you to confirm.`));
  pages.push(page('contact', 'Contact', [nav(), contactBlock(), L.book ? null : hoursBlock(S), foot()], `Contact ${name}${where}: phone, WhatsApp, email, address and opening hours.`));
  pages.push(page('privacy', 'Privacy policy', [nav(), blk('text', { title: 'Privacy policy', body: privacyText(name) }, { width: 'narrow', padY: 'l' }), foot()], describe(`How ${name} collects and uses the information you share through this website, and the choices you have`), false));

  const wa = String(input.whatsapp ?? '').replace(/[^0-9+]/g, '');
  const theme: Theme = {
    colors: { ...pal.colors },
    fonts: { heading: font.heading, body: font.body, hw: font.hw, bw: font.bw, hwt: font.hwt },
    ...style.theme,
    mode: isDark(pal.colors.bg) ? 'dark' : 'light',
    art: spec.art,
  } as Theme;
  return normSite({
    version: 1,
    name,
    business: { name, industry: ind.id, tagline, phone: input.phone ?? '', email: input.email ?? '', whatsapp: input.whatsapp ?? '', address: input.address ?? '', city, country: input.country ?? 'IN', hours: input.hours ?? '', currency: input.currency ?? 'INR' },
    theme,
    pages,
    settings: {
      lang: input.lang ?? 'en',
      plugins: wa ? { whatsapp: { enabled: true, phone: wa, message: `Hi ${name}!`, position: 'right' } } : {},
      pwa: { enabled: true },
      actionBar: { enabled: a.actionBar && ind.id !== 'portfolio', bookText: L.book ? bookTitle(bank) : '', bookLink: L.book ? '/book' : '/contact' },
    },
  });
}

// ---------------------------------------------------------------- helpers
const clip = (s: string, n: number) => (s.length <= n ? s : s.slice(0, n - 1).replace(/\s+\S*$/, '') + '…');
const plainText = (s: string) => String(s).replace(/\*\*|__|\[|\]\([^)]*\)/g, '').replace(/\s+/g, ' ').trim();
/** Joins sentences until the text is long enough for a search snippet (70–158 characters). */
function describe(...parts: (string | undefined)[]): string {
  let out = '';
  for (const p of parts.map((x) => plainText(x ?? '')).filter(Boolean)) {
    if (out.length >= 90) break;
    out = out ? `${out} ${/[.!?]$/.test(p) ? p : p + '.'}` : /[.!?]$/.test(p) ? p : p + '.';
  }
  return clip(out, 158);
}

/** One item from each category first, then the rest in order: a home-page sample that shows the range. */
function balanced(list: Service[], n: number): Service[] {
  const seen = new Set<string>(), first: Service[] = [], rest: Service[] = [];
  for (const s of list) (seen.has(s[0]) ? rest : (seen.add(s[0]), first)).push(s);
  const pickd = [...first, ...rest].slice(0, n);
  return list.filter((s) => pickd.includes(s));
}

function mergeServices(ai: ContentPack['services'] | undefined, bank: Service[], category: string): Service[] {
  if (!ai?.length) return bank;
  const titles = new Set(ai.map(([t]) => t.toLowerCase()));
  return [...ai.map(([t, text, price]) => [category, t, text, price] as Service), ...bank.filter((s) => !titles.has(s[1].toLowerCase()))];
}

/** What a visitor chooses in a booking form. */
function bookingOptions(industry: string, services: Service[]): string[] {
  if (industry === 'restaurant') return ['Table for 2', 'Table for 4', 'Table for 6 or more', 'Private dining'];
  if (industry === 'hotel') return services.filter((s) => /^rooms?$/i.test(s[0])).map((s) => s[1]);
  return services.map((s) => s[1]).slice(0, 24);
}

function privacyText(name: string) {
  return [
    `This policy explains what information ${name} collects through this website and how it is used.`,
    '**What we collect**\nWhen you fill in a form on this website, we receive the details you enter: usually your name, phone number, email address and message, and for bookings the service, date and time you choose.',
    '**How we use it**\nWe use these details only to reply to you, to confirm or manage your booking or order, and to keep a record of your request. We do not sell your information.',
    '**Who can see it**\nYour details are stored by our website provider and are visible to our team. We share them with another service provider only when it is needed to complete your request.',
    '**Cookies and analytics**\nThis website does not use advertising cookies. If analytics tools are switched on, they may set cookies to count visits.',
    '**Your choices**\nYou can ask us to show, correct or delete the information we hold about you. Use the details on our contact page.',
    '**Changes**\nWe may update this policy from time to time. The current version is always on this page.',
  ].join('\n\n');
}
