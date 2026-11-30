import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { PLUGINS } from '@aiw/renderer';
import { config } from '../config.ts';
import type { DB } from '../db/index.ts';
import { json, now } from '../db/index.ts';
import { brandingFor, fail, getSetting, ipOf, isAdmin, parse, PLATFORM, publicUser, requireUser, setSetting, refreshHostMap, type User } from '../core.ts';
import { decrypt, encrypt, rid } from '../security/crypto.ts';
import { hashPassword, passwordProblem } from '../security/password.ts';
import { audit, verifyAudit } from '../security/audit.ts';
import { addDomain, domainView, verifyDomain } from '../services/domains.ts';
import { gatewayStatus, GATEWAY_MAP, orderView, REFUNDABLE, refundOrder, setGatewayConfig, type GatewayId } from '../services/payments.ts';
import { invalidateSite } from '../services/publish.ts';
import { emit } from '../services/webhooks.ts';
import { emailReady, getEmailSettings, mailHtml, sendMail } from '../services/email.ts';
import { planView } from './account.ts';
import { siteSummary } from '../services/sites.ts';

const P = (req: any) => req.params as Record<string, string>;
const count = async (db: DB, sql: string, args: unknown[] = []) => Number((await db.get(sql, args))?.n ?? 0);
const since = (days: number) => new Date(Date.now() - days * 86400_000).toISOString();

const limitsSchema = z.object({
  sites: z.number().int().min(0).max(100000), pages: z.number().int().min(1).max(50), customDomain: z.boolean(), removeBadge: z.boolean(), customCode: z.boolean(),
  ecommerce: z.boolean(), mobileApp: z.boolean(), api: z.boolean(), storageMb: z.number().int().min(10).max(1000000), aiBuilds: z.number().int().min(0).max(100000),
});
const planSchema = z.object({ name: z.string().trim().min(2).max(40), price: z.number().min(0).max(10_000_000), currency: z.string().regex(/^[A-Z]{3}$/).default('INR'), interval: z.enum(['month', 'year']), limits: limitsSchema, active: z.boolean().default(true), sort: z.number().int().min(0).max(1000).default(0) });
const brandingSchema = z.object({
  name: z.string().trim().min(2).max(60), logo: z.string().max(500).optional().default(''), primary: z.string().regex(/^#[0-9a-fA-F]{6}$/), accent: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  supportEmail: z.string().email().max(160).or(z.literal('')).optional().default(''), hidePlatform: z.boolean().optional().default(true), allowSignup: z.boolean().optional().default(true),
});

async function createUser(db: DB, tenantId: string, b: { name: string; email: string; password: string; role: User['role']; planId?: string | null }) {
  if (await db.get('SELECT 1 AS x FROM users WHERE email = ?', [b.email])) fail(409, 'A user with this email already exists');
  const pp = passwordProblem(b.password, b.email);
  if (pp) fail(400, pp);
  const id = rid('usr');
  await db.run('INSERT INTO users (id, tenant_id, email, name, password_hash, role, plan_id, created_at) VALUES (?,?,?,?,?,?,?,?)', [id, tenantId, b.email, b.name, await hashPassword(b.password), b.role, b.planId ?? null, now()]);
  return (await db.get<User>('SELECT * FROM users WHERE id = ?', [id]))!;
}

const userView = async (db: DB, u: User) => ({
  ...publicUser(u),
  sites: await count(db, 'SELECT COUNT(*) AS n FROM sites WHERE owner_id = ?', [u.id]),
  tenantName: (await db.get('SELECT name FROM tenants WHERE id = ?', [u.tenant_id]))?.name,
});

export default async function adminRoutes(app: FastifyInstance, db: DB) {
  const admin = (req: any) => requireUser(db, req, ['super_admin', 'admin']);
  const distributor = (req: any) => requireUser(db, req, ['distributor']);

  // ================================================================ ADMIN
  app.get('/api/admin/overview', async (req) => {
    await admin(req);
    const revenue = await db.all("SELECT currency, SUM(amount_paise) AS total FROM orders WHERE status = 'paid' AND gateway <> 'test' AND kind = 'plan' GROUP BY currency");
    const signups = await db.all("SELECT substr(created_at, 1, 10) AS day, COUNT(*) AS n FROM users WHERE created_at >= ? GROUP BY substr(created_at, 1, 10) ORDER BY day", [since(30)]);
    return {
      users: await count(db, "SELECT COUNT(*) AS n FROM users WHERE role = 'user'"),
      distributors: await count(db, "SELECT COUNT(*) AS n FROM tenants WHERE kind = 'distributor'"),
      sites: await count(db, 'SELECT COUNT(*) AS n FROM sites'),
      published: await count(db, "SELECT COUNT(*) AS n FROM sites WHERE status = 'published'"),
      domains: await count(db, "SELECT COUNT(*) AS n FROM domains WHERE status = 'active'"),
      leads7d: await count(db, 'SELECT COUNT(*) AS n FROM form_submissions WHERE created_at >= ?', [since(7)]),
      views7d: await count(db, 'SELECT COALESCE(SUM(views), 0) AS n FROM analytics_daily WHERE day >= ?', [since(7).slice(0, 10)]),
      pendingBuilds: await count(db, "SELECT COUNT(*) AS n FROM app_builds WHERE status = 'requested'"),
      revenue: revenue.map((r) => ({ currency: r.currency, total: Number(r.total) / 100 })),
      signups: signups.map((s) => ({ day: s.day, n: Number(s.n) })),
      recentAudit: await db.all('SELECT seq, ts, actor_id, action, target, ip FROM audit_log ORDER BY seq DESC LIMIT 12'),
    };
  });

  app.get('/api/admin/users', async (req) => {
    await admin(req);
    const q = parse(z.object({ q: z.string().max(80).default(''), role: z.string().max(20).default(''), page: z.coerce.number().int().min(1).default(1) }), req.query);
    const like = `%${q.q.toLowerCase()}%`;
    const where = `(LOWER(email) LIKE ? OR LOWER(name) LIKE ?)${q.role ? ' AND role = ?' : ''}`;
    const args: unknown[] = [like, like, ...(q.role ? [q.role] : [])];
    const rows = await db.all<User>(`SELECT * FROM users WHERE ${where} ORDER BY created_at DESC LIMIT 50 OFFSET ?`, [...args, (q.page - 1) * 50]);
    return { total: await count(db, `SELECT COUNT(*) AS n FROM users WHERE ${where}`, args), users: await Promise.all(rows.map((u) => userView(db, u))) };
  });

  app.post('/api/admin/users', async (req) => {
    const a = await admin(req);
    const b = parse(z.object({ name: z.string().trim().min(2).max(80), email: z.string().trim().toLowerCase().email().max(160), password: z.string(), role: z.enum(['user', 'admin']), planId: z.string().max(40).nullable().optional() }), req.body);
    if (b.role === 'admin' && a.user.role !== 'super_admin') fail(403, 'Only the super admin can create admins');
    const u = await createUser(db, PLATFORM, b);
    await audit(db, { actor: a.user.id, tenant: PLATFORM, action: 'admin.user_create', target: u.id, ip: ipOf(req), meta: { role: b.role } });
    return { user: await userView(db, u) };
  });

  app.patch('/api/admin/users/:id', async (req) => {
    const a = await admin(req);
    const u = await db.get<User>('SELECT * FROM users WHERE id = ?', [P(req).id]);
    if (!u) fail(404, 'User not found');
    const b = parse(z.object({ name: z.string().trim().min(2).max(80).optional(), status: z.enum(['active', 'suspended']).optional(), role: z.enum(['user', 'admin', 'distributor', 'super_admin']).optional(), planId: z.string().max(40).nullable().optional(), planExpiresAt: z.string().max(40).nullable().optional(), password: z.string().optional(), resetTwoFactor: z.boolean().optional() }), req.body);
    if (u!.role === 'super_admin' && a.user.role !== 'super_admin') fail(403, 'Only the super admin can change this account');
    if (b.role && b.role !== u!.role && a.user.role !== 'super_admin') fail(403, 'Only the super admin can change roles');
    if (u!.id === a.user.id && (b.status === 'suspended' || (b.role && b.role !== u!.role))) fail(400, 'You cannot suspend or demote yourself');
    if (b.name) await db.run('UPDATE users SET name = ? WHERE id = ?', [b.name, u!.id]);
    if (b.status) {
      await db.run('UPDATE users SET status = ? WHERE id = ?', [b.status, u!.id]);
      if (b.status === 'suspended') await db.run('DELETE FROM sessions WHERE user_id = ?', [u!.id]);
      invalidateSite();
    }
    if (b.role) await db.run('UPDATE users SET role = ? WHERE id = ?', [b.role, u!.id]);
    if (b.planId !== undefined) await db.run('UPDATE users SET plan_id = ?, plan_expires_at = ? WHERE id = ?', [b.planId, b.planExpiresAt ?? null, u!.id]);
    if (b.password) {
      const pp = passwordProblem(b.password, u!.email);
      if (pp) fail(400, pp);
      await db.run('UPDATE users SET password_hash = ?, failed_logins = 0, locked_until = NULL WHERE id = ?', [await hashPassword(b.password), u!.id]);
      await db.run('DELETE FROM sessions WHERE user_id = ?', [u!.id]);
    }
    if (b.resetTwoFactor) await db.run("UPDATE users SET totp_enabled = 0, totp_secret_enc = NULL, backup_codes = '[]' WHERE id = ?", [u!.id]);
    await audit(db, { actor: a.user.id, tenant: u!.tenant_id, action: 'admin.user_update', target: u!.id, ip: ipOf(req), meta: { ...b, password: b.password ? 'changed' : undefined } });
    return { user: await userView(db, (await db.get<User>('SELECT * FROM users WHERE id = ?', [u!.id]))!) };
  });

  app.get('/api/admin/distributors', async (req) => {
    await admin(req);
    const rows = await db.all("SELECT t.*, u.email, u.name AS owner_name, u.id AS owner_id FROM tenants t LEFT JOIN users u ON u.id = t.owner_user_id WHERE t.kind = 'distributor' ORDER BY t.created_at DESC");
    const out: any[] = [];
    for (const t of rows)
      out.push({ id: t.id, name: t.name, status: t.status, commissionPct: Number(t.commission_pct), wallet: Number(t.wallet_paise) / 100, panelDomain: t.panel_domain, ownerEmail: t.email, ownerName: t.owner_name, ownerId: t.owner_id, clients: await count(db, "SELECT COUNT(*) AS n FROM users WHERE tenant_id = ? AND role = 'user'", [t.id]), sites: await count(db, 'SELECT COUNT(*) AS n FROM sites WHERE tenant_id = ?', [t.id]), createdAt: t.created_at });
    return { distributors: out };
  });

  app.post('/api/admin/distributors', async (req) => {
    const a = await admin(req);
    const b = parse(z.object({ company: z.string().trim().min(2).max(80), name: z.string().trim().min(2).max(80), email: z.string().trim().toLowerCase().email().max(160), password: z.string(), commissionPct: z.number().int().min(0).max(90).default(20) }), req.body);
    const tid = rid('tn');
    const brand = await brandingFor(db, PLATFORM);
    await db.run('INSERT INTO tenants (id, kind, parent_id, name, branding, commission_pct, created_at) VALUES (?,?,?,?,?,?,?)', [tid, 'distributor', PLATFORM, b.company, JSON.stringify({ name: b.company, primary: brand.primary, accent: brand.accent, hidePlatform: true, allowSignup: true }), b.commissionPct, now()]);
    const u = await createUser(db, tid, { name: b.name, email: b.email, password: b.password, role: 'distributor' });
    await db.run('UPDATE tenants SET owner_user_id = ? WHERE id = ?', [u.id, tid]);
    // Start the distributor with a copy of the platform plans (they can re-price them).
    for (const p of await db.all('SELECT * FROM plans WHERE tenant_id = ? AND is_active = 1', [PLATFORM]))
      await db.run('INSERT INTO plans (id, tenant_id, name, price_paise, currency, billing_interval, limits, is_active, sort, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)', [rid('pln'), tid, p.name, p.price_paise, p.currency, p.billing_interval, p.limits, 1, p.sort, now()]);
    await audit(db, { actor: a.user.id, tenant: tid, action: 'admin.distributor_create', target: tid, ip: ipOf(req) });
    return { id: tid, ownerId: u.id };
  });

  app.patch('/api/admin/distributors/:id', async (req) => {
    const a = await admin(req);
    const b = parse(z.object({ status: z.enum(['active', 'suspended']).optional(), commissionPct: z.number().int().min(0).max(90).optional(), walletAdjust: z.number().min(-10_000_000).max(10_000_000).optional() }), req.body);
    const t = await db.get("SELECT * FROM tenants WHERE id = ? AND kind = 'distributor'", [P(req).id]);
    if (!t) fail(404, 'Distributor not found');
    if (b.status) {
      await db.run('UPDATE tenants SET status = ? WHERE id = ?', [b.status, t.id]);
      if (b.status === 'suspended') await db.run('DELETE FROM sessions WHERE user_id IN (SELECT id FROM users WHERE tenant_id = ?)', [t.id]);
      invalidateSite();
    }
    if (b.commissionPct !== undefined) await db.run('UPDATE tenants SET commission_pct = ? WHERE id = ?', [b.commissionPct, t.id]);
    if (b.walletAdjust) await db.run('UPDATE tenants SET wallet_paise = wallet_paise + ? WHERE id = ?', [Math.round(b.walletAdjust * 100), t.id]);
    await audit(db, { actor: a.user.id, tenant: t.id, action: 'admin.distributor_update', target: t.id, ip: ipOf(req), meta: b });
    return { ok: true };
  });

  app.get('/api/admin/sites', async (req) => {
    await admin(req);
    const q = parse(z.object({ q: z.string().max(80).default(''), page: z.coerce.number().int().min(1).default(1) }), req.query);
    const like = `%${q.q.toLowerCase()}%`;
    const rows = await db.all('SELECT s.*, u.email AS owner_email FROM sites s LEFT JOIN users u ON u.id = s.owner_id WHERE LOWER(s.name) LIKE ? OR s.slug LIKE ? OR LOWER(u.email) LIKE ? ORDER BY s.updated_at DESC LIMIT 50 OFFSET ?', [like, like, like, (q.page - 1) * 50]);
    return { sites: rows.map((s) => ({ ...siteSummary(s), ownerEmail: s.owner_email })) };
  });

  app.patch('/api/admin/sites/:id', async (req) => {
    const a = await admin(req);
    const b = parse(z.object({ status: z.enum(['suspended', 'draft', 'published']), reason: z.string().max(300).default('') }), req.body);
    const s = await db.get('SELECT * FROM sites WHERE id = ?', [P(req).id]);
    if (!s) fail(404, 'Site not found');
    if (b.status === 'published' && !s.published) fail(400, 'This site has never been published');
    await db.run('UPDATE sites SET status = ?, updated_at = ? WHERE id = ?', [b.status, now(), s.id]);
    invalidateSite(s.id);
    await audit(db, { actor: a.user.id, tenant: s.tenant_id, action: 'admin.site_status', target: s.id, ip: ipOf(req), meta: b });
    return { ok: true };
  });

  // ---- plans (platform)
  app.get('/api/admin/plans', async (req) => {
    await admin(req);
    return { plans: (await db.all('SELECT * FROM plans WHERE tenant_id = ? ORDER BY sort, price_paise', [PLATFORM])).map(planView) };
  });
  const planRoutes = (base: string, who: (req: any) => Promise<{ user: User }>, tenantOf: (u: User) => string) => {
    app.post(base, async (req) => {
      const a = await who(req);
      const b = parse(planSchema, req.body);
      const id = rid('pln');
      await db.run('INSERT INTO plans (id, tenant_id, name, price_paise, currency, billing_interval, limits, is_active, sort, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)', [id, tenantOf(a.user), b.name, Math.round(b.price * 100), b.currency, b.interval, JSON.stringify(b.limits), b.active ? 1 : 0, b.sort, now()]);
      return { plan: planView(await db.get('SELECT * FROM plans WHERE id = ?', [id])) };
    });
    app.put(`${base}/:id`, async (req) => {
      const a = await who(req);
      const b = parse(planSchema, req.body);
      const r = await db.run('UPDATE plans SET name = ?, price_paise = ?, currency = ?, billing_interval = ?, limits = ?, is_active = ?, sort = ? WHERE id = ? AND tenant_id = ?', [b.name, Math.round(b.price * 100), b.currency, b.interval, JSON.stringify(b.limits), b.active ? 1 : 0, b.sort, P(req).id, tenantOf(a.user)]);
      if (!r.changes) fail(404, 'Plan not found');
      invalidateSite();
      return { plan: planView(await db.get('SELECT * FROM plans WHERE id = ?', [P(req).id])) };
    });
    app.delete(`${base}/:id`, async (req) => {
      const a = await who(req);
      if (await db.get('SELECT 1 AS x FROM users WHERE plan_id = ?', [P(req).id])) {
        await db.run('UPDATE plans SET is_active = 0 WHERE id = ? AND tenant_id = ?', [P(req).id, tenantOf(a.user)]);
        return { ok: true, archived: true };
      }
      await db.run('DELETE FROM plans WHERE id = ? AND tenant_id = ?', [P(req).id, tenantOf(a.user)]);
      return { ok: true };
    });
  };
  planRoutes('/api/admin/plans', admin, () => PLATFORM);

  // ---- plugins (global on/off)
  app.get('/api/admin/plugins', async (req) => {
    await admin(req);
    const s = await getSetting<{ disabled?: string[] }>(db, 'plugins', {});
    return { plugins: PLUGINS.map((p) => ({ id: p.id, name: p.name, category: p.category, icon: p.icon, description: p.description, disabled: (s.disabled ?? []).includes(p.id) })) };
  });
  app.put('/api/admin/plugins/:id', async (req) => {
    const a = await admin(req);
    const b = parse(z.object({ disabled: z.boolean() }), req.body);
    const s = await getSetting<{ disabled?: string[] }>(db, 'plugins', {});
    const set = new Set(s.disabled ?? []);
    if (b.disabled) set.add(P(req).id);
    else set.delete(P(req).id);
    await setSetting(db, 'plugins', { disabled: [...set] });
    invalidateSite();
    await audit(db, { actor: a.user.id, tenant: PLATFORM, action: 'admin.plugin_toggle', target: P(req).id, ip: ipOf(req), meta: b });
    return { ok: true };
  });

  // ---- mobile app build queue
  app.get('/api/admin/app-builds', async (req) => {
    await admin(req);
    const rows = await db.all('SELECT b.*, s.name AS site_name, s.slug, u.email FROM app_builds b LEFT JOIN sites s ON s.id = b.site_id LEFT JOIN users u ON u.id = b.user_id ORDER BY b.created_at DESC LIMIT 200');
    return { builds: rows.map((b) => ({ id: b.id, siteId: b.site_id, siteName: b.site_name, slug: b.slug, email: b.email, platform: b.platform, status: b.status, note: b.note, config: json(b.config, {}), createdAt: b.created_at, updatedAt: b.updated_at })) };
  });
  app.patch('/api/admin/app-builds/:id', async (req) => {
    const a = await admin(req);
    const b = parse(z.object({ status: z.enum(['requested', 'approved', 'building', 'ready', 'published', 'rejected']), note: z.string().max(500).default('') }), req.body);
    await db.run('UPDATE app_builds SET status = ?, note = ?, updated_at = ? WHERE id = ?', [b.status, b.note, now(), P(req).id]);
    await audit(db, { actor: a.user.id, tenant: PLATFORM, action: 'admin.app_build', target: P(req).id, ip: ipOf(req), meta: b });
    return { ok: true };
  });

  // ---- payments (platform gateway for plan sales) and orders
  app.get('/api/admin/payments', async (req) => {
    await admin(req);
    const orders = await db.all('SELECT o.*, u.email FROM orders o LEFT JOIN users u ON u.id = o.user_id ORDER BY o.created_at DESC LIMIT 200');
    return { gateways: await gatewayStatus(db, 'tenant', PLATFORM), orders: orders.map((o) => ({ ...orderView(o), refundable: REFUNDABLE.includes(o.status) && o.gateway_owner === `tenant:${PLATFORM}` })) };
  });
  // Refunds of payments made to the platform's own gateway (plan purchases by direct customers and reseller clients).
  const refundBody = z.object({ amount: z.coerce.number().positive().max(10_000_000), reason: z.string().trim().max(300).default(''), endPlan: z.boolean().default(false) });
  app.post('/api/admin/orders/:oid/refund', { config: { rateLimit: { max: 30, timeWindow: '10 minutes' } } }, async (req) => {
    const a = await admin(req);
    const b = parse(refundBody, req.body);
    const o = await db.get('SELECT * FROM orders WHERE id = ?', [P(req).oid]);
    if (!o) fail(404, 'Order not found');
    if (o.gateway_owner !== `tenant:${PLATFORM}`) fail(403, 'This payment went to a reseller or a website owner. They can refund it from their own dashboard.');
    return refundOrder(db, o.id, Math.round(b.amount * 100), a.user, b.reason, { endPlan: b.endPlan });
  });

  // ---- reseller payouts: commission balance paid out by the platform
  const payoutView = (p: any, withDetails = false) => ({
    id: p.id, tenantId: p.tenant_id, tenant: p.tenant_name ?? undefined, amount: Number(p.amount_paise) / 100, method: p.method, status: p.status, reference: p.reference, note: p.note, createdAt: p.created_at, decidedAt: p.decided_at,
    destination: (() => {
      try {
        const d = JSON.parse(decrypt(p.details_enc, `payout:${p.tenant_id}`));
        if (withDetails) return d.method === 'upi' ? `UPI: ${d.upi}` : `${d.accountName}, A/C ${d.accountNumber}, IFSC ${d.ifsc}`;
        return d.method === 'upi' ? `UPI: ${String(d.upi).replace(/^(.{2}).*(@.*)$/, '$1•••$2')}` : `Bank A/C ••••${String(d.accountNumber).slice(-4)}`;
      } catch {
        return '';
      }
    })(),
  });
  app.get('/api/admin/payouts', async (req) => {
    await admin(req);
    const rows = await db.all('SELECT p.*, t.name AS tenant_name FROM payouts p LEFT JOIN tenants t ON t.id = p.tenant_id ORDER BY (p.status = ?) DESC, p.created_at DESC LIMIT 200', ['requested']);
    return { items: rows.map((p) => payoutView(p, true)) };
  });
  app.post('/api/admin/payouts/:id', async (req) => {
    const a = await admin(req);
    const b = parse(z.object({ action: z.enum(['paid', 'rejected']), reference: z.string().trim().max(120).default(''), note: z.string().trim().max(300).default('') }), req.body);
    if (b.action === 'paid' && !b.reference) fail(400, 'Enter the bank or UPI transaction reference (UTR).');
    const p = await db.get('SELECT * FROM payouts WHERE id = ?', [P(req).id]);
    if (!p) fail(404, 'Payout not found');
    await db.tx(async (t) => {
      const r = await t.run("UPDATE payouts SET status = ?, reference = ?, note = ?, decided_by = ?, decided_at = ? WHERE id = ? AND status = 'requested'", [b.action, b.reference || null, b.note || null, a.user.id, now(), p.id]);
      if (r.changes !== 1) fail(409, 'This request was already decided.');
      // A rejected request gives the money back to the reseller's balance.
      if (b.action === 'rejected') await t.run('UPDATE tenants SET wallet_paise = wallet_paise + ? WHERE id = ?', [Number(p.amount_paise), p.tenant_id]);
    });
    await audit(db, { actor: a.user.id, tenant: p.tenant_id, action: `payout.${b.action}`, target: p.id, ip: ipOf(req), meta: { amount: Number(p.amount_paise), reference: b.reference } });
    return { ok: true };
  });
  const gatewayRoute = (base: string, who: (req: any) => Promise<{ user: User }>, ownerOf: (u: User) => string) =>
    app.put(`${base}/:gw`, async (req) => {
      const a = await who(req);
      const gw = P(req).gw as GatewayId;
      if (!GATEWAY_MAP[gw] || gw === 'test') fail(400, 'Unknown gateway');
      const b = parse(z.object({ fields: z.record(z.string(), z.string().max(300)).nullable() }), req.body);
      await setGatewayConfig(db, 'tenant', ownerOf(a.user), gw, b.fields);
      await audit(db, { actor: a.user.id, tenant: ownerOf(a.user), action: 'payments.configure', target: gw, ip: ipOf(req) });
      return { gateways: await gatewayStatus(db, 'tenant', ownerOf(a.user)) };
    });
  gatewayRoute('/api/admin/payments', admin, () => PLATFORM);

  // ---- domains
  app.get('/api/admin/domains', async (req) => {
    await admin(req);
    return { domains: (await db.all('SELECT * FROM domains ORDER BY created_at DESC LIMIT 500')).map(domainView) };
  });
  app.post('/api/admin/domains/:id/force-verify', async (req) => {
    const a = await admin(req);
    const d = await db.get('SELECT * FROM domains WHERE id = ?', [P(req).id]);
    if (!d) fail(404, 'Domain not found');
    await verifyDomain(db, d, true);
    invalidateSite(d.target_id);
    await audit(db, { actor: a.user.id, tenant: d.tenant_id, action: 'admin.domain_force_verify', target: d.id, ip: ipOf(req), meta: { hostname: d.hostname } });
    return { ok: true };
  });

  // ---- security: audit log
  app.get('/api/admin/audit', async (req) => {
    await admin(req);
    const q = parse(z.object({ before: z.coerce.number().int().min(0).default(0), action: z.string().max(60).default('') }), req.query);
    const rows = await db.all(`SELECT a.*, u.email FROM audit_log a LEFT JOIN users u ON u.id = a.actor_id WHERE ${q.before ? 'a.seq < ?' : '1=1'}${q.action ? ' AND a.action LIKE ?' : ''} ORDER BY a.seq DESC LIMIT 100`, [...(q.before ? [q.before] : []), ...(q.action ? [q.action + '%'] : [])]);
    return { entries: rows.map((r) => ({ seq: Number(r.seq), ts: r.ts, actor: r.email ?? r.actor_id, action: r.action, target: r.target, ip: r.ip, meta: json(r.meta, {}), hash: r.hash.slice(0, 12) })) };
  });
  app.get('/api/admin/audit/verify', async (req) => {
    await admin(req);
    return verifyAudit(db);
  });

  // ---- platform settings (branding = white label of the main platform, AI, sign-up)
  app.get('/api/admin/settings', async (req) => {
    await admin(req);
    const ai = await getSetting<any>(db, 'ai', {});
    const em = await getEmailSettings(db);
    const email = { provider: em.provider ?? '', fromName: em.fromName ?? '', fromEmail: em.fromEmail ?? '', replyTo: em.replyTo ?? '', smtp: { host: em.smtp?.host ?? '', port: em.smtp?.port ?? 587, secure: !!em.smtp?.secure, user: em.smtp?.user ?? '', hasPass: !!em.smtp?.passEnc }, hasResendKey: !!em.resendKeyEnc, ready: emailReady(em) };
    return { branding: await brandingFor(db, PLATFORM), ai: { provider: ai.provider ?? '', model: ai.model ?? '', hasKey: !!ai.keyEnc }, email, env: { appUrl: config.appUrl, sitesDomain: config.sitesDomain, sitesAddress: config.pathSites ? `${config.appHost}/s/<name>` : `<name>.${config.sitesDomain}`, https: config.https, testGateway: config.enableTestGateway, database: config.databaseUrl.startsWith('postgres') ? 'PostgreSQL' : 'SQLite' } };
  });
  app.put('/api/admin/settings', async (req) => {
    const a = await admin(req);
    const b = parse(
      z.object({
        branding: brandingSchema.optional(),
        ai: z.object({ provider: z.enum(['', 'anthropic', 'openai']), model: z.string().max(80).default(''), apiKey: z.string().max(300).optional() }).optional(),
        email: z
          .object({
            provider: z.enum(['', 'smtp', 'resend']),
            fromName: z.string().trim().max(80).default(''),
            fromEmail: z.union([z.literal(''), z.string().trim().toLowerCase().email().max(160)]).default(''),
            replyTo: z.union([z.literal(''), z.string().trim().toLowerCase().email().max(160)]).default(''),
            smtp: z.object({ host: z.string().trim().max(200).regex(/^[a-z0-9.-]*$/i, 'Enter a host name like smtp.example.com').default(''), port: z.coerce.number().int().min(1).max(65535).default(587), secure: z.boolean().default(false), user: z.string().max(200).default(''), pass: z.string().max(300).optional() }).optional(),
            resendKey: z.string().max(300).optional(),
          })
          .optional(),
      }),
      req.body,
    );
    if (b.branding) await setSetting(db, 'branding', b.branding);
    if (b.email) {
      const prev = await getEmailSettings(db);
      const e = b.email;
      if (e.provider && !e.fromEmail) fail(400, 'Enter the address emails are sent from.');
      if (e.provider === 'smtp' && !e.smtp?.host) fail(400, 'Enter the SMTP server host name.');
      await setSetting(db, 'email', {
        provider: e.provider || undefined,
        fromName: e.fromName || undefined,
        fromEmail: e.fromEmail || undefined,
        replyTo: e.replyTo || undefined,
        smtp: e.smtp?.host ? { host: e.smtp.host.toLowerCase(), port: e.smtp.port, secure: e.smtp.secure, user: e.smtp.user || undefined, passEnc: e.smtp.pass ? encrypt(e.smtp.pass, 'setting:email') : e.smtp.user && prev.smtp?.host === e.smtp.host.toLowerCase() ? prev.smtp?.passEnc : undefined } : undefined,
        resendKeyEnc: e.resendKey ? encrypt(e.resendKey, 'setting:email') : e.provider === 'resend' ? prev.resendKeyEnc : undefined,
      });
    }
    if (b.ai) {
      const prev = await getSetting<any>(db, 'ai', {});
      await setSetting(db, 'ai', { provider: b.ai.provider || undefined, model: b.ai.model || undefined, keyEnc: b.ai.apiKey ? encrypt(b.ai.apiKey, 'setting:ai') : b.ai.provider ? prev.keyEnc : undefined });
    }
    invalidateSite();
    await audit(db, { actor: a.user.id, tenant: PLATFORM, action: 'admin.settings', ip: ipOf(req), meta: { branding: !!b.branding, ai: !!b.ai, email: !!b.email } });
    return { ok: true };
  });

  // ---- email: test message and the outbox log (recipient, subject and result only)
  app.post('/api/admin/email/test', { config: { rateLimit: { max: 10, timeWindow: '10 minutes' } } }, async (req) => {
    const a = await admin(req);
    const b = parse(z.object({ to: z.string().trim().toLowerCase().email().max(160) }), req.body);
    const brand = (await brandingFor(db, PLATFORM)).name;
    const r = await sendMail(db, { kind: 'test', ref: a.user.id, to: b.to, subject: `Test email from ${brand}`, text: `This is a test email from ${brand}. If you can read it, email sending works.`, html: mailHtml({ brand, heading: 'Email works', paras: [`This is a test email from ${brand}. If you can read it, password resets and lead alerts will reach people too.`] }) });
    if (!r.ok) fail(400, `The test email was not sent: ${r.error}`);
    return { ok: true };
  });
  app.get('/api/admin/email/outbox', async (req) => {
    await admin(req);
    const rows = await db.all('SELECT id, to_addr, subject, kind, status, error, created_at FROM email_outbox ORDER BY created_at DESC LIMIT 100');
    return { items: rows.map((r) => ({ id: r.id, to: r.to_addr, subject: r.subject, kind: r.kind, status: r.status, error: r.error, createdAt: r.created_at })) };
  });

  // ================================================================ DISTRIBUTOR (white-label reseller)
  app.get('/api/distributor/overview', async (req) => {
    const a = await distributor(req);
    const t = await db.get('SELECT * FROM tenants WHERE id = ?', [a.user.tenant_id]);
    const revenue = Number((await db.get("SELECT COALESCE(SUM(amount_paise), 0) AS n FROM orders WHERE tenant_id = ? AND kind = 'plan' AND status = 'paid' AND gateway <> 'test'", [t.id]))?.n ?? 0);
    return {
      tenant: { id: t.id, name: t.name, commissionPct: Number(t.commission_pct), wallet: Number(t.wallet_paise) / 100, panelDomain: t.panel_domain, status: t.status },
      clients: await count(db, "SELECT COUNT(*) AS n FROM users WHERE tenant_id = ? AND role = 'user'", [t.id]),
      sites: await count(db, 'SELECT COUNT(*) AS n FROM sites WHERE tenant_id = ?', [t.id]),
      published: await count(db, "SELECT COUNT(*) AS n FROM sites WHERE tenant_id = ? AND status = 'published'", [t.id]),
      leads7d: await count(db, 'SELECT COUNT(*) AS n FROM form_submissions f JOIN sites s ON s.id = f.site_id WHERE s.tenant_id = ? AND f.created_at >= ?', [t.id, since(7)]),
      revenue: revenue / 100,
    };
  });

  app.get('/api/distributor/clients', async (req) => {
    const a = await distributor(req);
    const rows = await db.all<User>("SELECT * FROM users WHERE tenant_id = ? AND role = 'user' ORDER BY created_at DESC LIMIT 500", [a.user.tenant_id]);
    return { clients: await Promise.all(rows.map((u) => userView(db, u))) };
  });
  app.post('/api/distributor/clients', async (req) => {
    const a = await distributor(req);
    const b = parse(z.object({ name: z.string().trim().min(2).max(80), email: z.string().trim().toLowerCase().email().max(160), password: z.string(), planId: z.string().max(40).nullable().optional() }), req.body);
    if (b.planId && !(await db.get('SELECT 1 AS x FROM plans WHERE id = ? AND tenant_id = ?', [b.planId, a.user.tenant_id]))) fail(400, 'Unknown plan');
    const u = await createUser(db, a.user.tenant_id, { ...b, role: 'user' });
    await audit(db, { actor: a.user.id, tenant: a.user.tenant_id, action: 'distributor.client_create', target: u.id, ip: ipOf(req) });
    emit(db, u, 'client.created', { id: u.id, email: u.email, name: u.name });
    return { client: await userView(db, u) };
  });
  app.patch('/api/distributor/clients/:id', async (req) => {
    const a = await distributor(req);
    const u = await db.get<User>("SELECT * FROM users WHERE id = ? AND tenant_id = ? AND role = 'user'", [P(req).id, a.user.tenant_id]);
    if (!u) fail(404, 'Client not found');
    const b = parse(z.object({ status: z.enum(['active', 'suspended']).optional(), planId: z.string().max(40).nullable().optional(), months: z.number().int().min(1).max(36).optional(), name: z.string().trim().min(2).max(80).optional(), password: z.string().optional() }), req.body);
    if (b.planId && !(await db.get('SELECT 1 AS x FROM plans WHERE id = ? AND tenant_id = ?', [b.planId, a.user.tenant_id]))) fail(400, 'Unknown plan');
    if (b.password) {
      const pp = passwordProblem(b.password, u!.email);
      if (pp) fail(400, pp);
      await db.run('UPDATE users SET password_hash = ?, failed_logins = 0, locked_until = NULL WHERE id = ?', [await hashPassword(b.password), u!.id]);
      await db.run('DELETE FROM sessions WHERE user_id = ?', [u!.id]);
    }
    if (b.status) {
      await db.run('UPDATE users SET status = ? WHERE id = ?', [b.status, u!.id]);
      if (b.status === 'suspended') await db.run('DELETE FROM sessions WHERE user_id = ?', [u!.id]);
      invalidateSite();
    }
    if (b.name) await db.run('UPDATE users SET name = ? WHERE id = ?', [b.name, u!.id]);
    if (b.planId !== undefined) {
      const exp = b.planId && b.months ? new Date(Date.now() + b.months * 30 * 86400_000).toISOString() : null;
      await db.run('UPDATE users SET plan_id = ?, plan_expires_at = ? WHERE id = ?', [b.planId, exp, u!.id]);
      invalidateSite();
    }
    await audit(db, { actor: a.user.id, tenant: a.user.tenant_id, action: 'distributor.client_update', target: u!.id, ip: ipOf(req), meta: { ...b, password: b.password ? 'changed' : undefined } });
    return { client: await userView(db, (await db.get<User>('SELECT * FROM users WHERE id = ?', [u!.id]))!) };
  });

  app.get('/api/distributor/branding', async (req) => {
    const a = await distributor(req);
    const t = await db.get('SELECT * FROM tenants WHERE id = ?', [a.user.tenant_id]);
    const domains = await db.all("SELECT * FROM domains WHERE kind = 'panel' AND target_id = ?", [t.id]);
    return { branding: await brandingFor(db, t.id), panelDomain: t.panel_domain, domains: domains.map(domainView), defaultUrl: config.appUrl };
  });
  app.put('/api/distributor/branding', async (req) => {
    const a = await distributor(req);
    const b = parse(brandingSchema, req.body);
    await db.run('UPDATE tenants SET name = ?, branding = ? WHERE id = ?', [b.name, JSON.stringify(b), a.user.tenant_id]);
    invalidateSite();
    await audit(db, { actor: a.user.id, tenant: a.user.tenant_id, action: 'distributor.branding', ip: ipOf(req) });
    return { ok: true };
  });
  app.post('/api/distributor/domain', async (req) => {
    const a = await distributor(req);
    const b = parse(z.object({ hostname: z.string().max(260) }), req.body);
    const d = await addDomain(db, 'panel', a.user.tenant_id, a.user.tenant_id, b.hostname);
    await audit(db, { actor: a.user.id, tenant: a.user.tenant_id, action: 'distributor.panel_domain', target: d.id, ip: ipOf(req), meta: { hostname: d.hostname } });
    await refreshHostMap(db);
    return { domain: domainView(d) };
  });

  app.get('/api/distributor/plans', async (req) => {
    const a = await distributor(req);
    return { plans: (await db.all('SELECT * FROM plans WHERE tenant_id = ? ORDER BY sort, price_paise', [a.user.tenant_id])).map(planView) };
  });
  planRoutes('/api/distributor/plans', distributor, (u) => u.tenant_id);

  app.get('/api/distributor/payments', async (req) => {
    const a = await distributor(req);
    const orders = await db.all('SELECT o.*, u.email FROM orders o LEFT JOIN users u ON u.id = o.user_id WHERE o.tenant_id = ? AND o.kind = ? ORDER BY o.created_at DESC LIMIT 200', [a.user.tenant_id, 'plan']);
    return { gateways: await gatewayStatus(db, 'tenant', a.user.tenant_id), orders: orders.map((o) => ({ ...orderView(o), refundable: REFUNDABLE.includes(o.status) && o.gateway_owner === `tenant:${a.user.tenant_id}` })) };
  });
  app.post('/api/distributor/orders/:oid/refund', { config: { rateLimit: { max: 30, timeWindow: '10 minutes' } } }, async (req) => {
    const a = await distributor(req);
    const b = parse(refundBody, req.body);
    const o = await db.get('SELECT * FROM orders WHERE id = ? AND tenant_id = ?', [P(req).oid, a.user.tenant_id]);
    if (!o) fail(404, 'Order not found');
    if (o.gateway_owner !== `tenant:${a.user.tenant_id}`) fail(403, 'This payment went to the platform account. Ask the platform owner to refund it.');
    return refundOrder(db, o.id, Math.round(b.amount * 100), a.user, b.reason, { endPlan: b.endPlan });
  });

  // ---- payouts of the commission balance
  const MIN_PAYOUT_PAISE = 50_000;
  app.get('/api/distributor/payouts', async (req) => {
    const a = await distributor(req);
    const t = await db.get('SELECT wallet_paise FROM tenants WHERE id = ?', [a.user.tenant_id]);
    const rows = await db.all('SELECT * FROM payouts WHERE tenant_id = ? ORDER BY created_at DESC LIMIT 100', [a.user.tenant_id]);
    return { balance: Number(t?.wallet_paise ?? 0) / 100, minimum: MIN_PAYOUT_PAISE / 100, items: rows.map((p) => payoutView(p)) };
  });
  app.post('/api/distributor/payouts', { config: { rateLimit: { max: 10, timeWindow: '1 hour' } } }, async (req) => {
    const a = await distributor(req);
    const b = parse(
      z.discriminatedUnion('method', [
        z.object({ method: z.literal('upi'), amount: z.coerce.number().positive().max(10_000_000), upi: z.string().trim().toLowerCase().regex(/^[a-z0-9._-]{2,256}@[a-z][a-z0-9.-]{1,64}$/, 'Enter a UPI ID like name@bank') }),
        z.object({ method: z.literal('bank'), amount: z.coerce.number().positive().max(10_000_000), accountName: z.string().trim().min(2).max(120), accountNumber: z.string().trim().regex(/^\d{9,18}$/, 'Account numbers have 9 to 18 digits'), ifsc: z.string().trim().toUpperCase().regex(/^[A-Z]{4}0[A-Z0-9]{6}$/, 'Enter an IFSC like HDFC0001234') }),
      ]),
      req.body,
    );
    const amount = Math.round(b.amount * 100);
    if (amount < MIN_PAYOUT_PAISE) fail(400, `The smallest payout is ₹${MIN_PAYOUT_PAISE / 100}.`);
    if (await db.get("SELECT 1 AS x FROM payouts WHERE tenant_id = ? AND status = 'requested'", [a.user.tenant_id])) fail(409, 'You already have a payout request waiting. It will be paid or answered first.');
    const id = rid('payout');
    const details = b.method === 'upi' ? { method: 'upi', upi: b.upi } : { method: 'bank', accountName: b.accountName, accountNumber: b.accountNumber, ifsc: b.ifsc };
    await db.tx(async (t) => {
      // Held from the balance now, so the same money cannot be requested twice.
      const r = await t.run('UPDATE tenants SET wallet_paise = wallet_paise - ? WHERE id = ? AND wallet_paise >= ?', [amount, a.user.tenant_id, amount]);
      if (r.changes !== 1) fail(400, 'That is more than your balance.');
      await t.run('INSERT INTO payouts (id, tenant_id, amount_paise, method, details_enc, status, requested_by, created_at) VALUES (?,?,?,?,?,?,?,?)', [id, a.user.tenant_id, amount, b.method, encrypt(JSON.stringify(details), `payout:${a.user.tenant_id}`), 'requested', a.user.id, now()]);
    });
    await audit(db, { actor: a.user.id, tenant: a.user.tenant_id, action: 'payout.request', target: id, ip: ipOf(req), meta: { amount, method: b.method } });
    return { ok: true, id };
  });
  gatewayRoute('/api/distributor/payments', distributor, (u) => u.tenant_id);
}

export { isAdmin };
