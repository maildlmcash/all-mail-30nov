// End-to-end API tests against an in-process server (SQLite in a temp folder).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

Object.assign(process.env, {
  DATA_DIR: mkdtempSync(path.join(tmpdir(), 'aiw-api-')),
  APP_URL: 'http://app.test',
  SITES_DOMAIN: 'sites.test',
  SITES_PORT: '',
  ADMIN_EMAIL: 'owner@app.test',
  ADMIN_PASSWORD: 'Owner-Pass-2026!',
  SCRYPT_LOG_N: '12',
  DOMAIN_VERIFY_BYPASS: '1',
  LOG_LEVEL: 'silent',
});

const { openDb } = await import('../apps/server/src/db/index.ts');
const { buildApp } = await import('../apps/server/src/app.ts');
const { seed } = await import('../apps/server/src/seed.ts');
const { refreshHostMap } = await import('../apps/server/src/core.ts');
const { totpAt } = await import('../apps/server/src/security/totp.ts');

const db = await openDb(process.env.TEST_DATABASE_URL || `sqlite:${path.join(process.env.DATA_DIR!, 'test.db')}`);
await seed(db, false);
await refreshHostMap(db);
const app = await buildApp(db);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

class Client {
  cookies = new Map<string, string>();
  csrf = '';
  constructor(public host = 'app.test', public ip = '127.0.0.1') {}
  async call(method: string, url: string, body?: unknown, headers: Record<string, string> = {}) {
    const isForm = typeof body === 'string';
    const res = await app.inject({
      method: method as any,
      url,
      remoteAddress: this.ip,
      payload: body as any,
      headers: {
        host: this.host,
        ...(this.cookies.size ? { cookie: [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; ') } : {}),
        ...(this.csrf ? { 'x-csrf-token': this.csrf } : {}),
        ...(isForm ? { 'content-type': 'application/x-www-form-urlencoded' } : {}),
        ...headers,
      },
    });
    for (const c of ([] as string[]).concat((res.headers['set-cookie'] as any) ?? [])) {
      const [kv] = c.split(';');
      const i = kv.indexOf('=');
      const k = kv.slice(0, i), v = kv.slice(i + 1);
      if (v) this.cookies.set(k, v);
      else this.cookies.delete(k);
    }
    const ct = String(res.headers['content-type'] ?? '');
    return { status: res.statusCode, data: ct.includes('json') ? res.json() : res.body, headers: res.headers };
  }
  get = (u: string, h?: Record<string, string>) => this.call('GET', u, undefined, h);
  post = (u: string, b: unknown = {}, h?: Record<string, string>) => this.call('POST', u, b, h);
  put = (u: string, b: unknown = {}) => this.call('PUT', u, b);
  patch = (u: string, b: unknown = {}) => this.call('PATCH', u, b);
  del = (u: string) => this.call('DELETE', u);
  async login(email: string, password: string) {
    const r = await this.post('/api/auth/login', { email, password });
    assert.equal(r.status, 200, JSON.stringify(r.data));
    this.csrf = r.data.csrf;
    return r.data;
  }
}

const admin = new Client();
let siteId = '';
let slug = '';

test('health, branding and security headers', async () => {
  const c = new Client();
  const h = await c.get('/healthz');
  assert.equal(h.status, 200);
  const b = await c.get('/api/public/branding');
  assert.equal(b.data.setupRequired, false);
  assert.match(String(b.headers['content-security-policy']), /frame-ancestors 'none'/);
  assert.equal(b.headers['x-content-type-options'], 'nosniff');
  assert.equal(b.headers['x-frame-options'], 'DENY');
});

test('login, session cookie flags, wrong password and CSRF protection', async () => {
  const c = new Client();
  const bad = await c.post('/api/auth/login', { email: 'owner@app.test', password: 'wrong-password-1' });
  assert.equal(bad.status, 401);
  const unknown = await c.post('/api/auth/login', { email: 'nobody@app.test', password: 'wrong-password-1' });
  assert.equal(unknown.status, 401);
  assert.equal(unknown.data.error, bad.data.error, 'same message for unknown and wrong password');

  const res = await app.inject({ method: 'POST', url: '/api/auth/login', headers: { host: 'app.test' }, payload: { email: 'owner@app.test', password: 'Owner-Pass-2026!' } });
  const sid = ([] as string[]).concat(res.headers['set-cookie'] as any).find((x) => x.startsWith('aiw_sid='))!;
  assert.match(sid, /HttpOnly/i);
  assert.match(sid, /SameSite=Strict/i);

  await admin.login('owner@app.test', 'Owner-Pass-2026!');
  const me = await admin.get('/api/auth/me');
  assert.equal(me.data.user.role, 'super_admin');
  assert.equal(me.data.isAdmin, true);

  const noCsrf = await admin.call('POST', '/api/sites', { name: 'X site' }, { 'x-csrf-token': '' });
  assert.equal(noCsrf.status, 403);
  const crossOrigin = await admin.call('POST', '/api/sites', { name: 'X site' }, { origin: 'https://evil.example' });
  assert.equal(crossOrigin.status, 403);
});

test('instant site → edit → publish → live on its subdomain', async () => {
  const r = await admin.post('/api/sites', { name: 'Sharma Sweets', instant: { industry: 'bakery', city: 'Indore', phone: '+91 98765 43210', whatsapp: '+91 98765 43210' } });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  siteId = r.data.site.id;
  slug = r.data.site.slug;
  assert.match(slug, /^sharma-sweets/);
  assert.ok(r.data.draft.pages.length >= 4);

  const d = await admin.get(`/api/sites/${siteId}`);
  const draft = d.data.draft;
  draft.pages[0].blocks.find((b: any) => b.type === 'hero').props.title = 'Fresh <mithai> daily';
  const saved = await admin.put(`/api/sites/${siteId}`, { draft, baseUpdatedAt: d.data.site.updatedAt });
  assert.equal(saved.status, 200, JSON.stringify(saved.data));
  const stale = await admin.put(`/api/sites/${siteId}`, { draft, baseUpdatedAt: d.data.site.updatedAt });
  assert.equal(stale.status, 409, 'edits from a stale tab are rejected');

  const before = await new Client(`${slug}.sites.test`).get('/');
  assert.equal(before.status, 404, 'unpublished sites are not served');

  const pub = await admin.post(`/api/sites/${siteId}/publish`);
  assert.equal(pub.status, 200, JSON.stringify(pub.data));

  const visitor = new Client(`${slug}.sites.test`);
  const home = await visitor.get('/');
  assert.equal(home.status, 200);
  assert.match(home.data, /Fresh &lt;mithai&gt; daily/);
  const csp = String(home.headers['content-security-policy']);
  const nonce = csp.match(/'nonce-([^']+)'/)?.[1];
  assert.ok(nonce, 'published pages carry a per-request CSP nonce');
  assert.ok(!home.data.includes('__AIW_NONCE__'));
  assert.notEqual((await visitor.get('/')).headers['content-security-policy'], csp, 'nonce changes per request');
  assert.match(home.data, /Made with/);

  const about = await visitor.get('/about');
  assert.equal(about.status, 200);
  assert.equal((await visitor.get('/no-such-page')).status, 404);
  assert.match((await visitor.get('/robots.txt')).data, /Sitemap: http:\/\/sharma-sweets[^/]*\.sites\.test\/sitemap\.xml/);
  assert.match((await visitor.get('/sitemap.xml')).data, /<loc>http:\/\/sharma-sweets[^<]*\/about<\/loc>/);
  assert.equal((await visitor.get('/manifest.webmanifest')).data.display, 'standalone');
  assert.equal((await visitor.get('/api/auth/me')).status, 404, 'dashboard API is not reachable on site hosts');
  assert.equal((await new Client('random.example').get('/')).status, 404);
});

test('contact form: time-trap, honeypot, lead stored, CSV export guarded', async () => {
  const visitor = new Client(`${slug}.sites.test`);
  const page = await visitor.get('/contact');
  const form = String(page.data).match(/<form[^>]*action="\/_aiw\/form"[\s\S]*?<\/form>/)?.[0];
  assert.ok(form, 'contact page has a form');
  const field = (n: string) => form!.match(new RegExp(`name="${n}" value="([^"]*)"`))?.[1] ?? '';
  const base = `_b=${field('_b')}&_p=${encodeURIComponent(field('_p'))}&_t=${encodeURIComponent(field('_t'))}`;

  const tooFast = await visitor.post('/_aiw/form', `${base}&name=Bot&email=bot%40x.com&message=hi`);
  assert.equal(tooFast.status, 303);
  await sleep(2100);
  const honeypot = await visitor.post('/_aiw/form', `${base}&website=spam.com&name=Bot&email=bot%40x.com&message=hi`);
  assert.equal(honeypot.status, 303);
  const real = await visitor.post('/_aiw/form', `${base}&name=Asha&email=asha%40example.com&phone=9876543210&message=%3Dcmd%7C1+order+500+ladoo`);
  assert.equal(real.status, 303);
  assert.match(String(real.headers.location), /sent=/);

  const leads = await admin.get(`/api/sites/${siteId}/forms`);
  assert.equal(leads.data.items.length, 1, 'bots are silently dropped');
  assert.equal(leads.data.items[0].data.name, 'Asha');
  const csv = await admin.get(`/api/sites/${siteId}/forms.csv`);
  assert.match(csv.data, /'=cmd\|1 order 500 ladoo/, 'CSV formula injection neutralised');
});

test('custom domain: DNS instructions, verification, routing, TLS ask', async () => {
  const r = await admin.post(`/api/sites/${siteId}/domains`, { hostname: 'https://WWW.SharmaSweets.in/' });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.domain.hostname, 'www.sharmasweets.in');
  assert.ok(r.data.domain.records.some((x: any) => x.type === 'TXT'));
  const tlsBefore = await new Client('localhost').get('/internal/tls-ask?domain=www.sharmasweets.in');
  assert.equal(tlsBefore.status, 404, 'no certificate before verification');
  const v = await admin.post(`/api/domains/${r.data.domain.id}/verify`);
  assert.equal(v.status, 200, JSON.stringify(v.data));
  assert.equal((await new Client('localhost').get('/internal/tls-ask?domain=www.sharmasweets.in')).status, 200);
  const home = await new Client('www.sharmasweets.in').get('/');
  assert.equal(home.status, 200);
  assert.match(home.data, /<link rel="canonical" href="https:\/\/www\.sharmasweets\.in\/"/);
  const dup = await admin.post(`/api/sites/${siteId}/domains`, { hostname: 'www.sharmasweets.in' });
  assert.equal(dup.status, 409);
  const bad = await admin.post(`/api/sites/${siteId}/domains`, { hostname: 'evil.sites.test' });
  assert.equal(bad.status, 400, 'platform subdomains cannot be claimed');
});

test('SEO audit and one-click fix', async () => {
  const a = await admin.get(`/api/sites/${siteId}/seo`);
  assert.equal(a.status, 200);
  const fixed = await admin.post(`/api/sites/${siteId}/seo/auto`);
  assert.equal(fixed.status, 200);
  assert.ok(fixed.data.audit.score >= a.data.score);
});

test('public API: scoped keys, OpenAPI, rate-limit headers', async () => {
  const k = await admin.post('/api/account/api-keys', { name: 'CI', scopes: ['sites:read'] });
  assert.equal(k.status, 200, JSON.stringify(k.data));
  const key = k.data.key;
  assert.match(key, /^aiw_live_[A-Za-z0-9]{8}_/);
  const c = new Client();
  const list = await c.get('/api/v1/sites', { authorization: `Bearer ${key}` });
  assert.equal(list.status, 200, JSON.stringify(list.data));
  assert.ok(list.data.data.some((s: any) => s.id === siteId));
  assert.ok(list.headers['x-ratelimit-limit']);
  const write = await c.call('POST', '/api/v1/sites', { name: 'Nope' }, { authorization: `Bearer ${key}` });
  assert.equal(write.status, 403, 'missing scope');
  assert.equal((await c.get('/api/v1/sites', { authorization: `Bearer ${key.slice(0, -2)}xx` })).status, 401);
  const spec = await c.get('/api/v1/openapi.json');
  assert.equal(spec.data.openapi, '3.1.0');
  const keys = await admin.get('/api/account/api-keys');
  assert.ok(!JSON.stringify(keys.data).includes(key.split('_').pop()), 'secret is never shown again');
});

test('white-label distributor: own brand, clients, plan limits, billing via test gateway', async () => {
  const d = await admin.post('/api/admin/distributors', { company: 'Pixel Agency', name: 'Ravi', email: 'ravi@pixel.test', password: 'Pixel-Agency-2026', commissionPct: 25 });
  assert.equal(d.status, 200, JSON.stringify(d.data));
  const dist = new Client();
  await dist.login('ravi@pixel.test', 'Pixel-Agency-2026');
  const br = await dist.put('/api/distributor/branding', { name: 'Pixel Sites', primary: '#0EA5E9', accent: '#F97316', supportEmail: 'help@pixel.test', hidePlatform: true, allowSignup: true });
  assert.equal(br.status, 200, JSON.stringify(br.data));
  const dom = await dist.post('/api/distributor/domain', { hostname: 'panel.pixel.test' });
  assert.equal(dom.status, 200, JSON.stringify(dom.data));
  await admin.post(`/api/admin/domains/${dom.data.domain.id}/force-verify`);
  const panel = new Client('panel.pixel.test');
  const pb = await panel.get('/api/public/branding');
  assert.equal(pb.data.branding.name, 'Pixel Sites', 'panel domain shows the reseller brand');

  const cl = await dist.post('/api/distributor/clients', { name: 'Meena', email: 'meena@shop.test', password: 'Boutique-Surat-2026' });
  assert.equal(cl.status, 200, JSON.stringify(cl.data));
  assert.equal((await panel.post('/api/auth/login', { email: 'owner@app.test', password: 'Owner-Pass-2026!' })).status, 401, 'other tenants cannot sign in on a reseller panel');
  const client = new Client('panel.pixel.test');
  const me = await client.login('meena@shop.test', 'Boutique-Surat-2026');
  assert.equal(me.user.tenantId, d.data.id);
  assert.equal((await client.get('/api/auth/me')).data.branding.name, 'Pixel Sites');

  const s1 = await client.post('/api/sites', { name: 'Meena Boutique', instant: { industry: 'fashion', city: 'Surat' } });
  assert.equal(s1.status, 200, JSON.stringify(s1.data));
  const s2 = await client.post('/api/sites', { name: 'Second shop', instant: { industry: 'fashion' } });
  assert.equal(s2.status, 402, 'free plan allows one site');
  assert.equal((await client.get(`/api/sites/${siteId}`)).status, 404, 'cannot open other people\'s sites');
  assert.equal((await client.get('/api/admin/overview')).status, 403);
  assert.equal((await dist.get('/api/admin/overview')).status, 403);

  const billing = await client.get('/api/account/billing');
  const pro = billing.data.plans.find((p: any) => p.name === 'Pro');
  assert.ok(pro, 'reseller plans are copied from the platform');
  const co = await client.post('/api/account/billing/checkout', { planId: pro.id });
  assert.equal(co.status, 200, JSON.stringify(co.data));
  const payPath = new URL(co.data.url).pathname;
  const payPage = await client.get(payPath);
  assert.match(payPage.data, /Test checkout/);
  const t = String(payPage.data).match(/name="t" value="([^"]+)"/)![1];
  const forged = await client.post(`/api/pay/page/test/${co.data.orderId}`, 't=forged.token');
  assert.equal(forged.status, 303);
  assert.equal((await client.get('/api/auth/me')).data.plan?.name ?? 'Free', 'Free', 'forged payment does not activate a plan');
  await client.post(`/api/pay/page/test/${co.data.orderId}`, `t=${encodeURIComponent(t)}`);
  const after = await client.get('/api/auth/me');
  assert.equal(after.data.plan?.name, 'Pro');
  const s3 = await client.post('/api/sites', { name: 'Second shop', instant: { industry: 'fashion' } });
  assert.equal(s3.status, 200, 'Pro plan allows more sites');
  const ov = await dist.get('/api/distributor/overview');
  assert.equal(ov.data.clients, 1);
  assert.equal(ov.data.sites, 2);
});

test('refunds: only the account that was paid can refund, never more than was paid; plan ends on full refund', async () => {
  const client = new Client('panel.pixel.test', '10.0.1.1');
  await client.login('meena@shop.test', 'Boutique-Surat-2026');
  const dist = new Client('app.test', '10.0.1.2');
  await dist.login('ravi@pixel.test', 'Pixel-Agency-2026');
  const order = await db.get("SELECT * FROM orders WHERE kind = 'plan' AND status = 'paid' ORDER BY created_at DESC LIMIT 1");
  assert.ok(order, 'the plan purchase from the reseller test');
  const platformPaid = order.gateway_owner === 'tenant:tn_platform';
  const [ok, other] = platformPaid ? [admin, dist] : [dist, admin];
  const okUrl = platformPaid ? `/api/admin/orders/${order.id}/refund` : `/api/distributor/orders/${order.id}/refund`;
  const otherUrl = platformPaid ? `/api/distributor/orders/${order.id}/refund` : `/api/admin/orders/${order.id}/refund`;
  assert.ok([403, 404].includes((await other.post(otherUrl, { amount: 1 })).status), 'the other party cannot refund it');
  const total = Number(order.amount_paise) / 100;
  assert.equal((await ok.post(okUrl, { amount: total + 1 })).status, 400, 'cannot refund more than was paid');
  const part = await ok.post(okUrl, { amount: 100, reason: 'Goodwill' });
  assert.equal(part.status, 200, JSON.stringify(part.data));
  assert.equal(part.data.status, 'partially_refunded');
  assert.equal(part.data.manual, true, 'test payments are recorded, not reversed through a gateway');
  assert.equal((await client.get('/api/auth/me')).data.limits.sites > 1, true, 'a partial refund keeps the plan');
  const rest = await ok.post(okUrl, { amount: total - 100, endPlan: true });
  assert.equal(rest.status, 200, JSON.stringify(rest.data));
  assert.equal(rest.data.status, 'refunded');
  assert.equal((await ok.post(okUrl, { amount: 1 })).status, 400, 'nothing left to refund');
  assert.equal((await client.get('/api/auth/me')).data.limits.sites, 1, 'a full refund with "end plan" ends the plan');
  const row = await db.get('SELECT refunded_paise, meta FROM orders WHERE id = ?', [order.id]);
  assert.equal(Number(row.refunded_paise), Number(order.amount_paise));
  assert.equal(JSON.parse(row.meta).refunds.length, 2);
});

test('razorpay refunds: sent once, and an earlier timed-out refund is recorded instead of repeated', async () => {
  const { setGatewayConfig } = await import('../apps/server/src/services/payments.ts');
  await setGatewayConfig(db, 'tenant', 'tn_platform', 'razorpay', { keyId: 'rzp_test_AbCdEf123456', keySecret: 'SecretAbc1234567', webhookSecret: 'webhook-secret-1' });
  const owner = await db.get("SELECT id FROM users WHERE email = 'owner@app.test'");
  const mk = async (id: string) => {
    const t = new Date().toISOString();
    await db.run("INSERT INTO orders (id, tenant_id, user_id, kind, ref, description, amount_paise, currency, gateway, gateway_owner, payment_ref, status, created_at, updated_at) VALUES (?, 'tn_platform', ?, 'plan', 'x', 'Pro plan', 99900, 'INR', 'razorpay', 'tenant:tn_platform', ?, 'paid', ?, ?)", [id, owner.id, 'pay_' + id, t, t]);
  };
  await mk('ord_rzp1');
  await mk('ord_rzp2');
  const calls: string[] = [];
  const real = globalThis.fetch;
  let gatewayRefunds: any[] = [];
  globalThis.fetch = (async (url: any, init?: any) => {
    const u = String(url);
    if (!u.startsWith('https://api.razorpay.com/')) return real(url, init);
    calls.push(`${init?.method ?? 'GET'} ${u.replace('https://api.razorpay.com', '')}`);
    assert.match(String(init?.headers?.authorization), /^Basic /);
    if ((init?.method ?? 'GET') === 'GET') return new Response(JSON.stringify({ count: gatewayRefunds.length, items: gatewayRefunds }), { status: 200 });
    const body = JSON.parse(init.body);
    const r = { id: 'rfnd_new_' + calls.length, amount: body.amount, status: 'processed', created_at: 2 };
    gatewayRefunds.push(r);
    return new Response(JSON.stringify(r), { status: 200 });
  }) as typeof fetch;
  try {
    // Normal refund: one POST with the amount in paise.
    const a = await admin.post('/api/admin/orders/ord_rzp1/refund', { amount: 300, reason: 'Customer asked' });
    assert.equal(a.status, 200, JSON.stringify(a.data));
    assert.equal(a.data.status, 'partially_refunded');
    assert.equal(a.data.refundRef, 'rfnd_new_2');
    assert.deepEqual(calls, ['GET /v1/payments/pay_ord_rzp1/refunds?count=100', 'POST /v1/payments/pay_ord_rzp1/refund']);
    // A refund that Razorpay already made (our earlier request timed out) is recorded, not sent again.
    calls.length = 0;
    gatewayRefunds = [{ id: 'rfnd_earlier', amount: 99900, status: 'processed', created_at: 1 }];
    const b = await admin.post('/api/admin/orders/ord_rzp2/refund', { amount: 999 });
    assert.equal(b.status, 200, JSON.stringify(b.data));
    assert.equal(b.data.refundRef, 'rfnd_earlier');
    assert.equal(b.data.status, 'refunded');
    assert.deepEqual(calls, ['GET /v1/payments/pay_ord_rzp2/refunds?count=100'], 'no second refund was sent');
    // A gateway error leaves nothing recorded.
    globalThis.fetch = (async (url: any, init?: any) => (String(url).startsWith('https://api.razorpay.com/') ? ((init?.method ?? 'GET') === 'GET' ? new Response('{"items":[]}') : new Response(JSON.stringify({ error: { description: 'The refund amount is invalid' } }), { status: 400 })) : real(url, init))) as typeof fetch;
    const c = await admin.post('/api/admin/orders/ord_rzp1/refund', { amount: 100 });
    assert.equal(c.status, 422);
    assert.match(c.data.error, /^Razorpay did not refund it: The refund amount is invalid/);
    assert.equal(Number((await db.get('SELECT refunded_paise FROM orders WHERE id = ?', ['ord_rzp1'])).refunded_paise), 30000, 'the failed attempt was rolled back');
  } finally {
    globalThis.fetch = real;
    await setGatewayConfig(db, 'tenant', 'tn_platform', 'razorpay', null);
  }
});

test('reseller payouts: held from the balance, one request at a time, details visible only to the platform', async () => {
  const dist = new Client('app.test', '10.0.1.3');
  await dist.login('ravi@pixel.test', 'Pixel-Agency-2026');
  const t = await db.get("SELECT id, wallet_paise FROM tenants WHERE kind = 'distributor' LIMIT 1");
  await admin.patch(`/api/admin/distributors/${t.id}`, { walletAdjust: 1000 - Number(t.wallet_paise) / 100 });
  assert.equal((await dist.get('/api/distributor/payouts')).data.balance, 1000);
  assert.equal((await dist.post('/api/distributor/payouts', { method: 'upi', amount: 100, upi: 'ravi@okaxis' })).status, 400, 'below the minimum');
  assert.equal((await dist.post('/api/distributor/payouts', { method: 'upi', amount: 5000, upi: 'ravi@okaxis' })).status, 400, 'more than the balance');
  assert.equal((await dist.post('/api/distributor/payouts', { method: 'upi', amount: 600, upi: 'not a upi id' })).status, 400);
  const r1 = await dist.post('/api/distributor/payouts', { method: 'upi', amount: 600, upi: 'ravi@okaxis' });
  assert.equal(r1.status, 200, JSON.stringify(r1.data));
  assert.equal((await dist.post('/api/distributor/payouts', { method: 'upi', amount: 500, upi: 'ravi@okaxis' })).status, 409, 'one waiting request at a time');
  const mine = await dist.get('/api/distributor/payouts');
  assert.equal(mine.data.balance, 400, 'the amount is held');
  assert.match(mine.data.items[0].destination, /ra•••@okaxis/, 'masked for the reseller');
  const all = await admin.get('/api/admin/payouts');
  assert.match(all.data.items[0].destination, /ravi@okaxis/, 'full details for the platform owner');
  assert.ok(!JSON.stringify(await db.get('SELECT details_enc FROM payouts WHERE id = ?', [r1.data.id])).includes('okaxis'), 'stored encrypted');
  assert.equal((await admin.post(`/api/admin/payouts/${r1.data.id}`, { action: 'rejected', note: 'Please use a bank account' })).status, 200);
  assert.equal((await dist.get('/api/distributor/payouts')).data.balance, 1000, 'declined money goes back');
  const r2 = await dist.post('/api/distributor/payouts', { method: 'bank', amount: 1000, accountName: 'Ravi Kumar', accountNumber: '123456789012', ifsc: 'HDFC0001234' });
  assert.equal(r2.status, 200, JSON.stringify(r2.data));
  assert.equal((await admin.post(`/api/admin/payouts/${r2.data.id}`, { action: 'paid' })).status, 400, 'a reference is required');
  assert.equal((await admin.post(`/api/admin/payouts/${r2.data.id}`, { action: 'paid', reference: 'UTR123456' })).status, 200);
  assert.equal((await admin.post(`/api/admin/payouts/${r2.data.id}`, { action: 'rejected' })).status, 409, 'decided only once');
  const done = await dist.get('/api/distributor/payouts');
  assert.equal(done.data.balance, 0);
  assert.equal(done.data.items[0].status, 'paid');
  assert.equal((await dist.get('/api/admin/payouts')).status, 403);
});

test('two-factor login with TOTP and backup codes', async () => {
  const u = new Client();
  await u.post('/api/auth/register', { name: 'Two Factor', email: 'tf@app.test', password: 'Two-Factor-2026' });
  u.csrf = (await u.get('/api/auth/me')).data.csrf;
  const setup = await u.post('/api/auth/2fa/setup');
  assert.equal(setup.status, 200, JSON.stringify(setup.data));
  const secret = setup.data.secret;
  const en = await u.post('/api/auth/2fa/enable', { code: totpAt(secret, Math.floor(Date.now() / 30000)) });
  assert.equal(en.status, 200, JSON.stringify(en.data));
  assert.equal(en.data.backupCodes.length, 8);

  const c = new Client();
  const step1 = await c.post('/api/auth/login', { email: 'tf@app.test', password: 'Two-Factor-2026' });
  assert.equal(step1.data.mfa, true);
  c.csrf = step1.data.csrf;
  assert.equal((await c.get('/api/sites')).status, 401, 'password alone is not enough');
  const replay = await c.post('/api/auth/2fa', { code: totpAt(secret, Math.floor(Date.now() / 30000)) });
  assert.equal(replay.status, 401, 'the code used to enable 2FA cannot be replayed');
  const ok = await c.post('/api/auth/2fa', { code: en.data.backupCodes[0] });
  assert.equal(ok.status, 200, JSON.stringify(ok.data));
  c.csrf = ok.data.csrf;
  assert.equal((await c.get('/api/sites')).status, 200);
  const c2 = new Client();
  const s = await c2.post('/api/auth/login', { email: 'tf@app.test', password: 'Two-Factor-2026' });
  c2.csrf = s.data.csrf;
  assert.equal((await c2.post('/api/auth/2fa', { code: en.data.backupCodes[0] })).status, 401, 'backup codes are single-use');
});

test('media upload accepts real images only', async () => {
  // A real 8×6 PNG, plus a text chunk that must not be published.
  const real = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAgAAAAGCAIAAABxZ0isAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAEUlEQVQImWM4EaCBFTEMpAQAs5U8Aes99OYAAAAASUVORK5CYII=', 'base64');
  const text = Buffer.alloc(12 + 22);
  text.writeUInt32BE(22, 0);
  text.write('tEXtAuthor\0Ramesh Home Pune', 4, 'latin1');
  const png = Buffer.concat([real.subarray(0, 33), text, real.subarray(33)]);
  const mp = (name: string, type: string, data: Buffer) => {
    const b = '----aiw' + Date.now();
    return { body: Buffer.concat([Buffer.from(`--${b}\r\nContent-Disposition: form-data; name="file"; filename="${name}"\r\nContent-Type: ${type}\r\n\r\n`), data, Buffer.from(`\r\n--${b}--\r\n`)]), type: `multipart/form-data; boundary=${b}` };
  };
  const ok = mp('logo.png', 'image/png', png);
  const r = await admin.call('POST', '/api/media', ok.body, { 'content-type': ok.type });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.match(r.data.url, /^\/media\/m_[A-Za-z0-9]+\.png$/);
  const img = await new Client().get(r.data.url);
  assert.equal(img.status, 200);
  assert.ok(!String(img.data).includes('Ramesh Home'), 'metadata is removed before the image is stored');
  const broken = mp('cut.png', 'image/png', Buffer.concat([real.subarray(0, 40), Buffer.alloc(200)]));
  assert.equal((await admin.call('POST', '/api/media', broken.body, { 'content-type': broken.type })).status, 415, 'a damaged image is refused');
  assert.match(String(img.headers['content-security-policy']), /sandbox/);
  const svg = mp('x.svg', 'image/svg+xml', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'));
  assert.equal((await admin.call('POST', '/api/media', svg.body, { 'content-type': svg.type })).status, 415, 'SVG (can carry scripts) is refused');
  const fake = mp('x.png', 'image/png', Buffer.from('<html><script>alert(1)</script></html>'));
  assert.equal((await admin.call('POST', '/api/media', fake.body, { 'content-type': fake.type })).status, 415, 'content is sniffed, not the file name');
});

test('exports: static ZIP, mobile app project, QR code', async () => {
  const z = await app.inject({ method: 'GET', url: `/api/sites/${siteId}/export.zip`, headers: { host: 'app.test', cookie: [...admin.cookies].map(([k, v]) => `${k}=${v}`).join('; ') } });
  assert.equal(z.statusCode, 200);
  assert.equal(z.rawPayload.subarray(0, 2).toString(), 'PK');
  const cfg = await admin.put(`/api/sites/${siteId}/app`, { appName: 'Sharma Sweets', appId: 'in.sharmasweets.app', version: '1.0.0' });
  assert.equal(cfg.status, 200, JSON.stringify(cfg.data));
  const m = await app.inject({ method: 'GET', url: `/api/sites/${siteId}/app/package.zip`, headers: { host: 'app.test', cookie: [...admin.cookies].map(([k, v]) => `${k}=${v}`).join('; ') } });
  assert.equal(m.statusCode, 200, m.body.slice(0, 200));
  assert.ok(m.rawPayload.includes(Buffer.from('capacitor.config.json')));
  const qr = await admin.get(`/api/sites/${siteId}/qr.svg`);
  assert.match(String(qr.data), /<svg/);
});

test('admin: plugins switch, audit chain verifies and detects tampering', async () => {
  const off = await admin.put('/api/admin/plugins/tawk', { disabled: true });
  assert.equal(off.status, 200);
  const list = await admin.get('/api/admin/plugins');
  assert.equal(list.data.plugins.find((p: any) => p.id === 'tawk').disabled, true);
  const ov = await admin.get('/api/admin/overview');
  assert.ok(ov.data.sites >= 3);
  const v = await admin.get('/api/admin/audit/verify');
  assert.equal(v.data.ok, true, JSON.stringify(v.data));
  assert.ok(v.data.count > 5);
  await db.run("UPDATE audit_log SET action = 'tampered' WHERE seq = (SELECT MIN(seq) + 2 FROM audit_log)");
  const v2 = await admin.get('/api/admin/audit/verify');
  assert.equal(v2.data.ok, false, 'edited audit rows are detected');
});

test('forgotten password: same answer for every email, single-use expiring links, sessions revoked', async () => {
  const { sha256 } = await import('../apps/server/src/security/crypto.ts');
  const mk = await admin.post('/api/admin/users', { name: 'Reset Tester', email: 'reset@app.test', password: 'Copper-Kite-Window-2026', role: 'user' });
  assert.equal(mk.status, 200, JSON.stringify(mk.data));
  const c = new Client('app.test', '10.0.0.13');
  const unknown = await c.post('/api/auth/forgot', { email: 'nobody@app.test' });
  const known = await c.post('/api/auth/forgot', { email: 'reset@app.test' });
  assert.equal(unknown.status, 200);
  assert.deepEqual(unknown.data, known.data, 'no account enumeration');
  await sleep(400);
  const out = await admin.get('/api/admin/email/outbox');
  const mail = out.data.items.find((m: any) => m.kind === 'password_reset');
  assert.ok(mail, 'the attempt is logged');
  assert.equal(mail.status, 'skipped', 'email is not set up in tests');
  const u = await db.get("SELECT id FROM users WHERE email = 'reset@app.test'");
  const rows = await db.all('SELECT * FROM password_resets');
  assert.equal(rows.length, 1, 'only the real account gets a link');
  assert.equal(rows[0].user_id, u.id);
  assert.ok(!JSON.stringify(out.data).includes(rows[0].token_hash), 'links are never shown in the outbox');

  // A link we control, for the reset itself (the real one only exists in the email).
  const other = new Client('app.test', '10.0.0.14');
  await other.login('reset@app.test', 'Copper-Kite-Window-2026');
  await db.run('INSERT INTO password_resets (id, user_id, token_hash, expires_at, created_at) VALUES (?,?,?,?,?)', ['pwr_test', u.id, sha256('t'.repeat(43)), new Date(Date.now() + 600_000).toISOString(), new Date().toISOString()]);
  await db.run('INSERT INTO password_resets (id, user_id, token_hash, expires_at, created_at) VALUES (?,?,?,?,?)', ['pwr_old', u.id, sha256('o'.repeat(43)), new Date(Date.now() - 1000).toISOString(), new Date().toISOString()]);
  assert.equal((await c.post('/api/auth/reset', { token: 'o'.repeat(43), password: 'Brand-New-Pass-2026' })).status, 400, 'expired links fail');
  assert.equal((await c.post('/api/auth/reset', { token: 't'.repeat(43), password: 'short' })).status, 400, 'weak passwords fail');
  assert.equal((await c.post('/api/auth/reset', { token: 't'.repeat(43), password: 'Brand-New-Pass-2026' })).status, 200);
  assert.equal((await c.post('/api/auth/reset', { token: 't'.repeat(43), password: 'Another-New-Pass-2026' })).status, 400, 'links work once');
  assert.equal((await other.get('/api/auth/me')).data.user, null, 'other sessions are signed out');
  assert.equal((await new Client('app.test', '10.0.0.15').post('/api/auth/login', { email: 'reset@app.test', password: 'Copper-Kite-Window-2026' })).status, 401, 'old password stops working');
  await new Client('app.test', '10.0.0.16').login('reset@app.test', 'Brand-New-Pass-2026');
});

test('email settings: secrets are write-only, lead alerts respect the owner switch', async () => {
  const put = await admin.put('/api/admin/settings', { email: { provider: 'smtp', fromName: 'Test Brand', fromEmail: 'no-reply@app.test', replyTo: '', smtp: { host: 'smtp.example.com', port: 587, secure: false, user: 'mailer', pass: 'Sup3r-Secret-Pass' } } });
  assert.equal(put.status, 200, JSON.stringify(put.data));
  const got = await admin.get('/api/admin/settings');
  assert.equal(got.data.email.smtp.host, 'smtp.example.com');
  assert.equal(got.data.email.smtp.hasPass, true);
  assert.ok(!JSON.stringify(got.data).includes('Sup3r-Secret-Pass'), 'password never returned');
  assert.equal((await admin.put('/api/admin/settings', { email: { provider: 'smtp', fromEmail: 'no-reply@app.test', smtp: { host: 'bad host!' } } })).status, 400);
  assert.equal((await admin.put('/api/admin/settings', { email: { provider: '' } })).status, 200, 'switch email off again');
  assert.equal((await new Client().get('/api/public/branding')).data.emailReset, false);

  const before = (await admin.get('/api/admin/email/outbox')).data.items.filter((m: any) => m.kind === 'lead').length;
  const visitor = new Client(`${slug}.sites.test`);
  const page = await visitor.get('/contact');
  const form = String(page.data).match(/<form[^>]*action="\/_aiw\/form"[\s\S]*?<\/form>/)?.[0]!;
  const field = (n: string) => form.match(new RegExp(`name="${n}" value="([^"]*)"`))?.[1] ?? '';
  const base = `_b=${field('_b')}&_p=${encodeURIComponent(field('_p'))}&_t=${encodeURIComponent(field('_t'))}`;
  await sleep(2100);
  assert.equal((await visitor.post('/_aiw/form', `${base}&name=Ravi&phone=9876501234&message=Need+a+cake`)).status, 303);
  await sleep(300);
  const after = (await admin.get('/api/admin/email/outbox')).data.items.filter((m: any) => m.kind === 'lead');
  assert.equal(after.length, before + 1, 'the owner is alerted');
  assert.match(after[0].subject, /New message from Ravi/);
  assert.equal((await admin.patch('/api/auth/profile', { notifyLeads: false })).status, 200);
  assert.equal((await admin.get('/api/auth/me')).data.user.notifyLeads, false);
  assert.equal((await visitor.post('/_aiw/form', `${base}&name=Sunita&phone=9876505678&message=Second+message`)).status, 303);
  await sleep(300);
  assert.equal((await admin.get('/api/admin/email/outbox')).data.items.filter((m: any) => m.kind === 'lead').length, before + 1, 'no alert once switched off');
  await admin.patch('/api/auth/profile', { notifyLeads: true });
});

test('logout ends the session', async () => {
  await admin.post('/api/auth/logout');
  assert.equal((await admin.get('/api/sites')).status, 401);
  await app.close();
  await db.close();
});
