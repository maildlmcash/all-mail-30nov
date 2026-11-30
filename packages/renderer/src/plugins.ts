// Plug-and-play apps. Each plugin declares validated fields and the external domains it needs,
// so the published site's Content-Security-Policy is generated automatically (auto-CSP).
import { esc } from './util';

export const NONCE = '__AIW_NONCE__'; // replaced with a fresh nonce on every response

export interface PluginField { key: string; label: string; pattern?: string; placeholder?: string; required?: boolean; secret?: boolean; type?: 'text' | 'textarea' | 'select'; options?: string[] }
export interface CspParts { script?: string[]; connect?: string[]; img?: string[]; frame?: string[]; style?: string[]; font?: string[] }
export interface PluginDef {
  id: string;
  name: string;
  category: 'Analytics' | 'Marketing' | 'Chat' | 'SEO' | 'Booking' | 'Ads' | 'Privacy' | 'Security';
  icon: string;
  description: string;
  fields: PluginField[];
  csp?: CspParts;
  render: (cfg: Record<string, string>) => { head?: string; body?: string };
}

const s = (src: string, attrs = '') => `<script nonce="${NONCE}" src="${src}"${attrs}></script>`;
const inline = (code: string) => `<script nonce="${NONCE}">${code}</script>`;

export const PLUGINS: PluginDef[] = [
  {
    id: 'ga4', name: 'Google Analytics 4', category: 'Analytics', icon: '📈', description: 'Visitor analytics from Google. Paste your Measurement ID.',
    fields: [{ key: 'measurementId', label: 'Measurement ID', pattern: '^G-[A-Z0-9]{4,20}$', placeholder: 'G-XXXXXXXXXX', required: true }],
    csp: { script: ['https://www.googletagmanager.com'], connect: ['https://*.google-analytics.com', 'https://*.analytics.google.com', 'https://*.googletagmanager.com'], img: [] },
    render: (c) => ({ head: s(`https://www.googletagmanager.com/gtag/js?id=${c.measurementId}`, ' async') + inline(`window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments)}gtag('js',new Date());gtag('config','${c.measurementId}');`) }),
  },
  {
    id: 'gtm', name: 'Google Tag Manager', category: 'Analytics', icon: '🏷️', description: 'Manage all tags from Google Tag Manager.',
    fields: [{ key: 'containerId', label: 'Container ID', pattern: '^GTM-[A-Z0-9]{4,12}$', placeholder: 'GTM-XXXXXXX', required: true }],
    csp: { script: ['https://www.googletagmanager.com'], connect: ['https://*.google-analytics.com', 'https://*.googletagmanager.com'], frame: ['https://www.googletagmanager.com'] },
    render: (c) => ({
      head: inline(`(function(w,d,s,l,i){w[l]=w[l]||[];w[l].push({'gtm.start':new Date().getTime(),event:'gtm.js'});var f=d.getElementsByTagName(s)[0],j=d.createElement(s),dl=l!='dataLayer'?'&l='+l:'';j.async=true;j.src='https://www.googletagmanager.com/gtm.js?id='+i+dl;var n=d.querySelector('[nonce]');n&&j.setAttribute('nonce',n.nonce||n.getAttribute('nonce'));f.parentNode.insertBefore(j,f);})(window,document,'script','dataLayer','${c.containerId}');`),
      body: `<noscript><iframe src="https://www.googletagmanager.com/ns.html?id=${c.containerId}" height="0" width="0" style="display:none;visibility:hidden"></iframe></noscript>`,
    }),
  },
  {
    id: 'metaPixel', name: 'Meta (Facebook) Pixel', category: 'Marketing', icon: '📘', description: 'Track ad conversions from Facebook and Instagram.',
    fields: [{ key: 'pixelId', label: 'Pixel ID', pattern: '^[0-9]{6,20}$', placeholder: '1234567890', required: true }],
    csp: { script: ['https://connect.facebook.net'], connect: ['https://www.facebook.com', 'https://connect.facebook.net'], frame: ['https://www.facebook.com'] },
    render: (c) => ({ head: inline(`!function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(window,document,'script','https://connect.facebook.net/en_US/fbevents.js');fbq('init','${c.pixelId}');fbq('track','PageView');`) }),
  },
  {
    id: 'clarity', name: 'Microsoft Clarity', category: 'Analytics', icon: '🔍', description: 'Free heatmaps and session recordings.',
    fields: [{ key: 'projectId', label: 'Project ID', pattern: '^[a-z0-9]{6,20}$', placeholder: 'abcd1234ef', required: true }],
    csp: { script: ['https://www.clarity.ms', 'https://*.clarity.ms'], connect: ['https://*.clarity.ms', 'https://c.bing.com'] },
    render: (c) => ({ head: inline(`(function(c,l,a,r,i,t,y){c[a]=c[a]||function(){(c[a].q=c[a].q||[]).push(arguments)};t=l.createElement(r);t.async=1;t.src="https://www.clarity.ms/tag/"+i;y=l.getElementsByTagName(r)[0];y.parentNode.insertBefore(t,y);})(window,document,"clarity","script","${c.projectId}");`) }),
  },
  {
    id: 'gsc', name: 'Google Search Console', category: 'SEO', icon: '🧭', description: 'Verify your site with Google Search Console (HTML tag method).',
    fields: [{ key: 'token', label: 'Verification code (content="…")', pattern: '^[A-Za-z0-9_-]{10,100}$', required: true }],
    render: (c) => ({ head: `<meta name="google-site-verification" content="${esc(c.token)}">` }),
  },
  {
    id: 'bing', name: 'Bing Webmaster Tools', category: 'SEO', icon: '🅱️', description: 'Verify your site with Bing (meta tag method).',
    fields: [{ key: 'token', label: 'msvalidate.01 code', pattern: '^[A-Fa-f0-9]{20,40}$', required: true }],
    render: (c) => ({ head: `<meta name="msvalidate.01" content="${esc(c.token)}">` }),
  },
  {
    id: 'whatsapp', name: 'WhatsApp chat button', category: 'Chat', icon: '💬', description: 'Floating WhatsApp button that opens a chat with you.',
    fields: [
      { key: 'phone', label: 'WhatsApp number with country code', pattern: '^\\+?[0-9]{8,15}$', placeholder: '+919876543210', required: true },
      { key: 'message', label: 'Pre-filled message', placeholder: 'Hi! I have a question.' },
      { key: 'position', label: 'Position', type: 'select', options: ['right', 'left'] },
    ],
    render: (c) => {
      const num = c.phone.replace(/[^0-9]/g, '');
      const side = c.position === 'left' ? 'left' : 'right';
      return {
        body: `<a class="aiw-wa" href="https://wa.me/${num}?text=${encodeURIComponent((c.message || '').slice(0, 200))}" target="_blank" rel="noopener" aria-label="Chat on WhatsApp" style="position:fixed;${side}:1rem;bottom:calc(4.2rem + env(safe-area-inset-bottom));z-index:80;width:3.5rem;height:3.5rem;border-radius:50%;background:#25D366;display:grid;place-items:center;box-shadow:0 10px 24px -8px rgba(0,0,0,.45)"><svg width="30" height="30" viewBox="0 0 32 32" fill="#fff" aria-hidden="true"><path d="M16 3a13 13 0 0 0-11.2 19.6L3 29l6.6-1.7A13 13 0 1 0 16 3Zm0 23.7c-2 0-4-.6-5.7-1.6l-.4-.2-3.9 1 1-3.8-.3-.4A10.7 10.7 0 1 1 16 26.7Zm5.9-8c-.3-.2-1.9-.9-2.2-1s-.5-.2-.7.2-.8 1-1 1.2-.4.2-.7.1a8.8 8.8 0 0 1-4.3-3.8c-.3-.5.3-.5.9-1.6.1-.2 0-.4 0-.5l-1-2.4c-.3-.6-.5-.5-.7-.5h-.6a1.2 1.2 0 0 0-.9.4 3.7 3.7 0 0 0-1.1 2.8 6.5 6.5 0 0 0 1.3 3.4 14.6 14.6 0 0 0 5.6 5c2.1.9 2.9 1 4 .8a3.4 3.4 0 0 0 2.2-1.6 2.8 2.8 0 0 0 .2-1.6c-.1-.1-.3-.2-.6-.4Z"/></svg></a>`,
      };
    },
  },
  {
    id: 'tawk', name: 'Tawk.to live chat', category: 'Chat', icon: '🗨️', description: 'Free live chat widget.',
    fields: [
      { key: 'propertyId', label: 'Property ID', pattern: '^[a-f0-9]{24}$', required: true },
      { key: 'widgetId', label: 'Widget ID', pattern: '^[a-z0-9]{5,20}$', placeholder: 'default', required: true },
    ],
    csp: { script: ['https://embed.tawk.to', 'https://*.tawk.to', 'https://cdn.jsdelivr.net'], connect: ['https://*.tawk.to', 'wss://*.tawk.to'], frame: ['https://*.tawk.to'], style: ['https://*.tawk.to', 'https://fonts.googleapis.com'], font: ['https://*.tawk.to', 'https://fonts.gstatic.com'], img: [] },
    render: (c) => ({ body: inline(`var Tawk_API=Tawk_API||{};(function(){var s1=document.createElement("script"),s0=document.getElementsByTagName("script")[0];s1.async=true;s1.src='https://embed.tawk.to/${c.propertyId}/${c.widgetId}';s1.charset='UTF-8';s1.setAttribute('crossorigin','*');s0.parentNode.insertBefore(s1,s0);})();`) }),
  },
  {
    id: 'crisp', name: 'Crisp chat', category: 'Chat', icon: '💭', description: 'Live chat and shared inbox.',
    fields: [{ key: 'websiteId', label: 'Website ID', pattern: '^[a-f0-9-]{36}$', required: true }],
    csp: { script: ['https://client.crisp.chat'], connect: ['https://*.crisp.chat', 'wss://*.relay.crisp.chat'], frame: ['https://game.crisp.chat'], style: ['https://client.crisp.chat'], font: ['https://client.crisp.chat'] },
    render: (c) => ({ head: inline(`window.$crisp=[];window.CRISP_WEBSITE_ID="${c.websiteId}";(function(){var d=document,s=d.createElement("script");s.src="https://client.crisp.chat/l.js";s.async=1;d.getElementsByTagName("head")[0].appendChild(s);})();`) }),
  },
  {
    id: 'calendly', name: 'Calendly booking', category: 'Booking', icon: '📅', description: 'Floating "Book a time" button with your Calendly page.',
    fields: [
      { key: 'url', label: 'Calendly link', pattern: '^https://calendly\\.com/[A-Za-z0-9_/-]{2,120}$', placeholder: 'https://calendly.com/your-name', required: true },
      { key: 'text', label: 'Button text', placeholder: 'Book a call' },
    ],
    csp: { script: ['https://assets.calendly.com'], frame: ['https://calendly.com'], style: ['https://assets.calendly.com'] },
    render: (c) => ({
      head: `<link href="https://assets.calendly.com/assets/external/widget.css" rel="stylesheet">` + s('https://assets.calendly.com/assets/external/widget.js', ' async'),
      body: inline(`window.addEventListener('load',function(){if(window.Calendly)Calendly.initBadgeWidget({url:${JSON.stringify(c.url)},text:${JSON.stringify((c.text || 'Book a call').slice(0, 40))},color:getComputedStyle(document.documentElement).getPropertyValue('--p').trim()||'#4F46E5',textColor:'#ffffff'})});`.replace(/</g, '\\u003c')),
    }),
  },
  {
    id: 'adsense', name: 'Google AdSense', category: 'Ads', icon: '💰', description: 'Show Google ads and earn money (auto ads).',
    fields: [{ key: 'client', label: 'Publisher ID', pattern: '^ca-pub-[0-9]{10,20}$', placeholder: 'ca-pub-1234567890123456', required: true }],
    csp: { script: ['https://pagead2.googlesyndication.com', 'https://*.googlesyndication.com', 'https://*.doubleclick.net', 'https://*.google.com', 'https://*.gstatic.com'], connect: ['https://*.google.com', 'https://*.doubleclick.net', 'https://*.googlesyndication.com'], frame: ['https://*.doubleclick.net', 'https://*.googlesyndication.com', 'https://*.google.com'] },
    render: (c) => ({ head: s(`https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${c.client}`, ' async crossorigin="anonymous"') }),
  },
  {
    id: 'cookie', name: 'Cookie consent banner', category: 'Privacy', icon: '🍪', description: 'Simple consent banner, remembered on the visitor\'s device.',
    fields: [
      { key: 'message', label: 'Message', placeholder: 'We use cookies to improve your experience.' },
      { key: 'button', label: 'Button text', placeholder: 'OK' },
      { key: 'policyUrl', label: 'Privacy policy link', pattern: '^(https://|/)[^\\s"\'<>]{0,200}$', placeholder: '/privacy' },
    ],
    render: (c) => ({
      body: `<div id="aiw-cc" role="dialog" aria-live="polite" aria-label="Cookie notice" hidden style="position:fixed;left:1rem;right:1rem;bottom:calc(1rem + env(safe-area-inset-bottom));z-index:90;max-width:560px;margin-inline:auto;background:#0B0D12;color:#fff;padding:1rem 1.1rem;border-radius:14px;display:flex;gap:1rem;align-items:center;justify-content:space-between;font:14px/1.4 system-ui,sans-serif;box-shadow:0 18px 40px -16px rgba(0,0,0,.6)"><span>${esc(c.message || 'We use cookies to improve your experience.')}${c.policyUrl ? ` <a href="${esc(c.policyUrl)}" style="color:#9CC1FF">Learn more</a>` : ''}</span><button type="button" id="aiw-cc-ok" style="flex:none;border:0;border-radius:10px;padding:.6rem 1rem;font-weight:700;cursor:pointer">${esc(c.button || 'OK')}</button></div>` + inline(`(function(){try{if(localStorage.getItem('aiw-cc'))return}catch(e){}var b=document.getElementById('aiw-cc');b.hidden=false;document.getElementById('aiw-cc-ok').onclick=function(){try{localStorage.setItem('aiw-cc','1')}catch(e){}b.remove()}})();`),
    }),
  },
  {
    id: 'turnstile', name: 'Cloudflare Turnstile (form spam shield)', category: 'Security', icon: '🛡️', description: 'Invisible bot check on every form. Verified on our server.',
    fields: [
      { key: 'siteKey', label: 'Site key', pattern: '^0x[A-Za-z0-9_-]{10,60}$', required: true },
      { key: 'secretKey', label: 'Secret key', pattern: '^0x[A-Za-z0-9_-]{10,80}$', required: true, secret: true },
    ],
    csp: { script: ['https://challenges.cloudflare.com'], frame: ['https://challenges.cloudflare.com'], connect: ['https://challenges.cloudflare.com'] },
    render: () => ({ head: s('https://challenges.cloudflare.com/turnstile/v0/api.js', ' async defer') }),
  },
];

export const PLUGIN_MAP: Record<string, PluginDef> = Object.fromEntries(PLUGINS.map((p) => [p.id, p]));

/** Validate a plugin config against its field patterns. Returns cleaned config or an error message. */
export function validatePlugin(id: string, cfg: Record<string, any>): { ok: true; cfg: Record<string, string> } | { ok: false; error: string } {
  const def = PLUGIN_MAP[id];
  if (!def) return { ok: false, error: 'Unknown app' };
  const out: Record<string, string> = {};
  for (const f of def.fields) {
    const v = String(cfg?.[f.key] ?? '').trim().slice(0, 500);
    if (!v) {
      if (f.required) return { ok: false, error: `${f.label} is required` };
      continue;
    }
    if (f.pattern && !new RegExp(f.pattern).test(v)) return { ok: false, error: `${f.label} looks wrong` };
    if (f.options && !f.options.includes(v)) return { ok: false, error: `${f.label} is not a valid option` };
    out[f.key] = v;
  }
  return { ok: true, cfg: out };
}

/** Render enabled plugins into head/body HTML and collect the CSP sources they need. */
export function renderPlugins(cfgs: Record<string, any> | undefined, disabled: Set<string> = new Set()) {
  const head: string[] = [], body: string[] = [];
  const csp: Required<CspParts> = { script: [], connect: [], img: [], frame: [], style: [], font: [] };
  for (const [id, raw] of Object.entries(cfgs ?? {})) {
    if (!raw?.enabled || disabled.has(id)) continue;
    const v = validatePlugin(id, raw);
    if (!v.ok) continue;
    const def = PLUGIN_MAP[id];
    const out = def.render(v.cfg);
    if (out.head) head.push(out.head);
    if (out.body) body.push(out.body);
    for (const k of Object.keys(csp) as (keyof CspParts)[]) csp[k].push(...(def.csp?.[k] ?? []));
  }
  return { head: head.join(''), body: body.join(''), csp };
}

/** Strict CSP for published sites. Custom code relaxes script-src (the owner's own scripts). */
export function buildCsp(parts: CspParts, o: { nonce: string; customCode: boolean; https: boolean }) {
  const u = (a: string[] = []) => [...new Set(a)].join(' ');
  const script = o.customCode ? `* 'unsafe-inline' 'unsafe-eval' data: blob:` : `'nonce-${o.nonce}' 'strict-dynamic' https: 'unsafe-inline'`;
  return [
    `default-src 'self'`,
    `script-src ${script}`,
    `style-src 'self' 'unsafe-inline' https://fonts.googleapis.com ${u(parts.style)}`,
    `font-src 'self' data: https://fonts.gstatic.com ${u(parts.font)}`,
    `img-src * data: blob:`,
    `media-src * data: blob:`,
    `connect-src 'self' ${o.customCode ? '*' : u(parts.connect)}`,
    `frame-src 'self' https://www.youtube-nocookie.com https://player.vimeo.com https://www.google.com https://maps.google.com ${o.customCode ? '*' : u(parts.frame)}`,
    `object-src 'none'`,
    `base-uri 'self'`,
    `form-action 'self'`,
    `frame-ancestors 'self'`,
    o.https ? 'upgrade-insecure-requests' : '',
  ]
    .filter(Boolean)
    .map((d) => d.trim())
    .join('; ');
}
