// Payment gateway adapters. Card data never touches our servers: every gateway uses its own hosted checkout.
import { config } from '../config.ts';
import type { DB } from '../db/index.ts';
import { json, now } from '../db/index.ts';
import { decrypt, encrypt, hmacHex, rid, safeEqual } from '../security/crypto.ts';
import { audit } from '../security/audit.ts';
import { emit } from './webhooks.ts';
import type { User } from '../core.ts';

export type GatewayId = 'razorpay' | 'stripe' | 'upi' | 'test';
export interface GatewayDef { id: GatewayId; name: string; description: string; fields: { key: string; label: string; secret?: boolean; pattern?: RegExp; placeholder?: string }[] }

export const GATEWAYS: GatewayDef[] = [
  { id: 'razorpay', name: 'Razorpay', description: 'UPI, cards, netbanking and wallets (India). Uses Razorpay Payment Links.', fields: [
    { key: 'keyId', label: 'Key ID', pattern: /^rzp_(live|test)_[A-Za-z0-9]{8,40}$/, placeholder: 'rzp_live_…' },
    { key: 'keySecret', label: 'Key secret', secret: true, pattern: /^[A-Za-z0-9]{10,64}$/ },
    { key: 'webhookSecret', label: 'Webhook secret', secret: true, pattern: /^.{8,128}$/ },
  ] },
  { id: 'stripe', name: 'Stripe', description: 'Cards and wallets worldwide. Uses Stripe Checkout.', fields: [
    { key: 'secretKey', label: 'Secret key', secret: true, pattern: /^(sk|rk)_(live|test)_[A-Za-z0-9]{10,200}$/, placeholder: 'sk_live_…' },
    { key: 'webhookSecret', label: 'Webhook signing secret', secret: true, pattern: /^whsec_[A-Za-z0-9]{10,200}$/ },
  ] },
  { id: 'upi', name: 'UPI QR (direct)', description: 'Zero-fee UPI to your own VPA. You confirm payments manually in the dashboard.', fields: [
    { key: 'vpa', label: 'UPI ID (VPA)', pattern: /^[a-zA-Z0-9.\-_]{2,256}@[a-zA-Z]{2,64}$/, placeholder: 'business@okaxis' },
    { key: 'payeeName', label: 'Payee name', pattern: /^.{2,60}$/ },
  ] },
  { id: 'test', name: 'Test mode', description: 'Simulated checkout for trying the flow. Never charges money.', fields: [] },
];
export const GATEWAY_MAP = Object.fromEntries(GATEWAYS.map((g) => [g.id, g])) as Record<GatewayId, GatewayDef>;

// ---------------------------------------------------------------- encrypted configuration
const secretName = (gw: string) => `gateway:${gw}`;
const aad = (ownerKind: string, ownerId: string, gw: string) => `${ownerKind}:${ownerId}:${gw}`;

export async function getGatewayConfig(db: DB, ownerKind: string, ownerId: string, gw: GatewayId): Promise<Record<string, string> | null> {
  if (gw === 'test') return config.enableTestGateway ? {} : null;
  const r = await db.get('SELECT value_enc FROM secrets WHERE owner_kind = ? AND owner_id = ? AND name = ?', [ownerKind, ownerId, secretName(gw)]);
  if (!r) return null;
  try {
    return JSON.parse(decrypt(r.value_enc, aad(ownerKind, ownerId, gw)));
  } catch {
    return null;
  }
}

export async function setGatewayConfig(db: DB, ownerKind: string, ownerId: string, gw: GatewayId, input: Record<string, string> | null) {
  if (!input) {
    await db.run('DELETE FROM secrets WHERE owner_kind = ? AND owner_id = ? AND name = ?', [ownerKind, ownerId, secretName(gw)]);
    return;
  }
  const def = GATEWAY_MAP[gw];
  const prev = (await getGatewayConfig(db, ownerKind, ownerId, gw)) ?? {};
  const cfg: Record<string, string> = {};
  for (const f of def.fields) {
    let v = String(input[f.key] ?? '').trim();
    if (f.secret && (v === '' || v === '••••••') && prev[f.key]) v = prev[f.key]; // keep existing secret
    if (!v) throw Object.assign(new Error(`${f.label} is required`), { statusCode: 400 });
    if (f.pattern && !f.pattern.test(v)) throw Object.assign(new Error(`${f.label} looks wrong`), { statusCode: 400 });
    cfg[f.key] = v;
  }
  await db.run('INSERT INTO secrets (id, owner_kind, owner_id, name, value_enc, updated_at) VALUES (?,?,?,?,?,?) ON CONFLICT (owner_kind, owner_id, name) DO UPDATE SET value_enc = excluded.value_enc, updated_at = excluded.updated_at', [
    rid('sec'), ownerKind, ownerId, secretName(gw), encrypt(JSON.stringify(cfg), aad(ownerKind, ownerId, gw)), now(),
  ]);
}

/** Config view for the dashboard: secrets are never sent back, only masked. */
export async function gatewayStatus(db: DB, ownerKind: string, ownerId: string) {
  const out: any[] = [];
  for (const g of GATEWAYS) {
    if (g.id === 'test' && !config.enableTestGateway) continue;
    const c = await getGatewayConfig(db, ownerKind, ownerId, g.id);
    out.push({ ...g, fields: g.fields.map((f) => ({ key: f.key, label: f.label, secret: !!f.secret, placeholder: f.placeholder, value: c ? (f.secret ? '••••••' : c[f.key]) : '' })), configured: !!c && g.id !== 'test', available: !!c, webhookUrl: `${config.appUrl}/api/pay/webhook/${g.id}/${ownerKind}/${ownerId}` });
  }
  return out;
}

export async function pickGateway(db: DB, owners: [string, string][], preferred?: string): Promise<{ id: GatewayId; cfg: Record<string, string>; owner: string } | null> {
  const order: GatewayId[] = ['razorpay', 'stripe', 'upi', 'test'];
  const list = preferred && order.includes(preferred as GatewayId) ? [preferred as GatewayId, ...order.filter((x) => x !== preferred)] : order;
  for (const [kind, id] of owners)
    for (const gw of list) {
      if (gw === 'test') continue;
      const cfg = await getGatewayConfig(db, kind, id, gw);
      if (cfg) return { id: gw, cfg, owner: `${kind}:${id}` };
    }
  if (config.enableTestGateway && (!preferred || preferred === 'test')) return { id: 'test', cfg: {}, owner: owners[0] ? `${owners[0][0]}:${owners[0][1]}` : '' };
  return null;
}

// ---------------------------------------------------------------- orders + checkout
export interface OrderRow { id: string; tenant_id: string; user_id: string | null; site_id: string | null; kind: 'plan' | 'product'; ref: string | null; description: string; amount_paise: number; refunded_paise?: number; currency: string; gateway: GatewayId; gateway_owner: string; gateway_ref: string | null; payment_ref: string | null; status: string; customer: string; meta: string; created_at: string }

export async function createOrder(db: DB, o: Omit<OrderRow, 'id' | 'status' | 'gateway_ref' | 'payment_ref' | 'created_at' | 'customer' | 'meta'> & { customer?: object; meta?: object }) {
  const id = rid('ord', 10);
  const t = now();
  await db.run('INSERT INTO orders (id, tenant_id, user_id, site_id, kind, ref, description, amount_paise, currency, gateway, gateway_owner, status, customer, meta, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)', [
    id, o.tenant_id, o.user_id, o.site_id, o.kind, o.ref, o.description.slice(0, 200), Math.round(Number(o.amount_paise)), o.currency, o.gateway, o.gateway_owner, 'created', JSON.stringify(o.customer ?? {}), JSON.stringify(o.meta ?? {}), t, t,
  ]);
  return (await db.get<OrderRow>('SELECT * FROM orders WHERE id = ?', [id]))!;
}

const basic = (u: string, p: string) => 'Basic ' + Buffer.from(`${u}:${p}`).toString('base64');

/** Returns a URL to send the buyer to. */
export async function startCheckout(db: DB, order: OrderRow, cfg: Record<string, string>, urls: { returnUrl: string; cancelUrl: string; localPayBase: string }): Promise<string> {
  if (order.gateway === 'razorpay') {
    const r = await fetch('https://api.razorpay.com/v1/payment_links', {
      method: 'POST',
      signal: AbortSignal.timeout(15_000),
      headers: { 'content-type': 'application/json', authorization: basic(cfg.keyId, cfg.keySecret) },
      body: JSON.stringify({ amount: Number(order.amount_paise), currency: order.currency, accept_partial: false, reference_id: order.id, description: order.description, notify: { sms: false, email: false }, reminder_enable: false, callback_url: urls.returnUrl, callback_method: 'get', notes: { order_id: order.id } }),
    });
    const j: any = await r.json().catch(() => ({}));
    if (!r.ok || !j.short_url) throw Object.assign(new Error(j?.error?.description || 'Razorpay could not create the payment link'), { statusCode: 502 });
    await db.run('UPDATE orders SET gateway_ref = ?, status = ?, updated_at = ? WHERE id = ?', [j.id, 'pending', now(), order.id]);
    return j.short_url;
  }
  if (order.gateway === 'stripe') {
    const form = new URLSearchParams({
      mode: 'payment',
      success_url: `${urls.returnUrl}?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: urls.cancelUrl,
      client_reference_id: order.id,
      'line_items[0][quantity]': '1',
      'line_items[0][price_data][currency]': order.currency.toLowerCase(),
      'line_items[0][price_data][unit_amount]': String(order.amount_paise),
      'line_items[0][price_data][product_data][name]': order.description || 'Order',
      'metadata[order_id]': order.id,
    });
    const r = await fetch('https://api.stripe.com/v1/checkout/sessions', { method: 'POST', signal: AbortSignal.timeout(15_000), headers: { authorization: `Bearer ${cfg.secretKey}`, 'content-type': 'application/x-www-form-urlencoded' }, body: form });
    const j: any = await r.json().catch(() => ({}));
    if (!r.ok || !j.url) throw Object.assign(new Error(j?.error?.message || 'Stripe could not create the checkout'), { statusCode: 502 });
    await db.run('UPDATE orders SET gateway_ref = ?, status = ?, updated_at = ? WHERE id = ?', [j.id, 'pending', now(), order.id]);
    return j.url;
  }
  await db.run('UPDATE orders SET status = ?, updated_at = ? WHERE id = ?', ['pending', now(), order.id]);
  return `${urls.localPayBase}/${order.gateway}/${order.id}`;
}

export const upiLink = (cfg: Record<string, string>, order: OrderRow) =>
  `upi://pay?pa=${encodeURIComponent(cfg.vpa)}&pn=${encodeURIComponent(cfg.payeeName)}&am=${(Number(order.amount_paise) / 100).toFixed(2)}&cu=${order.currency}&tn=${encodeURIComponent(order.id)}`;

/** Gateway redirect back to us. Never trusts query flags alone: signatures or a server-side lookup decide. */
export async function verifyReturn(order: OrderRow, cfg: Record<string, string>, q: Record<string, string>): Promise<string | null> {
  if (order.gateway === 'razorpay') {
    const { razorpay_payment_id: pid, razorpay_payment_link_id: lid, razorpay_payment_link_reference_id: ref, razorpay_payment_link_status: st, razorpay_signature: sig } = q;
    if (!pid || !lid || st !== 'paid' || lid !== order.gateway_ref || ref !== order.id) return null;
    return safeEqual(hmacHex(cfg.keySecret, `${lid}|${ref}|${st}|${pid}`), String(sig ?? '')) ? pid : null;
  }
  if (order.gateway === 'stripe') {
    if (!q.session_id || q.session_id !== order.gateway_ref) return null;
    const r = await fetch(`https://api.stripe.com/v1/checkout/sessions/${encodeURIComponent(q.session_id)}`, { signal: AbortSignal.timeout(15_000), headers: { authorization: `Bearer ${cfg.secretKey}` } });
    const j: any = await r.json().catch(() => ({}));
    return r.ok && j.payment_status === 'paid' && j.client_reference_id === order.id ? String(j.payment_intent ?? j.id) : null;
  }
  return null;
}

/** Verifies an incoming gateway webhook and returns { orderId, paymentId } when it reports a successful payment. */
export function verifyWebhook(gw: GatewayId, cfg: Record<string, string>, raw: Buffer, headers: Record<string, any>): { orderId: string; paymentId: string } | null {
  const body = raw.toString('utf8');
  if (gw === 'razorpay') {
    const sig = String(headers['x-razorpay-signature'] ?? '');
    if (!sig || !safeEqual(hmacHex(cfg.webhookSecret, raw), sig)) return null;
    const j = JSON.parse(body);
    if (j.event !== 'payment_link.paid') return null;
    const orderId = j.payload?.payment_link?.entity?.reference_id;
    const paymentId = j.payload?.payment?.entity?.id;
    return orderId && paymentId ? { orderId, paymentId } : null;
  }
  if (gw === 'stripe') {
    const parts = String(headers['stripe-signature'] ?? '').split(',').map((p) => p.split('='));
    const t = Number(parts.find((p) => p[0] === 't')?.[1]);
    const sigs = parts.filter((p) => p[0] === 'v1').map((p) => p[1]);
    if (!t || Math.abs(Date.now() / 1000 - t) > 300) return null;
    const expected = hmacHex(cfg.webhookSecret, `${t}.${body}`);
    if (!sigs.some((s) => safeEqual(s, expected))) return null;
    const j = JSON.parse(body);
    const o = j.data?.object;
    if (j.type !== 'checkout.session.completed' || o?.payment_status !== 'paid') return null;
    return o.client_reference_id ? { orderId: o.client_reference_id, paymentId: String(o.payment_intent ?? o.id) } : null;
  }
  return null;
}

/** Idempotent: only the first call flips the order to paid and applies side effects. */
export async function markPaid(db: DB, orderId: string, paymentRef: string, via: string, actorId: string | null = null): Promise<boolean> {
  const order = await db.get<OrderRow>('SELECT * FROM orders WHERE id = ?', [orderId]);
  if (!order) return false;
  const r = await db.run("UPDATE orders SET status = 'paid', payment_ref = ?, updated_at = ? WHERE id = ? AND status <> 'paid'", [paymentRef.slice(0, 120), now(), orderId]);
  if (!r.changes) return false;
  if (order.kind === 'plan' && order.user_id && order.ref) {
    const plan = await db.get('SELECT * FROM plans WHERE id = ?', [order.ref]);
    const user = await db.get<User>('SELECT * FROM users WHERE id = ?', [order.user_id]);
    if (plan && user) {
      const start = user.plan_id === plan.id && user.plan_expires_at && Date.parse(user.plan_expires_at) > Date.now() ? Date.parse(user.plan_expires_at) : Date.now();
      const d = new Date(start);
      if (plan.billing_interval === 'year') d.setFullYear(d.getFullYear() + 1);
      else d.setMonth(d.getMonth() + 1);
      await db.run('UPDATE users SET plan_id = ?, plan_expires_at = ? WHERE id = ?', [plan.id, d.toISOString(), user.id]);
      const tenant = await db.get('SELECT * FROM tenants WHERE id = ?', [user.tenant_id]);
      if (tenant?.kind === 'distributor' && order.gateway_owner === 'tenant:tn_platform' && order.gateway !== 'test') {
        const commission = Math.floor((Number(order.amount_paise) * Number(tenant.commission_pct)) / 100);
        await db.run('UPDATE tenants SET wallet_paise = wallet_paise + ? WHERE id = ?', [commission, tenant.id]);
        // Remembered on the order so a later refund takes back exactly what was credited.
        await db.run('UPDATE orders SET meta = ? WHERE id = ?', [JSON.stringify({ ...json<any>(order.meta, {}), commission: { tenant: tenant.id, paise: commission } }), order.id]);
      }
    }
  }
  const owner = order.site_id ? await db.get<User>('SELECT u.* FROM users u JOIN sites s ON s.owner_id = u.id WHERE s.id = ?', [order.site_id]) : await db.get<User>('SELECT * FROM users WHERE id = ?', [order.user_id]);
  if (owner) emit(db, owner, 'order.paid', { id: order.id, kind: order.kind, amount: Number(order.amount_paise) / 100, currency: order.currency, description: order.description, siteId: order.site_id, gateway: order.gateway, paymentRef, customer: json(order.customer, {}) });
  await audit(db, { actor: actorId, tenant: order.tenant_id, action: 'order.paid', target: order.id, meta: { via, gateway: order.gateway, amount: Number(order.amount_paise) } });
  return true;
}

// ---------------------------------------------------------------- refunds
export const REFUNDABLE = ['paid', 'partially_refunded'];

/**
 * Refunds all or part of a paid order. Razorpay and Stripe refunds go through their APIs (money returns to the
 * buyer's original payment method); UPI and test payments are recorded only, because nothing can pull money back
 * from a UPI transfer. The amount is reserved first, so two clicks can never refund more than was paid.
 */
export async function refundOrder(db: DB, orderId: string, amountPaise: number, actor: { id: string }, reason: string, opts: { endPlan?: boolean } = {}): Promise<{ manual: boolean; status: string; refundRef: string | null }> {
  const o = await db.get<OrderRow>('SELECT * FROM orders WHERE id = ?', [orderId]);
  if (!o) throw Object.assign(new Error('Order not found'), { statusCode: 404 });
  if (!REFUNDABLE.includes(o.status)) throw Object.assign(new Error('Only paid orders can be refunded'), { statusCode: 400 });
  const left = Number(o.amount_paise) - Number(o.refunded_paise ?? 0);
  const amount = Math.round(amountPaise);
  if (!(amount > 0) || amount > left) throw Object.assign(new Error(`You can refund up to ${(left / 100).toFixed(2)} ${o.currency}`), { statusCode: 400 });
  const held = await db.run("UPDATE orders SET refunded_paise = refunded_paise + ?, updated_at = ? WHERE id = ? AND refunded_paise + ? <= amount_paise AND status IN ('paid', 'partially_refunded')", [amount, now(), o.id, amount]);
  if (held.changes !== 1) throw Object.assign(new Error('This order changed in the meantime. Reload and try again.'), { statusCode: 409 });
  let refundRef: string | null = null;
  const manual = o.gateway === 'upi' || o.gateway === 'test';
  try {
    if (!manual) {
      const [kind, id] = o.gateway_owner.split(':');
      const cfg = await getGatewayConfig(db, kind, id, o.gateway);
      if (!cfg) throw Object.assign(new Error('The payment account for this order is no longer connected, so the gateway cannot refund it.'), { statusCode: 400 });
      if (!o.payment_ref) throw Object.assign(new Error('This order has no payment reference to refund.'), { statusCode: 400 });
      if (o.gateway === 'razorpay') {
        // Razorpay has no idempotency key for refunds. If an earlier attempt timed out after Razorpay
        // had already refunded, its refunds total is higher than ours: record that one instead of refunding twice.
        const known = Number(o.refunded_paise ?? 0);
        const list = await fetch(`https://api.razorpay.com/v1/payments/${encodeURIComponent(o.payment_ref)}/refunds?count=100`, { signal: AbortSignal.timeout(15_000), headers: { authorization: basic(cfg.keyId, cfg.keySecret) } })
          .then((r): Promise<any> | null => (r.ok ? r.json() : null))
          .catch(() => null);
        const items: any[] = Array.isArray(list?.items) ? list.items : [];
        const atGateway = items.filter((x) => x.status !== 'failed').reduce((n, x) => n + Number(x.amount || 0), 0);
        if (atGateway - known >= amount) {
          refundRef = String(items.sort((a, b) => Number(b.created_at) - Number(a.created_at))[0]?.id ?? '') || null;
        }
      }
      if (o.gateway === 'razorpay' && !refundRef) {
        const r = await fetch(`https://api.razorpay.com/v1/payments/${encodeURIComponent(o.payment_ref)}/refund`, { method: 'POST', signal: AbortSignal.timeout(15_000), headers: { 'content-type': 'application/json', authorization: basic(cfg.keyId, cfg.keySecret) }, body: JSON.stringify({ amount, speed: 'normal', notes: { order_id: o.id }, receipt: `${o.id}-${Date.now()}`.slice(0, 40) }) });
        const j: any = await r.json().catch(() => ({}));
        if (!r.ok || !j.id) throw Object.assign(new Error(`Razorpay did not refund it: ${j?.error?.description || 'no reason given'}`), { statusCode: 422 });
        refundRef = String(j.id);
      } else if (o.gateway === 'stripe') {
        const form = new URLSearchParams({ payment_intent: o.payment_ref, amount: String(amount), 'metadata[order_id]': o.id });
        const r = await fetch('https://api.stripe.com/v1/refunds', { method: 'POST', signal: AbortSignal.timeout(15_000), headers: { authorization: `Bearer ${cfg.secretKey}`, 'content-type': 'application/x-www-form-urlencoded', 'idempotency-key': `${o.id}-${amount}-${Number(o.refunded_paise ?? 0)}` }, body: form });
        const j: any = await r.json().catch(() => ({}));
        if (!r.ok || !j.id) throw Object.assign(new Error(`Stripe did not refund it: ${j?.error?.message || 'no reason given'}`), { statusCode: 422 });
        refundRef = String(j.id);
      }
    }
  } catch (e: any) {
    await db.run('UPDATE orders SET refunded_paise = refunded_paise - ?, updated_at = ? WHERE id = ?', [amount, now(), o.id]);
    // No answer from the gateway: say what to do. A retry finds a refund that did go through (see above).
    if (e?.name === 'TimeoutError' || e?.name === 'AbortError' || e instanceof TypeError)
      throw Object.assign(new Error(`${o.gateway === 'stripe' ? 'Stripe' : 'Razorpay'} did not answer in time. Check the payment in its dashboard, then try again; a refund that already went through is recorded, not sent twice.`), { statusCode: 422 });
    throw e;
  }
  // The status comes from the stored total, so two refunds at the same moment cannot leave it wrong.
  await db.run("UPDATE orders SET status = CASE WHEN refunded_paise >= amount_paise THEN 'refunded' ELSE 'partially_refunded' END, updated_at = ? WHERE id = ?", [now(), o.id]);
  const after = await db.get<OrderRow>('SELECT * FROM orders WHERE id = ?', [o.id]);
  const status = after!.status;
  const meta = json<any>(after!.meta, {});
  meta.refunds = [...(meta.refunds ?? []), { amount, at: now(), by: actor.id, reason: reason.slice(0, 300), ref: refundRef, manual }];
  // Commission credited to a reseller for this sale is taken back in proportion.
  if (meta.commission?.tenant && meta.commission.paise > 0) {
    const back = Math.floor((meta.commission.paise * amount) / Number(o.amount_paise));
    if (back > 0) {
      await db.run('UPDATE tenants SET wallet_paise = wallet_paise - ? WHERE id = ?', [back, meta.commission.tenant]);
      meta.commission.reversedPaise = Number(meta.commission.reversedPaise ?? 0) + back;
    }
  }
  await db.run('UPDATE orders SET meta = ?, updated_at = ? WHERE id = ?', [JSON.stringify(meta), now(), o.id]);
  if (o.kind === 'plan' && o.user_id && status === 'refunded' && opts.endPlan) await db.run('UPDATE users SET plan_expires_at = ? WHERE id = ? AND plan_id = ?', [now(), o.user_id, o.ref]);
  const owner = o.site_id ? await db.get<User>('SELECT u.* FROM users u JOIN sites s ON s.owner_id = u.id WHERE s.id = ?', [o.site_id]) : await db.get<User>('SELECT * FROM users WHERE id = ?', [o.user_id]);
  if (owner) emit(db, owner, 'order.refunded', { id: o.id, kind: o.kind, amount: amount / 100, currency: o.currency, refundedTotal: Number(after!.refunded_paise) / 100, status, gateway: o.gateway, refundRef, manual });
  await audit(db, { actor: actor.id, tenant: o.tenant_id, action: 'order.refund', target: o.id, meta: { amount, status, gateway: o.gateway, manual, refundRef, endPlan: !!opts.endPlan } });
  return { manual, status, refundRef };
}

/** What the dashboards show for an order. */
export const orderView = (o: any) => ({
  id: o.id, kind: o.kind, description: o.description, email: o.email ?? undefined, amount: Number(o.amount_paise) / 100, refunded: Number(o.refunded_paise ?? 0) / 100, currency: o.currency, gateway: o.gateway, status: o.status, paymentRef: o.payment_ref, createdAt: o.created_at, refundable: REFUNDABLE.includes(o.status),
});
