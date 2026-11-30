import type { Block, BlockDef, Ctx, Field } from './types';
import { esc, md, safeUrl, safeImg, cssUrl, formatPrice, slugify, uid } from './util';
import { artUri, avatarUri, iconTag, motifsFor } from './theme';

// ---------------------------------------------------------------- helpers
const E = (ctx: Ctx, path: string) => (ctx.edit ? ` data-edit="${esc(path)}"` : '');
const bid = (b: Block, ctx: Ctx) => (ctx.edit ? ` data-bid="${esc(b.id)}"` : '');
const hideCls = (b: Block) => (b.style?.hideOn ?? []).map((d) => ` hide-${d[0]}`).join('');

function txt(ctx: Ctx, tag: string, path: string, value: unknown, cls = ''): string {
  const v = String(value ?? '');
  if (!v.trim() && !ctx.edit) return '';
  return `<${tag}${cls ? ` class="${cls}"` : ''}${E(ctx, path)}>${esc(v)}</${tag}>`;
}

/** First visible section heading on a page becomes the single <h1>. */
function heading(ctx: Ctx, path: string, value: unknown, cls = ''): string {
  const has = !!String(value ?? '').trim();
  const tag = ctx.h1.used ? 'h2' : 'h1';
  if (has) ctx.h1.used = true;
  return txt(ctx, tag, path, value, cls);
}

export function resolveImg(src: unknown, ctx: Ctx, seed: string, kind: 'hero' | 'card' | 'square' | 'portrait' = 'card'): string {
  const s = String(src ?? '');
  const art = (k: string) => artUri(k, ctx.theme.colors, kind, ctx.theme.art ?? 'blobs', motifsFor(ctx.site.business.industry));
  if (!s || s.startsWith('art:')) return art(seed + s);
  if (s.startsWith('avatar:')) return avatarUri(s.slice(7), ctx.theme.colors);
  const ok = safeImg(s);
  if (!ok) return art(seed);
  if (ok.startsWith('/media/') && ctx.opts.mediaBase) return ctx.opts.mediaBase + ok;
  return ok;
}

function img(ctx: Ctx, src: unknown, alt: unknown, seed: string, kind: 'hero' | 'card' | 'square' | 'portrait' = 'card', eager = false) {
  return `<img src="${esc(resolveImg(src, ctx, seed, kind))}" alt="${esc(alt)}" loading="${eager ? 'eager' : 'lazy'}" decoding="async"${eager ? ' fetchpriority="high"' : ''}>`;
}

/** Internal links become page.html in static exports. */
function link(ctx: Ctx, u: unknown): string {
  const s = safeUrl(u);
  if (ctx.opts.mode === 'export' && s.startsWith('/') && !s.startsWith('/media/') && !s.startsWith('/_aiw/')) {
    const [path, hash] = s.split('#');
    return ctx.href(path.replace(/^\/+|\/+$/g, '')) + (hash ? '#' + hash : '');
  }
  // Sites served under a path prefix keep their internal links inside that prefix.
  if (ctx.base && s.startsWith('/') && !s.startsWith('//') && !s.startsWith('/media/') && !s.startsWith(ctx.base + '/')) return ctx.base + s;
  return s;
}
const mdx = (ctx: Ctx, src: unknown) => md(src, (h) => link(ctx, h));

function btn(ctx: Ctx, text: unknown, href: unknown, path: string, ghost = false) {
  if (!String(text ?? '').trim()) return '';
  return `<a class="btn${ghost ? ' ghost' : ''}" href="${esc(link(ctx, href))}"${E(ctx, path)}>${esc(text)}</a>`;
}
function btns(ctx: Ctx, p: any, a = 'primary', b = 'secondary') {
  const x = btn(ctx, p[a + 'Text'], p[a + 'Link'], a + 'Text') + btn(ctx, p[b + 'Text'], p[b + 'Link'], b + 'Text', true);
  return x ? `<div class="btns">${x}</div>` : '';
}

/** Service names for booking forms: the block's own list, else every service/menu item on the site. */
function serviceOptions(ctx: Ctx, raw: unknown): string[] {
  const own = String(raw ?? '').split('\n').map((s) => s.trim()).filter(Boolean);
  if (own.length) return own.slice(0, 40);
  const seen = new Set<string>();
  for (const pg of ctx.site.pages)
    for (const bl of pg.blocks)
      if (bl.type === 'services') for (const it of items(bl.props ?? {}, 'items', 60)) if (it?.title && !seen.has(String(it.title))) seen.add(String(it.title));
  return [...seen].slice(0, 40);
}

/** Lead form shared by Contact, Booking and the booking hero. `kind` tells the server what to require. */
function leadForm(ctx: Ctx, b: Block, p: any, kind: 'contact' | 'booking', compact = false): string {
  if (ctx.opts.sentBlockId === b.id) return `<p class="ok" role="status">${esc(p.successText || (kind === 'booking' ? 'Thank you! We will call you to confirm your booking.' : 'Thank you! We will get back to you shortly.'))}</p>`;
  const tok = ctx.opts.formToken ? ctx.opts.formToken(b.id) : '';
  const ts = ctx.opts.turnstileSiteKey ? `<div class="cf-turnstile" data-sitekey="${esc(ctx.opts.turnstileSiteKey)}"></div>` : '';
  const err = ctx.opts.errorBlockId === b.id ? `<p class="err" role="alert">${esc(kind === 'booking' ? 'Please add your name, a valid phone number, a service and a date.' : 'Please add a phone number or a valid email, and a message.')}</p>` : '';
  const hidden = `<input type="hidden" name="_b" value="${esc(b.id)}"><input type="hidden" name="_p" value="${esc(ctx.href(ctx.page.slug))}"><input type="hidden" name="_t" value="${esc(tok)}"><div class="hp" aria-hidden="true"><label>Website<input name="website" tabindex="-1" autocomplete="off"></label></div>`;
  const L = (k: string, d: string) => esc(p[k] || d);
  let fields: string;
  if (kind === 'booking') {
    const services = serviceOptions(ctx, p.services);
    const times = String(p.times ?? '').split('\n').map((s) => s.trim()).filter(Boolean).slice(0, 48);
    const svc = services.length ? `<label>${L('labelService', 'Service')}<select name="service" required><option value="">${L('labelChoose', 'Choose a service')}</option>${services.map((s) => `<option>${esc(s)}</option>`).join('')}</select></label>` : '';
    const time = times.length ? `<select name="time" required><option value="">${L('labelChooseTime', 'Choose a time')}</option>${times.map((t) => `<option>${esc(t)}</option>`).join('')}</select>` : `<input name="time" type="time" required>`;
    fields = `<div class="row2"><label>${L('labelName', 'Name')}<input name="name" required maxlength="120" autocomplete="name"></label><label>${L('labelPhone', 'Phone')}<input name="phone" type="tel" required minlength="8" maxlength="30" autocomplete="tel" inputmode="tel"></label></div>${svc}<div class="row2"><label>${L('labelDate', 'Date')}<input name="date" type="date" required></label><label>${L('labelTime', 'Time')}${time}</label></div>${compact ? '' : `<label>${L('labelEmail', 'Email (optional)')}<input name="email" type="email" maxlength="160" autocomplete="email"></label><label>${L('labelMessage', 'Anything we should know? (optional)')}<textarea name="message" maxlength="2000"></textarea></label>`}`;
  } else {
    fields = `<div class="row2"><label>${L('labelName', 'Name')}<input name="name" required maxlength="120" autocomplete="name"></label><label>${L('labelPhone', 'Phone')}<input name="phone" type="tel" maxlength="30" autocomplete="tel" inputmode="tel"></label></div><label>${L('labelEmail', 'Email')}<input name="email" type="email" maxlength="160" autocomplete="email"></label><label>${L('labelMessage', 'Message')}<textarea name="message" required maxlength="4000"></textarea></label><p class="fine">${L('labelHint', 'Leave a phone number or an email so we can reply.')}</p>`;
  }
  return `<form class="form card" method="post" action="${esc(ctx.opts.formAction || '#')}">${p.formTitle ? `<h3>${esc(p.formTitle)}</h3>` : ''}${err}${hidden}${fields}${ts}<button class="btn" type="submit">${esc(p.submitText || (kind === 'booking' ? 'Request booking' : 'Send message'))}</button>${p.note ? `<p class="fine">${esc(p.note)}</p>` : ''}</form>`;
}

const lines = (v: unknown, max = 40) => String(v ?? '').split(/\n|,|·|•/).map((s) => s.trim()).filter(Boolean).slice(0, max);
const motif = (ctx: Ctx, i: number) => {
  const m = motifsFor(ctx.site.business.industry);
  return m.length ? m[i % m.length] : 'sparkles';
};
const marqueeHtml = (words: string[], cls = 'mq') => (words.length ? `<div class="${cls}" aria-hidden="true"><div class="mq-in">${words.map((w) => `<span>${esc(w)}</span>`).join('')}${words.map((w) => `<span class="d">${esc(w)}</span>`).join('')}</div></div>` : '');
const sel = (v: unknown, list: string[], d: string) => (list.includes(String(v)) ? String(v) : d);

function head(ctx: Ctx, p: any) {
  const parts = txt(ctx, 'span', 'eyebrow', p.eyebrow, 'eyebrow') + heading(ctx, 'title', p.title) + txt(ctx, 'p', 'text', p.text, 'sub');
  return parts ? `<div class="head">${parts}</div>` : '';
}

const animCls = (b: Block, ctx: Ctx) => {
  const a = b.style?.anim ?? (ctx.theme.anim === 'none' ? 'none' : ctx.theme.anim === 'lively' ? 'rise' : 'fade');
  return a && a !== 'none' && ['fade', 'rise', 'zoom'].includes(a) ? `an-${a}` : '';
};
const W: Record<string, string> = { narrow: 'w-narrow', wide: 'w-wide', full: 'w-full', normal: '' };

interface SecOpts { cls?: string; defBg?: string; defPad?: string; defAlign?: string; defWidth?: string }
function section(b: Block, ctx: Ctx, inner: string, o: SecOpts = {}) {
  const st = b.style ?? {};
  const bg = st.bg || o.defBg || 'default';
  const cls = [
    'blk',
    `blk-${b.type}`,
    o.cls,
    bg !== 'default' ? `bg-${bg}` : '',
    `py-${st.padY || o.defPad || 'm'}`,
    `al-${st.align || o.defAlign || 'left'}`,
    animCls(b, ctx),
    /^[a-z0-9 _-]{1,80}$/i.test(st.className ?? '') ? st.className : '',
  ]
    .filter(Boolean)
    .join(' ') + hideCls(b);
  const bgImg = bg === 'image' ? ` style="background-image:url('${esc(cssUrl(resolveImg(st.bgImage, ctx, b.id + 'bg', 'hero')))}')"` : '';
  const id = st.anchor ? slugify(st.anchor) || b.id : b.id;
  return `<section id="${esc(id)}" class="${esc(cls)}"${bgImg}${bid(b, ctx)}><div class="wrap ${W[st.width || o.defWidth || 'normal'] ?? ''}">${inner}</div></section>`;
}

const items = (p: any, key = 'items', max = 48): any[] => (Array.isArray(p[key]) ? p[key].slice(0, max) : []);
/** Card width that fills whole rows on desktop: 3 per row for 3/6/9 items, 4 for 4/8/12, 5 for 5/10, 2 for 2. */
const gridMin = (n: number, base = 250) => (n >= 4 && n % 4 === 0 ? 240 : n % 3 === 0 ? 300 : n === 2 ? 400 : n === 5 || n === 10 ? 210 : n === 7 || n === 11 ? 240 : base);
const currency = (ctx: Ctx) => ctx.site.business.currency || 'INR';

// ---------------------------------------------------------------- shared field sets
const fEyebrow: Field = { key: 'eyebrow', label: 'Small label above heading', type: 'text' };
const fTitle: Field = { key: 'title', label: 'Heading', type: 'text' };
const fText: Field = { key: 'text', label: 'Intro text', type: 'textarea' };
const fBtn = (k: string, label: string): Field[] => [
  { key: k + 'Text', label: `${label} – text`, type: 'text' },
  { key: k + 'Link', label: `${label} – link`, type: 'url', placeholder: '/contact or https://…' },
];

// ---------------------------------------------------------------- blocks
export const BLOCKS: Record<string, BlockDef> = {
  navbar: {
    type: 'navbar', name: 'Navigation bar', icon: '☰', category: 'Header',
    description: 'Logo, page links and a call-to-action button. Turns into a mobile menu on phones.',
    defaults: () => ({ brand: '', logo: '', linksMode: 'auto', items: [{ label: 'Home', href: '/' }], showCta: true, ctaText: 'Contact us', ctaLink: '/contact', sticky: true }),
    fields: [
      { key: 'brand', label: 'Brand name (empty = business name)', type: 'text' },
      { key: 'logo', label: 'Logo image', type: 'image' },
      { key: 'linksMode', label: 'Menu links', type: 'select', options: [{ value: 'auto', label: 'Automatic – all pages' }, { value: 'custom', label: 'Custom links' }] },
      { key: 'items', label: 'Custom links', type: 'list', itemLabel: 'label', fields: [{ key: 'label', label: 'Label', type: 'text' }, { key: 'href', label: 'Link', type: 'url' }] },
      { key: 'showCta', label: 'Show button', type: 'toggle' },
      ...fBtn('cta', 'Button'),
      { key: 'sticky', label: 'Stick to the top while scrolling', type: 'toggle' },
    ],
    render(b, ctx) {
      const p = b.props;
      const brand = p.brand || ctx.site.business.name || 'My site';
      const links = p.linksMode === 'custom' ? items(p, 'items', 12).map((i) => ({ href: link(ctx, i.href), label: i.label, current: false })) : ctx.nav;
      const logo = p.logo ? img(ctx, p.logo, brand, b.id + 'logo', 'square', true) : '<span class="dot" aria-hidden="true"></span>';
      const cta = p.showCta !== false && p.ctaText ? `<a class="btn" href="${esc(link(ctx, p.ctaLink))}"${E(ctx, 'ctaText')}>${esc(p.ctaText)}</a>` : '';
      return `<header class="nav${p.sticky === false ? ' nav-static' : ''}${hideCls(b)}"${bid(b, ctx)}><div class="wrap navin"><a class="brand" href="${esc(ctx.href(''))}">${logo}<span${E(ctx, 'brand')}>${esc(brand)}</span></a><input type="checkbox" id="nt-${esc(b.id)}" class="nt" aria-label="Menu"><label for="nt-${esc(b.id)}" class="burger"><i></i></label><nav class="links" aria-label="Main">${links.map((l) => `<a href="${esc(l.href)}"${l.current ? ' aria-current="page"' : ''}>${esc(l.label)}</a>`).join('')}${cta}</nav></div></header>`;
    },
  },

  hero: {
    type: 'hero', name: 'Hero', icon: '✨', category: 'Hero',
    description: 'Big first impression: headline, text, buttons and image. Eight layouts, including one with a booking form.',
    defaults: () => ({ variant: 'split', eyebrow: 'Welcome', title: 'A headline that says what you do', text: 'One or two lines that explain why customers should choose you.', primaryText: 'Get started', primaryLink: '/contact', secondaryText: 'Learn more', secondaryLink: '#about', image: 'art:hero', imageSide: 'right', trust: [], keywords: '', highlightTitle: '', highlightText: '', formTitle: 'Book in 30 seconds', submitText: 'Request booking', successText: '', services: '', times: '' }),
    fields: [
      { key: 'variant', label: 'Layout', type: 'select', options: [{ value: 'split', label: 'Split – text + image' }, { value: 'centered', label: 'Centered' }, { value: 'cover', label: 'Full-screen photo' }, { value: 'minimal', label: 'Minimal – big type' }, { value: 'bento', label: 'Bento – text + tiles' }, { value: 'booking', label: 'With booking form' }, { value: 'arch', label: 'Editorial arch' }, { value: 'marquee', label: 'Big type + moving words' }] },
      fEyebrow, fTitle, { key: 'text', label: 'Text', type: 'textarea' },
      ...fBtn('primary', 'Main button'), ...fBtn('secondary', 'Second button'),
      { key: 'image', label: 'Image', type: 'image' },
      { key: 'imageSide', label: 'Image side (split layouts)', type: 'select', options: [{ value: 'right', label: 'Right' }, { value: 'left', label: 'Left' }] },
      { key: 'trust', label: 'Trust numbers', type: 'list', itemLabel: 'value', fields: [{ key: 'value', label: 'Value', type: 'text', placeholder: '4.9★' }, { key: 'label', label: 'Label', type: 'text', placeholder: 'Google rating' }] },
      { key: 'keywords', label: 'Moving words (Big type layout, one per line)', type: 'textarea' },
      { key: 'highlightTitle', label: 'Highlight tile – title (Bento layout)', type: 'text' },
      { key: 'highlightText', label: 'Highlight tile – text (Bento layout)', type: 'text' },
      { key: 'formTitle', label: 'Form heading (booking layout)', type: 'text' },
      { key: 'services', label: 'Services to choose from (one per line; empty = your Services section)', type: 'textarea' },
      { key: 'times', label: 'Time slots (one per line; empty = any time)', type: 'textarea' },
      { key: 'submitText', label: 'Form button', type: 'text' },
      { key: 'successText', label: 'Thank-you message', type: 'text' },
    ],
    render(b, ctx) {
      const p = b.props;
      const v = sel(p.variant, ['centered', 'split', 'cover', 'minimal', 'bento', 'booking', 'arch', 'marquee'], 'split');
      const trust = p.trustSample === true && !ctx.edit ? [] : items(p, 'trust', 4).filter((t) => t.value || t.label);
      const trustHtml = trust.length ? `<div class="trust">${trust.map((t, i) => `<div><b${E(ctx, `trust.${i}.value`)}>${esc(t.value)}</b><span${E(ctx, `trust.${i}.label`)}>${esc(t.label)}</span></div>`).join('')}</div>` : '';
      const lead = txt(ctx, 'span', 'eyebrow', p.eyebrow, 'eyebrow') + heading(ctx, 'title', p.title) + txt(ctx, 'p', 'text', p.text, 'sub') + btns(ctx, p);
      const copy = lead + trustHtml;
      const alt = p.imageAlt || p.title || '';
      const rev = p.imageSide === 'left' ? ' rev' : '';
      if (v === 'split') return section(b, ctx, `<div class="split${rev}"><div>${copy}</div><div class="hero-img">${img(ctx, p.image, alt, b.id, 'portrait', true)}</div></div>`, { cls: 'hero hero-split', defPad: 'l' });
      if (v === 'cover') return section(b, ctx, `<div class="bgimg">${img(ctx, p.image, alt, b.id, 'hero', true)}</div><div>${copy}</div>`, { cls: 'hero hero-cover', defPad: 'xl' });
      if (v === 'minimal') return section(b, ctx, `<div class="blob" aria-hidden="true"></div><div class="blob b2" aria-hidden="true"></div>${copy}`, { cls: 'hero hero-minimal', defPad: 'xl' });
      if (v === 'bento') {
        const [t0, t1] = [trust[0], trust[1]];
        const tile = (t: any, i: number, cls: string) => (t ? `<div class="bt ${cls}"><b${E(ctx, `trust.${i}.value`)}>${esc(t.value)}</b><span${E(ctx, `trust.${i}.label`)}>${esc(t.label)}</span></div>` : '');
        const hl = p.highlightTitle || ctx.edit ? `<div class="bt bt-c">${iconTag(motif(ctx, 1))}<b${E(ctx, 'highlightTitle')}>${esc(p.highlightTitle)}</b><span${E(ctx, 'highlightText')}>${esc(p.highlightText)}</span></div>` : '';
        return section(b, ctx, `<div class="split${rev}"><div>${lead}${trust.slice(2).length ? `<div class="trust">${trust.slice(2).map((t, i) => `<div><b${E(ctx, `trust.${i + 2}.value`)}>${esc(t.value)}</b><span${E(ctx, `trust.${i + 2}.label`)}>${esc(t.label)}</span></div>`).join('')}</div>` : ''}</div><div class="bento"><div class="bt bt-img">${img(ctx, p.image, alt, b.id, 'portrait', true)}</div>${tile(t0, 0, 'bt-a')}${tile(t1, 1, 'bt-b')}${hl}</div></div>`, { cls: 'hero hero-bento', defPad: 'l' });
      }
      if (v === 'booking') return section(b, ctx, `<div class="split${rev}"><div>${copy}</div><div class="hero-form">${leadForm(ctx, b, p, 'booking', true)}</div></div>`, { cls: 'hero hero-booking', defPad: 'l' });
      if (v === 'arch') {
        const badge = trust[0] ? `<div class="arch-badge card"><b>${esc(trust[0].value)}</b><span>${esc(trust[0].label)}</span></div>` : '';
        return section(b, ctx, `<div class="split${rev}"><div>${lead}${trust.length > 1 ? `<div class="trust">${trust.slice(1).map((t, i) => `<div><b${E(ctx, `trust.${i + 1}.value`)}>${esc(t.value)}</b><span${E(ctx, `trust.${i + 1}.label`)}>${esc(t.label)}</span></div>`).join('')}</div>` : ''}</div><div class="arch-wrap"><div class="arch">${img(ctx, p.image, alt, b.id, 'portrait', true)}</div>${badge}</div></div>`, { cls: 'hero hero-arch', defPad: 'l' });
      }
      if (v === 'marquee') return section(b, ctx, `<div class="blob" aria-hidden="true"></div><div class="mq-copy">${copy}</div>${marqueeHtml(lines(p.keywords, 16), 'mq mq-hero')}`, { cls: 'hero hero-marquee', defPad: 'xl', defAlign: 'center' });
      return section(b, ctx, `<div>${copy}</div>${p.image ? `<div class="hero-img">${img(ctx, p.image, alt, b.id, 'hero', true)}</div>` : ''}`, { cls: 'hero hero-centered', defPad: 'l', defAlign: 'center' });
    },
  },

  features: {
    type: 'features', name: 'Features', icon: '🧩', category: 'Content',
    description: 'Reasons to choose you: cards, a bento grid, numbered steps or a simple list.',
    defaults: () => ({ layout: 'cards', eyebrow: 'Why choose us', title: 'Built around what matters to you', text: '', items: [{ icon: '⚡', title: 'Fast', text: 'Quick turnaround without cutting corners.' }, { icon: '🛡️', title: 'Trusted', text: 'Hundreds of happy customers and counting.' }, { icon: '💬', title: 'Personal', text: 'Real people who answer your questions.' }] }),
    defaultStyle: { align: 'center' },
    fields: [{ key: 'layout', label: 'Layout', type: 'select', options: [{ value: 'cards', label: 'Cards' }, { value: 'bento', label: 'Bento grid' }, { value: 'steps', label: 'Numbered steps' }, { value: 'list', label: 'Simple list' }] }, fEyebrow, fTitle, fText, { key: 'items', label: 'Features', type: 'list', itemLabel: 'title', fields: [{ key: 'icon', label: 'Icon (emoji)', type: 'text' }, { key: 'title', label: 'Title', type: 'text' }, { key: 'text', label: 'Text', type: 'textarea' }] }],
    render(b, ctx) {
      const p = b.props;
      const layout = sel(p.layout, ['cards', 'bento', 'steps', 'list'], 'cards');
      const list = items(p);
      const ico = (it: any) => (it.icon ? `<div class="ico" aria-hidden="true">${esc(it.icon)}</div>` : '');
      if (layout === 'steps') {
        const steps = list.map((it, i) => `<li class="step"><span class="num" aria-hidden="true">${String(i + 1).padStart(2, '0')}</span>${txt(ctx, 'h3', `items.${i}.title`, it.title)}${txt(ctx, 'p', `items.${i}.text`, it.text)}</li>`).join('');
        return section(b, ctx, head(ctx, p) + `<ol class="steps" style="text-align:left">${steps}</ol>`);
      }
      if (layout === 'list') {
        const rows = list.map((it, i) => `<div class="feat-row">${ico(it)}<div>${txt(ctx, 'h3', `items.${i}.title`, it.title)}${txt(ctx, 'p', `items.${i}.text`, it.text)}</div></div>`).join('');
        return section(b, ctx, head(ctx, p) + `<div class="feat-list" style="text-align:left">${rows}</div>`);
      }
      const cards = list.map((it, i) => `<div class="card feat${layout === 'bento' && i === 0 ? ' feat-big' : ''}">${ico(it)}${txt(ctx, 'h3', `items.${i}.title`, it.title)}${txt(ctx, 'p', `items.${i}.text`, it.text)}</div>`).join('');
      return section(b, ctx, head(ctx, p) + `<div class="${layout === 'bento' ? 'bento-grid' : 'grid'}" style="--min:${gridMin(list.length, 240)}px;text-align:left">${cards}</div>`);
    },
  },

  about: {
    type: 'about', name: 'About / text + image', icon: '📖', category: 'Content',
    description: 'Your story with an image and checklist points.',
    defaults: () => ({ eyebrow: 'About us', title: 'Our story', text: 'Tell visitors who you are, what you do and why you started.\n\nKeep it warm and simple.', points: [{ text: 'Experienced, certified team' }, { text: 'Transparent pricing' }, { text: 'Support when you need it' }], image: 'art:about', imageSide: 'right', buttonText: '', buttonLink: '' }),
    fields: [fEyebrow, fTitle, { key: 'text', label: 'Text (supports **bold**, lists, links)', type: 'richtext' }, { key: 'points', label: 'Checklist points', type: 'list', itemLabel: 'text', fields: [{ key: 'text', label: 'Point', type: 'text' }] }, { key: 'image', label: 'Image', type: 'image' }, { key: 'imageSide', label: 'Image side', type: 'select', options: [{ value: 'right', label: 'Right' }, { value: 'left', label: 'Left' }] }, ...fBtn('button', 'Button')],
    render(b, ctx) {
      const p = b.props;
      const pts = items(p, 'points', 12).filter((x) => x.text);
      const copy = txt(ctx, 'span', 'eyebrow', p.eyebrow, 'eyebrow') + heading(ctx, 'title', p.title) + `<div class="prose">${mdx(ctx, p.text)}</div>` + (pts.length ? `<ul class="points">${pts.map((x, i) => `<li${E(ctx, `points.${i}.text`)}>${esc(x.text)}</li>`).join('')}</ul>` : '') + (p.buttonText ? `<div class="btns">${btn(ctx, p.buttonText, p.buttonLink, 'buttonText')}</div>` : '');
      return section(b, ctx, `<div class="split${p.imageSide === 'left' ? ' rev' : ''}"><div>${copy}</div><div class="media">${img(ctx, p.image, p.title, b.id, 'card')}</div></div>`, { cls: 'about' });
    },
  },

  services: {
    type: 'services', name: 'Services / menu', icon: '🛠️', category: 'Content',
    description: 'Services or menu with prices: cards, a price menu, tabs by category, a bookable list or a compact grid.',
    defaults: () => ({ layout: 'cards', eyebrow: 'Services', title: 'What we offer', text: '', showImages: true, bookText: '', bookLink: '/contact', items: [{ image: '', title: 'Service one', text: 'Short description of the service.', price: '999', category: '', duration: '', badge: '' }, { image: '', title: 'Service two', text: 'Short description of the service.', price: '1499', category: '', duration: '', badge: '' }, { image: '', title: 'Service three', text: 'Short description of the service.', price: '', category: '', duration: '', badge: '' }] }),
    fields: [
      { key: 'layout', label: 'Layout', type: 'select', options: [{ value: 'cards', label: 'Cards with images' }, { value: 'menu', label: 'Price menu' }, { value: 'tabs', label: 'Tabs by category' }, { value: 'list', label: 'List with Book buttons' }, { value: 'compact', label: 'Compact grid' }] },
      fEyebrow, fTitle, fText,
      { key: 'showImages', label: 'Show images (cards layout)', type: 'toggle' },
      ...fBtn('book', 'Book button (list layout)'),
      { key: 'items', label: 'Items', type: 'list', itemLabel: 'title', fields: [{ key: 'image', label: 'Image', type: 'image' }, { key: 'title', label: 'Title', type: 'text' }, { key: 'text', label: 'Text', type: 'textarea' }, { key: 'price', label: 'Price (number or text)', type: 'text' }, { key: 'category', label: 'Category (menu and tabs)', type: 'text' }, { key: 'duration', label: 'Duration, e.g. 45 min', type: 'text' }, { key: 'badge', label: 'Badge, e.g. Bestseller', type: 'text' }] },
    ],
    render(b, ctx) {
      const p = b.props;
      const layout = sel(p.layout, ['cards', 'menu', 'tabs', 'list', 'compact'], 'cards');
      const list = items(p, 'items', 60);
      const cur = currency(ctx);
      const price = (it: any) => (it.price ? `<span class="price">${esc(formatPrice(it.price, cur))}</span>` : '');
      const badge = (it: any) => (it.badge ? `<span class="pill">${esc(it.badge)}</span>` : '');
      const dur = (it: any) => (it.duration ? `<span class="dur">${iconTag('clock')}${esc(it.duration)}</span>` : '');
      const groups = () => {
        const m = new Map<string, { it: any; i: number }[]>();
        list.forEach((it, i) => {
          const k = String(it.category || '').trim() || (p.title || 'Services');
          if (!m.has(k)) m.set(k, []);
          m.get(k)!.push({ it, i });
        });
        return [...m.entries()].slice(0, 8);
      };
      if (layout === 'menu') {
        const gs = groups();
        const g = gs.map(([cat, rows]) => `<div class="mgroup">${gs.length > 1 ? `<h3 class="mcat">${esc(cat)}</h3>` : ''}<ul class="menu">${rows.map(({ it, i }) => `<li><div class="mrow"><span class="mt"><b${E(ctx, `items.${i}.title`)}>${esc(it.title)}</b>${badge(it)}</span><span class="dots" aria-hidden="true"></span>${price(it)}</div>${it.text || it.duration ? `<p class="md">${it.text ? `<span${E(ctx, `items.${i}.text`)}>${esc(it.text)}</span>` : ''}${it.duration ? ` · ${esc(it.duration)}` : ''}</p>` : ''}</li>`).join('')}</ul></div>`).join('');
        return section(b, ctx, head(ctx, p) + `<div class="menu-cols">${g}</div>`);
      }
      if (layout === 'tabs') {
        const gs = groups();
        const name = `t-${b.id}`;
        const radios = gs.map((_, k) => `<input type="radio" name="${esc(name)}" id="${esc(name)}-${k}" class="tr"${k === 0 ? ' checked' : ''}>`).join('');
        const labels = `<div class="tl" role="tablist">${gs.map(([cat], k) => `<label for="${esc(name)}-${k}" role="tab">${esc(cat)}</label>`).join('')}</div>`;
        const panels = `<div class="tp">${gs.map(([, rows]) => `<div class="grid" style="--min:${gridMin(rows.length)}px">${rows.map(({ it, i }) => `<article class="card svc-c"><div class="row-b">${txt(ctx, 'h3', `items.${i}.title`, it.title)}${price(it)}</div>${txt(ctx, 'p', `items.${i}.text`, it.text)}<div class="chips">${dur(it)}${badge(it)}</div></article>`).join('')}</div>`).join('')}</div>`;
        return section(b, ctx, head(ctx, p) + `<div class="stabs">${radios}${labels}${panels}</div>`);
      }
      if (layout === 'list') {
        const book = (it: any) => (p.bookText ? `<a class="btn btn-sm" href="${esc(link(ctx, p.bookLink || '/contact'))}" aria-label="${esc(`${p.bookText}: ${it.title}`)}">${esc(p.bookText)}</a>` : '');
        const rows = list.map((it, i) => `<div class="srow card"><span class="sico" aria-hidden="true">${iconTag(motif(ctx, i))}</span><div class="grow">${txt(ctx, 'h3', `items.${i}.title`, it.title)}${txt(ctx, 'p', `items.${i}.text`, it.text)}<div class="chips">${dur(it)}${badge(it)}</div></div><div class="meta">${price(it)}${book(it)}</div></div>`).join('');
        return section(b, ctx, head(ctx, p) + `<div class="slist">${rows}</div>`);
      }
      if (layout === 'compact') {
        const cards = list.map((it, i) => `<article class="card svc-c"><div class="row-b">${txt(ctx, 'h3', `items.${i}.title`, it.title)}${price(it)}</div>${txt(ctx, 'p', `items.${i}.text`, it.text)}<div class="chips">${dur(it)}${badge(it)}</div></article>`).join('');
        return section(b, ctx, head(ctx, p) + `<div class="grid" style="--min:${gridMin(list.length)}px">${cards}</div>`);
      }
      const cards = list.map((it, i) => `<article class="card svc">${p.showImages !== false ? `<div class="media">${img(ctx, it.image, it.title, b.id + i, 'card')}${it.badge ? `<span class="badge">${esc(it.badge)}</span>` : ''}</div>` : ''}<div class="body">${txt(ctx, 'h3', `items.${i}.title`, it.title)}${txt(ctx, 'p', `items.${i}.text`, it.text)}<div class="row-b">${price(it)}${dur(it)}</div></div></article>`).join('');
      return section(b, ctx, head(ctx, p) + `<div class="grid" style="--min:${gridMin(list.length)}px">${cards}</div>`);
    },
  },

  gallery: {
    type: 'gallery', name: 'Gallery', icon: '🖼️', category: 'Media',
    description: 'Photos as a grid, masonry, bento or a swipeable strip.',
    defaults: () => ({ eyebrow: '', title: 'Gallery', text: '', layout: 'grid', items: Array.from({ length: 6 }, (_, i) => ({ image: `art:g${i}`, caption: '' })) }),
    fields: [fEyebrow, fTitle, fText, { key: 'layout', label: 'Layout', type: 'select', options: [{ value: 'grid', label: 'Grid' }, { value: 'masonry', label: 'Masonry' }, { value: 'bento', label: 'Bento' }, { value: 'strip', label: 'Swipeable strip' }] }, { key: 'items', label: 'Photos', type: 'list', itemLabel: 'caption', fields: [{ key: 'image', label: 'Image', type: 'image' }, { key: 'caption', label: 'Caption / alt text', type: 'text' }] }],
    render(b, ctx) {
      const p = b.props;
      const name = ctx.site.business.name || '';
      const layout = sel(p.layout, ['grid', 'masonry', 'bento', 'strip'], 'grid');
      const figs = items(p, 'items', 60).map((it, i) => `<figure>${img(ctx, it.image, it.caption || `${name} photo ${i + 1}`, b.id + i, layout === 'strip' ? 'portrait' : i % 3 === 0 ? 'portrait' : 'square')}${it.caption ? `<figcaption${E(ctx, `items.${i}.caption`)}>${esc(it.caption)}</figcaption>` : ''}</figure>`).join('');
      return section(b, ctx, head(ctx, p) + `<div class="gal${layout === 'grid' ? '' : ' ' + layout}"${layout === 'strip' ? ' tabindex="0" role="region" aria-label="Photos"' : ''}>${figs}</div>`);
    },
  },

  testimonials: {
    type: 'testimonials', name: 'Testimonials', icon: '💬', category: 'Social proof',
    description: 'Customer reviews with star ratings: a grid, a spotlight with your rating, or a moving wall.',
    defaults: () => ({ layout: 'grid', eyebrow: 'Reviews', title: 'What our customers say', ratingValue: '', ratingCount: '', ratingSource: '', items: [{ quote: 'Amazing service and very professional team.', name: 'Ananya Rao', role: 'Bengaluru', avatar: '', rating: '5' }, { quote: 'Fast, friendly and great value for money.', name: 'Rahul Verma', role: 'Delhi', avatar: '', rating: '5' }, { quote: 'Highly recommended. Will come back again!', name: 'Sana Shaikh', role: 'Mumbai', avatar: '', rating: '5' }] }),
    defaultStyle: { bg: 'surface', align: 'center' },
    fields: [{ key: 'layout', label: 'Layout', type: 'select', options: [{ value: 'grid', label: 'Grid' }, { value: 'spotlight', label: 'Spotlight + rating' }, { value: 'marquee', label: 'Moving wall' }] }, fEyebrow, fTitle, { key: 'ratingValue', label: 'Average rating, e.g. 4.9', type: 'text' }, { key: 'ratingCount', label: 'Number of reviews, e.g. 1,200+ reviews', type: 'text' }, { key: 'ratingSource', label: 'Where, e.g. Google', type: 'text' }, { key: 'items', label: 'Reviews', type: 'list', itemLabel: 'name', fields: [{ key: 'quote', label: 'Review', type: 'textarea' }, { key: 'name', label: 'Name', type: 'text' }, { key: 'role', label: 'City / role', type: 'text' }, { key: 'avatar', label: 'Photo', type: 'image' }, { key: 'rating', label: 'Stars (1-5)', type: 'select', options: ['5', '4', '3', '2', '1'].map((v) => ({ value: v, label: v })) }] }],
    render(b, ctx) {
      const p = b.props;
      const layout = sel(p.layout, ['grid', 'spotlight', 'marquee'], 'grid');
      const list = items(p);
      const card = (it: any, i: number, cls = '') => {
        const r = Math.max(1, Math.min(5, parseInt(it.rating, 10) || 5));
        return `<figure class="card quote${cls}" style="margin:0;text-align:left"><div class="stars" role="img" aria-label="${r} out of 5 stars">${'★'.repeat(r)}${'☆'.repeat(5 - r)}</div><blockquote${E(ctx, `items.${i}.quote`)}>${esc(it.quote)}</blockquote><figcaption class="who">${img(ctx, it.avatar || 'avatar:' + (it.name || '?'), it.name, b.id + i, 'square')}<div><b${E(ctx, `items.${i}.name`)}>${esc(it.name)}</b><span${E(ctx, `items.${i}.role`)}>${esc(it.role)}</span></div></figcaption></figure>`;
      };
      const val = parseFloat(String(p.ratingValue ?? ''));
      const summary = p.ratingValue ? `<div class="rsum"><b${E(ctx, 'ratingValue')}>${esc(p.ratingValue)}</b><span class="stars" role="img" aria-label="${esc(p.ratingValue)} out of 5 stars">${'★'.repeat(Math.round(Number.isFinite(val) ? Math.min(5, val) : 5))}</span><span class="muted">${esc([p.ratingCount, p.ratingSource ? `on ${p.ratingSource}` : ''].filter(Boolean).join(' '))}</span></div>` : '';
      if (layout === 'spotlight' && list.length) {
        return section(b, ctx, head(ctx, p) + `<div class="spot">${summary ? `<div class="card spot-r">${summary}</div>` : ''}${card(list[0], 0, ' spot-big')}<div class="spot-m">${list.slice(1, 3).map((it, i) => card(it, i + 1)).join('')}</div></div>`);
      }
      if (layout === 'marquee' && list.length) {
        const row = list.map((it, i) => card(it, i)).join('');
        return section(b, ctx, head(ctx, p) + summary + `<div class="mq mq-cards"><div class="mq-in">${row}${ctx.edit ? '' : `<div class="mq-dup" aria-hidden="true">${row}</div>`}</div></div>`, { defWidth: 'wide' });
      }
      return section(b, ctx, head(ctx, p) + summary + `<div class="grid" style="--min:${gridMin(list.length, 260)}px">${list.map((it, i) => card(it, i)).join('')}</div>`);
    },
  },

  pricing: {
    type: 'pricing', name: 'Pricing plans', icon: '💳', category: 'Commerce',
    description: 'Plan cards with features and a highlighted plan.',
    defaults: () => ({ eyebrow: 'Pricing', title: 'Simple, honest pricing', text: '', items: [{ name: 'Basic', price: '999', period: '/month', features: 'Feature one\nFeature two\nEmail support', buttonText: 'Choose Basic', buttonLink: '/contact', featured: false, tag: '' }, { name: 'Pro', price: '2499', period: '/month', features: 'Everything in Basic\nPriority support\nAdvanced features', buttonText: 'Choose Pro', buttonLink: '/contact', featured: true, tag: 'Most popular' }, { name: 'Business', price: '4999', period: '/month', features: 'Everything in Pro\nDedicated manager\nCustom setup', buttonText: 'Talk to us', buttonLink: '/contact', featured: false, tag: '' }] }),
    defaultStyle: { align: 'center' },
    fields: [fEyebrow, fTitle, fText, { key: 'items', label: 'Plans', type: 'list', itemLabel: 'name', fields: [{ key: 'name', label: 'Plan name', type: 'text' }, { key: 'price', label: 'Price', type: 'text' }, { key: 'period', label: 'Period', type: 'text', placeholder: '/month' }, { key: 'features', label: 'Features (one per line)', type: 'textarea' }, { key: 'buttonText', label: 'Button text', type: 'text' }, { key: 'buttonLink', label: 'Button link', type: 'url' }, { key: 'featured', label: 'Highlight this plan', type: 'toggle' }, { key: 'tag', label: 'Badge text', type: 'text' }] }],
    render(b, ctx) {
      const p = b.props;
      const cards = items(p, 'items', 6).map((it, i) => {
        const feats = String(it.features ?? '').split('\n').map((s) => s.trim()).filter(Boolean).slice(0, 20);
        return `<div class="card plan${it.featured ? ' hot' : ''}" style="text-align:left">${it.featured && it.tag ? `<span class="tag">${esc(it.tag)}</span>` : ''}${txt(ctx, 'h3', `items.${i}.name`, it.name)}<div class="amt">${esc(formatPrice(it.price, currency(ctx)))}<small>${esc(it.period)}</small></div><ul>${feats.map((f) => `<li>${esc(f)}</li>`).join('')}</ul>${btn(ctx, it.buttonText, it.buttonLink, `items.${i}.buttonText`, !it.featured)}</div>`;
      }).join('');
      return section(b, ctx, head(ctx, p) + `<div class="grid plans">${cards}</div>`);
    },
  },

  faq: {
    type: 'faq', name: 'FAQ', icon: '❓', category: 'Content',
    description: 'Questions and answers. Also adds FAQ rich results for Google automatically.',
    defaults: () => ({ eyebrow: 'FAQ', title: 'Frequently asked questions', text: '', items: [{ q: 'How do I book?', a: 'Call us, WhatsApp us or use the contact form.' }, { q: 'What are your timings?', a: 'We are open Monday to Saturday, 10 AM to 8 PM.' }, { q: 'Do you offer refunds?', a: 'Yes, see our refund policy or ask our team.' }] }),
    defaultStyle: { align: 'center' },
    fields: [fEyebrow, fTitle, fText, { key: 'items', label: 'Questions', type: 'list', itemLabel: 'q', fields: [{ key: 'q', label: 'Question', type: 'text' }, { key: 'a', label: 'Answer', type: 'richtext' }] }],
    render(b, ctx) {
      const p = b.props;
      const qs = items(p, 'items', 40).map((it) => `<details><summary>${esc(it.q)}</summary><div class="ans">${mdx(ctx, it.a)}</div></details>`).join('');
      return section(b, ctx, head(ctx, p) + `<div class="faq">${qs}</div>`);
    },
  },

  cta: {
    type: 'cta', name: 'Call to action', icon: '📣', category: 'Content',
    description: 'A bold banner that asks visitors to act: a box, a split with image, or a full-width band.',
    defaults: () => ({ layout: 'box', title: 'Ready to get started?', text: 'Talk to us today – it takes less than a minute.', primaryText: 'Contact us', primaryLink: '/contact', secondaryText: '', secondaryLink: '', image: '' }),
    defaultStyle: { padY: 'm' },
    fields: [{ key: 'layout', label: 'Layout', type: 'select', options: [{ value: 'box', label: 'Box' }, { value: 'split', label: 'Box with image' }, { value: 'band', label: 'Full-width band' }] }, fTitle, { key: 'text', label: 'Text', type: 'textarea' }, ...fBtn('primary', 'Main button'), ...fBtn('secondary', 'Second button'), { key: 'image', label: 'Image (box with image)', type: 'image' }],
    render(b, ctx) {
      const p = b.props;
      const layout = sel(p.layout, ['box', 'split', 'band'], 'box');
      // heading() decides h1/h2 for the page, so it runs exactly once per render.
      if (layout === 'band') return section(b, ctx, `<div class="band"><div>${heading(ctx, 'title', p.title)}${txt(ctx, 'p', 'text', p.text, 'sub')}</div>${btns(ctx, p)}</div>`, { cls: 'cta cta-band', defPad: 'm', defBg: 'gradient' });
      const copy = heading(ctx, 'title', p.title) + txt(ctx, 'p', 'text', p.text, 'sub') + btns(ctx, p);
      if (layout === 'split') return section(b, ctx, `<div class="box box-split"><div>${copy}</div><div class="media">${img(ctx, p.image, p.title, b.id, 'card')}</div></div>`, { cls: 'cta', defPad: 'm' });
      return section(b, ctx, `<div class="box">${copy}</div>`, { cls: 'cta', defPad: 'm' });
    },
  },

  contact: {
    type: 'contact', name: 'Contact + map + form', icon: '📮', category: 'Forms',
    description: 'Address, phone, email, opening hours, Google map and a spam-protected enquiry form.',
    defaults: () => ({ eyebrow: 'Contact', title: 'Get in touch', text: 'We usually reply within a few hours.', address: '', phone: '', email: '', hours: '', showMap: true, mapQuery: '', showForm: true, submitText: 'Send message', successText: 'Thank you! We will get back to you shortly.', labelName: 'Name', labelEmail: 'Email', labelPhone: 'Phone', labelMessage: 'Message' }),
    fields: [fEyebrow, fTitle, fText, { key: 'address', label: 'Address (empty = business address)', type: 'textarea' }, { key: 'phone', label: 'Phone', type: 'text' }, { key: 'email', label: 'Email', type: 'text' }, { key: 'hours', label: 'Opening hours', type: 'text' }, { key: 'showMap', label: 'Show Google map', type: 'toggle' }, { key: 'mapQuery', label: 'Map search (empty = address)', type: 'text' }, { key: 'showForm', label: 'Show enquiry form', type: 'toggle' }, { key: 'submitText', label: 'Button text', type: 'text' }, { key: 'successText', label: 'Thank-you message', type: 'text' }, { key: 'labelName', label: 'Label: name', type: 'text' }, { key: 'labelPhone', label: 'Label: phone', type: 'text' }, { key: 'labelEmail', label: 'Label: email', type: 'text' }, { key: 'labelMessage', label: 'Label: message', type: 'text' }],
    render(b, ctx) {
      const p = b.props, biz = ctx.site.business;
      const address = p.address || [biz.address, biz.city].filter(Boolean).join(', ');
      const phone = p.phone || biz.phone, email = p.email || biz.email, hours = p.hours || biz.hours;
      const wa = biz.whatsapp ? String(biz.whatsapp).replace(/[^0-9]/g, '') : '';
      const row = (icon: string, inner: string) => `<div><i aria-hidden="true">${iconTag(icon)}</i>${inner}</div>`;
      const info = [
        address && row('map-pin', `<span>${esc(address)}</span>`),
        phone && row('phone', `<a href="tel:${esc(String(phone).replace(/[^0-9+]/g, ''))}">${esc(phone)}</a>`),
        email && row('mail', `<a href="mailto:${esc(email)}">${esc(email)}</a>`),
        wa && row('message-circle', `<a href="https://wa.me/${esc(wa)}" rel="noopener" target="_blank">WhatsApp</a>`),
        hours && row('clock', `<span>${esc(hours)}</span>`),
      ].filter(Boolean).join('');
      const q = p.mapQuery || address;
      const map =
        p.showMap !== false && q
          ? ctx.edit || ctx.opts.stillEmbeds
            ? `<div class="map map-still" role="img" aria-label="Map: ${esc(q)}"><span class="pin" aria-hidden="true">${iconTag('map-pin')}</span><span>${esc(q)}</span>${ctx.edit ? '<small>The live map shows on your published site.</small>' : ''}</div>`
            : `<iframe class="map" title="Map" loading="lazy" referrerpolicy="no-referrer-when-downgrade" src="https://www.google.com/maps?q=${encodeURIComponent(q)}&amp;output=embed"></iframe>`
          : '';
      const left = txt(ctx, 'span', 'eyebrow', p.eyebrow, 'eyebrow') + heading(ctx, 'title', p.title) + txt(ctx, 'p', 'text', p.text, 'sub') + (info ? `<div class="info">${info}</div>` : '') + map;
      const form = p.showForm !== false ? leadForm(ctx, b, p, 'contact') : '';
      return section(b, ctx, form ? `<div class="split"><div>${left}</div><div>${form}</div></div>` : left, { cls: 'contact' });
    },
  },

  stats: {
    type: 'stats', name: 'Numbers / stats', icon: '📊', category: 'Social proof',
    description: 'Big numbers that build trust: plain, a band with dividers, or cards.',
    defaults: () => ({ layout: 'plain', title: '', items: [{ value: '10+', label: 'Years of experience' }, { value: '5,000+', label: 'Happy customers' }, { value: '4.9★', label: 'Average rating' }, { value: '24/7', label: 'Support' }] }),
    defaultStyle: { padY: 'm' },
    fields: [{ key: 'layout', label: 'Layout', type: 'select', options: [{ value: 'plain', label: 'Plain' }, { value: 'band', label: 'Band with dividers' }, { value: 'cards', label: 'Cards' }] }, fTitle, { key: 'items', label: 'Numbers', type: 'list', itemLabel: 'value', fields: [{ key: 'value', label: 'Number', type: 'text' }, { key: 'label', label: 'Label', type: 'text' }] }],
    render(b, ctx) {
      const p = b.props;
      const layout = sel(p.layout, ['plain', 'band', 'cards'], 'plain');
      const cells = items(p, 'items', 8).map((it, i) => `<div class="stat${layout === 'cards' ? ' card' : ''}"><b${E(ctx, `items.${i}.value`)}>${esc(it.value)}</b><span${E(ctx, `items.${i}.label`)}>${esc(it.label)}</span></div>`).join('');
      return section(b, ctx, (p.title ? `<div class="head" style="margin-inline:auto;text-align:center">${heading(ctx, 'title', p.title)}</div>` : '') + `<div class="stats${layout === 'band' ? ' st-band' : ''}">${cells}</div>`, { defPad: 'm' });
    },
  },

  team: {
    type: 'team', name: 'Team', icon: '👥', category: 'Social proof',
    description: 'People behind the business, with roles, short bios and specialities.',
    defaults: () => ({ layout: 'cards', eyebrow: 'Our team', title: 'Meet the people behind it', text: '', items: [{ photo: '', name: 'Aarav Sharma', role: 'Founder', bio: '', tags: '' }, { photo: '', name: 'Priya Nair', role: 'Operations', bio: '', tags: '' }, { photo: '', name: 'Kabir Mehta', role: 'Customer care', bio: '', tags: '' }] }),
    defaultStyle: { align: 'center' },
    fields: [{ key: 'layout', label: 'Layout', type: 'select', options: [{ value: 'cards', label: 'Cards' }, { value: 'list', label: 'List with bios' }] }, fEyebrow, fTitle, fText, { key: 'items', label: 'Members', type: 'list', itemLabel: 'name', fields: [{ key: 'photo', label: 'Photo', type: 'image' }, { key: 'name', label: 'Name', type: 'text' }, { key: 'role', label: 'Role', type: 'text' }, { key: 'bio', label: 'Short bio', type: 'textarea' }, { key: 'tags', label: 'Specialities (comma separated)', type: 'text' }] }],
    render(b, ctx) {
      const p = b.props;
      const layout = sel(p.layout, ['cards', 'list'], 'cards');
      const tags = (it: any) => {
        const t = lines(it.tags, 5);
        return t.length ? `<div class="chips">${t.map((x) => `<span class="pill">${esc(x)}</span>`).join('')}</div>` : '';
      };
      if (layout === 'list') {
        const rows = items(p, 'items', 24).map((it, i) => `<div class="card member">${img(ctx, it.photo || 'avatar:' + (it.name || '?'), it.name, b.id + i, 'square')}<div><b${E(ctx, `items.${i}.name`)}>${esc(it.name)}</b><span class="muted"${E(ctx, `items.${i}.role`)}>${esc(it.role)}</span>${txt(ctx, 'p', `items.${i}.bio`, it.bio)}${tags(it)}</div></div>`).join('');
        return section(b, ctx, head(ctx, p) + `<div class="grid" style="--min:320px;text-align:left">${rows}</div>`);
      }
      return section(b, ctx, head(ctx, p) + `<div class="grid team" style="--min:${gridMin(items(p, 'items', 24).length, 210)}px">${items(p, 'items', 24).map((it, i) => `<div class="card"><div class="media">${img(ctx, it.photo || 'avatar:' + (it.name || '?'), it.name, b.id + i, 'square')}</div><div class="body"><b${E(ctx, `items.${i}.name`)}>${esc(it.name)}</b><span${E(ctx, `items.${i}.role`)}>${esc(it.role)}</span>${it.bio ? `<p class="bio"${E(ctx, `items.${i}.bio`)}>${esc(it.bio)}</p>` : ''}${tags(it)}</div></div>`).join('')}</div>`);
    },
  },

  logos: {
    type: 'logos', name: 'Logos / clients', icon: '🏷️', category: 'Social proof',
    description: 'Brands or clients you work with.',
    defaults: () => ({ title: 'Trusted by', items: [{ name: 'Northwind', image: '' }, { name: 'Lumina', image: '' }, { name: 'Vertex', image: '' }, { name: 'Kairos', image: '' }, { name: 'Aster', image: '' }] }),
    defaultStyle: { padY: 's', align: 'center' },
    fields: [fTitle, { key: 'items', label: 'Logos', type: 'list', itemLabel: 'name', fields: [{ key: 'name', label: 'Name', type: 'text' }, { key: 'image', label: 'Logo image (optional)', type: 'image' }] }],
    render(b, ctx) {
      const p = b.props;
      return section(b, ctx, (p.title ? `<p class="muted" style="margin-bottom:1.5rem;font-weight:600"${E(ctx, 'title')}>${esc(p.title)}</p>` : '') + `<div class="logos">${items(p, 'items', 24).map((it, i) => (it.image ? img(ctx, it.image, it.name, b.id + i, 'card') : `<span${E(ctx, `items.${i}.name`)}>${esc(it.name)}</span>`)).join('')}</div>`, { defPad: 's' });
    },
  },

  video: {
    type: 'video', name: 'Video', icon: '🎬', category: 'Media',
    description: 'YouTube or Vimeo video (privacy-enhanced embed).',
    defaults: () => ({ eyebrow: '', title: 'See it in action', text: '', url: '', caption: '' }),
    defaultStyle: { align: 'center', width: 'narrow' },
    fields: [fEyebrow, fTitle, fText, { key: 'url', label: 'YouTube or Vimeo link', type: 'url' }, { key: 'caption', label: 'Caption', type: 'text' }],
    render(b, ctx) {
      const p = b.props;
      const u = String(p.url ?? '');
      const yt = u.match(/(?:youtu\.be\/|[?&]v=|embed\/|shorts\/)([A-Za-z0-9_-]{11})/);
      const vm = u.match(/vimeo\.com\/(?:video\/)?(\d{5,12})/);
      const src = yt ? `https://www.youtube-nocookie.com/embed/${yt[1]}` : vm ? `https://player.vimeo.com/video/${vm[1]}?dnt=1` : '';
      const still = ctx.edit || ctx.opts.stillEmbeds;
      const frame = src && still
        ? `<div class="video video-still"${yt ? ` style="background-image:url(https://i.ytimg.com/vi/${yt[1]}/hqdefault.jpg)"` : ''} role="img" aria-label="${esc(p.title || 'Video')}"><span class="play" aria-hidden="true">${iconTag('play')}</span>${ctx.edit ? '<small>Plays on your published site.</small>' : ''}</div>`
        : src ? `<div class="video"><iframe src="${src}" title="${esc(p.title || 'Video')}" loading="lazy" allow="accelerometer; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" referrerpolicy="strict-origin-when-cross-origin" allowfullscreen></iframe></div>` : `<div class="video" style="display:grid;place-items:center;color:#fff">${ctx.edit ? 'Paste a YouTube or Vimeo link in the panel →' : ''}</div>`;
      return section(b, ctx, head(ctx, p) + frame + txt(ctx, 'p', 'caption', p.caption, 'muted'), { defWidth: 'narrow' });
    },
  },

  products: {
    type: 'products', name: 'Products / shop', icon: '🛍️', category: 'Commerce',
    description: 'Products with price and a Buy button (Razorpay, Stripe or UPI checkout).',
    defaults: () => ({ eyebrow: 'Shop', title: 'Bestsellers', text: '', items: [{ image: '', name: 'Product one', price: '799', mrp: '999', text: 'Short product description.', badge: 'New', buttonText: 'Buy now' }, { image: '', name: 'Product two', price: '1299', mrp: '', text: 'Short product description.', badge: '', buttonText: 'Buy now' }, { image: '', name: 'Product three', price: '499', mrp: '599', text: 'Short product description.', badge: 'Sale', buttonText: 'Buy now' }] }),
    fields: [fEyebrow, fTitle, fText, { key: 'items', label: 'Products', type: 'list', itemLabel: 'name', fields: [{ key: 'image', label: 'Image', type: 'image' }, { key: 'name', label: 'Name', type: 'text' }, { key: 'price', label: 'Price (number)', type: 'text' }, { key: 'mrp', label: 'MRP / old price', type: 'text' }, { key: 'text', label: 'Description', type: 'textarea' }, { key: 'badge', label: 'Badge', type: 'text' }, { key: 'buttonText', label: 'Button text', type: 'text' }] }],
    render(b, ctx) {
      const p = b.props, cur = currency(ctx);
      const cards = items(p, 'items', 60).map((it, i) => {
        const href = ctx.opts.buyHref && /^\d+(\.\d{1,2})?$/.test(String(it.price ?? '').trim()) ? ctx.opts.buyHref(b.id, i) : '#';
        return `<article class="card svc prod">${it.badge ? `<span class="badge">${esc(it.badge)}</span>` : ''}<div class="media">${img(ctx, it.image, it.name, b.id + i, 'square')}</div><div class="body">${txt(ctx, 'h3', `items.${i}.name`, it.name)}${txt(ctx, 'p', `items.${i}.text`, it.text)}<div class="price">${esc(formatPrice(it.price, cur))}${it.mrp ? `<s>${esc(formatPrice(it.mrp, cur))}</s>` : ''}</div><a class="btn" href="${esc(href)}" rel="nofollow">${esc(it.buttonText || 'Buy now')}</a></div></article>`;
      }).join('');
      return section(b, ctx, head(ctx, p) + `<div class="grid" style="--min:${gridMin(items(p, 'items', 60).length, 230)}px">${cards}</div>`);
    },
  },

  newsletter: {
    type: 'newsletter', name: 'Newsletter signup', icon: '📧', category: 'Forms',
    description: 'Collect emails. Leads arrive in your dashboard and webhooks.',
    defaults: () => ({ title: 'Get offers and updates', text: 'No spam. Unsubscribe any time.', placeholder: 'Your email address', buttonText: 'Subscribe', successText: 'You are subscribed. Thank you!' }),
    defaultStyle: { bg: 'surface', align: 'center', padY: 'm' },
    fields: [fTitle, { key: 'text', label: 'Text', type: 'text' }, { key: 'placeholder', label: 'Placeholder', type: 'text' }, { key: 'buttonText', label: 'Button text', type: 'text' }, { key: 'successText', label: 'Thank-you message', type: 'text' }],
    render(b, ctx) {
      const p = b.props;
      const sent = ctx.opts.sentBlockId === b.id;
      const tok = ctx.opts.formToken ? ctx.opts.formToken(b.id) : '';
      const form = sent ? `<p class="ok" role="status" style="max-width:540px;margin:1.5rem auto 0">${esc(p.successText)}</p>` : `<form method="post" action="${esc(ctx.opts.formAction || '#')}"><input type="hidden" name="_b" value="${esc(b.id)}"><input type="hidden" name="_p" value="${esc(ctx.href(ctx.page.slug))}"><input type="hidden" name="_t" value="${esc(tok)}"><div class="hp" aria-hidden="true"><input name="website" tabindex="-1" autocomplete="off"></div><input type="email" name="email" required maxlength="160" placeholder="${esc(p.placeholder)}" aria-label="${esc(p.placeholder || 'Email')}"><button class="btn" type="submit">${esc(p.buttonText || 'Subscribe')}</button></form>`;
      return section(b, ctx, heading(ctx, 'title', p.title) + txt(ctx, 'p', 'text', p.text, 'sub') + form, { cls: 'nl', defPad: 'm', defAlign: 'center' });
    },
  },

  text: {
    type: 'text', name: 'Text', icon: '📝', category: 'Content',
    description: 'Rich text: headings, paragraphs, lists, links.',
    defaults: () => ({ title: 'Heading', body: 'Write anything here. Use **bold**, *italic*, lists and [links](https://example.com).' }),
    defaultStyle: { width: 'narrow', padY: 'm' },
    fields: [fTitle, { key: 'body', label: 'Text', type: 'richtext' }],
    render(b, ctx) {
      const p = b.props;
      return section(b, ctx, heading(ctx, 'title', p.title) + `<div class="prose">${mdx(ctx, p.body)}</div>`, { defWidth: 'narrow', defPad: 'm' });
    },
  },

  image: {
    type: 'image', name: 'Image', icon: '🌄', category: 'Media',
    description: 'A single image with caption and optional link.',
    defaults: () => ({ image: 'art:image', alt: '', caption: '', link: '' }),
    defaultStyle: { padY: 'm' },
    fields: [{ key: 'image', label: 'Image', type: 'image' }, { key: 'alt', label: 'Alt text (for Google and screen readers)', type: 'text' }, { key: 'caption', label: 'Caption', type: 'text' }, { key: 'link', label: 'Link', type: 'url' }],
    render(b, ctx) {
      const p = b.props;
      const im = img(ctx, p.image, p.alt || p.caption || '', b.id, 'card');
      return section(b, ctx, `<figure class="imgblk">${p.link ? `<a href="${esc(link(ctx, p.link))}">${im}</a>` : im}${txt(ctx, 'figcaption', 'caption', p.caption)}</figure>`, { defPad: 'm' });
    },
  },

  spacer: {
    type: 'spacer', name: 'Spacer / divider', icon: '↕️', category: 'Layout',
    description: 'Empty space with an optional line.',
    defaults: () => ({ size: 'm', line: false }),
    defaultStyle: { padY: 'none' },
    fields: [{ key: 'size', label: 'Size', type: 'select', options: [{ value: 's', label: 'Small' }, { value: 'm', label: 'Medium' }, { value: 'l', label: 'Large' }] }, { key: 'line', label: 'Show a line', type: 'toggle' }],
    render(b, ctx) {
      const p = b.props;
      const size = ['s', 'm', 'l'].includes(p.size) ? p.size : 'm';
      return section(b, ctx, `<div class="sp sp-${size}">${p.line ? '<hr>' : ''}</div>`, { defPad: 'none' });
    },
  },

  html: {
    type: 'html', name: 'Custom HTML / embed', icon: '⟨⟩', category: 'Advanced',
    description: 'Paste any HTML, widget or embed code. Runs only on your published site.',
    defaults: () => ({ code: '<div style="padding:2rem;text-align:center;border:2px dashed #ccc;border-radius:12px">Your custom HTML</div>' }),
    defaultStyle: { padY: 'm' },
    fields: [{ key: 'code', label: 'HTML code', type: 'code', help: 'Scripts run only on the published site, never inside the editor.' }],
    render(b, ctx) {
      if (ctx.opts.allowCustomCode === false) return ctx.edit ? section(b, ctx, '<p class="muted">Custom code is not included in your plan.</p>') : '';
      return section(b, ctx, String(b.props.code ?? '').slice(0, 100_000), { defPad: 'm' });
    },
  },

  booking: {
    type: 'booking', name: 'Booking / appointment', icon: '📅', category: 'Forms',
    description: 'Appointment request form: service, date and time. Requests arrive in Leads (and by email if set up).',
    defaults: () => ({ eyebrow: 'Book an appointment', title: 'Pick a time that suits you', text: 'Choose a service, date and time. We confirm by call or WhatsApp within the hour.', services: '', times: '', submitText: 'Request booking', successText: 'Thank you! We will call you to confirm your booking.', note: 'No advance payment needed.', showInfo: true, formTitle: '' }),
    fields: [fEyebrow, fTitle, fText, { key: 'services', label: 'Services to choose from (one per line; empty = your Services section)', type: 'textarea' }, { key: 'times', label: 'Time slots (one per line; empty = any time)', type: 'textarea' }, { key: 'formTitle', label: 'Form heading', type: 'text' }, { key: 'submitText', label: 'Button text', type: 'text' }, { key: 'successText', label: 'Thank-you message', type: 'text' }, { key: 'note', label: 'Small note under the button', type: 'text' }, { key: 'showInfo', label: 'Show phone, WhatsApp and hours beside the form', type: 'toggle' }],
    render(b, ctx) {
      const p = b.props, biz = ctx.site.business;
      const wa = biz.whatsapp ? String(biz.whatsapp).replace(/[^0-9]/g, '') : '';
      const info = p.showInfo !== false ? `<div class="info">${biz.phone ? `<div><i aria-hidden="true">${iconTag('phone')}</i><a href="tel:${esc(String(biz.phone).replace(/[^0-9+]/g, ''))}">${esc(biz.phone)}</a></div>` : ''}${wa ? `<div><i aria-hidden="true">${iconTag('message-circle')}</i><a href="https://wa.me/${esc(wa)}" rel="noopener" target="_blank">WhatsApp us</a></div>` : ''}${biz.hours ? `<div><i aria-hidden="true">${iconTag('clock')}</i><span>${esc(biz.hours)}</span></div>` : ''}</div>` : '';
      const left = txt(ctx, 'span', 'eyebrow', p.eyebrow, 'eyebrow') + heading(ctx, 'title', p.title) + txt(ctx, 'p', 'text', p.text, 'sub') + info;
      return section(b, ctx, `<div class="split"><div>${left}</div><div>${leadForm(ctx, b, p, 'booking')}</div></div>`, { cls: 'booking' });
    },
  },

  hours: {
    type: 'hours', name: 'Opening hours', icon: '🕒', category: 'Content',
    description: 'Your weekly timings with address, phone and a directions button.',
    defaults: () => ({ eyebrow: 'Visit us', title: 'Opening hours', text: '', items: [{ day: 'Monday – Friday', time: '10:00 AM – 8:00 PM' }, { day: 'Saturday', time: '10:00 AM – 9:00 PM' }, { day: 'Sunday', time: '11:00 AM – 6:00 PM' }], note: 'Open on most public holidays. Call ahead to confirm.', showContact: true, buttonText: 'Get directions' }),
    fields: [fEyebrow, fTitle, fText, { key: 'items', label: 'Days', type: 'list', itemLabel: 'day', fields: [{ key: 'day', label: 'Day(s)', type: 'text' }, { key: 'time', label: 'Time', type: 'text', placeholder: '10:00 AM – 8:00 PM or Closed' }] }, { key: 'note', label: 'Note', type: 'text' }, { key: 'showContact', label: 'Show address and phone', type: 'toggle' }, { key: 'buttonText', label: 'Directions button text', type: 'text' }],
    render(b, ctx) {
      const p = b.props, biz = ctx.site.business;
      const address = [biz.address, biz.city].filter(Boolean).join(', ');
      const rows = items(p, 'items', 14).map((it, i) => `<div class="hrow"><span${E(ctx, `items.${i}.day`)}>${esc(it.day)}</span><b${E(ctx, `items.${i}.time`)}>${esc(it.time)}</b></div>`).join('');
      const contact = p.showContact !== false && (address || biz.phone) ? `<div class="info">${address ? `<div><i aria-hidden="true">${iconTag('map-pin')}</i><span>${esc(address)}</span></div>` : ''}${biz.phone ? `<div><i aria-hidden="true">${iconTag('phone')}</i><a href="tel:${esc(String(biz.phone).replace(/[^0-9+]/g, ''))}">${esc(biz.phone)}</a></div>` : ''}</div>${address && p.buttonText ? `<div class="btns"><a class="btn ghost" href="https://www.google.com/maps/search/?api=1&amp;query=${encodeURIComponent(address)}" rel="noopener" target="_blank">${esc(p.buttonText)}</a></div>` : ''}` : '';
      return section(b, ctx, `<div class="split"><div>${txt(ctx, 'span', 'eyebrow', p.eyebrow, 'eyebrow')}${heading(ctx, 'title', p.title)}${txt(ctx, 'p', 'text', p.text, 'sub')}${contact}</div><div class="card hours">${rows}${txt(ctx, 'p', 'note', p.note, 'fine')}</div></div>`, { cls: 'hours-blk' });
    },
  },

  offer: {
    type: 'offer', name: 'Offer / coupon', icon: '🏷️', category: 'Commerce',
    description: 'A promotion with a coupon code and validity, as a coupon card or a slim banner.',
    defaults: () => ({ layout: 'coupon', badge: 'Limited offer', title: 'Flat 20% off on your first visit', text: 'Show this code at the counter or mention it when you book.', code: 'FIRST20', validity: 'Valid till the end of this month', buttonText: 'Book now', buttonLink: '/contact' }),
    defaultStyle: { padY: 's' },
    fields: [{ key: 'layout', label: 'Layout', type: 'select', options: [{ value: 'coupon', label: 'Coupon card' }, { value: 'banner', label: 'Slim banner' }] }, { key: 'badge', label: 'Small label', type: 'text' }, fTitle, { key: 'text', label: 'Text', type: 'textarea' }, { key: 'code', label: 'Coupon code', type: 'text' }, { key: 'validity', label: 'Validity', type: 'text' }, ...fBtn('button', 'Button')],
    render(b, ctx) {
      const p = b.props;
      const layout = sel(p.layout, ['coupon', 'banner'], 'coupon');
      const code = p.code ? `<span class="code" aria-label="Coupon code ${esc(p.code)}"${E(ctx, 'code')}>${esc(p.code)}</span>` : '';
      if (layout === 'banner') return section(b, ctx, `<div class="offer-band">${iconTag('badge-percent')}<div class="grow">${txt(ctx, 'b', 'title', p.title)}${txt(ctx, 'span', 'validity', p.validity, 'muted')}</div>${code}${btn(ctx, p.buttonText, p.buttonLink, 'buttonText')}</div>`, { cls: 'offer', defPad: 's' });
      return section(b, ctx, `<div class="coupon"><div class="cp-l">${p.badge ? `<span class="eyebrow"${E(ctx, 'badge')}>${esc(p.badge)}</span>` : ''}${heading(ctx, 'title', p.title)}${txt(ctx, 'p', 'text', p.text, 'sub')}${txt(ctx, 'p', 'validity', p.validity, 'fine')}</div><div class="cp-r">${iconTag('ticket', 'ic big')}${code}${btn(ctx, p.buttonText, p.buttonLink, 'buttonText')}</div></div>`, { cls: 'offer', defPad: 's' });
    },
  },

  marquee: {
    type: 'marquee', name: 'Moving words', icon: '〰️', category: 'Layout',
    description: 'A band of words that scrolls across the screen. Still for visitors who prefer less motion.',
    defaults: () => ({ items: 'Expert team\nHonest prices\nOn-time, every time\nLoved by locals', speed: 'normal' }),
    defaultStyle: { bg: 'primary', padY: 's' },
    fields: [{ key: 'items', label: 'Words or short phrases (one per line)', type: 'textarea' }, { key: 'speed', label: 'Speed', type: 'select', options: [{ value: 'slow', label: 'Slow' }, { value: 'normal', label: 'Normal' }, { value: 'fast', label: 'Fast' }] }],
    render(b, ctx) {
      const p = b.props;
      const words = lines(p.items, 20);
      return section(b, ctx, (ctx.edit && !words.length ? '<p class="muted">Add a few words.</p>' : '') + marqueeHtml(words, `mq mq-band sp-${sel(p.speed, ['slow', 'normal', 'fast'], 'normal')}`) + `<p class="sr-only">${esc(words.join(' · '))}</p>`, { cls: 'marquee', defPad: 's', defWidth: 'full' });
    },
  },

  announcement: {
    type: 'announcement', name: 'Announcement bar', icon: '📢', category: 'Header',
    description: 'A slim bar above the menu for news, offers or timings.',
    defaults: () => ({ text: 'Festive offer: 15% off on all services this week', linkText: 'Book now', link: '/contact' }),
    fields: [{ key: 'text', label: 'Text', type: 'text' }, { key: 'linkText', label: 'Link text', type: 'text' }, { key: 'link', label: 'Link', type: 'url' }],
    render(b, ctx) {
      const p = b.props;
      if (!p.text && !ctx.edit) return '';
      return `<div class="ann${hideCls(b)}"${bid(b, ctx)} role="note"><div class="wrap"><span${E(ctx, 'text')}>${esc(p.text)}</span>${p.linkText ? ` <a href="${esc(link(ctx, p.link))}"${E(ctx, 'linkText')}>${esc(p.linkText)}</a>` : ''}</div></div>`;
    },
  },

  footer: {
    type: 'footer', name: 'Footer', icon: '⬇️', category: 'Footer',
    description: 'Brand, links, contact details and social profiles.',
    defaults: () => ({ brand: '', text: '', showPages: true, showContact: true, social: [{ label: 'Instagram', url: '' }, { label: 'Facebook', url: '' }, { label: 'YouTube', url: '' }], links: [], copyright: 'All rights reserved.', headingPages: 'Pages', headingContact: 'Contact' }),
    fields: [{ key: 'brand', label: 'Brand (empty = business name)', type: 'text' }, { key: 'text', label: 'Short text (empty = tagline)', type: 'textarea' }, { key: 'showPages', label: 'Show page links', type: 'toggle' }, { key: 'showContact', label: 'Show contact details', type: 'toggle' }, { key: 'social', label: 'Social profiles', type: 'list', itemLabel: 'label', fields: [{ key: 'label', label: 'Network', type: 'text' }, { key: 'url', label: 'Profile link', type: 'url' }] }, { key: 'links', label: 'Bottom links (e.g. Privacy policy)', type: 'list', itemLabel: 'label', fields: [{ key: 'label', label: 'Label', type: 'text' }, { key: 'href', label: 'Link', type: 'url', placeholder: '/privacy' }] }, { key: 'copyright', label: 'Copyright text', type: 'text' }, { key: 'headingPages', label: 'Heading: pages', type: 'text' }, { key: 'headingContact', label: 'Heading: contact', type: 'text' }],
    render(b, ctx) {
      const p = b.props, biz = ctx.site.business;
      const brand = p.brand || biz.name || 'My site';
      const social = items(p, 'social', 12).filter((s) => s.url).map((s) => `<a href="${esc(safeUrl(s.url))}" rel="noopener me" target="_blank">${esc(s.label)}</a>`).join('');
      const contact = [biz.phone && `<li><a href="tel:${esc(String(biz.phone).replace(/[^0-9+]/g, ''))}">${esc(biz.phone)}</a></li>`, biz.email && `<li><a href="mailto:${esc(biz.email)}">${esc(biz.email)}</a></li>`, (biz.address || biz.city) && `<li>${esc([biz.address, biz.city].filter(Boolean).join(', '))}</li>`].filter(Boolean).join('');
      return `<footer class="foot${hideCls(b)}"${bid(b, ctx)}><div class="wrap"><div class="cols"><div><a class="brand" href="${esc(ctx.href(''))}"><span class="dot" aria-hidden="true"></span><span${E(ctx, 'brand')}>${esc(brand)}</span></a><p class="muted"${E(ctx, 'text')}>${esc(p.text || biz.tagline || '')}</p>${social ? `<div class="social">${social}</div>` : ''}</div>${p.showPages !== false ? `<div><h4>${esc(p.headingPages || 'Pages')}</h4><ul>${ctx.nav.map((l) => `<li><a href="${esc(l.href)}">${esc(l.label)}</a></li>`).join('')}</ul></div>` : ''}${p.showContact !== false && contact ? `<div><h4>${esc(p.headingContact || 'Contact')}</h4><ul>${contact}</ul></div>` : ''}</div><div class="copy"><span>© ${new Date().getFullYear()} ${esc(brand)}${/[.!?]$/.test(brand) ? '' : '.'} <span${E(ctx, 'copyright')}>${esc(p.copyright)}</span></span>${items(p, 'links', 6).filter((l) => l.label && l.href).map((l) => `<a href="${esc(link(ctx, l.href))}">${esc(l.label)}</a>`).join('')}</div></div></footer>`;
    },
  },
};

export const BLOCK_TYPES = Object.keys(BLOCKS);

export function newBlock(type: string, props?: Record<string, any>): Block {
  const def = BLOCKS[type];
  if (!def) throw new Error('Unknown block type: ' + type);
  return { id: uid('b'), type, props: { ...def.defaults(), ...(props ?? {}) }, style: { ...(def.defaultStyle ?? {}) } };
}

/** Template sample content (reviews, numbers, team, offers, timings) that the owner has not confirmed yet. */
export const isSample = (b: Block) => b.props?.sample === true;

export function renderBlocks(blocks: Block[], ctx: Ctx): string {
  return blocks
    .map((b) => {
      const def = BLOCKS[b.type];
      if (!def) return '';
      // Unconfirmed sample sections never reach a live site: invented reviews or numbers must not look genuine.
      if (isSample(b) && !ctx.edit) return '';
      try {
        const html = def.render({ ...b, props: b.props ?? {} }, ctx);
        return isSample(b) ? html.replace(/^(<[a-z]+\b[^>]*?\bclass=")/, '$1is-sample ') : html;
      } catch (e) {
        return `<!-- block ${esc(b.id)} failed to render -->`;
      }
    })
    .join('\n');
}
