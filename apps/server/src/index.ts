import { config, siteUrl } from './config.ts';
import { openDb, withBootLock } from './db/index.ts';
import { buildApp } from './app.ts';
import { seed } from './seed.ts';
import { refreshHostMap } from './core.ts';
import { flushViews } from './services/publish.ts';

process.removeAllListeners('warning');
process.on('warning', (w) => {
  if (w.name !== 'ExperimentalWarning') console.warn(w);
});

const db = await openDb(config.databaseUrl);
await withBootLock(db, (t) => seed(t));
await refreshHostMap(db);
const app = await buildApp(db);

const timers = [
  setInterval(() => flushViews(db).catch((e) => app.log.error(e)), 15_000),
  setInterval(() => refreshHostMap(db).catch((e) => app.log.error(e)), 60_000),
  setInterval(() => db.run('DELETE FROM sessions WHERE expires_at < ?', [new Date().toISOString()]).catch(() => undefined), 3_600_000),
];
timers.forEach((t) => t.unref());

await app.listen({ port: config.port, host: config.host });
console.log(`\n  ALL IN WEB CREATE is running\n  Dashboard:   ${config.appUrl}\n  Sites:       ${siteUrl('<site-address>')}\n  API docs:    ${config.appUrl}/api/v1/openapi.json\n  Database:    ${config.databaseUrl.startsWith('postgres') ? 'PostgreSQL' : 'SQLite (' + config.databaseUrl.replace('sqlite:', '') + ')'}\n`);

const stop = async () => {
  await flushViews(db).catch(() => undefined);
  await app.close();
  await db.close();
  process.exit(0);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
