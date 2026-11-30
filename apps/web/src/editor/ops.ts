// Pure operations on the site document. The editor clones the doc, applies one of these, then stores it.
import { BLOCKS, newBlock, setPath, slugify, uid, type Block, type Page, type SiteDoc } from '@aiw/renderer';

export const pageOf = (d: SiteDoc, pageId: string) => d.pages.find((p) => p.id === pageId) ?? d.pages[0];
export const blockOf = (d: SiteDoc, pageId: string, id: string | null) => (id ? pageOf(d, pageId).blocks.find((b) => b.id === id) ?? null : null);

export function setProp(d: SiteDoc, pageId: string, blockId: string, path: string, value: unknown) {
  const b = blockOf(d, pageId, blockId);
  if (b) b.props = setPath(b.props, path, value);
}
export function setStyle(d: SiteDoc, pageId: string, blockId: string, key: string, value: unknown) {
  const b = blockOf(d, pageId, blockId);
  if (!b) return;
  b.style = { ...(b.style ?? {}), [key]: value };
  if (value === undefined || value === '' || (Array.isArray(value) && !value.length)) delete (b.style as any)[key];
}

/** Inserts after the given block, or before the footer, or at the end. Returns the new block id. */
export function addBlock(d: SiteDoc, pageId: string, type: string, afterId: string | null): string {
  const page = pageOf(d, pageId);
  const b = newBlock(type);
  let at = afterId ? page.blocks.findIndex((x) => x.id === afterId) + 1 : -1;
  if (at <= 0) {
    if (type === 'navbar') at = 0;
    else {
      const foot = page.blocks.findIndex((x) => x.type === 'footer');
      at = foot >= 0 ? foot : page.blocks.length;
    }
  }
  page.blocks.splice(at, 0, b);
  return b.id;
}

export function moveBlock(d: SiteDoc, pageId: string, id: string, to: number) {
  const page = pageOf(d, pageId);
  const from = page.blocks.findIndex((b) => b.id === id);
  if (from < 0) return;
  const [b] = page.blocks.splice(from, 1);
  page.blocks.splice(Math.max(0, Math.min(page.blocks.length, to > from ? to - 1 : to)), 0, b);
}

export function duplicateBlock(d: SiteDoc, pageId: string, id: string): string | null {
  const page = pageOf(d, pageId);
  const i = page.blocks.findIndex((b) => b.id === id);
  if (i < 0) return null;
  const copy: Block = { ...structuredClone(page.blocks[i]), id: uid('b') };
  page.blocks.splice(i + 1, 0, copy);
  return copy.id;
}

export function removeBlock(d: SiteDoc, pageId: string, id: string) {
  const page = pageOf(d, pageId);
  page.blocks = page.blocks.filter((b) => b.id !== id);
}

export function uniqueSlug(d: SiteDoc, title: string, exceptId?: string) {
  const base = slugify(title, 40) || 'page';
  let s = base;
  let n = 2;
  while (d.pages.some((p) => p.slug === s && p.id !== exceptId) || ['api', 'media', '_aiw', 'sitemap', 'robots'].includes(s)) s = `${base}-${n++}`;
  return s;
}

/** New pages reuse the site's navigation and footer so they look connected straight away. */
export function addPage(d: SiteDoc, title: string, kind: 'blank' | 'about' | 'services' | 'contact' | 'gallery' | 'faq' | 'pricing' = 'blank'): string {
  const home = d.pages.find((p) => p.slug === '') ?? d.pages[0];
  const nav = home?.blocks.find((b) => b.type === 'navbar');
  const foot = home?.blocks.find((b) => b.type === 'footer');
  const clone = (b?: Block) => (b ? { ...structuredClone(b), id: uid('b') } : null);
  const hero = newBlock('hero', { variant: 'minimal', eyebrow: '', title, text: '', primaryText: '', secondaryText: '', trust: [] });
  const body: Block[] =
    kind === 'about' ? [newBlock('about'), newBlock('stats'), newBlock('team')]
    : kind === 'services' ? [newBlock('services'), newBlock('cta')]
    : kind === 'contact' ? [newBlock('contact')]
    : kind === 'gallery' ? [newBlock('gallery')]
    : kind === 'faq' ? [newBlock('faq'), newBlock('cta')]
    : kind === 'pricing' ? [newBlock('pricing'), newBlock('faq')]
    : [newBlock('text', { title: '', body: 'Write something here.' })];
  const page: Page = { id: uid('p'), slug: uniqueSlug(d, title), title, inNav: true, seo: {}, blocks: [clone(nav), hero, ...body, clone(foot)].filter(Boolean) as Block[] };
  d.pages.push(page);
  return page.id;
}

export function duplicatePage(d: SiteDoc, pageId: string): string {
  const src = pageOf(d, pageId);
  const copy: Page = { ...structuredClone(src), id: uid('p'), title: `${src.title} copy`, blocks: src.blocks.map((b) => ({ ...structuredClone(b), id: uid('b') })) };
  copy.slug = uniqueSlug(d, copy.title);
  d.pages.splice(d.pages.indexOf(src) + 1, 0, copy);
  return copy.id;
}

export const blockName = (b: Block) => BLOCKS[b.type]?.name ?? b.type;
export const blockHint = (b: Block) => {
  const p = b.props ?? {};
  const t = p.title || p.brand || p.text || p.body || p.items?.[0]?.title || '';
  return String(t).replace(/[#*_`>[\]()]/g, '').slice(0, 48);
};

/** What a template's sample section contains, in words the owner understands. */
export const SAMPLE_WHAT: Record<string, string> = {
  testimonials: 'reviews and rating',
  stats: 'numbers',
  team: 'team members',
  offer: 'offer and coupon code',
  announcement: 'announcement',
  hours: 'opening hours',
  logos: 'client logos',
};
export const sampleWhat = (b: Block) => SAMPLE_WHAT[b.type] ?? 'content';

/** Sections (and hero trust numbers) still holding template sample content, page by page. */
export function sampleSections(doc: SiteDoc): { page: string; what: string }[] {
  const out: { page: string; what: string }[] = [];
  for (const p of doc.pages)
    for (const b of p.blocks) {
      if (b.props?.sample === true) out.push({ page: p.title, what: sampleWhat(b) });
      if (b.type === 'hero' && b.props?.trustSample === true && Array.isArray(b.props.trust) && b.props.trust.length) out.push({ page: p.title, what: 'numbers under the headline' });
    }
  return out;
}
