import {
  renderPage, renderPlugins, buildCsp, findPage, pwaHead, normSite, NONCE, newBlock, esc, type SiteDoc, type Page,
} from '@aiw/renderer';
import { config, siteUrl } from '../config.ts';
import type { DB } from '../db/index.ts';
import { json } from '../db/index.ts';
import { brandingFor, getSetting, limitsFor, type HostInfo, type Limits, type User } from '../core.ts';
import { signToken, token } from '../security/crypto.ts';
import type { SiteRow } from './sites.ts';

export const FORM_TOKEN = '__AIW_FT__';

export interface LiveSite { row: SiteRow; doc: SiteDoc; owner: User; limits: Limits; baseUrl: string; badge: { text: string; url: string } | null; disabledPlugins: Set<string>; turnstileKey?: string }

const siteCache = new Map<string, { at: number; v: LiveSite | null; id?: string }>();
const htmlCache = new Map<string, { html: string; csp: string }>();

export function invalidateSite(siteId?: string) {
  if (!siteId) {
    siteCache.clear();
    htmlCache.clear();
    return;
  }
  for (const [k, v] of siteCache) if (v.id === siteId || k === 'id:' + siteId) siteCache.delete(k);
  for (const k of htmlCache.keys()) if (k.startsWith(siteId + ':')) htmlCache.delete(k);
}

/** Loads a published site for a site host (subdomain or verified custom domain), with a 30 s cache. */
export async function loadLiveSite(db: DB, h: HostInfo): Promise<LiveSite | null> {
  const key = h.siteId ? 'id:' + h.siteId : 'slug:' + h.slug;
  const c = siteCache.get(key);
  // Live sites are cached for 30 s; misses only for 5 s so a first publish shows up at once.
  if (c && Date.now() - c.at < (c.v ? 30_000 : 5_000)) return c.v;
  const row = h.siteId ? await db.get<SiteRow>('SELECT * FROM sites WHERE id = ?', [h.siteId]) : await db.get<SiteRow>('SELECT * FROM sites WHERE slug = ?', [h.slug]);
  let v: LiveSite | null = null;
  if (row && row.status === 'published' && row.published) {
    const owner = await db.get<User>('SELECT * FROM users WHERE id = ?', [row.owner_id]);
    const tenant = await db.get('SELECT status FROM tenants WHERE id = ?', [row.tenant_id]);
    if (owner && owner.status === 'active' && tenant?.status !== 'suspended') {
      const limits = await limitsFor(db, owner);
      const primary = limits.customDomain ? await db.get("SELECT hostname FROM domains WHERE kind = 'site' AND target_id = ? AND status = 'active' ORDER BY created_at LIMIT 1", [row.id]) : null;
      const doc = normSite(json(row.published, {}));
      const brand = await brandingFor(db, row.tenant_id);
      const panel = await db.get('SELECT panel_domain FROM tenants WHERE id = ?', [row.tenant_id]);
      const platform = await getSetting<{ disabled?: string[] }>(db, 'plugins', {});
      const ts = doc.settings.plugins?.turnstile;
      v = {
        row, doc, owner, limits,
        baseUrl: primary ? `https://${primary.hostname}` : siteUrl(row.slug),
        badge: limits.removeBadge && doc.settings.branding?.hideBadge ? null : { text: `Made with ${brand.name}`, url: panel?.panel_domain ? `https://${panel.panel_domain}` : config.appUrl },
        disabledPlugins: new Set(platform.disabled ?? []),
        turnstileKey: ts?.enabled && !(platform.disabled ?? []).includes('turnstile') ? ts.siteKey : undefined,
      };
    }
  }
  siteCache.set(key, { at: Date.now(), v, id: row?.id });
  if (siteCache.size > 5000) siteCache.clear();
  return v;
}

const hasCustomCode = (doc: SiteDoc, limits: Limits) =>
  limits.customCode && (!!doc.settings.customCode?.head?.trim() || !!doc.settings.customCode?.bodyEnd?.trim() || doc.pages.some((p) => p.blocks.some((b) => b.type === 'html')));

function notFoundPage(doc: SiteDoc): Page {
  const home = doc.pages.find((p) => p.slug === '') ?? doc.pages[0];
  const nav = home?.blocks.find((b) => b.type === 'navbar');
  const foot = home?.blocks.find((b) => b.type === 'footer');
  const msg = newBlock('text', { title: 'Page not found', body: 'Sorry, this page does not exist. [Go to the home page](/)' });
  msg.style = { width: 'narrow', padY: 'xl', align: 'center' };
  return { id: 'p_404', slug: '404', title: 'Page not found', seo: { noindex: true }, blocks: [nav, msg, foot].filter(Boolean) as any };
}

/** Renders a page. HTML is cached per site version with placeholders; nonce and form token are filled per request. */
export function renderLive(live: LiveSite, path: string, sentBlockId?: string, base = '', errorBlockId?: string): { status: number; html: string; csp: string } {
  const { row, doc, limits } = live;
  let page = findPage(doc, path);
  const status = page ? 200 : 404;
  if (!page) page = notFoundPage(doc);
  const key = `${row.id}:${row.published_version}:${base}:${page.slug}:${sentBlockId ?? ''}:${errorBlockId ?? ''}`;
  let cached = htmlCache.get(key);
  if (!cached) {
    const plugins = renderPlugins(doc.settings.plugins, live.disabledPlugins);
    const custom = hasCustomCode(doc, limits);
    const app = doc.settings.app ?? {};
    const banner = app.iosAppStoreId ? `<meta name="apple-itunes-app" content="app-id=${esc(app.iosAppStoreId)}">` : '';
    const html = renderPage(doc, page, {
      mode: 'publish',
      baseUrl: live.baseUrl, // canonical address: custom domain if connected, else the free address
      basePath: base,
      formAction: `${base}/_aiw/form`,
      formToken: () => FORM_TOKEN,
      sentBlockId,
      errorBlockId,
      buyHref: limits.ecommerce ? (bid, i) => `${base}/_aiw/buy/${encodeURIComponent(bid)}/${i}` : undefined,
      pluginHtml: plugins,
      // Install-as-app needs the site's own origin; a sandboxed /s/<name> page cannot register a service worker.
      extraHead: (base ? '' : pwaHead(doc)) + banner,
      allowCustomCode: limits.customCode,
      badge: live.badge,
      turnstileSiteKey: live.turnstileKey,
    });
    const csp = buildCsp(plugins.csp, { nonce: NONCE, customCode: custom, https: live.baseUrl.startsWith('https:') });
    cached = { html, csp };
    if (htmlCache.size > 2000) htmlCache.clear();
    htmlCache.set(key, cached);
  }
  const nonce = token(16);
  return {
    status,
    html: cached.html.split(NONCE).join(nonce).split(FORM_TOKEN).join(signToken(row.id, 'form')),
    csp: cached.csp.split(NONCE).join(nonce),
  };
}

// ---------------------------------------------------------------- cookie-less page view counter (batched)
const BOT = /bot|crawl|spider|slurp|facebookexternalhit|preview|monitor|curl|wget|python|headless|lighthouse/i;
const counts = new Map<string, number>();
export function countView(siteId: string, path: string, ua: string) {
  if (!ua || BOT.test(ua)) return;
  const day = new Date().toISOString().slice(0, 10);
  const k = `${siteId}|${day}|${path.slice(0, 120) || '/'}`;
  counts.set(k, (counts.get(k) ?? 0) + 1);
}
export async function flushViews(db: DB) {
  if (!counts.size) return;
  const batch = [...counts];
  counts.clear();
  for (const [k, n] of batch) {
    const [site, day, path] = k.split('|');
    await db.run('INSERT INTO analytics_daily (site_id, day, path, views) VALUES (?,?,?,?) ON CONFLICT (site_id, day, path) DO UPDATE SET views = analytics_daily.views + ?', [site, day, path, n, n]);
  }
}

/** Minimal standalone page (payments, errors) using the site's colours, no platform branding. */
export function simplePage(title: string, body: string, color = '#4F46E5') {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${esc(title)}</title><style>body{margin:0;min-height:100dvh;display:grid;place-items:center;background:#F6F7FB;color:#111827;font:16px/1.55 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;padding:1.25rem}.c{background:#fff;max-width:440px;width:100%;border-radius:18px;padding:2rem;box-shadow:0 20px 50px -24px rgba(15,23,42,.35);text-align:center}h1{font-size:1.35rem;margin:.2rem 0 .6rem}p{color:#4B5563}.b{display:inline-block;margin-top:1rem;background:${color};color:#fff;border:0;border-radius:12px;padding:.85rem 1.3rem;font-weight:700;text-decoration:none;cursor:pointer;font-size:1rem}.qr{margin:1rem auto;max-width:240px}.qr svg{width:100%;height:auto}small{color:#6B7280}code{background:#F3F4F6;padding:.15rem .4rem;border-radius:6px}</style></head><body><main class="c">${body}</main></body></html>`;
}
