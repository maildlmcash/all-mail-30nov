// Unit tests: security primitives, renderer safety, template engine, zip, SSRF guard.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), 'aiw-unit-'));
process.env.SCRYPT_LOG_N = '12';

const crypto = await import('../apps/server/src/security/crypto.ts');
const totp = await import('../apps/server/src/security/totp.ts');
const pw = await import('../apps/server/src/security/password.ts');
const ssrf = await import('../apps/server/src/security/ssrf.ts');
const { zip } = await import('../apps/server/src/services/zip.ts');
const { verifySignature } = await import('../apps/server/src/services/webhooks.ts');
const R = await import('@aiw/renderer');
const T = await import('@aiw/templates');

test('TOTP matches the RFC 6238 SHA-1 test vector', () => {
  const secret = totp.b32encode(Buffer.from('12345678901234567890'));
  assert.equal(secret, 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
  assert.equal(totp.totpAt(secret, Math.floor(59 / 30), 8), '94287082');
  assert.equal(totp.totpAt(secret, Math.floor(1111111109 / 30), 8), '07081804');
  assert.equal(totp.totpAt(secret, Math.floor(59 / 30)), '287082');
});

test('TOTP verification accepts ±1 step and rejects replays', () => {
  const s = totp.newTotpSecret();
  const nowMs = 1_800_000_000_000;
  const step = Math.floor(nowMs / 30000);
  const code = totp.totpAt(s, step);
  const used = totp.verifyTotp(s, code, 0, nowMs);
  assert.equal(used, step);
  assert.equal(totp.verifyTotp(s, code, used!, nowMs), null, 'same code twice must fail');
  assert.equal(totp.verifyTotp(s, totp.totpAt(s, step - 1), 0, nowMs), step - 1);
  assert.equal(totp.verifyTotp(s, totp.totpAt(s, step - 3), 0, nowMs), null);
  assert.equal(totp.verifyTotp(s, '000000x', 0, nowMs), null);
});

test('AES-256-GCM secrets: round trip, AAD binding, tamper detection', () => {
  const enc = crypto.encrypt('rzp_secret_123', 'site:abc');
  assert.notEqual(enc, 'rzp_secret_123');
  assert.equal(crypto.decrypt(enc, 'site:abc'), 'rzp_secret_123');
  assert.throws(() => crypto.decrypt(enc, 'site:other'));
  const parts = enc.split('.');
  parts[3] = Buffer.from('x' + Buffer.from(parts[3], 'base64url').toString('latin1').slice(1), 'latin1').toString('base64url');
  assert.throws(() => crypto.decrypt(parts.join('.'), 'site:abc'));
});

test('signed tokens enforce purpose, payload and timing window', async () => {
  const t = crypto.signToken('site_1', 'form');
  assert.equal(crypto.checkToken(t, 'site_1', 'form', 0, 60_000), true);
  assert.equal(crypto.checkToken(t, 'site_2', 'form', 0, 60_000), false);
  assert.equal(crypto.checkToken(t, 'site_1', 'other', 0, 60_000), false);
  assert.equal(crypto.checkToken(t, 'site_1', 'form', 5_000, 60_000), false, 'submitted too fast = bot');
  assert.equal(crypto.checkToken(t + 'x', 'site_1', 'form', 0, 60_000), false);
  assert.equal(crypto.safeEqual('abc', 'abc'), true);
  assert.equal(crypto.safeEqual('abc', 'abd'), false);
  assert.equal(crypto.safeEqual('abc', 'abcd'), false);
});

test('passwords: scrypt hash, verify, policy', async () => {
  const h = await pw.hashPassword('Correct-Horse-9');
  assert.match(h, /^scrypt\$12\$8\$1\$/);
  assert.equal(await pw.verifyPassword('Correct-Horse-9', h), true);
  assert.equal(await pw.verifyPassword('correct-horse-9', h), false);
  assert.ok(pw.passwordProblem('short', 'a@b.co'));
  assert.ok(pw.passwordProblem('password123', 'a@b.co'));
  assert.ok(pw.passwordProblem('ramesh.kumar', 'ramesh.kumar@b.co'));
  assert.equal(pw.passwordProblem('Correct-Horse-9', 'a@b.co'), null);
});

test('SSRF guard blocks private, metadata and odd targets', () => {
  for (const ip of ['10.1.2.3', '127.0.0.1', '169.254.169.254', '192.168.0.10', '172.20.0.1', '100.64.1.1', '0.0.0.0', '::1', 'fd12::1', 'fe80::1', '::ffff:10.0.0.1'])
    assert.equal(ssrf.isPrivateIp(ip), true, ip);
  for (const ip of ['8.8.8.8', '1.1.1.1', '2606:4700:4700::1111']) assert.equal(ssrf.isPrivateIp(ip), false, ip);
  assert.throws(() => ssrf.checkOutboundUrl('http://example.com/hook'));
  assert.throws(() => ssrf.checkOutboundUrl('https://user:pw@example.com/hook'));
  assert.throws(() => ssrf.checkOutboundUrl('https://example.com:22/hook'));
  assert.doesNotThrow(() => ssrf.checkOutboundUrl('https://hooks.example.com/aiw'));
});

test('webhook signatures verify and expire', () => {
  const secret = 'whsec_test';
  const body = JSON.stringify({ event: 'ping' });
  const t = Math.floor(Date.now() / 1000);
  const header = `t=${t},v1=${crypto.hmacHex(secret, `${t}.${body}`)}`;
  assert.equal(verifySignature(secret, header, body), true);
  assert.equal(verifySignature(secret, header, body + ' '), false);
  const old = t - 3600;
  assert.equal(verifySignature(secret, `t=${old},v1=${crypto.hmacHex(secret, `${old}.${body}`)}`, body), false);
});

test('renderer escapes content and blocks dangerous URLs', () => {
  assert.equal(R.esc('<img src=x onerror=alert(1)>"\''), '&lt;img src=x onerror=alert(1)&gt;&quot;&#39;');
  for (const bad of ['javascript:alert(1)', ' JaVaScRiPt:alert(1)', 'data:text/html,<script>', 'vbscript:x', '//evil.com', '/\\evil.com', 'java\nscript:alert(1)'])
    assert.equal(R.safeUrl(bad), '#', bad);
  for (const ok of ['https://a.com/x?y=1', 'mailto:a@b.co', 'tel:+919999999999', '/about', '#contact', 'upi://pay?pa=a@upi'])
    assert.notEqual(R.safeUrl(ok), '#', ok);
  assert.ok(!R.jsonSafe({ x: '</script><script>alert(1)</script>' }).includes('</script>'));

  const { site } = T.instantSite({ name: '<script>alert("x")</script> Dhaba', industry: 'restaurant', city: 'Pune' });
  site.pages[0].blocks.push(R.newBlock('text', { body: '<b onmouseover=alert(1)>hi</b> [x](javascript:alert(1))' }));
  site.pages[0].blocks.push(R.newBlock('html', { code: '<script>evil()</script>' }));
  const html = R.renderPage(site, site.pages[0], { mode: 'publish', baseUrl: 'https://dhaba.example', allowCustomCode: false });
  assert.ok(!html.includes('<script>alert("x")</script>'), 'business name must be escaped');
  assert.ok(!html.includes('<b onmouseover'), 'rich text must be escaped');
  assert.ok(!html.includes('javascript:alert'), 'markdown links must be sanitised');
  assert.ok(!html.includes('evil()'), 'custom HTML blocks are off unless the plan allows it');
  assert.equal((html.match(/<h1[\s>]/g) ?? []).length, 1, 'exactly one H1 per page');
  assert.match(html, /<link rel="canonical" href="https:\/\/dhaba\.example\/"/);
  assert.match(html, /application\/ld\+json/);
});

test('every template industry builds a valid multi-page site', () => {
  assert.equal(T.TOTAL_TEMPLATES, 1_382_400);
  for (const ind of T.INDUSTRIES) {
    const { site: doc } = T.instantSite({ name: `Test ${ind.name}`, industry: ind.id, city: 'Jaipur', phone: '+91 98765 43210' });
    assert.ok(doc.pages.length >= 3, ind.id);
    assert.equal(doc.pages.filter((p) => p.slug === '').length, 1, 'one home page');
    for (const p of doc.pages) {
      const html = R.renderPage(doc, p, { mode: 'publish', baseUrl: 'https://t.example' });
      assert.match(html, /<title>[^<]{5,}<\/title>/, `${ind.id}/${p.slug}`);
      assert.ok(!/\{\{\w+\}\}/.test(html), `unreplaced token in ${ind.id}/${p.slug}`);
    }
    const audit = R.auditSeo(R.autoSeo(doc).site);
    assert.ok(audit.score >= 80, `${ind.id} SEO score after 1-click fix: ${audit.score}`);
  }
});

test('template IDs are deterministic and listing has no duplicates', () => {
  const page = T.listTemplates({ page: 7, pageSize: 60 });
  assert.equal(page.total, T.TOTAL_TEMPLATES);
  const ids = page.items.map((t) => t.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const id of ids.slice(0, 5)) assert.equal(T.templateMeta(T.parseTemplateId(id)!).id, id);
  const all = new Set<string>();
  for (let p = 1; p <= 20; p++) for (const t of T.listTemplates({ industry: 'salon', page: p, pageSize: 60 }).items) all.add(t.id);
  assert.equal(all.size, 1200, 'first 20 pages of one industry never repeat');
  assert.equal(T.parseTemplateId('restaurant.nope.x.y.z'), null);
});

test('zip writer produces archives that unzip accepts', () => {
  const buf = zip([{ name: 'a.txt', data: 'hello' }, { name: 'dir/b.json', data: JSON.stringify({ x: 1 }) }, { name: 'c.bin', data: Buffer.alloc(70000, 7) }]);
  const f = path.join(process.env.DATA_DIR!, 't.zip');
  writeFileSync(f, buf);
  try {
    const out = execFileSync('unzip', ['-t', f]).toString();
    assert.match(out, /No errors detected/);
  } catch (e: any) {
    if (e.code === 'ENOENT') return; // unzip not installed
    throw e;
  }
});
