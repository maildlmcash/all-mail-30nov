import type { FastifyInstance } from 'fastify';
import QRCode from 'qrcode';
import { z } from 'zod';
import { auditSeo, autoSeo, normSite, PLUGIN_MAP, renderPage, renderSitemap, renderRobots, type SiteDoc } from '@aiw/renderer';
import { applyDesign } from '@aiw/templates';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { config, siteUrl } from '../config.ts';
import type { DB } from '../db/index.ts';
import { json, now } from '../db/index.ts';
import { fail, ipOf, isAdmin, limitsFor, parse, requireUser, type User } from '../core.ts';
import { decrypt, encrypt, rid } from '../security/crypto.ts';
import { audit } from '../security/audit.ts';
import {
  canAccess, createSite, deleteSite, draftOf, getSiteFor, listSitesFor, publishSite, saveDraft, siteSummary, uniqueSlug, type SiteRow,
} from '../services/sites.ts';
import { addDomain, domainView, verifyDomain } from '../services/domains.ts';
import { gatewayStatus, GATEWAY_MAP, markPaid, orderView, REFUNDABLE, refundOrder, setGatewayConfig, type GatewayId } from '../services/payments.ts';
import { APP_ID_RE, capacitorProject } from '../services/mobile.ts';
import { saveUpload, MAX_UPLOAD, mediaUrl, removeMedia } from '../services/media.ts';
import { invalidateSite } from '../services/publish.ts';
import { refreshHostMap } from '../core.ts';
import { emit } from '../services/webhooks.ts';
import { zip } from '../services/zip.ts';

const MASK = '••••••';
const P = (req: any) => req.params as Record<string, string>;

/** Secret plugin fields (e.g. Turnstile secret) live encrypted in `secrets`, never inside the site JSON. */
async function moveSecrets(db: DB, siteId: string, doc: SiteDoc) {
  for (const [pid, cfg] of Object.entries(doc.settings.plugins ?? {})) {
    for (const f of PLUGIN_MAP[pid]?.fields.filter((x) => x.secret) ?? []) {
      const v = String(cfg[f.key] ?? '');
      const name = `plugin:${pid}:${f.key}`;
      if (v && v !== MASK)
        await db.run('INSERT INTO secrets (id, owner_kind, owner_id, name, value_enc, updated_at) VALUES (?,?,?,?,?,?) ON CONFLICT (owner_kind, owner_id, name) DO UPDATE SET value_enc = excluded.value_enc, updated_at = excluded.updated_at', [rid('sec'), 'site', siteId, name, encrypt(v, `site:${siteId}:${name}`), now()]);
      if (!v) await db.run("DELETE FROM secrets WHERE owner_kind = 'site' AND owner_id = ? AND name = ?", [siteId, name]);
      cfg[f.key] = v ? MASK : '';
    }
  }
  return doc;
}

export async function pluginSecret(db: DB, siteId: string, pid: string, key: string): Promise<string | null> {
  const name = `plugin:${pid}:${key}`;
  const r = await db.get("SELECT value_enc FROM secrets WHERE owner_kind = 'site' AND owner_id = ? AND name = ?", [siteId, name]);
  return r ? decrypt(r.value_enc, `site:${siteId}:${name}`) : null;
}

async function siteDetail(db: DB, s: SiteRow) {
  const domains = await db.all("SELECT * FROM domains WHERE kind = 'site' AND target_id = ? ORDER BY created_at", [s.id]);
  return { site: siteSummary(s), draft: draftOf(s), domains: domains.map(domainView), hasUnpublished: s.published !== s.draft };
}

export default async function siteRoutes(app: FastifyInstance, db: DB) {
  const owner = async (s: SiteRow) => (await db.get<User>('SELECT * FROM users WHERE id = ?', [s.owner_id]))!;

  app.get('/api/sites', async (req) => {
    const a = await requireUser(db, req);
    const q = parse(z.object({ q: z.string().max(80).default(''), limit: z.coerce.number().int().min(1).max(200).default(100), offset: z.coerce.number().int().min(0).default(0) }), req.query);
    return { sites: await listSitesFor(db, a.user, q.q, q.limit, q.offset) };
  });

  app.post('/api/sites', { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, async (req) => {
    const a = await requireUser(db, req);
    const b = parse(
      z.object({
        name: z.string().trim().min(2).max(120),
        slug: z.string().max(40).optional(),
        templateId: z.string().max(120).optional(),
        blank: z.boolean().optional(),
        ownerId: z.string().max(40).optional(),
        instant: z.object({ industry: z.string().max(40), city: z.string().max(80).optional(), phone: z.string().max(40).optional(), email: z.string().max(160).optional(), whatsapp: z.string().max(40).optional(), mood: z.string().max(20).optional(), style: z.string().max(20).optional(), hero: z.string().max(20).optional(), layout: z.string().max(20).optional(), ai: z.boolean().optional(), lang: z.string().max(5).optional(), tagline: z.string().max(200).optional() }).optional(),
      }),
      req.body,
    );
    let ownerUser = a.user;
    if (b.ownerId && b.ownerId !== a.user.id) {
      const target = await db.get<User>('SELECT * FROM users WHERE id = ?', [b.ownerId]);
      if (!target || !(isAdmin(a.user) || (a.user.role === 'distributor' && target.tenant_id === a.user.tenant_id))) fail(403, 'You cannot create sites for this user');
      ownerUser = target!;
    }
    return createSite(db, ownerUser, b, a.user, ipOf(req));
  });

  app.get('/api/sites/:id', async (req) => {
    const a = await requireUser(db, req);
    return siteDetail(db, await getSiteFor(db, a.user, P(req).id));
  });

  app.put('/api/sites/:id', { bodyLimit: 3 * 1024 * 1024 }, async (req) => {
    const a = await requireUser(db, req);
    const s = await getSiteFor(db, a.user, P(req).id);
    const b = parse(z.object({ draft: z.record(z.string(), z.any()), baseUpdatedAt: z.string().max(40).optional() }), req.body);
    if (b.baseUpdatedAt && b.baseUpdatedAt !== s.updated_at) fail(409, 'This site was changed in another tab or by a teammate. Reload to get the latest version.', 'conflict');
    const doc = await moveSecrets(db, s.id, normSite(b.draft));
    return saveDraft(db, a.user, s, doc);
  });

  app.patch('/api/sites/:id', async (req) => {
    const a = await requireUser(db, req);
    const s = await getSiteFor(db, a.user, P(req).id);
    const b = parse(z.object({ name: z.string().trim().min(2).max(120).optional(), slug: z.string().trim().toLowerCase().regex(/^[a-z0-9-]{3,40}$/).optional() }), req.body);
    if (b.slug && b.slug !== s.slug) {
      const slug = await uniqueSlug(db, b.slug, b.slug);
      if (slug !== b.slug) fail(409, 'That address is taken. Try another.');
      await db.run('UPDATE sites SET slug = ? WHERE id = ?', [slug, s.id]);
    }
    if (b.name) await db.run('UPDATE sites SET name = ? WHERE id = ?', [b.name, s.id]);
    invalidateSite(s.id);
    return siteDetail(db, (await db.get<SiteRow>('SELECT * FROM sites WHERE id = ?', [s.id]))!);
  });

  app.post('/api/sites/:id/publish', async (req) => {
    const a = await requireUser(db, req);
    return { site: await publishSite(db, a.user, await getSiteFor(db, a.user, P(req).id), ipOf(req)) };
  });

  app.post('/api/sites/:id/unpublish', async (req) => {
    const a = await requireUser(db, req);
    const s = await getSiteFor(db, a.user, P(req).id);
    await db.run("UPDATE sites SET status = 'draft', updated_at = ? WHERE id = ? AND status <> 'suspended'", [now(), s.id]);
    invalidateSite(s.id);
    await audit(db, { actor: a.user.id, tenant: s.tenant_id, action: 'site.unpublish', target: s.id, ip: ipOf(req) });
    return { ok: true };
  });

  app.post('/api/sites/:id/duplicate', async (req) => {
    const a = await requireUser(db, req);
    const s = await getSiteFor(db, a.user, P(req).id);
    return createSite(db, await owner(s), { name: `${s.name} (copy)`, doc: draftOf(s) }, a.user, ipOf(req));
  });

  app.delete('/api/sites/:id', async (req) => {
    const a = await requireUser(db, req);
    await deleteSite(db, a.user, await getSiteFor(db, a.user, P(req).id), ipOf(req));
    await refreshHostMap(db);
    return { ok: true };
  });

  // ---- versions
  app.get('/api/sites/:id/versions', async (req) => {
    const a = await requireUser(db, req);
    const s = await getSiteFor(db, a.user, P(req).id);
    return { versions: await db.all('SELECT id, version, created_by, created_at FROM site_versions WHERE site_id = ? ORDER BY version DESC LIMIT 30', [s.id]) };
  });
  app.post('/api/sites/:id/versions/:vid/restore', async (req) => {
    const a = await requireUser(db, req);
    const s = await getSiteFor(db, a.user, P(req).id);
    const v = await db.get('SELECT data, version FROM site_versions WHERE id = ? AND site_id = ?', [P(req).vid, s.id]);
    if (!v) fail(404, 'Version not found');
    await db.run('UPDATE sites SET draft = ?, updated_at = ? WHERE id = ?', [v.data, now(), s.id]);
    await audit(db, { actor: a.user.id, tenant: s.tenant_id, action: 'site.restore_version', target: s.id, ip: ipOf(req), meta: { version: v.version } });
    return siteDetail(db, (await db.get<SiteRow>('SELECT * FROM sites WHERE id = ?', [s.id]))!);
  });

  // ---- preview in a new tab: sandboxed so no script can ever run on the dashboard origin
  app.get('/api/sites/:id/preview', async (req, reply) => {
    const a = await requireUser(db, req);
    const s = await getSiteFor(db, a.user, P(req).id);
    const doc = draftOf(s);
    const slug = String((req.query as any).page ?? '');
    const page = doc.pages.find((p) => p.slug === slug) ?? doc.pages[0];
    // Framable only by the dashboard itself (site thumbnails); the CSP sandbox keeps it scriptless and origin-less.
    return reply
      .header('x-frame-options', 'SAMEORIGIN')
      .header('cache-control', 'private, no-cache')
      .header('content-security-policy', "sandbox allow-popups; default-src 'none'; img-src * data: blob:; style-src 'unsafe-inline' https://fonts.googleapis.com; font-src data: https://fonts.gstatic.com; frame-src https://www.youtube-nocookie.com https://player.vimeo.com https://www.google.com; frame-ancestors 'self'")
      .type('text/html; charset=utf-8')
      .send(renderPage(doc, page, { mode: 'preview' }));
  });

  // ---- SEO + design
  app.get('/api/sites/:id/seo', async (req) => {
    const a = await requireUser(db, req);
    return auditSeo(draftOf(await getSiteFor(db, a.user, P(req).id)));
  });
  app.post('/api/sites/:id/seo/auto', async (req) => {
    const a = await requireUser(db, req);
    const s = await getSiteFor(db, a.user, P(req).id);
    const { site, changes } = autoSeo(draftOf(s));
    const saved = await saveDraft(db, a.user, s, site);
    return { ...saved, changes, audit: auditSeo(site) };
  });
  app.post('/api/sites/:id/design', async (req) => {
    const a = await requireUser(db, req);
    const s = await getSiteFor(db, a.user, P(req).id);
    const b = parse(z.object({ palette: z.string().max(40).optional(), font: z.string().max(40).optional(), style: z.string().max(40).optional() }), req.body);
    return saveDraft(db, a.user, s, applyDesign(draftOf(s), b));
  });

  // ---- domains
  app.get('/api/sites/:id/domains', async (req) => {
    const a = await requireUser(db, req);
    const s = await getSiteFor(db, a.user, P(req).id);
    return { domains: (await db.all("SELECT * FROM domains WHERE kind = 'site' AND target_id = ?", [s.id])).map(domainView), subdomain: siteUrl(s.slug) };
  });
  app.post('/api/sites/:id/domains', async (req) => {
    const a = await requireUser(db, req);
    const s = await getSiteFor(db, a.user, P(req).id);
    if (!(await limitsFor(db, await owner(s))).customDomain) fail(402, 'Custom domains are available on paid plans', 'limit');
    const b = parse(z.object({ hostname: z.string().max(260) }), req.body);
    const d = await addDomain(db, 'site', s.id, s.tenant_id, b.hostname);
    await audit(db, { actor: a.user.id, tenant: s.tenant_id, action: 'domain.add', target: d.id, ip: ipOf(req), meta: { hostname: d.hostname } });
    return { domain: domainView(d) };
  });
  const domainFor = async (user: User, id: string) => {
    const d = await db.get('SELECT * FROM domains WHERE id = ?', [id]);
    if (!d) fail(404, 'Domain not found');
    if (d.kind === 'site') {
      const s = await db.get<SiteRow>('SELECT * FROM sites WHERE id = ?', [d.target_id]);
      if (!s || !canAccess(user, s)) fail(404, 'Domain not found');
    } else if (!(isAdmin(user) || (user.role === 'distributor' && d.target_id === user.tenant_id))) fail(404, 'Domain not found');
    return d;
  };
  app.post('/api/domains/:id/verify', { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } }, async (req) => {
    const a = await requireUser(db, req);
    const d = await domainFor(a.user, P(req).id);
    const r = await verifyDomain(db, d);
    if (r.ok) {
      invalidateSite(d.target_id);
      const s = d.kind === 'site' ? await db.get<SiteRow>('SELECT * FROM sites WHERE id = ?', [d.target_id]) : null;
      if (s) emit(db, await owner(s), 'domain.verified', { hostname: d.hostname, siteId: s.id });
    }
    return { ...r, domain: domainView(await db.get('SELECT * FROM domains WHERE id = ?', [d.id])) };
  });
  app.delete('/api/domains/:id', async (req) => {
    const a = await requireUser(db, req);
    const d = await domainFor(a.user, P(req).id);
    await db.run('DELETE FROM domains WHERE id = ?', [d.id]);
    if (d.kind === 'panel') await db.run('UPDATE tenants SET panel_domain = NULL WHERE id = ? AND panel_domain = ?', [d.target_id, d.hostname]);
    await refreshHostMap(db);
    invalidateSite(d.target_id);
    await audit(db, { actor: a.user.id, tenant: d.tenant_id, action: 'domain.remove', target: d.id, ip: ipOf(req), meta: { hostname: d.hostname } });
    return { ok: true };
  });

  // ---- forms / leads
  app.get('/api/sites/:id/forms', async (req) => {
    const a = await requireUser(db, req);
    const s = await getSiteFor(db, a.user, P(req).id);
    const q = parse(z.object({ limit: z.coerce.number().int().min(1).max(200).default(50), offset: z.coerce.number().int().min(0).default(0) }), req.query);
    const rows = await db.all('SELECT * FROM form_submissions WHERE site_id = ? ORDER BY created_at DESC LIMIT ? OFFSET ?', [s.id, q.limit, q.offset]);
    const total = Number((await db.get('SELECT COUNT(*) AS n FROM form_submissions WHERE site_id = ?', [s.id]))?.n ?? 0);
    const unread = Number((await db.get('SELECT COUNT(*) AS n FROM form_submissions WHERE site_id = ? AND is_read = 0', [s.id]))?.n ?? 0);
    return { total, unread, items: rows.map((r) => ({ id: r.id, page: r.page, blockId: r.block_id, data: json(r.data, {}), read: !!r.is_read, createdAt: r.created_at })) };
  });
  app.post('/api/sites/:id/forms/read-all', async (req) => {
    const a = await requireUser(db, req);
    const s = await getSiteFor(db, a.user, P(req).id);
    await db.run('UPDATE form_submissions SET is_read = 1 WHERE site_id = ?', [s.id]);
    return { ok: true };
  });
  app.delete('/api/sites/:id/forms/:fid', async (req) => {
    const a = await requireUser(db, req);
    const s = await getSiteFor(db, a.user, P(req).id);
    await db.run('DELETE FROM form_submissions WHERE id = ? AND site_id = ?', [P(req).fid, s.id]);
    return { ok: true };
  });
  app.get('/api/sites/:id/forms.csv', async (req, reply) => {
    const a = await requireUser(db, req);
    const s = await getSiteFor(db, a.user, P(req).id);
    const rows = await db.all('SELECT * FROM form_submissions WHERE site_id = ? ORDER BY created_at DESC LIMIT 10000', [s.id]);
    // Prefix cells that start with = + - @ so spreadsheets never execute them as formulas.
    const cell = (v: unknown) => {
      let t = String(v ?? '');
      if (/^[=+\-@\t\r]/.test(t)) t = "'" + t;
      return `"${t.replace(/"/g, '""')}"`;
    };
    const lines = [['date', 'type', 'name', 'email', 'phone', 'service', 'booking date', 'booking time', 'message', 'page'].map(cell).join(',')];
    for (const r of rows) {
      const d = json<any>(r.data, {});
      const type = d.type === 'booking' ? 'booking' : d.message ? 'message' : 'newsletter';
      lines.push([r.created_at, type, d.name, d.email, d.phone, d.service, d.date, d.time, d.message, r.page].map(cell).join(','));
    }
    return reply.header('content-type', 'text/csv; charset=utf-8').header('content-disposition', `attachment; filename="${s.slug}-leads.csv"`).send('﻿' + lines.join('\r\n'));
  });

  // ---- analytics
  app.get('/api/sites/:id/analytics', async (req) => {
    const a = await requireUser(db, req);
    const s = await getSiteFor(db, a.user, P(req).id);
    const days = Math.min(365, Math.max(7, Number((req.query as any).days) || 30));
    const since = new Date(Date.now() - (days - 1) * 86400_000).toISOString().slice(0, 10);
    const daily = await db.all('SELECT day, SUM(views) AS views FROM analytics_daily WHERE site_id = ? AND day >= ? GROUP BY day ORDER BY day', [s.id, since]);
    const top = await db.all('SELECT path, SUM(views) AS views FROM analytics_daily WHERE site_id = ? AND day >= ? GROUP BY path ORDER BY views DESC LIMIT 10', [s.id, since]);
    const map = new Map(daily.map((d) => [d.day, Number(d.views)]));
    const series = Array.from({ length: days }, (_, i) => {
      const day = new Date(Date.now() - (days - 1 - i) * 86400_000).toISOString().slice(0, 10);
      return { day, views: map.get(day) ?? 0 };
    });
    const leads = Number((await db.get('SELECT COUNT(*) AS n FROM form_submissions WHERE site_id = ? AND created_at >= ?', [s.id, since]))?.n ?? 0);
    return { days, total: series.reduce((t, d) => t + d.views, 0), leads, series, top: top.map((t) => ({ path: t.path, views: Number(t.views) })) };
  });

  // ---- plugin secret status (masked) for the Apps panel
  app.get('/api/sites/:id/plugins', async (req) => {
    const a = await requireUser(db, req);
    const s = await getSiteFor(db, a.user, P(req).id);
    const rows = await db.all("SELECT name FROM secrets WHERE owner_kind = 'site' AND owner_id = ? AND name LIKE 'plugin:%'", [s.id]);
    return { secrets: rows.map((r) => r.name) };
  });

  // ---- payments (site checkout) and orders
  app.get('/api/sites/:id/payments', async (req) => {
    const a = await requireUser(db, req);
    const s = await getSiteFor(db, a.user, P(req).id);
    return { gateways: await gatewayStatus(db, 'site', s.id), ecommerce: (await limitsFor(db, await owner(s))).ecommerce };
  });
  app.put('/api/sites/:id/payments/:gw', async (req) => {
    const a = await requireUser(db, req);
    const s = await getSiteFor(db, a.user, P(req).id);
    if (!(await limitsFor(db, await owner(s))).ecommerce) fail(402, 'Online payments are available on paid plans', 'limit');
    const gw = P(req).gw as GatewayId;
    if (!GATEWAY_MAP[gw] || gw === 'test') fail(400, 'Unknown payment gateway');
    const b = parse(z.object({ fields: z.record(z.string(), z.string().max(300)).nullable() }), req.body);
    await setGatewayConfig(db, 'site', s.id, gw, b.fields);
    await audit(db, { actor: a.user.id, tenant: s.tenant_id, action: b.fields ? 'payments.configure' : 'payments.remove', target: s.id, ip: ipOf(req), meta: { gateway: gw } });
    return { gateways: await gatewayStatus(db, 'site', s.id) };
  });
  app.get('/api/sites/:id/orders', async (req) => {
    const a = await requireUser(db, req);
    const s = await getSiteFor(db, a.user, P(req).id);
    const rows = await db.all('SELECT * FROM orders WHERE site_id = ? ORDER BY created_at DESC LIMIT 200', [s.id]);
    return { orders: rows.map((o) => ({ ...orderView(o), refundable: REFUNDABLE.includes(o.status) && o.gateway_owner === `site:${s.id}` })) };
  });
  app.post('/api/sites/:id/orders/:oid/refund', { config: { rateLimit: { max: 20, timeWindow: '10 minutes' } } }, async (req) => {
    const a = await requireUser(db, req);
    const s = await getSiteFor(db, a.user, P(req).id);
    const b = parse(z.object({ amount: z.coerce.number().positive().max(10_000_000), reason: z.string().trim().max(300).default('') }), req.body);
    const o = await db.get('SELECT * FROM orders WHERE id = ? AND site_id = ?', [P(req).oid, s.id]);
    if (!o) fail(404, 'Order not found');
    if (o.gateway_owner !== `site:${s.id}`) fail(403, 'This payment went to another account, so it cannot be refunded from here.');
    return refundOrder(db, o.id, Math.round(b.amount * 100), a.user, b.reason);
  });
  app.post('/api/sites/:id/orders/:oid/mark-paid', async (req) => {
    const a = await requireUser(db, req);
    const s = await getSiteFor(db, a.user, P(req).id);
    const o = await db.get('SELECT * FROM orders WHERE id = ? AND site_id = ?', [P(req).oid, s.id]);
    if (!o) fail(404, 'Order not found');
    if (o.gateway !== 'upi') fail(400, 'Only UPI orders are confirmed manually');
    await markPaid(db, o.id, 'manual-upi', 'manual', a.user.id);
    return { ok: true };
  });

  // ---- mobile app
  app.get('/api/sites/:id/app', async (req) => {
    const a = await requireUser(db, req);
    const s = await getSiteFor(db, a.user, P(req).id);
    const d = draftOf(s);
    const builds = await db.all('SELECT * FROM app_builds WHERE site_id = ? ORDER BY created_at DESC LIMIT 20', [s.id]);
    return {
      app: { appName: d.settings.pwa?.name || d.business.name, ...d.settings.app, appId: d.settings.app?.androidPackage || `com.${s.slug.replace(/[^a-z0-9]/g, '')}.app` },
      enabled: (await limitsFor(db, await owner(s))).mobileApp,
      published: s.status === 'published',
      url: siteUrl(s.slug),
      builds: builds.map((b) => ({ id: b.id, platform: b.platform, status: b.status, note: b.note, config: json(b.config, {}), createdAt: b.created_at, updatedAt: b.updated_at })),
    };
  });
  app.put('/api/sites/:id/app', async (req) => {
    const a = await requireUser(db, req);
    const s = await getSiteFor(db, a.user, P(req).id);
    const b = parse(
      z.object({
        appName: z.string().trim().min(2).max(40),
        appId: z.string().trim().regex(APP_ID_RE, 'Use reverse-domain format like com.mybrand.app'),
        androidSha256: z.array(z.string().regex(/^([0-9A-F]{2}:){31}[0-9A-F]{2}$/i, 'SHA-256 fingerprint looks wrong')).max(5).default([]),
        iosTeamId: z.string().regex(/^([A-Z0-9]{10})?$/, 'Apple Team ID is 10 letters/digits').default(''),
        iosAppStoreId: z.string().regex(/^(\d{5,15})?$/).default(''),
      }),
      req.body,
    );
    const d = draftOf(s);
    d.settings.pwa = { ...(d.settings.pwa ?? { enabled: true }), name: b.appName };
    d.settings.app = { androidPackage: b.appId, androidSha256: b.androidSha256, iosTeamId: b.iosTeamId, iosBundleId: b.appId, iosAppStoreId: b.iosAppStoreId };
    return saveDraft(db, a.user, s, d);
  });
  app.get('/api/sites/:id/app/package.zip', async (req, reply) => {
    const a = await requireUser(db, req);
    const s = await getSiteFor(db, a.user, P(req).id);
    if (!(await limitsFor(db, await owner(s))).mobileApp) fail(402, 'Mobile apps are available on paid plans', 'limit');
    if (s.status !== 'published') fail(400, 'Publish the site first – the app opens your live site');
    const d = draftOf(s);
    const appId = d.settings.app?.androidPackage || `com.${s.slug.replace(/[^a-z0-9]/g, '')}.app`;
    const primary = await db.get("SELECT hostname FROM domains WHERE kind = 'site' AND target_id = ? AND status = 'active' ORDER BY created_at LIMIT 1", [s.id]);
    const url = primary ? `https://${primary.hostname}` : siteUrl(s.slug);
    const buf = capacitorProject(d, url, { appName: d.settings.pwa?.name || d.business.name, appId, version: '1.0.0' });
    return reply.header('content-type', 'application/zip').header('content-disposition', `attachment; filename="${s.slug}-mobile-app.zip"`).send(buf);
  });
  app.post('/api/sites/:id/app/builds', async (req) => {
    const a = await requireUser(db, req);
    const s = await getSiteFor(db, a.user, P(req).id);
    if (!(await limitsFor(db, await owner(s))).mobileApp) fail(402, 'Mobile apps are available on paid plans', 'limit');
    const b = parse(z.object({ platform: z.enum(['android', 'ios', 'both']), version: z.string().regex(/^\d{1,3}\.\d{1,3}\.\d{1,3}$/).default('1.0.0'), notes: z.string().max(500).default('') }), req.body);
    const d = draftOf(s);
    const id = rid('bld');
    const cfg = { appName: d.settings.pwa?.name || d.business.name, appId: d.settings.app?.androidPackage, version: b.version, notes: b.notes };
    await db.run('INSERT INTO app_builds (id, site_id, user_id, platform, config, status, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?)', [id, s.id, a.user.id, b.platform, JSON.stringify(cfg), 'requested', now(), now()]);
    emit(db, await owner(s), 'app.build.requested', { id, siteId: s.id, platform: b.platform, ...cfg });
    await audit(db, { actor: a.user.id, tenant: s.tenant_id, action: 'app.build_request', target: id, ip: ipOf(req) });
    return { ok: true, id };
  });

  // ---- static export (no lock-in)
  app.get('/api/sites/:id/export.zip', async (req, reply) => {
    const a = await requireUser(db, req);
    const s = await getSiteFor(db, a.user, P(req).id);
    const d = draftOf(s);
    const files: { name: string; data: string | Buffer }[] = [];
    const base = siteUrl(s.slug);
    for (const p of d.pages) files.push({ name: `${p.slug || 'index'}.html`, data: renderPage(d, p, { mode: 'export', baseUrl: base, allowCustomCode: true }) });
    const used = new Set<string>(JSON.stringify(d).match(/\/media\/m_[A-Za-z0-9]+\.(png|jpg|gif|webp|avif)/g) ?? []);
    for (const m of used) {
      try {
        files.push({ name: m.slice(1), data: await fs.readFile(path.join(config.mediaDir, m.slice(7))) });
      } catch {
        /* missing file */
      }
    }
    files.push({ name: 'sitemap.xml', data: renderSitemap(d, base) }, { name: 'robots.txt', data: renderRobots(base) }, { name: 'site.json', data: JSON.stringify(d, null, 2) });
    await audit(db, { actor: a.user.id, tenant: s.tenant_id, action: 'site.export', target: s.id, ip: ipOf(req) });
    return reply.header('content-type', 'application/zip').header('content-disposition', `attachment; filename="${s.slug}.zip"`).send(zip(files));
  });

  app.get('/api/sites/:id/qr.svg', async (req, reply) => {
    const a = await requireUser(db, req);
    const s = await getSiteFor(db, a.user, P(req).id);
    return reply.type('image/svg+xml').send(await QRCode.toString(siteUrl(s.slug), { type: 'svg', margin: 1, width: 240 }));
  });

  // ---- media library
  app.post('/api/media', { config: { rateLimit: { max: 60, timeWindow: '1 minute' } } }, async (req) => {
    const a = await requireUser(db, req);
    const file = await req.file({ limits: { fileSize: MAX_UPLOAD } });
    if (!file) fail(400, 'No file uploaded');
    const data = await file!.toBuffer();
    if ((file as any).file?.truncated) fail(413, 'Image is larger than 8 MB');
    const siteId = typeof (file!.fields as any)?.siteId?.value === 'string' ? (file!.fields as any).siteId.value : null;
    if (siteId) await getSiteFor(db, a.user, siteId);
    const limits = await limitsFor(db, a.user);
    return saveUpload(db, a.user.id, siteId, file!.filename, data, limits.storageMb);
  });
  app.get('/api/media', async (req) => {
    const a = await requireUser(db, req);
    const rows = await db.all('SELECT * FROM media WHERE owner_id = ? ORDER BY created_at DESC LIMIT 200', [a.user.id]);
    const used = Number((await db.get('SELECT COALESCE(SUM(size), 0) AS n FROM media WHERE owner_id = ?', [a.user.id]))?.n ?? 0);
    return { used, items: rows.map((m) => ({ id: m.id, url: mediaUrl(m.path), name: m.filename, size: Number(m.size), mime: m.mime, createdAt: m.created_at })) };
  });
  app.delete('/api/media/:id', async (req) => {
    const a = await requireUser(db, req);
    const m = await db.get('SELECT * FROM media WHERE id = ? AND owner_id = ?', [P(req).id, a.user.id]);
    if (!m) fail(404, 'File not found');
    await db.run('DELETE FROM media WHERE id = ?', [m.id]);
    await removeMedia(m.path);
    return { ok: true };
  });
}
