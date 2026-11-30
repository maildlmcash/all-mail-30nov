// Everything served to visitors of customer sites, payment pages, gateway webhooks and public template data.
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import QRCode from 'qrcode';
import { z } from 'zod';
import {
  appleAppSiteAssociation, assetLinks, esc, iconSvg, normTheme, offlineHtml, pwaManifest, renderRobots, renderSitemap, serviceWorkerJs,
} from '@aiw/renderer';
import { COUNTS, FONTS, HEROES, INDUSTRIES, listTemplates, MOODS, PALETTES, recommend, STYLES, TOTAL_TEMPLATES } from '@aiw/templates';
import { config } from '../config.ts';
import type { DB } from '../db/index.ts';
import { json, now } from '../db/index.ts';
import { brandingFor, getSetting, hostMap, hostOf, ipOf, parse } from '../core.ts';
import { checkToken, ipHash, rid, signToken } from '../security/crypto.ts';
import { countView, flushViews, loadLiveSite, renderLive, simplePage, type LiveSite } from '../services/publish.ts';
import { waitUntil } from '@vercel/functions';
import { createOrder, getGatewayConfig, markPaid, pickGateway, startCheckout, upiLink, verifyReturn, verifyWebhook, type GatewayId, type OrderRow } from '../services/payments.ts';
import { serveMedia } from '../services/media.ts';
import { emit } from '../services/webhooks.ts';
import { pluginSecret } from './sites.ts';

const P = (req: any) => req.params as Record<string, string>;
const money = (o: OrderRow) => {
  try {
    return new Intl.NumberFormat(o.currency === 'INR' ? 'en-IN' : 'en-US', { style: 'currency', currency: o.currency }).format(Number(o.amount_paise) / 100);
  } catch {
    return `${o.currency} ${(Number(o.amount_paise) / 100).toFixed(2)}`;
  }
};

export default async function publicRoutes(app: FastifyInstance, db: DB) {
  // ================================================================ template catalogue (dashboard + API)
  app.get('/api/templates/meta', async () => ({
    aiAvailable: !!(await getSetting<any>(db, 'ai', {})).keyEnc,
    total: TOTAL_TEMPLATES,
    counts: COUNTS,
    industries: INDUSTRIES.map((i) => ({ id: i.id, name: i.name, emoji: i.emoji, group: i.group })),
    palettes: PALETTES,
    fonts: FONTS,
    styles: STYLES.map((s) => ({ id: s.id, name: s.name })),
    heroes: HEROES,
    moods: MOODS,
  }));
  app.get('/api/templates', async (req) => {
    const q = parse(z.object({ industry: z.string().max(40).optional(), mood: z.string().max(20).optional(), fontKind: z.string().max(20).optional(), style: z.string().max(20).optional(), hero: z.string().max(20).optional(), page: z.coerce.number().int().min(1).default(1), pageSize: z.coerce.number().int().min(1).max(60).default(24), seed: z.string().max(40).optional() }), req.query);
    return listTemplates(q);
  });
  app.get('/api/templates/recommend', async (req) => {
    const q = parse(z.object({ industry: z.string().max(40), count: z.coerce.number().int().min(1).max(24).default(8), seed: z.string().max(40).default('') }), req.query);
    return { items: recommend(q.industry, q.count, q.seed) };
  });

  // ================================================================ Caddy on-demand TLS: certificates only for verified domains
  app.get('/internal/tls-ask', async (req, reply) => {
    const d = String((req.query as any).domain ?? '').toLowerCase();
    const ok = hostMap.has(d) || d === config.appHostname;
    return reply.code(ok ? 200 : 404).send(ok ? 'ok' : 'unknown');
  });

  // ================================================================ customer sites (host-routed under /__site)
  const live = async (req: FastifyRequest, reply: FastifyReply): Promise<LiveSite | null> => {
    const h = hostOf(req);
    if (h.kind !== 'site') {
      reply.code(404).type('text/plain').send('Not found');
      return null;
    }
    const s = await loadLiveSite(db, h);
    if (!s) {
      reply.code(404).type('text/html; charset=utf-8').header('cache-control', 'no-store').send(simplePage('Site not available', '<h1>This website is not available</h1><p>It may not be published yet, or it has been switched off by its owner.</p>'));
      return null;
    }
    return s;
  };

  app.get('/__site/robots.txt', async (req, reply) => {
    const s = await live(req, reply);
    if (s) return reply.type('text/plain').send(renderRobots(s.baseUrl, true));
  });
  app.get('/__site/sitemap.xml', async (req, reply) => {
    const s = await live(req, reply);
    if (s) return reply.type('application/xml').send(renderSitemap(s.doc, s.baseUrl, s.row.published_at ?? undefined));
  });
  app.get('/__site/manifest.webmanifest', async (req, reply) => {
    const s = await live(req, reply);
    if (s) return reply.type('application/manifest+json').send(pwaManifest(s.doc));
  });
  app.get('/__site/sw.js', async (req, reply) => {
    const s = await live(req, reply);
    if (s) return reply.type('application/javascript; charset=utf-8').header('cache-control', 'no-cache').send(serviceWorkerJs(`${s.row.id.slice(-6)}-${s.row.published_version}`));
  });
  app.get('/__site/offline.html', async (req, reply) => {
    const s = await live(req, reply);
    if (s) return reply.type('text/html; charset=utf-8').send(offlineHtml(s.doc));
  });
  app.get('/__site/icon.svg', async (req, reply) => {
    const s = await live(req, reply);
    if (s) return reply.type('image/svg+xml').header('cache-control', 'public, max-age=86400').send(iconSvg(s.doc.business.name, normTheme(s.doc.theme).colors));
  });
  app.get('/__site/.well-known/assetlinks.json', async (req, reply) => {
    const s = await live(req, reply);
    if (s) return reply.type('application/json').send(assetLinks(s.doc));
  });
  app.get('/__site/.well-known/apple-app-site-association', async (req, reply) => {
    const s = await live(req, reply);
    if (s) return reply.type('application/json').send(appleAppSiteAssociation(s.doc));
  });
  app.get('/__site/_aiw/qr.svg', async (req, reply) => {
    const s = await live(req, reply);
    if (s) return reply.type('image/svg+xml').send(await QRCode.toString(s.baseUrl, { type: 'svg', margin: 1, width: 260 }));
  });
  app.get('/__site/media/:name', async (req, reply) => {
    if (hostOf(req).kind !== 'site') return reply.code(404).send('Not found');
    return serveMedia(P(req).name, reply);
  });
  app.get('/media/:name', async (req, reply) => serveMedia(P(req).name, reply));

  // ---- forms: honeypot + signed time-trap + optional Cloudflare Turnstile + per-IP rate limit
  app.post('/__site/_aiw/form', { config: { rateLimit: { max: 8, timeWindow: '10 minutes' } } }, async (req, reply) => {
    const s = await live(req, reply);
    if (!s) return;
    const b = (req.body ?? {}) as Record<string, unknown>;
    const str = (k: string, n: number) => String(b[k] ?? '').trim().slice(0, n);
    const blockId = str('_b', 40);
    const base = hostOf(req).base ?? '';
    let rawPath = str('_p', 200);
    if (base && rawPath.startsWith(base + '/')) rawPath = rawPath.slice(base.length);
    const pagePath = /^\/[a-z0-9-]{0,60}$/.test(rawPath) ? rawPath : '/';
    const back = (ok: boolean) => reply.redirect(`${base}${pagePath}?${ok ? 'sent' : 'error'}=${encodeURIComponent(blockId)}#${encodeURIComponent(blockId)}`, 303);
    const block = s.doc.pages.flatMap((p) => p.blocks).find((x) => x.id === blockId && (x.type === 'contact' || x.type === 'newsletter'));
    if (!block) return reply.code(400).type('text/plain').send('Unknown form');
    // Bots: pretend success, store nothing.
    if (str('website', 200) || !checkToken(str('_t', 80), s.row.id, 'form', 2000, 24 * 3600_000)) return back(true);
    if (s.turnstileKey) {
      const secret = await pluginSecret(db, s.row.id, 'turnstile', 'secretKey');
      if (secret) {
        const v = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', signal: AbortSignal.timeout(8000), body: new URLSearchParams({ secret, response: str('cf-turnstile-response', 2048), remoteip: ipOf(req) }) })
          .then((r) => r.json() as Promise<any>)
          .catch(() => ({ success: false }));
        if (!v.success) return back(false);
      }
    }
    const email = str('email', 160);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return back(false);
    const data = block.type === 'newsletter' ? { email } : { name: str('name', 120), email, phone: str('phone', 30), message: str('message', 4000) };
    const id = rid('lead');
    await db.run('INSERT INTO form_submissions (id, site_id, block_id, page, data, ip_hash, created_at) VALUES (?,?,?,?,?,?,?)', [id, s.row.id, blockId, pagePath, JSON.stringify(data), ipHash(ipOf(req)), now()]);
    emit(db, s.owner, 'form.submitted', { id, siteId: s.row.id, site: s.row.name, page: pagePath, form: block.type, data });
    return back(true);
  });

  // ---- shop: Buy button -> order -> hosted checkout of the site owner's gateway
  app.get('/__site/_aiw/buy/:bid/:i', { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, async (req, reply) => {
    const s = await live(req, reply);
    if (!s) return;
    const color = normTheme(s.doc.theme).colors.primary;
    if (!s.limits.ecommerce) return reply.code(403).type('text/html; charset=utf-8').send(simplePage('Not available', '<h1>Online orders are not enabled</h1><p>Please contact the business directly.</p>', color));
    const block = s.doc.pages.flatMap((p) => p.blocks).find((x) => x.id === P(req).bid && x.type === 'products');
    const item = (block?.props?.items as any[])?.[Number(P(req).i)];
    const price = Number(String(item?.price ?? '').trim());
    if (!item || !/^\d+(\.\d{1,2})?$/.test(String(item.price).trim()) || !(price > 0)) return reply.code(404).type('text/html; charset=utf-8').send(simplePage('Not found', '<h1>Product not found</h1>', color));
    const gw = await pickGateway(db, [['site', s.row.id]]);
    const biz = s.doc.business;
    if (!gw) return reply.type('text/html; charset=utf-8').send(simplePage('Order', `<h1>${esc(item.name)}</h1><p>Online payment is not set up yet. Please contact ${esc(biz.name)}${biz.phone ? ` at <a href="tel:${esc(biz.phone)}">${esc(biz.phone)}</a>` : ''}.</p><a class="b" href="${esc((hostOf(req).base ?? '') + '/')}">Back to the website</a>`, color));
    const order = await createOrder(db, { tenant_id: s.row.tenant_id, user_id: s.owner.id, site_id: s.row.id, kind: 'product', ref: `${block!.id}:${P(req).i}`, description: String(item.name).slice(0, 120), amount_paise: Math.round(price * 100), currency: biz.currency || 'INR', gateway: gw.id, gateway_owner: gw.owner });
    const url = await startCheckout(db, order, gw.cfg, { returnUrl: `${s.baseUrl}/_aiw/pay/return/${order.id}`, cancelUrl: `${s.baseUrl}/`, localPayBase: `${s.baseUrl}/_aiw/pay` });
    return reply.redirect(url, 303);
  });

  const orderPage = async (req: FastifyRequest, reply: FastifyReply, o: OrderRow, base: string, color: string, homeUrl: string) => {
    const owner = o.gateway_owner.split(':');
    const cfg = (await getGatewayConfig(db, owner[0], owner[1], o.gateway as GatewayId)) ?? {};
    if (o.status === 'paid') return reply.type('text/html; charset=utf-8').send(simplePage('Paid', `<h1>✅ Payment received</h1><p>${esc(o.description)} – ${money(o)}</p><small>Order ${esc(o.id)}</small><br><a class="b" href="${esc(homeUrl)}">Continue</a>`, color));
    if (o.gateway === 'upi' && cfg.vpa) {
      const link = upiLink(cfg, o);
      return reply.type('text/html; charset=utf-8').send(simplePage('Pay with UPI', `<h1>Pay ${money(o)} with UPI</h1><p>${esc(o.description)}</p><div class="qr">${await QRCode.toString(link, { type: 'svg', margin: 1 })}</div><p>Scan with any UPI app, or tap below on your phone.</p><a class="b" href="${esc(link)}">Open UPI app</a><p><small>Paying to <code>${esc(cfg.vpa)}</code>. Your order (${esc(o.id)}) is confirmed once the merchant receives the payment.</small></p>`, color));
    }
    if (o.gateway === 'test' && config.enableTestGateway) {
      const tok = signToken(o.id, 'testpay');
      return reply.type('text/html; charset=utf-8').send(simplePage('Test checkout', `<h1>Test checkout</h1><p>${esc(o.description)} – <b>${money(o)}</b></p><p><small>Test mode: no real money moves.</small></p><form method="post" action="${esc(base)}/test/${esc(o.id)}"><input type="hidden" name="t" value="${esc(tok)}"><button class="b" type="submit">Simulate successful payment</button></form>`, color));
    }
    return reply.code(400).type('text/html; charset=utf-8').send(simplePage('Payment', '<h1>This payment link is not valid</h1>', color));
  };
  const completeTest = async (req: FastifyRequest, o: OrderRow | undefined) => {
    if (!o || o.gateway !== 'test' || !config.enableTestGateway) return false;
    if (!checkToken(String((req.body as any)?.t ?? ''), o.id, 'testpay', 0, 3600_000)) return false;
    await markPaid(db, o.id, `test_${rid('pay', 6)}`, 'test');
    return true;
  };

  app.get('/__site/_aiw/pay/return/:id', async (req, reply) => {
    const s = await live(req, reply);
    if (!s) return;
    const o = await db.get<OrderRow>('SELECT * FROM orders WHERE id = ? AND site_id = ?', [P(req).id, s.row.id]);
    if (!o) return reply.code(404).send('Order not found');
    const [kind, id] = o.gateway_owner.split(':');
    const cfg = await getGatewayConfig(db, kind, id, o.gateway as GatewayId);
    const pid = cfg ? await verifyReturn(o, cfg, req.query as Record<string, string>) : null;
    if (pid) await markPaid(db, o.id, pid, 'return');
    const fresh = (await db.get<OrderRow>('SELECT * FROM orders WHERE id = ?', [o.id]))!;
    const color = normTheme(s.doc.theme).colors.primary;
    const base = hostOf(req).base ?? '';
    if (fresh.status === 'paid') return orderPage(req, reply, fresh, `${base}/_aiw/pay`, color, `${base}/`);
    return reply.type('text/html; charset=utf-8').send(simplePage('Payment pending', `<h1>Payment not completed</h1><p>If money was deducted, it will be confirmed automatically within a few minutes.</p><small>Order ${esc(o.id)}</small><br><a class="b" href="${esc(base + '/')}">Back to the website</a>`, color));
  });
  app.get('/__site/_aiw/pay/:gw/:id', async (req, reply) => {
    const s = await live(req, reply);
    if (!s) return;
    const o = await db.get<OrderRow>('SELECT * FROM orders WHERE id = ? AND site_id = ? AND gateway = ?', [P(req).id, s.row.id, P(req).gw]);
    if (!o) return reply.code(404).send('Order not found');
    const base = hostOf(req).base ?? '';
    return orderPage(req, reply, o, `${base}/_aiw/pay`, normTheme(s.doc.theme).colors.primary, `${base}/`);
  });
  app.post('/__site/_aiw/pay/test/:id', async (req, reply) => {
    const s = await live(req, reply);
    if (!s) return;
    const o = await db.get<OrderRow>('SELECT * FROM orders WHERE id = ? AND site_id = ?', [P(req).id, s.row.id]);
    await completeTest(req, o);
    return reply.redirect(`${hostOf(req).base ?? ''}/_aiw/pay/test/${encodeURIComponent(P(req).id)}`, 303);
  });

  // ---- site pages (catch-all)
  app.get('/__site/*', async (req, reply) => {
    const s = await live(req, reply);
    if (!s) return;
    const url = new URL(req.url.replace(/^\/__site/, '') || '/', 'http://x');
    const sent = url.searchParams.get('sent') ?? undefined;
    const r = renderLive(s, url.pathname, sent && /^[A-Za-z0-9_-]{1,40}$/.test(sent) ? sent : undefined, hostOf(req).base ?? '');
    if (r.status === 200) {
      countView(s.row.id, url.pathname, String(req.headers['user-agent'] ?? ''));
      // Serverless instances may freeze right after the response, so write the count now (after responding).
      if (config.serverless) waitUntil(flushViews(db).catch(() => undefined));
    }
    return reply.code(r.status).header('content-security-policy', r.csp).header('cache-control', 'no-cache').type('text/html; charset=utf-8').send(r.html);
  });

  // ---- hosts that are not connected to anything
  app.all('/__unknown/*', async (req, reply) =>
    reply.code(404).type('text/html; charset=utf-8').send(simplePage('Not found', '<h1>No website is connected to this domain</h1><p>If this is your domain, add it to your site in the dashboard and verify the DNS records.</p>')),
  );

  // ================================================================ plan payments on the dashboard host
  const appOrder = async (id: string) => db.get<OrderRow>("SELECT * FROM orders WHERE id = ? AND kind = 'plan'", [id]);
  app.get('/api/pay/return/:id', async (req, reply) => {
    const o = await appOrder(P(req).id);
    if (!o) return reply.redirect('/billing?failed=1', 303);
    const [kind, id] = o.gateway_owner.split(':');
    const cfg = await getGatewayConfig(db, kind, id, o.gateway as GatewayId);
    const pid = cfg ? await verifyReturn(o, cfg, req.query as Record<string, string>) : null;
    if (pid) await markPaid(db, o.id, pid, 'return');
    const fresh = await appOrder(o.id);
    return reply.redirect(fresh?.status === 'paid' ? '/billing?paid=1' : '/billing?pending=1', 303);
  });
  app.get('/api/pay/page/:gw/:id', async (req, reply) => {
    const o = await appOrder(P(req).id);
    if (!o || o.gateway !== P(req).gw) return reply.code(404).send('Order not found');
    return orderPage(req, reply, o, '/api/pay/page', (await brandingFor(db, hostOf(req).tenantId ?? 'tn_platform')).primary, '/billing?paid=1');
  });
  app.post('/api/pay/page/test/:id', async (req, reply) => {
    await completeTest(req, await appOrder(P(req).id));
    return reply.redirect(`/api/pay/page/test/${encodeURIComponent(P(req).id)}`, 303);
  });

  // ---- gateway webhooks (signature-verified with the owner's own webhook secret)
  app.post('/api/pay/webhook/:gw/:ownerKind/:ownerId', { config: { rateLimit: { max: 300, timeWindow: '1 minute' } } }, async (req, reply) => {
    const { gw, ownerKind, ownerId } = P(req);
    if (!['razorpay', 'stripe'].includes(gw) || !['site', 'tenant'].includes(ownerKind)) return reply.code(404).send({ error: 'Not found' });
    const cfg = await getGatewayConfig(db, ownerKind, ownerId, gw as GatewayId);
    const raw: Buffer | undefined = (req as any).rawBody;
    if (!cfg || !raw) return reply.code(400).send({ error: 'Not configured' });
    let ev: { orderId: string; paymentId: string } | null = null;
    try {
      ev = verifyWebhook(gw as GatewayId, cfg, raw, req.headers);
    } catch {
      ev = null;
    }
    if (!ev) return reply.code(400).send({ error: 'Invalid signature or ignored event' });
    const o = await db.get<OrderRow>('SELECT * FROM orders WHERE id = ? AND gateway = ? AND gateway_owner = ?', [ev.orderId, gw, `${ownerKind}:${ownerId}`]);
    if (o) await markPaid(db, o.id, ev.paymentId, 'webhook');
    return { received: true };
  });
}
