import type { Block, BlockDef, Ctx, Field } from './types';
import { esc, md, safeUrl, safeImg, cssUrl, formatPrice, slugify, uid } from './util';
import { artUri, avatarUri } from './theme';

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
  if (!s || s.startsWith('art:')) return artUri(seed + s, ctx.theme.colors, kind);
  if (s.startsWith('avatar:')) return avatarUri(s.slice(7), ctx.theme.colors);
  const ok = safeImg(s);
  if (!ok) return artUri(seed, ctx.theme.colors, kind);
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
    description: 'Big first impression: headline, text, buttons and image. Four layouts.',
    defaults: () => ({ variant: 'split', eyebrow: 'Welcome', title: 'A headline that says what you do', text: 'One or two lines that explain why customers should choose you.', primaryText: 'Get started', primaryLink: '/contact', secondaryText: 'Learn more', secondaryLink: '#about', image: 'art:hero', imageSide: 'right', trust: [] }),
    fields: [
      { key: 'variant', label: 'Layout', type: 'select', options: [{ value: 'split', label: 'Split – text + image' }, { value: 'centered', label: 'Centered' }, { value: 'cover', label: 'Full-screen photo' }, { value: 'minimal', label: 'Minimal – big type' }] },
      fEyebrow, fTitle, { key: 'text', label: 'Text', type: 'textarea' },
      ...fBtn('primary', 'Main button'), ...fBtn('secondary', 'Second button'),
      { key: 'image', label: 'Image', type: 'image' },
      { key: 'imageSide', label: 'Image side (split layout)', type: 'select', options: [{ value: 'right', label: 'Right' }, { value: 'left', label: 'Left' }] },
      { key: 'trust', label: 'Trust numbers', type: 'list', itemLabel: 'value', fields: [{ key: 'value', label: 'Value', type: 'text', placeholder: '4.9★' }, { key: 'label', label: 'Label', type: 'text', placeholder: 'Google rating' }] },
    ],
    render(b, ctx) {
      const p = b.props;
      const v = ['centered', 'split', 'cover', 'minimal'].includes(p.variant) ? p.variant : 'split';
      const trust = items(p, 'trust', 4).filter((t) => t.value || t.label);
      const trustHtml = trust.length ? `<div class="trust">${trust.map((t, i) => `<div><b${E(ctx, `trust.${i}.value`)}>${esc(t.value)}</b><span${E(ctx, `trust.${i}.label`)}>${esc(t.label)}</span></div>`).join('')}</div>` : '';
      const copy = txt(ctx, 'span', 'eyebrow', p.eyebrow, 'eyebrow') + heading(ctx, 'title', p.title) + txt(ctx, 'p', 'text', p.text, 'sub') + btns(ctx, p) + trustHtml;
      const alt = p.imageAlt || p.title || '';
      if (v === 'split') return section(b, ctx, `<div class="split${p.imageSide === 'left' ? ' rev' : ''}"><div>${copy}</div><div class="hero-img">${img(ctx, p.image, alt, b.id, 'portrait', true)}</div></div>`, { cls: 'hero hero-split', defPad: 'l' });
      if (v === 'cover') return section(b, ctx, `<div class="bgimg">${img(ctx, p.image, alt, b.id, 'hero', true)}</div><div>${copy}</div>`, { cls: 'hero hero-cover', defPad: 'xl' });
      if (v === 'minimal') return section(b, ctx, `<div class="blob" aria-hidden="true"></div><div class="blob b2" aria-hidden="true"></div>${copy}`, { cls: 'hero hero-minimal', defPad: 'xl' });
      return section(b, ctx, `<div>${copy}</div>${p.image ? `<div class="hero-img">${img(ctx, p.image, alt, b.id, 'hero', true)}</div>` : ''}`, { cls: 'hero hero-centered', defPad: 'l', defAlign: 'center' });
    },
  },

  features: {
    type: 'features', name: 'Features', icon: '🧩', category: 'Content',
    description: 'Cards with an icon, title and short text.',
    defaults: () => ({ eyebrow: 'Why choose us', title: 'Built around what matters to you', text: '', items: [{ icon: '⚡', title: 'Fast', text: 'Quick turnaround without cutting corners.' }, { icon: '🛡️', title: 'Trusted', text: 'Hundreds of happy customers and counting.' }, { icon: '💬', title: 'Personal', text: 'Real people who answer your questions.' }] }),
    defaultStyle: { align: 'center' },
    fields: [fEyebrow, fTitle, fText, { key: 'items', label: 'Features', type: 'list', itemLabel: 'title', fields: [{ key: 'icon', label: 'Icon (emoji)', type: 'text' }, { key: 'title', label: 'Title', type: 'text' }, { key: 'text', label: 'Text', type: 'textarea' }] }],
    render(b, ctx) {
      const p = b.props;
      const cards = items(p).map((it, i) => `<div class="card feat">${it.icon ? `<div class="ico" aria-hidden="true">${esc(it.icon)}</div>` : ''}${txt(ctx, 'h3', `items.${i}.title`, it.title)}${txt(ctx, 'p', `items.${i}.text`, it.text)}</div>`).join('');
      return section(b, ctx, head(ctx, p) + `<div class="grid" style="--min:240px;text-align:left">${cards}</div>`);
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
    description: 'Service or menu cards with image, text and price.',
    defaults: () => ({ eyebrow: 'Services', title: 'What we offer', text: '', showImages: true, items: [{ image: '', title: 'Service one', text: 'Short description of the service.', price: '999' }, { image: '', title: 'Service two', text: 'Short description of the service.', price: '1499' }, { image: '', title: 'Service three', text: 'Short description of the service.', price: '' }] }),
    fields: [fEyebrow, fTitle, fText, { key: 'showImages', label: 'Show images', type: 'toggle' }, { key: 'items', label: 'Items', type: 'list', itemLabel: 'title', fields: [{ key: 'image', label: 'Image', type: 'image' }, { key: 'title', label: 'Title', type: 'text' }, { key: 'text', label: 'Text', type: 'textarea' }, { key: 'price', label: 'Price (number or text)', type: 'text' }] }],
    render(b, ctx) {
      const p = b.props;
      const cards = items(p).map((it, i) => `<article class="card svc">${p.showImages !== false ? `<div class="media">${img(ctx, it.image, it.title, b.id + i, 'card')}</div>` : ''}<div class="body">${txt(ctx, 'h3', `items.${i}.title`, it.title)}${txt(ctx, 'p', `items.${i}.text`, it.text)}${it.price ? `<div class="price">${esc(formatPrice(it.price, currency(ctx)))}</div>` : ''}</div></article>`).join('');
      return section(b, ctx, head(ctx, p) + `<div class="grid" style="--min:250px">${cards}</div>`);
    },
  },

  gallery: {
    type: 'gallery', name: 'Gallery', icon: '🖼️', category: 'Media',
    description: 'Photo grid or masonry with captions.',
    defaults: () => ({ eyebrow: '', title: 'Gallery', text: '', layout: 'grid', items: Array.from({ length: 6 }, (_, i) => ({ image: `art:g${i}`, caption: '' })) }),
    fields: [fEyebrow, fTitle, fText, { key: 'layout', label: 'Layout', type: 'select', options: [{ value: 'grid', label: 'Grid' }, { value: 'masonry', label: 'Masonry' }] }, { key: 'items', label: 'Photos', type: 'list', itemLabel: 'caption', fields: [{ key: 'image', label: 'Image', type: 'image' }, { key: 'caption', label: 'Caption / alt text', type: 'text' }] }],
    render(b, ctx) {
      const p = b.props;
      const name = ctx.site.business.name || '';
      const figs = items(p, 'items', 60).map((it, i) => `<figure>${img(ctx, it.image, it.caption || `${name} photo ${i + 1}`, b.id + i, i % 3 === 0 ? 'portrait' : 'square')}${it.caption ? `<figcaption${E(ctx, `items.${i}.caption`)}>${esc(it.caption)}</figcaption>` : ''}</figure>`).join('');
      return section(b, ctx, head(ctx, p) + `<div class="gal${p.layout === 'masonry' ? ' masonry' : ''}">${figs}</div>`);
    },
  },

  testimonials: {
    type: 'testimonials', name: 'Testimonials', icon: '💬', category: 'Social proof',
    description: 'Customer reviews with star ratings.',
    defaults: () => ({ eyebrow: 'Reviews', title: 'What our customers say', items: [{ quote: 'Amazing service and very professional team.', name: 'Ananya Rao', role: 'Bengaluru', avatar: '', rating: '5' }, { quote: 'Fast, friendly and great value for money.', name: 'Rahul Verma', role: 'Delhi', avatar: '', rating: '5' }, { quote: 'Highly recommended. Will come back again!', name: 'Sana Shaikh', role: 'Mumbai', avatar: '', rating: '5' }] }),
    defaultStyle: { bg: 'surface', align: 'center' },
    fields: [fEyebrow, fTitle, { key: 'items', label: 'Reviews', type: 'list', itemLabel: 'name', fields: [{ key: 'quote', label: 'Review', type: 'textarea' }, { key: 'name', label: 'Name', type: 'text' }, { key: 'role', label: 'City / role', type: 'text' }, { key: 'avatar', label: 'Photo', type: 'image' }, { key: 'rating', label: 'Stars (1-5)', type: 'select', options: ['5', '4', '3', '2', '1'].map((v) => ({ value: v, label: v + ' ★' })) }] }],
    render(b, ctx) {
      const p = b.props;
      const cards = items(p).map((it, i) => {
        const r = Math.max(1, Math.min(5, parseInt(it.rating, 10) || 5));
        return `<figure class="card quote" style="margin:0;text-align:left"><div class="stars" role="img" aria-label="${r} out of 5 stars">${'★'.repeat(r)}${'☆'.repeat(5 - r)}</div><blockquote${E(ctx, `items.${i}.quote`)}>${esc(it.quote)}</blockquote><figcaption class="who">${img(ctx, it.avatar || 'avatar:' + (it.name || '?'), it.name, b.id + i, 'square')}<div><b${E(ctx, `items.${i}.name`)}>${esc(it.name)}</b><span${E(ctx, `items.${i}.role`)}>${esc(it.role)}</span></div></figcaption></figure>`;
      }).join('');
      return section(b, ctx, head(ctx, p) + `<div class="grid" style="--min:260px">${cards}</div>`);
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
    description: 'A bold banner that asks visitors to act.',
    defaults: () => ({ title: 'Ready to get started?', text: 'Talk to us today – it takes less than a minute.', primaryText: 'Contact us', primaryLink: '/contact', secondaryText: '', secondaryLink: '' }),
    defaultStyle: { padY: 'm' },
    fields: [fTitle, { key: 'text', label: 'Text', type: 'textarea' }, ...fBtn('primary', 'Main button'), ...fBtn('secondary', 'Second button')],
    render(b, ctx) {
      const p = b.props;
      return section(b, ctx, `<div class="box">${heading(ctx, 'title', p.title)}${txt(ctx, 'p', 'text', p.text, 'sub')}${btns(ctx, p)}</div>`, { cls: 'cta', defPad: 'm' });
    },
  },

  contact: {
    type: 'contact', name: 'Contact + map + form', icon: '📮', category: 'Forms',
    description: 'Address, phone, email, Google map and a spam-protected enquiry form.',
    defaults: () => ({ eyebrow: 'Contact', title: 'Get in touch', text: 'We usually reply within a few hours.', address: '', phone: '', email: '', hours: '', showMap: true, mapQuery: '', showForm: true, submitText: 'Send message', successText: 'Thank you! We will get back to you shortly.', labelName: 'Name', labelEmail: 'Email', labelPhone: 'Phone', labelMessage: 'Message' }),
    fields: [fEyebrow, fTitle, fText, { key: 'address', label: 'Address (empty = business address)', type: 'textarea' }, { key: 'phone', label: 'Phone', type: 'text' }, { key: 'email', label: 'Email', type: 'text' }, { key: 'hours', label: 'Opening hours', type: 'text' }, { key: 'showMap', label: 'Show Google map', type: 'toggle' }, { key: 'mapQuery', label: 'Map search (empty = address)', type: 'text' }, { key: 'showForm', label: 'Show enquiry form', type: 'toggle' }, { key: 'submitText', label: 'Button text', type: 'text' }, { key: 'successText', label: 'Thank-you message', type: 'text' }, { key: 'labelName', label: 'Label: name', type: 'text' }, { key: 'labelEmail', label: 'Label: email', type: 'text' }, { key: 'labelPhone', label: 'Label: phone', type: 'text' }, { key: 'labelMessage', label: 'Label: message', type: 'text' }],
    render(b, ctx) {
      const p = b.props, biz = ctx.site.business;
      const address = p.address || [biz.address, biz.city].filter(Boolean).join(', ');
      const phone = p.phone || biz.phone, email = p.email || biz.email, hours = p.hours || biz.hours;
      const wa = biz.whatsapp ? String(biz.whatsapp).replace(/[^0-9]/g, '') : '';
      const info = [
        address && `<div><i aria-hidden="true">📍</i><span>${esc(address)}</span></div>`,
        phone && `<div><i aria-hidden="true">📞</i><a href="tel:${esc(String(phone).replace(/[^0-9+]/g, ''))}">${esc(phone)}</a></div>`,
        email && `<div><i aria-hidden="true">✉️</i><a href="mailto:${esc(email)}">${esc(email)}</a></div>`,
        wa && `<div><i aria-hidden="true">💬</i><a href="https://wa.me/${esc(wa)}" rel="noopener" target="_blank">WhatsApp</a></div>`,
        hours && `<div><i aria-hidden="true">🕒</i><span>${esc(hours)}</span></div>`,
      ].filter(Boolean).join('');
      const q = p.mapQuery || address;
      const map = p.showMap !== false && q ? `<iframe class="map" title="Map" loading="lazy" referrerpolicy="no-referrer-when-downgrade" src="https://www.google.com/maps?q=${encodeURIComponent(q)}&amp;output=embed"></iframe>` : '';
      const left = txt(ctx, 'span', 'eyebrow', p.eyebrow, 'eyebrow') + heading(ctx, 'title', p.title) + txt(ctx, 'p', 'text', p.text, 'sub') + (info ? `<div class="info">${info}</div>` : '') + map;
      let form = '';
      if (p.showForm !== false) {
        if (ctx.opts.sentBlockId === b.id) form = `<p class="ok" role="status">${esc(p.successText)}</p>`;
        else {
          const tok = ctx.opts.formToken ? ctx.opts.formToken(b.id) : '';
          const ts = ctx.opts.turnstileSiteKey ? `<div class="cf-turnstile" data-sitekey="${esc(ctx.opts.turnstileSiteKey)}"></div>` : '';
          form = `<form class="form card" method="post" action="${esc(ctx.opts.formAction || '#')}"><input type="hidden" name="_b" value="${esc(b.id)}"><input type="hidden" name="_p" value="${esc(ctx.href(ctx.page.slug))}"><input type="hidden" name="_t" value="${esc(tok)}"><div class="hp" aria-hidden="true"><label>Website<input name="website" tabindex="-1" autocomplete="off"></label></div><div class="row2"><label>${esc(p.labelName || 'Name')}<input name="name" required maxlength="120" autocomplete="name"></label><label>${esc(p.labelPhone || 'Phone')}<input name="phone" type="tel" maxlength="30" autocomplete="tel"></label></div><label>${esc(p.labelEmail || 'Email')}<input name="email" type="email" required maxlength="160" autocomplete="email"></label><label>${esc(p.labelMessage || 'Message')}<textarea name="message" required maxlength="4000"></textarea></label>${ts}<button class="btn" type="submit">${esc(p.submitText || 'Send')}</button></form>`;
        }
      }
      return section(b, ctx, form ? `<div class="split"><div>${left}</div><div>${form}</div></div>` : left, { cls: 'contact' });
    },
  },

  stats: {
    type: 'stats', name: 'Numbers / stats', icon: '📊', category: 'Social proof',
    description: 'Big numbers that build trust.',
    defaults: () => ({ title: '', items: [{ value: '10+', label: 'Years of experience' }, { value: '5,000+', label: 'Happy customers' }, { value: '4.9★', label: 'Average rating' }, { value: '24/7', label: 'Support' }] }),
    defaultStyle: { padY: 'm' },
    fields: [fTitle, { key: 'items', label: 'Numbers', type: 'list', itemLabel: 'value', fields: [{ key: 'value', label: 'Number', type: 'text' }, { key: 'label', label: 'Label', type: 'text' }] }],
    render(b, ctx) {
      const p = b.props;
      return section(b, ctx, (p.title ? `<div class="head" style="margin-inline:auto;text-align:center">${heading(ctx, 'title', p.title)}</div>` : '') + `<div class="stats">${items(p, 'items', 8).map((it, i) => `<div class="stat"><b${E(ctx, `items.${i}.value`)}>${esc(it.value)}</b><span${E(ctx, `items.${i}.label`)}>${esc(it.label)}</span></div>`).join('')}</div>`, { defPad: 'm' });
    },
  },

  team: {
    type: 'team', name: 'Team', icon: '👥', category: 'Social proof',
    description: 'People behind the business.',
    defaults: () => ({ eyebrow: 'Our team', title: 'Meet the people behind it', text: '', items: [{ photo: '', name: 'Aarav Sharma', role: 'Founder' }, { photo: '', name: 'Priya Nair', role: 'Operations' }, { photo: '', name: 'Kabir Mehta', role: 'Customer care' }] }),
    defaultStyle: { align: 'center' },
    fields: [fEyebrow, fTitle, fText, { key: 'items', label: 'Members', type: 'list', itemLabel: 'name', fields: [{ key: 'photo', label: 'Photo', type: 'image' }, { key: 'name', label: 'Name', type: 'text' }, { key: 'role', label: 'Role', type: 'text' }] }],
    render(b, ctx) {
      const p = b.props;
      return section(b, ctx, head(ctx, p) + `<div class="grid team" style="--min:210px">${items(p, 'items', 24).map((it, i) => `<div class="card"><div class="media">${img(ctx, it.photo || 'avatar:' + (it.name || '?'), it.name, b.id + i, 'square')}</div><div class="body"><b${E(ctx, `items.${i}.name`)}>${esc(it.name)}</b><span${E(ctx, `items.${i}.role`)}>${esc(it.role)}</span></div></div>`).join('')}</div>`);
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
      const frame = src ? `<div class="video"><iframe src="${src}" title="${esc(p.title || 'Video')}" loading="lazy" allow="accelerometer; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" referrerpolicy="strict-origin-when-cross-origin" allowfullscreen></iframe></div>` : `<div class="video" style="display:grid;place-items:center;color:#fff">${ctx.edit ? 'Paste a YouTube or Vimeo link in the panel →' : ''}</div>`;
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
      return section(b, ctx, head(ctx, p) + `<div class="grid" style="--min:230px">${cards}</div>`);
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

  footer: {
    type: 'footer', name: 'Footer', icon: '⬇️', category: 'Footer',
    description: 'Brand, links, contact details and social profiles.',
    defaults: () => ({ brand: '', text: '', showPages: true, showContact: true, social: [{ label: 'Instagram', url: '' }, { label: 'Facebook', url: '' }, { label: 'YouTube', url: '' }], copyright: 'All rights reserved.', headingPages: 'Pages', headingContact: 'Contact' }),
    fields: [{ key: 'brand', label: 'Brand (empty = business name)', type: 'text' }, { key: 'text', label: 'Short text (empty = tagline)', type: 'textarea' }, { key: 'showPages', label: 'Show page links', type: 'toggle' }, { key: 'showContact', label: 'Show contact details', type: 'toggle' }, { key: 'social', label: 'Social profiles', type: 'list', itemLabel: 'label', fields: [{ key: 'label', label: 'Network', type: 'text' }, { key: 'url', label: 'Profile link', type: 'url' }] }, { key: 'copyright', label: 'Copyright text', type: 'text' }, { key: 'headingPages', label: 'Heading: pages', type: 'text' }, { key: 'headingContact', label: 'Heading: contact', type: 'text' }],
    render(b, ctx) {
      const p = b.props, biz = ctx.site.business;
      const brand = p.brand || biz.name || 'My site';
      const social = items(p, 'social', 12).filter((s) => s.url).map((s) => `<a href="${esc(safeUrl(s.url))}" rel="noopener me" target="_blank">${esc(s.label)}</a>`).join('');
      const contact = [biz.phone && `<li><a href="tel:${esc(String(biz.phone).replace(/[^0-9+]/g, ''))}">${esc(biz.phone)}</a></li>`, biz.email && `<li><a href="mailto:${esc(biz.email)}">${esc(biz.email)}</a></li>`, (biz.address || biz.city) && `<li>${esc([biz.address, biz.city].filter(Boolean).join(', '))}</li>`].filter(Boolean).join('');
      return `<footer class="foot${hideCls(b)}"${bid(b, ctx)}><div class="wrap"><div class="cols"><div><a class="brand" href="${esc(ctx.href(''))}"><span class="dot" aria-hidden="true"></span><span${E(ctx, 'brand')}>${esc(brand)}</span></a><p class="muted"${E(ctx, 'text')}>${esc(p.text || biz.tagline || '')}</p>${social ? `<div class="social">${social}</div>` : ''}</div>${p.showPages !== false ? `<div><h4>${esc(p.headingPages || 'Pages')}</h4><ul>${ctx.nav.map((l) => `<li><a href="${esc(l.href)}">${esc(l.label)}</a></li>`).join('')}</ul></div>` : ''}${p.showContact !== false && contact ? `<div><h4>${esc(p.headingContact || 'Contact')}</h4><ul>${contact}</ul></div>` : ''}</div><div class="copy"><span>© ${new Date().getFullYear()} ${esc(brand)}. <span${E(ctx, 'copyright')}>${esc(p.copyright)}</span></span></div></div></footer>`;
    },
  },
};

export const BLOCK_TYPES = Object.keys(BLOCKS);

export function newBlock(type: string, props?: Record<string, any>): Block {
  const def = BLOCKS[type];
  if (!def) throw new Error('Unknown block type: ' + type);
  return { id: uid('b'), type, props: { ...def.defaults(), ...(props ?? {}) }, style: { ...(def.defaultStyle ?? {}) } };
}

export function renderBlocks(blocks: Block[], ctx: Ctx): string {
  return blocks
    .map((b) => {
      const def = BLOCKS[b.type];
      if (!def) return '';
      try {
        return def.render({ ...b, props: b.props ?? {} }, ctx);
      } catch (e) {
        return `<!-- block ${esc(b.id)} failed to render -->`;
      }
    })
    .join('\n');
}
