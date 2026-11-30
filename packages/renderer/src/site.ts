import type { SiteDoc, Page, Block, BlockStyle, RenderOptions, Ctx, Theme } from './types';
import { BLOCKS, renderBlocks } from './blocks';
import { normTheme, buildCss, fontsHref, PREVIEW_CSS, iconSvg, iconTag } from './theme';
import { metaTags, jsonLd } from './seo';
import { PLUGIN_MAP } from './plugins';
import { esc, safeImg, safeUrl, slugify, styleSafe, uid } from './util';

const str = (v: unknown, n: number) => (typeof v === 'string' ? v.slice(0, n) : '');
const oneOf = <T extends string>(v: unknown, list: readonly T[]): T | undefined => (list.includes(v as T) ? (v as T) : undefined);

function normStyle(s: any): BlockStyle {
  if (!s || typeof s !== 'object') return {};
  const out: BlockStyle = {
    bg: oneOf(s.bg, ['default', 'surface', 'primary', 'dark', 'gradient', 'image'] as const),
    bgImage: str(s.bgImage, 2000) || undefined,
    padY: oneOf(s.padY, ['none', 's', 'm', 'l', 'xl'] as const),
    align: oneOf(s.align, ['left', 'center'] as const),
    width: oneOf(s.width, ['narrow', 'normal', 'wide', 'full'] as const),
    hideOn: Array.isArray(s.hideOn) ? s.hideOn.filter((d: any) => ['mobile', 'tablet', 'desktop'].includes(d)) : undefined,
    anim: oneOf(s.anim, ['none', 'fade', 'rise', 'zoom'] as const),
    anchor: str(s.anchor, 60) || undefined,
    className: /^[a-z0-9 _-]{1,80}$/i.test(s.className ?? '') ? s.className : undefined,
  };
  return Object.fromEntries(Object.entries(out).filter(([, v]) => v !== undefined && !(Array.isArray(v) && !v.length))) as BlockStyle;
}

/** Validates and normalises any incoming site JSON (from the editor, API or imports). */
export function normSite(input: any): SiteDoc {
  const d = input && typeof input === 'object' ? input : {};
  const b = d.business && typeof d.business === 'object' ? d.business : {};
  const social: Record<string, string> = {};
  if (b.social && typeof b.social === 'object') for (const [k, v] of Object.entries(b.social).slice(0, 12)) if (typeof v === 'string') social[str(k, 30)] = v.slice(0, 300);
  const business = {
    name: str(b.name, 120) || str(d.name, 120) || 'My site',
    industry: str(b.industry, 40),
    tagline: str(b.tagline, 200),
    phone: str(b.phone, 40),
    email: str(b.email, 160),
    whatsapp: str(b.whatsapp, 40),
    address: str(b.address, 300),
    city: str(b.city, 80),
    country: /^[A-Z]{2}$/.test(b.country ?? '') ? b.country : 'IN',
    hours: str(b.hours, 160),
    logo: str(b.logo, 2000),
    currency: /^[A-Z]{3}$/.test(b.currency ?? '') ? b.currency : 'INR',
    social,
  };
  const seen = new Set<string>();
  const pages: Page[] = (Array.isArray(d.pages) ? d.pages : []).slice(0, 50).map((p: any, i: number) => {
    const title = str(p?.title, 80) || `Page ${i + 1}`;
    let slug = typeof p?.slug === 'string' && /^[a-z0-9-]{0,60}$/.test(p.slug) ? p.slug : slugify(title);
    while (seen.has(slug)) slug = `${slug || 'page'}-${i + 1}`;
    seen.add(slug);
    const blocks: Block[] = (Array.isArray(p?.blocks) ? p.blocks : [])
      .slice(0, 80)
      .filter((x: any) => x && typeof x === 'object' && BLOCKS[x.type])
      .map((x: any) => ({
        id: typeof x.id === 'string' && /^[A-Za-z0-9_-]{1,40}$/.test(x.id) ? x.id : uid('b'),
        type: x.type,
        props: x.props && typeof x.props === 'object' && !Array.isArray(x.props) ? x.props : {},
        style: normStyle(x.style),
      }));
    return {
      id: typeof p?.id === 'string' && /^[A-Za-z0-9_-]{1,40}$/.test(p.id) ? p.id : uid('p'),
      slug,
      title,
      inNav: p?.inNav !== false,
      seo: { title: str(p?.seo?.title, 120), description: str(p?.seo?.description, 320), ogImage: str(p?.seo?.ogImage, 2000), noindex: !!p?.seo?.noindex },
      blocks,
    };
  });
  if (!pages.length) pages.push({ id: uid('p'), slug: '', title: 'Home', inNav: true, seo: {}, blocks: [] });
  if (!pages.some((p) => p.slug === '')) pages[0].slug = '';
  const s = d.settings && typeof d.settings === 'object' ? d.settings : {};
  const plugins: Record<string, Record<string, any>> = {};
  if (s.plugins && typeof s.plugins === 'object')
    for (const [k, v] of Object.entries(s.plugins)) {
      if (!PLUGIN_MAP[k] || !v || typeof v !== 'object') continue;
      const c: Record<string, any> = { enabled: !!(v as any).enabled };
      for (const f of PLUGIN_MAP[k].fields) if (typeof (v as any)[f.key] === 'string') c[f.key] = (v as any)[f.key].slice(0, 500);
      plugins[k] = c;
    }
  const app = s.app && typeof s.app === 'object' ? s.app : {};
  return {
    version: 1,
    name: str(d.name, 120) || business.name,
    business,
    theme: normTheme(d.theme),
    pages,
    settings: {
      lang: /^[a-z]{2}(-[A-Z]{2})?$/.test(s.lang ?? '') ? s.lang : 'en',
      favicon: str(s.favicon, 2000),
      customCode: { css: str(s.customCode?.css, 100_000), head: str(s.customCode?.head, 50_000), bodyEnd: str(s.customCode?.bodyEnd, 50_000) },
      plugins,
      pwa: { enabled: s.pwa?.enabled !== false, name: str(s.pwa?.name, 60), shortName: str(s.pwa?.shortName, 18), themeColor: /^#[0-9a-f]{6}$/i.test(s.pwa?.themeColor ?? '') ? s.pwa.themeColor : '', bgColor: /^#[0-9a-f]{6}$/i.test(s.pwa?.bgColor ?? '') ? s.pwa.bgColor : '', icon: str(s.pwa?.icon, 500) },
      app: {
        androidPackage: str(app.androidPackage, 150),
        androidSha256: Array.isArray(app.androidSha256) ? app.androidSha256.filter((x: any) => typeof x === 'string').slice(0, 5).map((x: string) => x.slice(0, 120)) : [],
        iosTeamId: str(app.iosTeamId, 10),
        iosBundleId: str(app.iosBundleId, 155),
        iosAppStoreId: /^\d{5,15}$/.test(app.iosAppStoreId ?? '') ? app.iosAppStoreId : '',
      },
      branding: { hideBadge: !!s.branding?.hideBadge },
      seo: { siteTitle: str(s.seo?.siteTitle, 120), defaultDescription: str(s.seo?.defaultDescription, 320), ogImage: str(s.seo?.ogImage, 2000) },
      actionBar: { enabled: !!s.actionBar?.enabled, bookText: str(s.actionBar?.bookText, 30), bookLink: str(s.actionBar?.bookLink, 300) },
    },
  };
}

export function makeCtx(site: SiteDoc, page: Page, theme: Theme, opts: RenderOptions): Ctx {
  const base = opts.mode === 'export' ? '' : String(opts.basePath ?? '').replace(/\/+$/, '');
  const href = (slug: string) => (opts.mode === 'export' ? (slug ? `${slug}.html` : 'index.html') : `${base}/${slug}`);
  return {
    site,
    page,
    theme,
    opts,
    edit: opts.mode === 'preview',
    h1: { used: false },
    nav: site.pages.filter((p) => p.inNav !== false).slice(0, 10).map((p) => ({ href: href(p.slug), label: p.title, current: p.id === page.id })),
    href,
    base,
  };
}

/** Pieces the editor patches into its live preview without reloading the iframe. */
export function renderParts(site: SiteDoc, page: Page, opts: RenderOptions) {
  const theme = normTheme(site.theme);
  const ctx = makeCtx(site, page, theme, opts);
  // Landmarks: announcement/menu first, then <main>, then the footer (screen readers and "skip to content" rely on it).
  const blocks = page.blocks;
  let a = 0;
  while (a < blocks.length && (blocks[a].type === 'announcement' || blocks[a].type === 'navbar')) a++;
  let z = blocks.length;
  while (z > a && blocks[z - 1].type === 'footer') z--;
  const body = renderBlocks(blocks.slice(0, a), ctx) + `<main id="main">${renderBlocks(blocks.slice(a, z), ctx)}</main>` + renderBlocks(blocks.slice(z), ctx);
  const custom = site.settings.customCode?.css ? '\n' + styleSafe(site.settings.customCode.css) : '';
  const css = buildCss(theme) + (opts.mode === 'preview' ? PREVIEW_CSS : '') + custom;
  return { css, fontsHref: fontsHref(theme), body, bodyClass: `bs-${theme.buttonStyle}${theme.glass ? ' st-glass' : ''}`, theme };
}

export function renderPage(site: SiteDoc, page: Page, opts: RenderOptions): string {
  const parts = renderParts(site, page, opts);
  const publish = opts.mode !== 'preview';
  const code = site.settings.customCode ?? {};
  const allowCode = publish && opts.allowCustomCode !== false;
  const fav = safeImg(site.settings.favicon) ?? 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(iconSvg(site.business.name || site.name, parts.theme.colors));
  const fonts = parts.fontsHref
    ? `<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin><link id="aiw-fonts" rel="stylesheet" href="${esc(parts.fontsHref)}">`
    : '<link id="aiw-fonts" rel="stylesheet" href="data:text/css,">';
  const abar = publish ? actionBar(site, makeCtx(site, page, parts.theme, opts)) : '';
  const badge = publish && opts.badge && !site.settings.branding?.hideBadge ? `<a class="aiw-badge" href="${esc(opts.badge.url)}" rel="noopener" target="_blank">${esc(opts.badge.text)}</a>` : '';
  return `<!doctype html><html lang="${esc(site.settings.lang || 'en')}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">${metaTags(site, page, opts.baseUrl)}<meta name="theme-color" content="${parts.theme.colors.primary}"><link rel="icon" href="${esc(fav)}">${fonts}<style id="aiw-css">${parts.css}</style>${publish ? jsonLd(site, page, opts.baseUrl) : ''}${opts.extraHead ?? ''}${publish ? opts.pluginHtml?.head ?? '' : ''}${allowCode ? code.head ?? '' : ''}</head><body class="${parts.bodyClass}${abar ? ' has-abar' : ''}">${publish ? '<a class="skip" href="#main">Skip to content</a>' : ''}<div id="aiw-root">${parts.body}</div>${abar}${badge}${publish ? opts.pluginHtml?.body ?? '' : ''}${allowCode ? code.bodyEnd ?? '' : ''}</body></html>`;
}

/** Phone-only bottom bar with Call, WhatsApp and Book buttons (Settings → Quick action bar). */
function actionBar(site: SiteDoc, ctx: Ctx): string {
  const ab = site.settings.actionBar;
  if (!ab?.enabled) return '';
  const biz = site.business;
  const tel = String(biz.phone ?? '').replace(/[^0-9+]/g, '');
  const wa = String(biz.whatsapp ?? '').replace(/[^0-9]/g, '');
  const raw = safeUrl(ab.bookLink || '/contact');
  const bookHref = raw.startsWith('/') && !raw.startsWith('//') ? ctx.href(raw.split('#')[0].replace(/^\/+|\/+$/g, '')) + (raw.includes('#') ? '#' + raw.split('#')[1] : '') : raw;
  const links = [
    tel && `<a href="tel:${esc(tel)}">${iconTag('phone')}Call</a>`,
    wa && `<a href="https://wa.me/${esc(wa)}" rel="noopener" target="_blank">${iconTag('message-circle')}WhatsApp</a>`,
    ab.bookText && `<a class="pri" href="${esc(bookHref)}">${iconTag('calendar')}${esc(ab.bookText)}</a>`,
  ].filter(Boolean);
  return links.length ? `<nav class="abar" aria-label="Quick actions">${links.join('')}</nav>` : '';
}

export function findPage(site: SiteDoc, path: string): Page | undefined {
  const slug = decodeURIComponent(path).replace(/^\/+|\/+$/g, '').replace(/\.html$/, '').toLowerCase();
  return site.pages.find((p) => p.slug === (slug === 'index' ? '' : slug));
}
