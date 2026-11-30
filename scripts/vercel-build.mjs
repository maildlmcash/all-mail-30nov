// Builds the Vercel deployment in Build Output API v3 format (.vercel/output):
//   static/          dashboard assets served by Vercel's CDN
//   functions/index  one Node.js function running the Fastify app (API, dashboard HTML, every website)
import { build } from 'esbuild';
import { execSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const out = path.join(root, '.vercel/output');
const fn = path.join(out, 'functions/index.func');
const web = path.join(root, 'apps/web/dist');

rmSync(out, { recursive: true, force: true });
execSync('npm run build -w @aiw/web', { cwd: root, stdio: 'inherit' });

// Static files: everything except index.html, so "/" reaches the function (custom domains must get the site, not the dashboard).
mkdirSync(path.join(out, 'static'), { recursive: true });
cpSync(web, path.join(out, 'static'), { recursive: true, filter: (src) => path.basename(src) !== 'index.html' || path.dirname(src) !== web });

// Function: the whole server and its npm dependencies in one ES module.
mkdirSync(fn, { recursive: true });
await build({
  entryPoints: [path.join(root, 'apps/server/src/vercel.ts')],
  outfile: path.join(fn, 'index.mjs'),
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  minify: true,
  sourcemap: false,
  legalComments: 'none',
  external: ['pg-native', 'node:sqlite'],
  banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" },
  logLevel: 'info',
});
writeFileSync(path.join(fn, 'index.html'), readFileSync(path.join(web, 'index.html')));
writeFileSync(
  path.join(fn, '.vc-config.json'),
  JSON.stringify({ runtime: 'nodejs22.x', handler: 'index.mjs', launcherType: 'Nodejs', shouldAddHelpers: false, supportsResponseStreaming: true, maxDuration: 60 }, null, 2),
);
writeFileSync(path.join(fn, 'package.json'), JSON.stringify({ type: 'module' }));

writeFileSync(
  path.join(out, 'config.json'),
  JSON.stringify(
    {
      version: 3,
      routes: [
        { src: '^/assets/(.*)$', headers: { 'cache-control': 'public, max-age=31536000, immutable', 'x-content-type-options': 'nosniff' }, continue: true },
        { handle: 'filesystem' },
        { src: '^/(.*)$', dest: '/index' },
      ],
    },
    null,
    2,
  ),
);
console.log(`Build Output API ready: ${path.relative(root, out)} (${existsSync(path.join(fn, 'index.mjs')) ? 'function ok' : 'function missing'})`);
