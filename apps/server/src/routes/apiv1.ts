// Public REST API v1. Authenticated with scoped API keys: Authorization: Bearer aiw_live_<prefix>_<secret>
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { normSite } from '@aiw/renderer';
import { listCatalog, designMeta, type CatalogTemplate } from '@aiw/templates';
import { config } from '../config.ts';
import type { DB } from '../db/index.ts';
import { json, now } from '../db/index.ts';
import { fail, isAdmin, limitsFor, parse, publicUser, type User } from '../core.ts';
import { encrypt, rid, safeEqual, sha256, token } from '../security/crypto.ts';
import { hashPassword, passwordProblem } from '../security/password.ts';
import { checkOutboundUrl } from '../security/ssrf.ts';
import { audit } from '../security/audit.ts';
import { createSite, deleteSite, draftOf, getSiteFor, listSitesFor, publishSite, saveDraft, siteSummary } from '../services/sites.ts';
import { addDomain, domainView, verifyDomain } from '../services/domains.ts';
import { emit, EVENTS } from '../services/webhooks.ts';
import { openApiSpec } from './openapi.ts';

interface ApiAuth { user: User; scopes: string[]; keyId: string }

function ipInList(ip: string, list: string[]) {
  const v4 = (s: string) => s.split('.').reduce((n, x) => (n << 8) + Number(x), 0) >>> 0;
  return list.some((entry) => {
    if (!entry.includes('/')) return entry === ip;
    const [net, bits] = entry.split('/');
    if (!/^\d+\.\d+\.\d+\.\d+$/.test(net) || !/^\d+\.\d+\.\d+\.\d+$/.test(ip)) return false;
    const mask = Number(bits) === 0 ? 0 : (~0 << (32 - Number(bits))) >>> 0;
    return (v4(ip) & mask) === (v4(net) & mask);
  });
}

export default async function apiV1Routes(app: FastifyInstance, db: DB) {
  async function apiAuth(req: FastifyRequest): Promise<ApiAuth> {
    const m = String(req.headers.authorization ?? '').match(/^Bearer aiw_live_([A-Za-z0-9]{8})_([A-Za-z0-9_-]{30,80})$/);
    if (!m) fail(401, 'Missing or malformed API key');
    const k = await db.get('SELECT * FROM api_keys WHERE prefix = ?', [m![1]]);
    if (!k || k.revoked || !safeEqual(sha256(m![2]), k.key_hash)) fail(401, 'Invalid API key');
    if (k.expires_at && Date.parse(k.expires_at) < Date.now()) fail(401, 'API key has expired');
    const ips: string[] = json(k.ip_allowlist, []);
    if (ips.length && !ipInList(req.ip, ips)) fail(403, 'Requests from this IP address are not allowed for this key');
    const user = await db.get<User>('SELECT * FROM users WHERE id = ?', [k.user_id]);
    if (!user || user.status !== 'active') fail(401, 'Key owner is not active');
    if (!(await limitsFor(db, user!)).api) fail(402, 'API access is not included in the current plan');
    if (!k.last_used_at || Date.now() - Date.parse(k.last_used_at) > 60_000) await db.run('UPDATE api_keys SET last_used_at = ? WHERE id = ?', [now(), k.id]);
    return { user: user!, scopes: json(k.scopes, []), keyId: k.id };
  }
  const need = (a: ApiAuth, scope: string) => {
    if (!a.scopes.includes(scope)) fail(403, `This key is missing the "${scope}" scope`);
  };
  const rl = { config: { rateLimit: { max: 120, timeWindow: '1 minute', keyGenerator: (req: FastifyRequest) => String(req.headers.authorization ?? req.ip).slice(0, 40) } } };
  const P = (req: any) => req.params as Record<string, string>;

  app.get('/api/v1/openapi.json', async () => openApiSpec(config.appUrl));

  app.get('/api/v1/me', rl, async (req) => {
    const a = await apiAuth(req);
    return { data: { ...publicUser(a.user), scopes: a.scopes, limits: await limitsFor(db, a.user) } };
  });

  const tplOut = (t: CatalogTemplate) => ({ id: t.id, name: t.name, industry: t.industry, layout: t.archetype, layoutName: t.archetypeName, summary: t.summary, mood: t.mood, palette: t.palette, colors: t.colors, font: t.font, fonts: t.fonts, style: t.style, pages: t.pages });
  app.get('/api/v1/templates', rl, async (req) => {
    await apiAuth(req);
    const q = parse(z.object({ industry: z.string().max(40).optional(), layout: z.string().max(20).optional(), mood: z.string().max(20).optional(), q: z.string().max(60).optional(), page: z.coerce.number().int().min(1).default(1), pageSize: z.coerce.number().int().min(1).max(60).default(24) }), req.query);
    const r = listCatalog({ industry: q.industry, archetype: q.layout, mood: q.mood, q: q.q, page: q.page, pageSize: q.pageSize });
    return { data: r.items.map(tplOut), meta: { total: r.total, page: r.page, pages: r.pages } };
  });

  app.get('/api/v1/templates/:id', rl, async (req) => {
    await apiAuth(req);
    const t = designMeta(String((req.params as any).id ?? '').slice(0, 120));
    if (!t) fail(404, 'Template not found');
    return { data: tplOut(t!) };
  });

  app.get('/api/v1/sites', rl, async (req) => {
    const a = await apiAuth(req);
    need(a, 'sites:read');
    const q = parse(z.object({ q: z.string().max(80).default(''), limit: z.coerce.number().int().min(1).max(200).default(50), offset: z.coerce.number().int().min(0).default(0) }), req.query);
    return { data: await listSitesFor(db, a.user, q.q, q.limit, q.offset) };
  });

  app.post('/api/v1/sites', rl, async (req, reply) => {
    const a = await apiAuth(req);
    need(a, 'sites:write');
    const b = parse(
      z.object({
        name: z.string().trim().min(2).max(120),
        templateId: z.string().max(120).optional(),
        ownerId: z.string().max(40).optional(),
        instant: z.object({ industry: z.string().max(40), city: z.string().max(80).optional(), phone: z.string().max(40).optional(), email: z.string().max(160).optional(), whatsapp: z.string().max(40).optional(), mood: z.string().max(20).optional(), style: z.string().max(20).optional(), hero: z.string().max(20).optional(), layout: z.string().max(20).optional(), lang: z.string().max(5).optional() }).optional(),
        site: z.record(z.string(), z.any()).optional(),
      }),
      req.body,
    );
    let owner = a.user;
    if (b.ownerId && b.ownerId !== a.user.id) {
      need(a, 'clients:write');
      const t = await db.get<User>('SELECT * FROM users WHERE id = ?', [b.ownerId]);
      if (!t || !(isAdmin(a.user) || (a.user.role === 'distributor' && t.tenant_id === a.user.tenant_id))) fail(404, 'Owner not found');
      owner = t!;
    }
    const r = await createSite(db, owner, { name: b.name, templateId: b.templateId, instant: b.instant, doc: b.site }, a.user, req.ip);
    reply.code(201);
    return { data: { ...r.site, draft: r.draft } };
  });

  app.get('/api/v1/sites/:id', rl, async (req) => {
    const a = await apiAuth(req);
    need(a, 'sites:read');
    const s = await getSiteFor(db, a.user, P(req).id);
    return { data: { ...siteSummary(s), draft: draftOf(s) } };
  });

  app.put('/api/v1/sites/:id', { ...rl, bodyLimit: 3 * 1024 * 1024 }, async (req) => {
    const a = await apiAuth(req);
    need(a, 'sites:write');
    const s = await getSiteFor(db, a.user, P(req).id);
    const b = parse(z.object({ draft: z.record(z.string(), z.any()) }), req.body);
    const r = await saveDraft(db, a.user, s, normSite(b.draft));
    return { data: { id: s.id, updatedAt: r.updatedAt, draft: r.draft } };
  });

  app.post('/api/v1/sites/:id/publish', rl, async (req) => {
    const a = await apiAuth(req);
    need(a, 'sites:publish');
    return { data: await publishSite(db, a.user, await getSiteFor(db, a.user, P(req).id), req.ip) };
  });

  app.delete('/api/v1/sites/:id', rl, async (req) => {
    const a = await apiAuth(req);
    need(a, 'sites:write');
    await deleteSite(db, a.user, await getSiteFor(db, a.user, P(req).id), req.ip);
    return { data: { deleted: true } };
  });

  app.get('/api/v1/sites/:id/forms', rl, async (req) => {
    const a = await apiAuth(req);
    need(a, 'forms:read');
    const s = await getSiteFor(db, a.user, P(req).id);
    const q = parse(z.object({ since: z.string().max(40).default('1970-01-01'), limit: z.coerce.number().int().min(1).max(500).default(100) }), req.query);
    const rows = await db.all('SELECT * FROM form_submissions WHERE site_id = ? AND created_at > ? ORDER BY created_at DESC LIMIT ?', [s.id, q.since, q.limit]);
    return { data: rows.map((r) => ({ id: r.id, page: r.page, data: json(r.data, {}), createdAt: r.created_at })) };
  });

  app.get('/api/v1/sites/:id/domains', rl, async (req) => {
    const a = await apiAuth(req);
    need(a, 'sites:read');
    const s = await getSiteFor(db, a.user, P(req).id);
    return { data: (await db.all("SELECT * FROM domains WHERE kind = 'site' AND target_id = ?", [s.id])).map(domainView) };
  });

  app.post('/api/v1/sites/:id/domains', rl, async (req, reply) => {
    const a = await apiAuth(req);
    need(a, 'domains:write');
    const s = await getSiteFor(db, a.user, P(req).id);
    const owner = (await db.get<User>('SELECT * FROM users WHERE id = ?', [s.owner_id]))!;
    if (!(await limitsFor(db, owner)).customDomain) fail(402, 'Custom domains are not included in the site owner\'s plan');
    const b = parse(z.object({ hostname: z.string().max(260) }), req.body);
    const d = await addDomain(db, 'site', s.id, s.tenant_id, b.hostname);
    reply.code(201);
    return { data: domainView(d) };
  });

  app.post('/api/v1/domains/:id/verify', rl, async (req) => {
    const a = await apiAuth(req);
    need(a, 'domains:write');
    const d = await db.get("SELECT * FROM domains WHERE id = ? AND kind = 'site'", [P(req).id]);
    if (!d) fail(404, 'Domain not found');
    await getSiteFor(db, a.user, d.target_id);
    const r = await verifyDomain(db, d);
    return { data: { ...r, domain: domainView(await db.get('SELECT * FROM domains WHERE id = ?', [d.id])) } };
  });

  // ---- reseller API: distributors manage their clients from their own systems
  const clientTenant = (a: ApiAuth) => {
    if (a.user.role !== 'distributor') fail(403, 'Client endpoints are for distributor accounts');
    return a.user.tenant_id;
  };
  app.get('/api/v1/clients', rl, async (req) => {
    const a = await apiAuth(req);
    need(a, 'clients:read');
    const rows = await db.all<User>("SELECT * FROM users WHERE tenant_id = ? AND role = 'user' ORDER BY created_at DESC LIMIT 1000", [clientTenant(a)]);
    return { data: rows.map(publicUser) };
  });
  app.post('/api/v1/clients', rl, async (req, reply) => {
    const a = await apiAuth(req);
    need(a, 'clients:write');
    const tenant = clientTenant(a);
    const b = parse(z.object({ name: z.string().trim().min(2).max(80), email: z.string().trim().toLowerCase().email().max(160), password: z.string().optional(), planId: z.string().max(40).nullable().optional() }), req.body);
    if (await db.get('SELECT 1 AS x FROM users WHERE email = ?', [b.email])) fail(409, 'A user with this email already exists');
    if (b.planId && !(await db.get('SELECT 1 AS x FROM plans WHERE id = ? AND tenant_id = ?', [b.planId, tenant]))) fail(400, 'Unknown plan');
    const password = b.password ?? `${token(9)}aA1`;
    const pp = passwordProblem(password, b.email);
    if (pp) fail(400, pp);
    const id = rid('usr');
    await db.run('INSERT INTO users (id, tenant_id, email, name, password_hash, role, plan_id, created_at) VALUES (?,?,?,?,?,?,?,?)', [id, tenant, b.email, b.name, await hashPassword(password), 'user', b.planId ?? null, now()]);
    const u = (await db.get<User>('SELECT * FROM users WHERE id = ?', [id]))!;
    await audit(db, { actor: a.user.id, tenant, action: 'api.client_create', target: id, ip: req.ip, meta: { key: a.keyId } });
    emit(db, u, 'client.created', { id, email: u.email, name: u.name });
    reply.code(201);
    return { data: { ...publicUser(u), temporaryPassword: b.password ? undefined : password } };
  });
  app.patch('/api/v1/clients/:id', rl, async (req) => {
    const a = await apiAuth(req);
    need(a, 'clients:write');
    const tenant = clientTenant(a);
    const u = await db.get<User>("SELECT * FROM users WHERE id = ? AND tenant_id = ? AND role = 'user'", [P(req).id, tenant]);
    if (!u) fail(404, 'Client not found');
    const b = parse(z.object({ status: z.enum(['active', 'suspended']).optional(), planId: z.string().max(40).nullable().optional(), months: z.number().int().min(1).max(36).optional() }), req.body);
    if (b.planId && !(await db.get('SELECT 1 AS x FROM plans WHERE id = ? AND tenant_id = ?', [b.planId, tenant]))) fail(400, 'Unknown plan');
    if (b.status) await db.run('UPDATE users SET status = ? WHERE id = ?', [b.status, u!.id]);
    if (b.planId !== undefined) await db.run('UPDATE users SET plan_id = ?, plan_expires_at = ? WHERE id = ?', [b.planId, b.planId && b.months ? new Date(Date.now() + b.months * 30 * 86400_000).toISOString() : null, u!.id]);
    await audit(db, { actor: a.user.id, tenant, action: 'api.client_update', target: u!.id, ip: req.ip, meta: { ...b, key: a.keyId } });
    return { data: publicUser((await db.get<User>('SELECT * FROM users WHERE id = ?', [u!.id]))!) };
  });

  // ---- webhooks
  app.get('/api/v1/webhooks', rl, async (req) => {
    const a = await apiAuth(req);
    need(a, 'webhooks:write');
    return { data: (await db.all('SELECT id, url, events, active, created_at FROM webhooks WHERE user_id = ?', [a.user.id])).map((h) => ({ ...h, events: json(h.events, []), active: !!h.active })), meta: { events: EVENTS } };
  });
  app.post('/api/v1/webhooks', rl, async (req, reply) => {
    const a = await apiAuth(req);
    need(a, 'webhooks:write');
    const b = parse(z.object({ url: z.string().url().max(500), events: z.array(z.string().max(40)).min(1).max(20) }), req.body);
    try {
      checkOutboundUrl(b.url);
    } catch (e: any) {
      fail(400, e.message);
    }
    const id = rid('whk');
    const secret = `whsec_${token(24)}`;
    await db.run('INSERT INTO webhooks (id, user_id, url, secret_enc, events, created_at) VALUES (?,?,?,?,?,?)', [id, a.user.id, b.url, encrypt(secret, `webhook:${id}`), JSON.stringify(b.events.filter((e) => e === '*' || (EVENTS as readonly string[]).includes(e))), now()]);
    reply.code(201);
    return { data: { id, url: b.url, secret } };
  });
  app.delete('/api/v1/webhooks/:id', rl, async (req) => {
    const a = await apiAuth(req);
    need(a, 'webhooks:write');
    await db.run('DELETE FROM webhooks WHERE id = ? AND user_id = ?', [P(req).id, a.user.id]);
    return { data: { deleted: true } };
  });
}
