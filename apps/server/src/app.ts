import Fastify, { type FastifyInstance } from 'fastify';
import cookie from '@fastify/cookie';
import formbody from '@fastify/formbody';
import multipart from '@fastify/multipart';
import rateLimit from '@fastify/rate-limit';
import fastifyStatic from '@fastify/static';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { config } from './config.ts';
import type { DB } from './db/index.ts';
import { classifyHost, hostOf, HttpError, refreshHostMap } from './core.ts';
import { isPrivateIp } from './security/ssrf.ts';
import authRoutes from './routes/auth.ts';
import siteRoutes from './routes/sites.ts';
import accountRoutes from './routes/account.ts';
import adminRoutes from './routes/admin.ts';
import apiV1Routes from './routes/apiv1.ts';
import publicRoutes from './routes/public.ts';

// Dashboard CSP. Editor previews are srcdoc iframes that inherit this policy, so fonts, images and embeds are allowed here.
const APP_CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' data: https://fonts.gstatic.com",
  "img-src 'self' data: blob: https:",
  "connect-src 'self'",
  "frame-src 'self' https://www.youtube-nocookie.com https://player.vimeo.com https://www.google.com https://maps.google.com",
  "media-src 'self' https: data: blob:",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  config.https ? 'upgrade-insecure-requests' : '',
].filter(Boolean).join('; ');

// Dashboard bundles and icons, and uploaded website images. Dynamic routes (QR codes, icons drawn per site) stay limited.
const STATIC_RE = /^\/(?:assets\/[\w.-]+|favicon\.(?:svg|ico|png)|(?:__site\/)?media\/m_[A-Za-z0-9]+\.(?:png|jpg|gif|webp|avif))$/;

export interface AppOptions {
  /** Dashboard HTML; read from WEB_DIST when not given. */
  indexHtml?: string | null;
  /** Serve the dashboard's static files (off on Vercel, where the CDN serves them). */
  serveStatic?: boolean;
}

export async function buildApp(db: DB, opts: AppOptions = {}): Promise<FastifyInstance> {
  const app = Fastify({
    logger: { level: config.logLevel },
    trustProxy: config.trustProxy,
    bodyLimit: 1024 * 1024,
    rewriteUrl(req) {
      const url = req.url || '/';
      const info = classifyHost(req.headers.host);
      // /internal/* (the TLS "ask" hook) answers only the reverse proxy on this machine or private network.
      // Requests relayed from the internet by the proxy carry X-Forwarded-For; Caddy's own ask call does not.
      const local = isPrivateIp(String(req.socket.remoteAddress ?? '').replace(/^::ffff:/, '')) && !req.headers['x-forwarded-for'];
      if (local && url.startsWith('/internal/')) {
        (req as any).aiw = { kind: 'app', host: info.host, tenantId: 'tn_platform' };
        return url;
      }
      // Path mode: /s/<name>/... is a website, sandboxed by its CSP so it can never act as the dashboard.
      if (info.kind === 'app' && config.pathSites) {
        const m = url.match(/^\/s\/([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)(?=\/|\?|$)(.*)$/);
        if (m) {
          (req as any).aiw = { kind: 'site', host: info.host, slug: m[1], base: `/s/${m[1]}` };
          return '/__site' + (m[2].startsWith('/') ? m[2] : '/' + m[2]);
        }
      }
      (req as any).aiw = info;
      if (info.kind === 'site') return '/__site' + url;
      if (info.kind === 'unknown') return '/__unknown' + url;
      return url;
    },
  });

  // JSON parser that keeps the raw body (payment webhooks verify signatures over the exact bytes).
  app.addContentTypeParser('application/json', { parseAs: 'buffer', bodyLimit: 3 * 1024 * 1024 }, (req, body, done) => {
    (req as any).rawBody = body;
    if (!(body as Buffer).length) return done(null, {});
    try {
      done(null, JSON.parse((body as Buffer).toString('utf8'), (k, v) => (k === '__proto__' ? undefined : v)));
    } catch {
      done(Object.assign(new Error('Invalid JSON body'), { statusCode: 400 }), undefined);
    }
  });

  await app.register(cookie);
  await app.register(formbody, { bodyLimit: 64 * 1024 });
  await app.register(multipart, { limits: { fileSize: 8 * 1024 * 1024, files: 1, fields: 10 } });
  await app.register(rateLimit, {
    global: true,
    max: 600,
    timeWindow: '1 minute',
    // Static files (dashboard bundles, icons, website images) are cheap and cached; they must never use up
    // the budget that protects sign-in, forms and the API.
    allowList: (req) => (req.method === 'GET' || req.method === 'HEAD') && STATIC_RE.test((req.url || '').split('?')[0]),
    // A thrown object becomes the error our handler formats, so it needs `message`.
    errorResponseBuilder: (_req, ctx) => ({ statusCode: 429, error: 'Too Many Requests', message: `Too many requests. Please wait ${Math.ceil(ctx.ttl / 1000)} seconds and try again.` }),
  });

  app.addHook('onSend', async (req, reply, payload) => {
    const info = hostOf(req);
    reply.header('x-content-type-options', 'nosniff');
    reply.header('referrer-policy', 'strict-origin-when-cross-origin');
    if (config.https) reply.header('strict-transport-security', 'max-age=63072000; includeSubDomains; preload');
    if (info.kind === 'app') {
      if (!reply.hasHeader('content-security-policy')) reply.header('content-security-policy', APP_CSP);
      if (!reply.hasHeader('x-frame-options')) reply.header('x-frame-options', 'DENY');
      reply.header('cross-origin-opener-policy', 'same-origin');
      reply.header('permissions-policy', 'camera=(), microphone=(), geolocation=(), usb=(), payment=(), interest-cohort=()');
      if (req.url.startsWith('/api/')) {
        reply.header('cache-control', 'no-store');
        if (!reply.hasHeader('cross-origin-resource-policy')) reply.header('cross-origin-resource-policy', 'same-origin');
      }
    } else {
      reply.header('permissions-policy', 'camera=(), microphone=(), usb=(), interest-cohort=()');
      if (!reply.hasHeader('content-security-policy')) reply.header('content-security-policy', "default-src 'self'; img-src * data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'self'; base-uri 'self'; form-action 'self'");
      if (info.base) {
        // Same host as the dashboard: give the page an opaque origin (no cookies, no same-origin requests).
        // 'self' is spelled out because an opaque origin matches nothing.
        const origin = `${config.https ? 'https' : 'http'}://${String(req.headers.host ?? config.appHost)}`;
        const csp = String(reply.getHeader('content-security-policy')).replace(/'self'/g, `'self' ${origin}`);
        reply.header('content-security-policy', `${csp}; sandbox allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox allow-downloads`);
        reply.header('x-frame-options', 'SAMEORIGIN');
      }
    }
    return payload;
  });

  app.setErrorHandler((err: any, req, reply) => {
    const status = err instanceof HttpError ? err.statusCode : Number(err.statusCode) >= 400 && Number(err.statusCode) < 600 ? Number(err.statusCode) : 500;
    if (status >= 500) req.log.error(err);
    const message = status >= 500 ? 'Something went wrong. Please try again.' : err.message || 'Request failed';
    if (hostOf(req).kind !== 'app' && !String(req.url).startsWith('/api/')) return reply.code(status).type('text/plain').send(message);
    reply.code(status).send({ error: message, code: err.code });
  });

  await authRoutes(app, db);
  await siteRoutes(app, db);
  await accountRoutes(app, db);
  await adminRoutes(app, db);
  await apiV1Routes(app, db);
  await publicRoutes(app, db);

  app.get('/healthz', async () => ({ ok: true, time: new Date().toISOString() }));
  app.get('/robots.txt', async (req, reply) => {
    if (hostOf(req).kind !== 'app') return reply.code(404).send('Not found');
    return reply.type('text/plain').send(`User-agent: *\nDisallow: /api/\nDisallow: /setup\n${config.pathSites ? 'Allow: /s/\n' : ''}`);
  });

  // Serverless instances have no timers between requests: refresh the domain map lazily.
  if (config.serverless) {
    let hostsAt = Date.now();
    app.addHook('onRequest', async () => {
      if (Date.now() - hostsAt > 60_000) {
        hostsAt = Date.now();
        await refreshHostMap(db).catch(() => undefined);
      }
    });
  }

  // ---- Single-page dashboard (built by Vite into apps/web/dist)
  const indexFile = path.join(config.webDist, 'index.html');
  const indexHtml = opts.indexHtml !== undefined ? opts.indexHtml : existsSync(indexFile) ? readFileSync(indexFile, 'utf8') : null;
  if (indexHtml && opts.serveStatic !== false) await app.register(fastifyStatic, { root: config.webDist, prefix: '/', wildcard: false, index: false, maxAge: '1h', setHeaders: (res: any, p: string) => {
    if (p.includes(`${path.sep}assets${path.sep}`)) (res.header ?? res.setHeader).call(res, 'cache-control', 'public, max-age=31536000, immutable');
  } });
  app.get('/*', async (req, reply) => {
    if (hostOf(req).kind !== 'app') return reply.code(404).send('Not found');
    if (req.url.startsWith('/api/')) return reply.code(404).send({ error: 'Not found' });
    // A missing file (favicon.ico, an old bundle, a typo) is a real 404, never the dashboard page.
    if (/\.[a-z0-9]{2,5}$/i.test(req.url.split('?')[0])) return reply.code(404).type('text/plain').send('Not found');
    if (!indexHtml) return reply.type('text/html').send('<!doctype html><title>API running</title><p style="font-family:system-ui;padding:2rem">The API is running. Start the dashboard with <code>npm run dev</code> (Vite on port 5173) or build it with <code>npm run build</code>.</p>');
    return reply.type('text/html; charset=utf-8').header('cache-control', 'no-cache').send(indexHtml);
  });

  return app;
}
