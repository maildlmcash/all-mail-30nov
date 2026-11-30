import type { SiteDoc } from './types';
import { normTheme } from './theme';
import { safeImg } from './util';
import { NONCE } from './plugins';

/** Web app manifest: makes every published site installable on Android, iOS and desktop. */
export function pwaManifest(site: SiteDoc) {
  const t = normTheme(site.theme);
  const p = site.settings.pwa ?? { enabled: true };
  const name = (p.name || site.business.name || site.name).slice(0, 60);
  const icons: any[] = [{ src: '/icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' }];
  const up = safeImg(p.icon);
  if (up && up.startsWith('/media/') && /\.png$/i.test(up)) {
    icons.push({ src: up, sizes: '192x192', type: 'image/png', purpose: 'any' }, { src: up, sizes: '512x512', type: 'image/png', purpose: 'any maskable' });
  }
  return {
    name,
    short_name: (p.shortName || name).slice(0, 18),
    start_url: '/?source=pwa',
    scope: '/',
    display: 'standalone',
    orientation: 'any',
    background_color: p.bgColor || t.colors.bg,
    theme_color: p.themeColor || t.colors.primary,
    lang: site.settings.lang || 'en',
    icons,
  };
}

export function pwaHead(site: SiteDoc) {
  const t = normTheme(site.theme);
  const p = site.settings.pwa ?? { enabled: true };
  if (p.enabled === false) return '';
  const name = (p.shortName || p.name || site.business.name || site.name).replace(/[<>"&]/g, '');
  return `<link rel="manifest" href="/manifest.webmanifest"><meta name="apple-mobile-web-app-capable" content="yes"><meta name="mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-title" content="${name}"><meta name="apple-mobile-web-app-status-bar-style" content="default"><link rel="apple-touch-icon" href="${p.icon && /^\/media\/[\w./-]+\.png$/i.test(p.icon) ? p.icon : '/icon.svg'}"><script nonce="${NONCE}">if('serviceWorker' in navigator){addEventListener('load',function(){navigator.serviceWorker.register('/sw.js').catch(function(){})})}</script>`.replace('content="default"', `content="${t.mode === 'dark' ? 'black-translucent' : 'default'}"`);
}

/** Service worker: network-first pages with offline fallback, cache-first media. */
export function serviceWorkerJs(version: string) {
  return `const V='aiw-${version.replace(/[^a-z0-9-]/gi, '')}';
self.addEventListener('install',e=>{e.waitUntil(caches.open(V).then(c=>c.addAll(['/','/offline.html'])).catch(()=>{}).then(()=>self.skipWaiting()))});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k!==V).map(k=>caches.delete(k)))).then(()=>self.clients.claim()))});
self.addEventListener('fetch',e=>{const r=e.request;if(r.method!=='GET')return;const u=new URL(r.url);if(u.origin!==location.origin||u.pathname.startsWith('/_aiw/'))return;
if(r.mode==='navigate'){e.respondWith(fetch(r).then(res=>{if(res.ok){const cp=res.clone();caches.open(V).then(c=>c.put(r,cp))}return res}).catch(()=>caches.match(r).then(m=>m||caches.match('/offline.html'))));return}
if(u.pathname.startsWith('/media/')||u.pathname==='/icon.svg'){e.respondWith(caches.match(r).then(m=>m||fetch(r).then(res=>{if(res.ok){const cp=res.clone();caches.open(V).then(c=>c.put(r,cp))}return res})))}});
`;
}

export function offlineHtml(site: SiteDoc) {
  const t = normTheme(site.theme);
  return `<!doctype html><html lang="${site.settings.lang || 'en'}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Offline</title><style>body{margin:0;min-height:100dvh;display:grid;place-items:center;font:16px/1.5 system-ui,sans-serif;background:${t.colors.bg};color:${t.colors.text};text-align:center;padding:2rem}b{color:${t.colors.primary};font-size:1.4rem}</style></head><body><div><b>You are offline</b><p>Please check your internet connection and try again.</p></div></body></html>`;
}

/** Android App Links + iOS Universal Links, so links open the native app on phones. */
export function assetLinks(site: SiteDoc) {
  const a = site.settings.app ?? {};
  if (!a.androidPackage || !/^[a-z][a-z0-9_]*(\.[a-z0-9_]+)+$/i.test(a.androidPackage)) return [];
  const fps = (a.androidSha256 ?? []).filter((f) => /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/i.test(f));
  if (!fps.length) return [];
  return [{ relation: ['delegate_permission/common.handle_all_urls'], target: { namespace: 'android_app', package_name: a.androidPackage, sha256_cert_fingerprints: fps } }];
}

export function appleAppSiteAssociation(site: SiteDoc) {
  const a = site.settings.app ?? {};
  if (!a.iosTeamId || !a.iosBundleId || !/^[A-Z0-9]{10}$/.test(a.iosTeamId) || !/^[A-Za-z0-9.-]{3,155}$/.test(a.iosBundleId)) return { applinks: { details: [] } };
  return { applinks: { details: [{ appIDs: [`${a.iosTeamId}.${a.iosBundleId}`], components: [{ '/': '/*', exclude: false }] }] }, webcredentials: { apps: [`${a.iosTeamId}.${a.iosBundleId}`] } };
}
