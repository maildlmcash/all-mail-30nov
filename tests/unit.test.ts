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
  // 18 businesses that take bookings get 10 layouts, the other 12 get 9: 288 × 57 palettes × 30 type pairs × 8 styles
  assert.equal(T.TOTAL_TEMPLATES, 3_939_840);
  assert.equal(T.CATALOG_TOTAL, 4500);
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
  assert.equal(page.total, Object.values(T.LEGACY_COUNTS).reduce((a, b) => a * b, 1));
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

test('designer catalogue: 150 unique templates per business type, all buildable', () => {
  const all = T.catalog();
  assert.equal(all.length, 4500);
  assert.equal(new Set(all.map((t) => t.id)).size, 4500, 'ids are unique');
  for (const ind of T.INDUSTRIES) {
    const mine = all.filter((t) => t.industry === ind.id);
    assert.equal(mine.length, 150, ind.id);
    assert.equal(new Set(mine.map((t) => t.name)).size, 150, `names are unique for ${ind.id}`);
    assert.equal(new Set(mine.map((t) => `${t.palette}|${t.archetype}`)).size, 150, `designs differ for ${ind.id}`);
  }
  assert.equal(T.catalogTemplate('salon-001')?.industry, 'salon');
  assert.equal(T.catalogTemplate('salon-151'), null);
  assert.equal(T.listCatalog({ industry: 'law', archetype: 'express' }).total, 0, 'booking layout only for businesses that take bookings');
  assert.ok(T.listCatalog({ q: 'gold signature' }).total > 0, 'search finds names');
});

test('designed sites: one H1 per page, internal links resolve, sample proof stays off live sites', () => {
  for (const id of ['restaurant-001', 'salon-004', 'law-002', 'clinic-007', 'bakery-010', 'saas-003', 'ngo-009', 'hotel-005', 'garage-008', 'portfolio-006']) {
    const site = T.buildSite(id, { name: 'Test & Co', city: 'Jaipur', phone: '+91 98765 43210' });
    const slugs = new Set(site.pages.map((p) => p.slug));
    assert.ok(slugs.has('privacy') && site.pages.find((p) => p.slug === 'privacy')!.inNav === false, `${id}: privacy page off the menu`);
    for (const p of site.pages) {
      const html = R.renderPage(site, p, { mode: 'publish', baseUrl: 'https://t.example' });
      assert.equal((html.match(/<h1[\s>]/g) ?? []).length, 1, `${id}/${p.slug} has one H1`);
      assert.ok(!/\{\{\w+\}\}|undefined|NaN/.test(html), `${id}/${p.slug} has no unfilled text`);
      for (const m of html.matchAll(/href="(\/[^"#?]*)/g)) if (!m[1].startsWith('/_aiw/') && !m[1].startsWith('/media/')) assert.ok(slugs.has(m[1].replace(/^\/+|\/+$/g, '')), `${id}/${p.slug}: link ${m[1]}`);
      for (const cls of ['blk-testimonials', 'blk-team', 'blk-stats', 'blk-offer', 'class="trust"', 'is-sample']) assert.ok(!html.includes(cls), `${id}/${p.slug}: unconfirmed ${cls} must not be published`);
    }
    const preview = R.renderPage(site, site.pages[0], { mode: 'preview' });
    if (site.pages[0].blocks.some((b) => b.props.sample)) assert.ok(preview.includes('is-sample'), `${id}: editor labels sample sections`);
  }
});

test('regulated professions never get reviews, ratings or discount offers', () => {
  for (const t of T.catalog().filter((x) => ['law', 'ca', 'clinic', 'dentist'].includes(x.industry))) {
    const site = T.buildSite(t.id, { name: 'Test Practice', city: 'Pune' });
    const types = site.pages.flatMap((p) => p.blocks.map((b) => b.type));
    assert.ok(!types.includes('testimonials') && !types.includes('offer'), t.id);
    assert.ok(!JSON.stringify(site).includes('★'), `${t.id}: no star ratings`);
  }
});

test('mixer ids, legacy ids and instant sites all build', () => {
  const mid = T.mixId({ industry: 'cafe', palette: 'coffee', font: 'fraunces', style: 'soft', archetype: 'editorial' });
  assert.equal(T.templateIndustry(mid), 'cafe');
  assert.equal(T.parseMixId('cafe.coffee.fraunces.soft.express'), null, 'cafés take no bookings');
  assert.ok(T.buildSite(mid, { name: 'Bean There' }).pages.length >= 5);
  assert.equal(T.templateIndustry('restaurant.forest.playfair.soft.split'), 'restaurant', 'v0.1 ids still work');
  assert.ok(T.buildSite('restaurant.forest.playfair.soft.split', { name: 'Old Id' }).pages.length >= 3);
  const r = T.instantSite({ name: 'Glow', industry: 'salon', layout: 'bento' });
  assert.match(r.templateId, /^salon-\d{3}$/);
  assert.equal(T.catalogTemplate(r.templateId)?.archetype, 'bento');
});

// ---------- uploaded images lose their metadata
// Loaded lazily, like the other server modules, so the test settings above apply.
const { stripMetadata, tiffOrientation } = await import('../apps/server/src/services/image-meta.ts');

const JPEG = Buffer.from('/9j/2wBDAAYEBQYFBAYGBQYHBwYIChAKCgkJChQODwwQFxQYGBcUFhYaHSUfGhsjHBYWICwgIyYnKSopGR8tMC0oMCUoKSj/2wBDAQcHBwoIChMKChMoGhYaKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCj/wAARCAAGAAgDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAX/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFQEBAQAAAAAAAAAAAAAAAAAABgf/xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIRAxEAPwCQAIqQ/9k=', 'base64');
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAgAAAAGCAIAAABxZ0isAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAEUlEQVQImWM4EaCBFTEMpAQAs5U8Aes99OYAAAAASUVORK5CYII=', 'base64');

/** A little-endian TIFF block with Orientation, a description and a GPS pointer, like a phone writes. */
function phoneTiff(orientation: number, text: string) {
  const t = Buffer.alloc(8 + 2 + 3 * 12 + 4 + text.length + 1);
  t.write('II', 0, 'ascii');
  t.writeUInt16LE(42, 2);
  t.writeUInt32LE(8, 4);
  t.writeUInt16LE(3, 8);
  const entry = (i: number, tag: number, type: number, count: number, value: number) => {
    const e = 10 + i * 12;
    t.writeUInt16LE(tag, e);
    t.writeUInt16LE(type, e + 2);
    t.writeUInt32LE(count, e + 4);
    if (type === 3) t.writeUInt16LE(value, e + 8);
    else t.writeUInt32LE(value, e + 8);
  };
  const strAt = 10 + 3 * 12 + 4;
  entry(0, 0x010e, 2, text.length + 1, strAt); // ImageDescription
  entry(1, 0x0112, 3, 1, orientation); // Orientation
  entry(2, 0x8825, 4, 1, 0); // GPS IFD pointer
  t.write(text, strAt, 'latin1');
  return t;
}
const seg = (marker: number, body: Buffer) => {
  const h = Buffer.alloc(4);
  h[0] = 0xff;
  h[1] = marker;
  h.writeUInt16BE(body.length + 2, 2);
  return Buffer.concat([h, body]);
};

test('JPEG uploads lose EXIF, XMP, comments and trailing data but keep their orientation', () => {
  const exif = seg(0xe1, Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), phoneTiff(6, 'SECRET-HOME-LOCATION')]));
  const xmp = seg(0xe1, Buffer.from('http://ns.adobe.com/xap/1.0/\0<x:xmpmeta>SECRET-XMP</x:xmpmeta>', 'latin1'));
  const com = seg(0xfe, Buffer.from('SECRET-COMMENT', 'latin1'));
  const iptc = seg(0xed, Buffer.from('Photoshop 3.0\0SECRET-IPTC', 'latin1'));
  const icc = seg(0xe2, Buffer.from('ICC_PROFILE\0\x01\x01profile-bytes', 'latin1'));
  const input = Buffer.concat([JPEG.subarray(0, 2), exif, xmp, com, iptc, icc, JPEG.subarray(2), Buffer.from('SECRET-TRAILER')]);
  assert.equal(tiffOrientation(phoneTiff(6, 'x')), 6);
  const out = stripMetadata(input, 'image/jpeg');
  const txt = out.toString('latin1');
  for (const secret of ['SECRET-HOME-LOCATION', 'SECRET-XMP', 'SECRET-COMMENT', 'SECRET-IPTC', 'SECRET-TRAILER']) assert.ok(!txt.includes(secret), secret);
  assert.ok(txt.includes('ICC_PROFILE'), 'colour profile kept');
  assert.equal(out[0], 0xff);
  assert.equal(out[1], 0xd8);
  assert.equal(out.readUInt16BE(out.length - 2), 0xffd9);
  const app1 = txt.indexOf('Exif\0\0');
  assert.ok(app1 > 0, 'a minimal EXIF block is written');
  assert.equal(tiffOrientation(out.subarray(app1 + 6)), 6, 'orientation kept');
  assert.ok(!out.includes(Buffer.from([0x25, 0x88])) && !out.includes(Buffer.from([0x88, 0x25])), 'no GPS pointer');
  // The image data itself is untouched.
  assert.ok(out.includes(JPEG.subarray(JPEG.indexOf(Buffer.from([0xff, 0xda])))));
  // Upright photos get no EXIF at all.
  const upright = stripMetadata(Buffer.concat([JPEG.subarray(0, 2), seg(0xe1, Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), phoneTiff(1, 'SECRET')])), JPEG.subarray(2)]), 'image/jpeg');
  assert.ok(!upright.toString('latin1').includes('Exif'));
  assert.deepEqual(stripMetadata(JPEG, 'image/jpeg'), JPEG, 'a clean file comes back unchanged');
  assert.throws(() => stripMetadata(Buffer.concat([JPEG.subarray(0, 2), Buffer.from([0xff, 0xe1, 0xff, 0xff, 0x00])]), 'image/jpeg'), /damaged/);
});

test('PNG and WebP uploads lose text and EXIF chunks', () => {
  const chunk = (type: string, data: Buffer) => {
    const c = Buffer.alloc(12 + data.length);
    c.writeUInt32BE(data.length, 0);
    c.write(type, 4, 'latin1');
    data.copy(c, 8);
    return c; // CRC is not checked by the stripper
  };
  const iend = PNG.length - 12;
  const idat = PNG.indexOf(Buffer.from('IDAT')) - 4;
  const png = Buffer.concat([PNG.subarray(0, idat), chunk('tEXt', Buffer.from('Comment\0SECRET-PNG-TEXT')), chunk('eXIf', phoneTiff(3, 'SECRET-PNG-EXIF')), chunk('iTXt', Buffer.from('XML:com.adobe.xmp\0\0\0\0\0SECRET-PNG-XMP')), PNG.subarray(idat, iend), chunk('tIME', Buffer.alloc(7)), PNG.subarray(iend), Buffer.from('SECRET-AFTER-END')]);
  const out = stripMetadata(png, 'image/png').toString('latin1');
  for (const secret of ['SECRET-PNG-TEXT', 'SECRET-PNG-EXIF', 'SECRET-PNG-XMP', 'SECRET-AFTER-END', 'tIME']) assert.ok(!out.includes(secret), secret);
  assert.ok(out.includes('pHYs') && out.includes('IDAT') && out.endsWith('IEND\xaeB`\x82'));
  const ex = Buffer.from(out, 'latin1');
  assert.equal(tiffOrientation(ex.subarray(ex.indexOf('eXIf') + 4)), 3, 'orientation kept for PNG');
  assert.deepEqual(stripMetadata(PNG, 'image/png'), PNG);

  const webp = Buffer.from('UklGRg4DAABXRUJQVlA4WAoAAAAoAAAABwAABQAASUNDUOABAAAAAAHgbGNtcwQgAABtbnRyUkdCIFhZWiAH4gADABQACQAOAB1hY3NwTVNGVAAAAABzYXdzY3RybAAAAAAAAAAAAAAAAAAA9tYAAQAAAADTLWhhbmR56b9WWj4BtoMjhVVG90+qAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAApkZXNjAAAA/AAAACRjcHJ0AAABIAAAACJ3dHB0AAABRAAAABRjaGFkAAABWAAAACxyWFlaAAABhAAAABRnWFlaAAABmAAAABRiWFlaAAABrAAAABRyVFJDAAABwAAAACBnVFJDAAABwAAAACBiVFJDAAABwAAAACBtbHVjAAAAAAAAAAEAAAAMZW5VUwAAAAgAAAAcAHMAUgBHAEJtbHVjAAAAAAAAAAEAAAAMZW5VUwAAAAYAAAAcAEMAQwAwAABYWVogAAAAAAAA9tYAAQAAAADTLXNmMzIAAAAAAAEMPwAABd3///MmAAAHkAAA/ZL///uh///9ogAAA9wAAMBxWFlaIAAAAAAAAG+gAAA48gAAA49YWVogAAAAAAAAYpYAALeJAAAY2lhZWiAAAAAAAAAkoAAAD4UAALbEcGFyYQAAAAAAAwAAAAJmaQAA8qcAAA1ZAAAT0AAACltWUDggLgAAANABAJ0BKggABgABQCYloAJ0ugH4AAOwAP7oOL/5glfkG7UP/sHfzgPzgP6KAABFWElG0gAAAEV4aWYAAElJKgAIAAAABwAOAQIADAAAAHIAAAASAQMAAQAAAAEAAAAaAQUAAQAAAGIAAAAbAQUAAQAAAGoAAAAoAQMAAQAAAAIAAAATAgMAAQAAAAEAAABphwQAAQAAAH4AAAAAAAAAOGMAAOgDAAA4YwAA6AMAAFNFQ1JFVC1XRUJQAAYAAJAHAAQAAAAwMjEwAZEHAAQAAAABAgMAAKAHAAQAAAAwMTAwAaADAAEAAAD//wAAAqAEAAEAAAAIAAAAA6AEAAEAAAAGAAAAAAAAAA==', 'base64');
  assert.ok(webp.toString('latin1').includes('SECRET-WEBP'));
  const w = stripMetadata(webp, 'image/webp');
  assert.ok(!w.toString('latin1').includes('SECRET-WEBP') && !w.toString('latin1').includes('EXIF'));
  assert.equal(w.readUInt32LE(4), w.length - 8, 'RIFF size matches');
  assert.equal(w[20] & 0x0c, 0, 'EXIF and XMP flags cleared');
  assert.ok(w[20] & 0x20, 'colour profile flag kept');
  assert.ok(w.toString('latin1').includes('ICCP') && w.toString('latin1').includes('VP8 '));
});
