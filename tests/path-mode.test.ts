// Websites served at APP_URL/s/<name> (no SITES_DOMAIN): links stay inside the prefix, forms work,
// and pages are sandboxed so their scripts can never use the dashboard's cookies.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

Object.assign(process.env, {
  DATA_DIR: mkdtempSync(path.join(tmpdir(), 'aiw-path-')),
  APP_URL: 'https://builder.test',
  SITES_DOMAIN: '',
  ADMIN_EMAIL: 'boss@builder.test',
  ADMIN_PASSWORD: 'Path-Mode-Check-2026',
  SCRYPT_LOG_N: '12',
  LOG_LEVEL: 'silent',
});
delete process.env.SITES_DOMAIN;

const { openDb } = await import('../apps/server/src/db/index.ts');
const { buildApp } = await import('../apps/server/src/app.ts');
const { seed } = await import('../apps/server/src/seed.ts');
const db = await openDb(`sqlite:${path.join(process.env.DATA_DIR!, 'p.db')}`);
await seed(db, false);
const app = await buildApp(db, { indexHtml: '<!doctype html><title>Dashboard</title>' });
const H = { host: 'builder.test' };

test('a published site lives under /s/<name> with prefixed links and a sandboxed origin', async () => {
  const login = await app.inject({ method: 'POST', url: '/api/auth/login', headers: H, payload: { email: 'boss@builder.test', password: 'Path-Mode-Check-2026' } });
  assert.equal(login.statusCode, 200);
  const cookie = ([] as string[]).concat(login.headers['set-cookie'] as any).map((c) => c.split(';')[0]).join('; ');
  const auth = { ...H, cookie, 'x-csrf-token': login.json().csrf };
  const c = await app.inject({ method: 'POST', url: '/api/sites', headers: auth, payload: { name: 'Gupta Clinic', instant: { industry: 'clinic', city: 'Kanpur' } } });
  const { site } = c.json();
  assert.equal(site.url, `https://builder.test/s/${site.slug}`);
  assert.equal((await app.inject({ method: 'POST', url: `/api/sites/${site.id}/publish`, headers: auth })).statusCode, 200);

  const home = await app.inject({ method: 'GET', url: `/s/${site.slug}/`, headers: H });
  assert.equal(home.statusCode, 200);
  const csp = String(home.headers['content-security-policy']);
  assert.match(csp, /sandbox allow-scripts allow-forms/);
  assert.ok(!/allow-same-origin/.test(csp), 'no same-origin: page scripts cannot read dashboard cookies');
  assert.match(csp, /form-action 'self' https:\/\/builder\.test/);
  assert.match(home.body, new RegExp(`href="/s/${site.slug}/about"`), 'navigation stays inside the prefix');
  assert.ok(!/href="\/about"/.test(home.body), 'no bare root links');
  assert.ok(!home.body.includes('manifest.webmanifest'), 'install-as-app is off for sandboxed pages');
  assert.match(home.body, new RegExp(`<link rel="canonical" href="https://builder.test/s/${site.slug}/"`));

  const noSlash = await app.inject({ method: 'GET', url: `/s/${site.slug}`, headers: H });
  assert.equal(noSlash.statusCode, 200);
  const contact = await app.inject({ method: 'GET', url: `/s/${site.slug}/contact`, headers: H });
  const form = contact.body.match(/<form[^>]*action="([^"]+)"[\s\S]*?<\/form>/)!;
  assert.equal(form[1], `/s/${site.slug}/_aiw/form`);
  const field = (n: string) => form[0].match(new RegExp(`name="${n}" value="([^"]*)"`))![1];
  await new Promise((r) => setTimeout(r, 2100));
  const sent = await app.inject({
    method: 'POST',
    url: form[1],
    headers: { ...H, 'content-type': 'application/x-www-form-urlencoded' },
    payload: `_b=${field('_b')}&_p=${encodeURIComponent(field('_p'))}&_t=${encodeURIComponent(field('_t'))}&name=Ravi&email=ravi%40example.com&message=Appointment`,
  });
  assert.equal(sent.statusCode, 303);
  assert.match(String(sent.headers.location), new RegExp(`^/s/${site.slug}/contact\\?sent=`));
  const leads = await app.inject({ method: 'GET', url: `/api/sites/${site.id}/forms`, headers: auth });
  assert.equal(leads.json().items.length, 1);

  assert.equal((await app.inject({ method: 'GET', url: '/s/no-such-site/', headers: H })).statusCode, 404);
  const dash = await app.inject({ method: 'GET', url: '/admin', headers: { host: 'preview-123.builder.test' } });
  assert.equal(dash.statusCode, 200, 'any host without a site is the dashboard in path mode');
  assert.match(String(dash.headers['x-frame-options']), /DENY/);
  await app.close();
  await db.close();
});
