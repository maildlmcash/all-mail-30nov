import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { randomBytes } from 'node:crypto';
import { config } from '../config.ts';
import type { DB } from '../db/index.ts';
import { json, now } from '../db/index.ts';
import { fail, ipOf, limitsFor, parse, PLATFORM, requireUser, hostOf } from '../core.ts';
import { encrypt, rid, sha256, token } from '../security/crypto.ts';
import { checkOutboundUrl } from '../security/ssrf.ts';
import { audit } from '../security/audit.ts';
import { deliver, EVENTS } from '../services/webhooks.ts';
import { createOrder, pickGateway, startCheckout } from '../services/payments.ts';

export const SCOPES = ['sites:read', 'sites:write', 'sites:publish', 'domains:write', 'forms:read', 'webhooks:write', 'clients:read', 'clients:write'] as const;
const P = (req: any) => req.params as Record<string, string>;

export const planView = (p: any) => ({ id: p.id, name: p.name, price: Number(p.price_paise) / 100, currency: p.currency, interval: p.billing_interval, limits: json(p.limits, {}), active: !!p.is_active, sort: p.sort });

export default async function accountRoutes(app: FastifyInstance, db: DB) {
  // ---------------------------------------------------------------- API keys
  app.get('/api/account/api-keys', async (req) => {
    const a = await requireUser(db, req);
    const rows = await db.all('SELECT * FROM api_keys WHERE user_id = ? ORDER BY created_at DESC', [a.user.id]);
    return { keys: rows.map((k) => ({ id: k.id, name: k.name, prefix: `aiw_live_${k.prefix}_…`, scopes: json(k.scopes, []), ipAllowlist: json(k.ip_allowlist, []), expiresAt: k.expires_at, lastUsedAt: k.last_used_at, revoked: !!k.revoked, createdAt: k.created_at })), scopes: SCOPES };
  });

  app.post('/api/account/api-keys', async (req) => {
    const a = await requireUser(db, req);
    if (!(await limitsFor(db, a.user)).api) fail(402, 'API access is available on paid plans', 'limit');
    const b = parse(
      z.object({
        name: z.string().trim().min(2).max(60),
        scopes: z.array(z.enum(SCOPES)).min(1),
        ipAllowlist: z.array(z.string().trim().regex(/^[0-9a-fA-F.:/]{3,45}$/, 'Use IP addresses or CIDR ranges')).max(20).default([]),
        expiresInDays: z.number().int().min(1).max(730).nullable().default(365),
      }),
      req.body,
    );
    if (b.scopes.some((s) => s.startsWith('clients:')) && a.user.role !== 'distributor' && a.user.role !== 'super_admin' && a.user.role !== 'admin') fail(403, 'Client scopes are for distributors');
    const count = Number((await db.get('SELECT COUNT(*) AS n FROM api_keys WHERE user_id = ? AND revoked = 0', [a.user.id]))?.n ?? 0);
    if (count >= 20) fail(400, 'Maximum 20 active keys');
    const prefix = randomBytes(6).toString('base64url').replace(/[^A-Za-z0-9]/g, 'k').slice(0, 8);
    const secret = token(32);
    const id = rid('key');
    await db.run('INSERT INTO api_keys (id, user_id, tenant_id, name, prefix, key_hash, scopes, ip_allowlist, expires_at, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)', [
      id, a.user.id, a.user.tenant_id, b.name, prefix, sha256(secret), JSON.stringify(b.scopes), JSON.stringify(b.ipAllowlist), b.expiresInDays ? new Date(Date.now() + b.expiresInDays * 86400_000).toISOString() : null, now(),
    ]);
    await audit(db, { actor: a.user.id, tenant: a.user.tenant_id, action: 'apikey.create', target: id, ip: ipOf(req), meta: { scopes: b.scopes } });
    return { id, key: `aiw_live_${prefix}_${secret}`, note: 'Copy this key now. It will not be shown again.' };
  });

  app.delete('/api/account/api-keys/:id', async (req) => {
    const a = await requireUser(db, req);
    const r = await db.run('UPDATE api_keys SET revoked = 1 WHERE id = ? AND user_id = ?', [P(req).id, a.user.id]);
    if (!r.changes) fail(404, 'Key not found');
    await audit(db, { actor: a.user.id, tenant: a.user.tenant_id, action: 'apikey.revoke', target: P(req).id, ip: ipOf(req) });
    return { ok: true };
  });

  // ---------------------------------------------------------------- webhooks
  app.get('/api/account/webhooks', async (req) => {
    const a = await requireUser(db, req);
    const rows = await db.all('SELECT * FROM webhooks WHERE user_id = ? ORDER BY created_at DESC', [a.user.id]);
    const out: any[] = [];
    for (const h of rows) {
      const last = await db.all('SELECT event, status_code, ok, attempt, ms, error, created_at FROM webhook_deliveries WHERE webhook_id = ? ORDER BY created_at DESC LIMIT 10', [h.id]);
      out.push({ id: h.id, url: h.url, events: json(h.events, []), active: !!h.active, createdAt: h.created_at, deliveries: last.map((d) => ({ ...d, ok: !!d.ok })) });
    }
    return { webhooks: out, events: EVENTS };
  });

  app.post('/api/account/webhooks', async (req) => {
    const a = await requireUser(db, req);
    if (!(await limitsFor(db, a.user)).api) fail(402, 'Webhooks are available on paid plans', 'limit');
    const b = parse(z.object({ url: z.string().url().max(500), events: z.array(z.string().max(40)).min(1).max(20) }), req.body);
    try {
      checkOutboundUrl(b.url);
    } catch (e: any) {
      fail(400, e.message);
    }
    const events = b.events.filter((e) => e === '*' || (EVENTS as readonly string[]).includes(e));
    if (!events.length) fail(400, 'Choose at least one event');
    const id = rid('whk');
    const secret = `whsec_${token(24)}`;
    await db.run('INSERT INTO webhooks (id, user_id, url, secret_enc, events, created_at) VALUES (?,?,?,?,?,?)', [id, a.user.id, b.url, encrypt(secret, `webhook:${id}`), JSON.stringify(events), now()]);
    await audit(db, { actor: a.user.id, tenant: a.user.tenant_id, action: 'webhook.create', target: id, ip: ipOf(req), meta: { url: b.url } });
    return { id, secret, note: 'Use this secret to verify the X-AIW-Signature header. It is shown only once.' };
  });

  app.post('/api/account/webhooks/:id/test', { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (req) => {
    const a = await requireUser(db, req);
    const h = await db.get('SELECT * FROM webhooks WHERE id = ? AND user_id = ?', [P(req).id, a.user.id]);
    if (!h) fail(404, 'Webhook not found');
    return deliver(db, h, 'ping', { message: 'Test delivery from your dashboard' }, 3);
  });

  app.patch('/api/account/webhooks/:id', async (req) => {
    const a = await requireUser(db, req);
    const b = parse(z.object({ active: z.boolean() }), req.body);
    await db.run('UPDATE webhooks SET active = ? WHERE id = ? AND user_id = ?', [b.active ? 1 : 0, P(req).id, a.user.id]);
    return { ok: true };
  });

  app.delete('/api/account/webhooks/:id', async (req) => {
    const a = await requireUser(db, req);
    await db.run('DELETE FROM webhooks WHERE id = ? AND user_id = ?', [P(req).id, a.user.id]);
    await db.run('DELETE FROM webhook_deliveries WHERE webhook_id = ?', [P(req).id]);
    return { ok: true };
  });

  // ---------------------------------------------------------------- billing (plans of the user's own tenant: platform or distributor)
  app.get('/api/account/billing', async (req) => {
    const a = await requireUser(db, req);
    const plans = await db.all('SELECT * FROM plans WHERE tenant_id = ? AND is_active = 1 ORDER BY sort, price_paise', [a.user.tenant_id]);
    const orders = await db.all("SELECT * FROM orders WHERE user_id = ? AND kind = 'plan' ORDER BY created_at DESC LIMIT 50", [a.user.id]);
    return {
      planId: a.user.plan_id,
      planExpiresAt: a.user.plan_expires_at,
      limits: await limitsFor(db, a.user),
      plans: plans.map(planView),
      orders: orders.map((o) => ({ id: o.id, description: o.description, amount: Number(o.amount_paise) / 100, currency: o.currency, status: o.status, gateway: o.gateway, createdAt: o.created_at })),
    };
  });

  app.post('/api/account/billing/checkout', { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (req) => {
    const a = await requireUser(db, req);
    const b = parse(z.object({ planId: z.string().max(40), gateway: z.string().max(20).optional() }), req.body);
    const plan = await db.get('SELECT * FROM plans WHERE id = ? AND tenant_id = ? AND is_active = 1', [b.planId, a.user.tenant_id]);
    if (!plan) fail(404, 'Plan not found');
    if (Number(plan.price_paise) === 0) {
      await db.run('UPDATE users SET plan_id = ?, plan_expires_at = NULL WHERE id = ?', [plan.id, a.user.id]);
      return { activated: true };
    }
    const owners: [string, string][] = a.user.tenant_id !== PLATFORM ? [['tenant', a.user.tenant_id], ['tenant', PLATFORM]] : [['tenant', PLATFORM]];
    const gw = await pickGateway(db, owners, b.gateway);
    if (!gw) fail(503, 'Online payment is not set up yet. Please contact support.');
    const order = await createOrder(db, { tenant_id: a.user.tenant_id, user_id: a.user.id, site_id: null, kind: 'plan', ref: plan.id, description: `${plan.name} plan (${plan.billing_interval})`, amount_paise: Number(plan.price_paise), currency: plan.currency, gateway: gw!.id, gateway_owner: gw!.owner, customer: { name: a.user.name, email: a.user.email } });
    const origin = `${config.https ? 'https' : 'http'}://${String(req.headers.host)}`;
    const base = hostOf(req).kind === 'app' ? origin : config.appUrl;
    const url = await startCheckout(db, order, gw!.cfg, { returnUrl: `${base}/api/pay/return/${order.id}`, cancelUrl: `${base}/billing?cancelled=1`, localPayBase: `${base}/api/pay/page` });
    await audit(db, { actor: a.user.id, tenant: a.user.tenant_id, action: 'billing.checkout', target: order.id, ip: ipOf(req), meta: { plan: plan.id, gateway: gw!.id } });
    return { url, orderId: order.id };
  });
}
