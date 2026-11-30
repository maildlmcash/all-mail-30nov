import type { SiteDoc, Page, Block } from './types';
import { esc, plain, truncate, jsonSafe, safeImg, safeUrl } from './util';

/** schema.org type per industry id (templates package uses the same ids). */
export const SCHEMA_TYPES: Record<string, string> = {
  restaurant: 'Restaurant', cafe: 'CafeOrCoffeeShop', bakery: 'Bakery', tiffin: 'FoodEstablishment', salon: 'BeautySalon', gym: 'ExerciseGym',
  yoga: 'SportsActivityLocation', clinic: 'MedicalClinic', dentist: 'Dentist', coaching: 'EducationalOrganization', realestate: 'RealEstateAgent',
  interior: 'HomeAndConstructionBusiness', law: 'LegalService', ca: 'AccountingService', consultant: 'ProfessionalService', agency: 'ProfessionalService',
  itservices: 'ProfessionalService', saas: 'Organization', photographer: 'ProfessionalService', wedding: 'ProfessionalService', events: 'ProfessionalService',
  travel: 'TravelAgency', hotel: 'Hotel', fashion: 'ClothingStore', jewellery: 'JewelryStore', repair: 'ElectronicsStore', garage: 'AutoRepair',
  construction: 'GeneralContractor', ngo: 'NGO', portfolio: 'Person',
};

export const siteTitle = (s: SiteDoc) => s.settings.seo?.siteTitle || s.business.name || s.name;

const SKIP_KEYS = /image|photo|avatar|logo|link|href|url|icon|variant|layout|size|mode|side|code|rating|featured|show|sticky|price|mrp|label[A-Z]/i;
export function blockText(b: Block): string[] {
  const out: string[] = [];
  const walk = (v: any, key = '') => {
    if (typeof v === 'string') {
      if (!SKIP_KEYS.test(key) && v.trim()) out.push(plain(v));
    } else if (Array.isArray(v)) v.forEach((x) => walk(x, key));
    else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) walk(x, k);
  };
  walk(b.props);
  return out;
}

export function firstText(page: Page): string {
  for (const t of ['hero', 'about', 'text', 'features', 'services']) {
    const b = page.blocks.find((x) => x.type === t);
    if (!b) continue;
    const v = b.props?.text || b.props?.body;
    if (typeof v === 'string' && plain(v).length > 20) return plain(v);
  }
  return '';
}

const absolutize = (u: string, base: string) => (u.startsWith('/') && base ? base.replace(/\/$/, '') + u : u);

export function pageMeta(site: SiteDoc, page: Page, baseUrl = '') {
  const st = siteTitle(site);
  const isHome = page.slug === '';
  const title = page.seo?.title?.trim() || (isHome ? [st, site.business.tagline].filter(Boolean).join(' — ') : `${page.title} | ${st}`);
  const description =
    page.seo?.description?.trim() || (isHome && site.settings.seo?.defaultDescription) || truncate(firstText(page) || site.business.tagline || st, 158);
  const path = isHome ? '/' : '/' + page.slug;
  const canonical = baseUrl ? baseUrl.replace(/\/$/, '') + path : '';
  const hero = page.blocks.find((b) => b.type === 'hero')?.props?.image;
  const ogRaw = page.seo?.ogImage || site.settings.seo?.ogImage || hero || '';
  const og = safeImg(ogRaw) && !String(ogRaw).startsWith('data:') ? absolutize(String(ogRaw), baseUrl) : '';
  return { title: truncate(title, 70), description, canonical, ogImage: og, robots: page.seo?.noindex ? 'noindex,nofollow' : '' };
}

export function metaTags(site: SiteDoc, page: Page, baseUrl = '') {
  const m = pageMeta(site, page, baseUrl);
  return [
    `<title>${esc(m.title)}</title>`,
    `<meta name="description" content="${esc(m.description)}">`,
    m.canonical && `<link rel="canonical" href="${esc(m.canonical)}">`,
    m.robots && `<meta name="robots" content="${m.robots}">`,
    `<meta property="og:type" content="website">`,
    `<meta property="og:title" content="${esc(m.title)}">`,
    `<meta property="og:description" content="${esc(m.description)}">`,
    `<meta property="og:site_name" content="${esc(siteTitle(site))}">`,
    m.canonical && `<meta property="og:url" content="${esc(m.canonical)}">`,
    m.ogImage && `<meta property="og:image" content="${esc(m.ogImage)}">`,
    `<meta name="twitter:card" content="${m.ogImage ? 'summary_large_image' : 'summary'}">`,
  ]
    .filter(Boolean)
    .join('');
}

export function jsonLd(site: SiteDoc, page: Page, baseUrl = ''): string {
  const biz = site.business;
  const base = baseUrl.replace(/\/$/, '');
  const graph: any[] = [];
  if (page.slug === '') {
    const footer = site.pages.flatMap((p) => p.blocks).find((b) => b.type === 'footer');
    const sameAs = [
      ...((footer?.props?.social ?? []) as any[]).map((s) => s?.url),
      ...Object.values(biz.social ?? {}),
    ].map((u) => safeUrl(u, '')).filter((u) => /^https:/.test(u));
    graph.push({
      '@type': SCHEMA_TYPES[biz.industry ?? ''] || 'LocalBusiness',
      name: biz.name || site.name,
      url: base || undefined,
      description: pageMeta(site, page, baseUrl).description,
      telephone: biz.phone || undefined,
      email: biz.email || undefined,
      address: biz.address || biz.city ? { '@type': 'PostalAddress', streetAddress: biz.address || undefined, addressLocality: biz.city || undefined, addressCountry: biz.country || 'IN' } : undefined,
      openingHours: biz.hours || undefined,
      sameAs: sameAs.length ? sameAs : undefined,
    });
    graph.push({ '@type': 'WebSite', name: siteTitle(site), url: base || undefined });
  } else if (base) {
    graph.push({
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Home', item: base + '/' },
        { '@type': 'ListItem', position: 2, name: page.title, item: `${base}/${page.slug}` },
      ],
    });
  }
  const faqs = page.blocks.filter((b) => b.type === 'faq').flatMap((b) => (Array.isArray(b.props?.items) ? b.props.items : []));
  if (faqs.length)
    graph.push({
      '@type': 'FAQPage',
      mainEntity: faqs.filter((f: any) => f?.q && f?.a).slice(0, 40).map((f: any) => ({ '@type': 'Question', name: plain(f.q), acceptedAnswer: { '@type': 'Answer', text: plain(f.a) } })),
    });
  const products = page.blocks.filter((b) => b.type === 'products').flatMap((b) => (Array.isArray(b.props?.items) ? b.props.items : []));
  for (const p of products.slice(0, 30)) {
    if (!p?.name || !/^\d+(\.\d{1,2})?$/.test(String(p.price ?? '').trim())) continue;
    const imgUrl = safeImg(p.image) && !String(p.image).startsWith('data:') ? absolutize(String(p.image), baseUrl) : undefined;
    graph.push({ '@type': 'Product', name: plain(p.name), description: plain(p.text) || undefined, image: imgUrl, offers: { '@type': 'Offer', price: String(p.price).trim(), priceCurrency: biz.currency || 'INR', availability: 'https://schema.org/InStock' } });
  }
  if (!graph.length) return '';
  return `<script type="application/ld+json">${jsonSafe({ '@context': 'https://schema.org', '@graph': graph })}</script>`;
}

export function renderSitemap(site: SiteDoc, baseUrl: string, lastmod?: string) {
  const base = baseUrl.replace(/\/$/, '');
  const urls = site.pages
    .filter((p) => !p.seo?.noindex)
    .map((p) => `<url><loc>${esc(base + '/' + p.slug)}</loc>${lastmod ? `<lastmod>${esc(lastmod.slice(0, 10))}</lastmod>` : ''}<priority>${p.slug === '' ? '1.0' : '0.7'}</priority></url>`)
    .join('');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls}</urlset>\n`;
}

export function renderRobots(baseUrl: string, allow = true) {
  return allow ? `User-agent: *\nAllow: /\nDisallow: /_aiw/\n\nSitemap: ${baseUrl.replace(/\/$/, '')}/sitemap.xml\n` : 'User-agent: *\nDisallow: /\n';
}

// ---------------------------------------------------------------- audit + 1-click fix
export interface SeoCheck { ok: boolean; level: 'error' | 'warn' | 'info'; label: string; page?: string; fix?: string }

function missingAlt(page: Page) {
  let n = 0;
  for (const b of page.blocks) {
    if (b.type === 'gallery') n += ((b.props?.items as any[]) ?? []).filter((i) => i?.image && !String(i.image).startsWith('art:') && !i.caption).length;
    if (b.type === 'image' && b.props?.image && !String(b.props.image).startsWith('art:') && !b.props.alt && !b.props.caption) n++;
  }
  return n;
}
const hasHeading = (page: Page) => page.blocks.some((b) => !['navbar', 'footer', 'spacer', 'html', 'logos'].includes(b.type) && String(b.props?.title ?? '').trim());

export function auditSeo(site: SiteDoc): { score: number; checks: SeoCheck[] } {
  const checks: SeoCheck[] = [];
  const add = (ok: boolean, level: SeoCheck['level'], label: string, page?: string, fix?: string) => checks.push({ ok, level, label, page, fix });
  for (const page of site.pages) {
    const m = pageMeta(site, page, '');
    const name = page.title || 'Home';
    add(m.title.length >= 15 && m.title.length <= 65, 'warn', `Title is 15–65 characters (now ${m.title.length})`, name, 'Auto SEO writes a title');
    add(m.description.length >= 70 && m.description.length <= 160, 'warn', `Meta description is 70–160 characters (now ${m.description.length})`, name, 'Auto SEO writes a description');
    add(hasHeading(page), 'error', 'Page has a main heading (H1)', name, 'Add a hero or a section heading');
    const ma = missingAlt(page);
    add(ma === 0, 'warn', `Uploaded images have alt text${ma ? ` (${ma} missing)` : ''}`, name, 'Auto SEO adds alt text');
    const words = page.blocks.flatMap(blockText).join(' ').split(/\s+/).filter(Boolean).length;
    const min = page.slug === '' ? 150 : 80;
    add(words >= min, 'warn', `Enough text for search engines (${words} words, aim for ${min}+)`, name, 'Add a text or FAQ section');
    add(/^[a-z0-9-]*$/.test(page.slug), 'warn', 'Readable page address (URL)', name);
    if (page.seo?.noindex) add(false, 'info', 'Page is hidden from search engines (noindex)', name);
  }
  const b = site.business;
  add(!!b.name, 'error', 'Business name is set');
  add(!!(b.phone || b.email), 'warn', 'Phone or email is set (local SEO)');
  add(!!(b.city || b.address), 'warn', 'City or address is set (Google Maps / local SEO)');
  const pl = site.settings.plugins ?? {};
  add(!!pl.gsc?.enabled, 'info', 'Google Search Console connected', undefined, 'Apps → Google Search Console');
  add(!!(pl.ga4?.enabled || pl.gtm?.enabled), 'info', 'Analytics connected (GA4 or Tag Manager)', undefined, 'Apps → Google Analytics 4');
  add(site.pages.some((p) => p.blocks.some((x) => x.type === 'faq')), 'info', 'FAQ section (earns FAQ rich results)');
  const w = { error: 3, warn: 2, info: 1 } as const;
  const tot = checks.reduce((s, c) => s + w[c.level], 0);
  const got = checks.reduce((s, c) => s + (c.ok ? w[c.level] : 0), 0);
  return { score: tot ? Math.round((100 * got) / tot) : 100, checks };
}

/** 1-click Auto SEO: fills titles, descriptions and alt texts that are missing or out of range. */
export function autoSeo(site: SiteDoc): { site: SiteDoc; changes: number } {
  const next: SiteDoc = structuredClone(site);
  const b = next.business;
  const name = siteTitle(next);
  let changes = 0;
  next.settings.seo = { ...(next.settings.seo ?? {}), siteTitle: next.settings.seo?.siteTitle || name };
  for (const page of next.pages) {
    page.seo = page.seo ?? {};
    const m = pageMeta(next, page, '');
    if (!page.seo.title || m.title.length < 15 || m.title.length > 65) {
      const t =
        page.slug === ''
          ? `${name}${b.tagline ? ' — ' + b.tagline : ''}${b.city && !(b.tagline ?? '').includes(b.city) ? ' | ' + b.city : ''}`
          : `${page.title} | ${name}${b.city ? ', ' + b.city : ''}`;
      page.seo.title = truncate(t, 62);
      changes++;
    }
    const d = page.seo.description ?? '';
    if (d.length < 70 || d.length > 160) {
      let desc = firstText(page) || b.tagline || '';
      if (desc.length < 70) desc = [desc, b.tagline, b.city && `Serving customers in ${b.city}.`, b.phone && `Call ${b.phone}.`].filter(Boolean).join(' ');
      if (desc.length < 70) desc += ` ${name} – ${page.title}.`;
      page.seo.description = truncate(desc.trim(), 158);
      changes++;
    }
    for (const blk of page.blocks) {
      if (blk.type === 'gallery' && Array.isArray(blk.props.items))
        blk.props.items = blk.props.items.map((it: any, i: number) => {
          if (it?.image && !String(it.image).startsWith('art:') && !it.caption) {
            changes++;
            return { ...it, caption: `${name} – photo ${i + 1}` };
          }
          return it;
        });
      if (blk.type === 'image' && blk.props.image && !blk.props.alt) {
        blk.props.alt = blk.props.caption || `${name} – ${page.title}`;
        changes++;
      }
    }
  }
  return { site: next, changes };
}
