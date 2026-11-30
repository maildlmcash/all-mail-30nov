// Vercel Function entry: one Fastify app per instance, created on the first request and reused after.
import { readFileSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { FastifyInstance } from 'fastify';
import { config } from './config.ts';
import { openDb, withBootLock } from './db/index.ts';
import { buildApp } from './app.ts';
import { seed } from './seed.ts';
import { refreshHostMap } from './core.ts';

// node:sqlite (demo storage) prints an ExperimentalWarning on every cold start; keep other warnings.
process.removeAllListeners('warning');
process.on('warning', (w) => {
  if (w.name !== 'ExperimentalWarning') console.warn(w);
});

let ready: Promise<FastifyInstance> | null = null;

async function init() {
  const db = await openDb(config.databaseUrl);
  await withBootLock(db, (t) => seed(t));
  await refreshHostMap(db);
  if (config.ephemeral) console.warn('[storage] No DATABASE_URL: using a temporary SQLite file. Data resets when this instance is recycled.');
  let indexHtml: string | null = null;
  try {
    indexHtml = readFileSync(new URL('./index.html', import.meta.url), 'utf8');
  } catch {
    indexHtml = null;
  }
  const app = await buildApp(db, { indexHtml, serveStatic: false });
  await app.ready();
  return app;
}

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  ready ??= init().catch((e) => {
    ready = null;
    throw e;
  });
  try {
    const app = await ready;
    app.server.emit('request', req, res);
  } catch (e) {
    console.error('[startup]', e);
    res.statusCode = 503;
    res.setHeader('content-type', 'text/plain; charset=utf-8');
    res.setHeader('cache-control', 'no-store');
    res.end('The service is starting or is not configured yet. Please try again in a moment.');
  }
}
