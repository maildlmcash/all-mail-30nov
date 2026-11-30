// New website: the designer template gallery (4,500 named templates with live previews) and the design mixer.
import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Eye, Lock, LockOpen, Monitor, Search, Shuffle, Smartphone, Sparkles, Wand2 } from 'lucide-react';
import { renderPage, type SiteDoc } from '@aiw/renderer';
import {
  ARCHETYPES, ARCHETYPE_MAP, archetypesFor, buildSite, COUNTS, designMeta, FONTS, INDUSTRIES, INDUSTRY_MAP, listCatalog, mixId, MOODS, PALETTES,
  palettePool, SAMPLE_NAMES, STYLES, TOTAL_TEMPLATES, type Archetype, type CatalogTemplate,
} from '@aiw/templates';
import { post } from '../lib/api';
import { navigate, useTitle } from '../lib/router';
import { useSession } from '../lib/session';
import { num } from '../lib/format';
import { Button, Callout, Chips, Field, Modal, PageHead, Segmented, Switch, TextInput, toastError, useData } from '../ui/kit';
import { withoutScripts } from '../lib/preview';

type Dim = 'industry' | 'palette' | 'font' | 'style' | 'layout';
interface MixRef { industry: string; palette: string; font: string; style: string; archetype: Archetype }
const MOOD_NAMES: Record<string, string> = { light: 'Light', pastel: 'Pastel', vibrant: 'Vibrant', earthy: 'Earthy', luxury: 'Luxury', dark: 'Dark', minimal: 'Minimal', festive: 'Festive' };
const pick = <T,>(a: readonly T[]) => a[Math.floor(Math.random() * a.length)];

interface Details { name: string; city: string; phone: string; whatsapp: string; ai: boolean }

/** The site a template would build for these details (sample name until the owner types theirs). */
function previewSite(id: string, d: Details): SiteDoc {
  const industry = designMeta(id)?.industry ?? 'consultant';
  return buildSite(id, { name: d.name.trim() || SAMPLE_NAMES[industry] || 'Your business', city: d.city.trim(), phone: d.phone.trim() || '+91 98765 43210', whatsapp: d.whatsapp.trim(), email: '' });
}
/** Full design as it looks once sample sections are confirmed; animations paused for thumbnails. */
function previewHtml(site: SiteDoc, slug = '', still = false): string {
  const s: SiteDoc = structuredClone(site);
  for (const p of s.pages) for (const b of p.blocks) {
    b.props.sample = false;
    b.props.trustSample = false;
  }
  const page = s.pages.find((p) => p.slug === slug) ?? s.pages[0];
  return withoutScripts(renderPage(s, page, { mode: 'publish', stillEmbeds: true, extraHead: still ? '<style>*,*::before,*::after{animation-play-state:paused!important;scroll-behavior:auto!important}</style>' : '' }));
}

/** Scales a full-size page into whatever box it is given. */
function Stage({ html, device, title }: { html: string; device: 'desktop' | 'mobile'; title: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 600, h: 400 });
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setSize({ w: e.contentRect.width, h: e.contentRect.height }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const vw = device === 'mobile' ? 390 : 1280;
  const scale = device === 'mobile' ? Math.min(1, size.h / 760, size.w / vw) : size.w / vw;
  const frameW = device === 'mobile' ? vw * scale : size.w;
  return (
    <div className="stage-frame" ref={box} style={device === 'mobile' ? { background: 'transparent', boxShadow: 'none' } : undefined}>
      <div style={{ position: 'absolute', top: 0, bottom: 0, left: (size.w - frameW) / 2, width: frameW, borderRadius: device === 'mobile' ? 22 : 0, overflow: 'hidden', background: '#fff', boxShadow: device === 'mobile' ? '0 0 0 6px #1c2230, 0 16px 40px -16px rgb(0 0 0 / .4)' : undefined }}>
        <iframe title={title} sandbox="" srcDoc={html} tabIndex={-1} style={{ width: vw, height: size.h / scale, transform: `scale(${scale})` }} />
      </div>
    </div>
  );
}

/** A live, scaled-down home page that is only rendered once the card scrolls into view. */
function LiveThumb({ id, details, label }: { id: string; details: Details; label: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  const [w, setW] = useState(280);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => e.isIntersecting && setVisible(true), { rootMargin: '300px' });
    io.observe(el);
    const ro = new ResizeObserver(([e]) => setW(e.contentRect.width));
    ro.observe(el);
    return () => {
      io.disconnect();
      ro.disconnect();
    };
  }, []);
  const html = useMemo(() => (visible ? previewHtml(previewSite(id, details), '', true) : ''), [visible, id, details.name, details.city, details.phone, details.whatsapp]);
  const scale = w / 1280;
  return (
    <div className="art" ref={box}>
      {html ? <iframe title={label} sandbox="" srcDoc={html} tabIndex={-1} aria-hidden loading="lazy" style={{ width: 1280, height: Math.ceil((w * 0.75) / scale), transform: `scale(${scale})` }} /> : <div className="thumb-wait" aria-hidden />}
    </div>
  );
}

function PreviewModal({ t, details, onClose, onUse, busy }: { t: CatalogTemplate | null; details: Details; onClose: () => void; onUse: (t: CatalogTemplate) => void; busy: boolean }) {
  const [slug, setSlug] = useState('');
  const [device, setDevice] = useState<'desktop' | 'mobile'>(() => (window.innerWidth < 700 ? 'mobile' : 'desktop'));
  const site = useMemo(() => (t ? previewSite(t.id, details) : null), [t, details]);
  useEffect(() => setSlug(''), [t]);
  if (!t || !site) return null;
  const nav = site.pages.filter((p) => p.inNav !== false);
  return (
    <Modal
      open
      size="xl"
      onClose={onClose}
      title={`${t.name} · ${t.industryName}`}
      footer={
        <>
          <Button onClick={onClose}>Keep browsing</Button>
          <Button variant="primary" busy={busy} onClick={() => onUse(t)}>
            Use this template
          </Button>
        </>
      }
    >
      <div className="stack" style={{ height: '100%', gridTemplateRows: 'auto 1fr auto' }}>
        <div className="row wrap">
          <div className="seg" role="tablist" aria-label="Pages">
            {nav.map((p) => (
              <button key={p.id} type="button" role="tab" aria-selected={slug === p.slug} onClick={() => setSlug(p.slug)}>
                {p.title}
              </button>
            ))}
          </div>
          <span className="spacer" />
          <Segmented label="Device" value={device} onChange={setDevice} options={[{ value: 'desktop', label: <Monitor />, title: 'Desktop' }, { value: 'mobile', label: <Smartphone />, title: 'Mobile' }]} />
        </div>
        <div style={{ position: 'relative', minHeight: 420, background: 'var(--panel-2)', borderRadius: 12 }}>
          <Stage html={previewHtml(site, slug)} device={device} title={`${t.name} preview`} />
        </div>
        <p className="small muted" style={{ margin: 0 }}>
          {t.archetypeName} layout, {t.paletteName} colours, {t.fontName} type. Reviews, numbers, team, offers and timings are sample content: they stay hidden on your live site until you replace or confirm them.
        </p>
      </div>
    </Modal>
  );
}

function Reel({ k, value, idx, total, locked, onPrev, onNext, onLock, swatch }: { k: string; value: React.ReactNode; idx: number; total: number; locked: boolean; onPrev: () => void; onNext: () => void; onLock: () => void; swatch?: React.ReactNode }) {
  return (
    <div className={`reel${locked ? ' locked' : ''}`}>
      <span className="k">{k}</span>
      <span className="v">
        {swatch}
        <span className="ellipsis">{value}</span>
        <span className="idx">
          {idx + 1}/{total}
        </span>
      </span>
      <button type="button" className="mini" aria-label={`Previous ${k.toLowerCase()}`} onClick={onPrev}>
        <ChevronLeft />
      </button>
      <button type="button" className="mini" aria-label={`Next ${k.toLowerCase()}`} onClick={onNext}>
        <ChevronRight />
      </button>
      <button type="button" className="mini" aria-pressed={locked} aria-label={locked ? `Unlock ${k.toLowerCase()}` : `Keep this ${k.toLowerCase()} when shuffling`} title={locked ? 'Locked: shuffle keeps it' : 'Lock'} onClick={onLock}>
        {locked ? <Lock /> : <LockOpen />}
      </button>
    </div>
  );
}

export function NewSite() {
  const { branding, user, limits } = useSession();
  useTitle('New website', branding.name);
  const meta = useData<{ aiAvailable: boolean }>('/api/templates/meta');
  const clients = useData<{ clients: { id: string; name: string; email: string }[] }>(user?.role === 'distributor' ? '/api/distributor/clients' : null);
  const [tab, setTab] = useState<'templates' | 'mix'>('templates');
  const [d, setD] = useState<Details>({ name: '', city: '', phone: '', whatsapp: '', ai: false });
  const [ownerId, setOwnerId] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const groups = [...new Set(INDUSTRIES.map((i) => i.group))];

  // ---- gallery
  const [industry, setIndustry] = useState('');
  const [layout, setLayout] = useState('');
  const [mood, setMood] = useState('');
  const [q, setQ] = useState('');
  const [pages, setPages] = useState(1);
  useEffect(() => setPages(1), [industry, layout, mood, q]);
  const results = useMemo(() => {
    const first = listCatalog({ industry: industry || undefined, archetype: layout || undefined, mood: mood || undefined, q: q.trim() || undefined, page: 1, pageSize: 24 });
    const items = [...first.items];
    for (let p = 2; p <= pages; p++) items.push(...listCatalog({ industry: industry || undefined, archetype: layout || undefined, mood: mood || undefined, q: q.trim() || undefined, page: p, pageSize: 24 }).items);
    return { total: first.total, items };
  }, [industry, layout, mood, q, pages]);
  const layouts = industry ? archetypesFor(industry) : ARCHETYPES;
  useEffect(() => {
    if (layout && !layouts.some((a) => a.id === layout)) setLayout('');
  }, [industry]);
  const [preview, setPreview] = useState<CatalogTemplate | null>(null);

  // ---- the mixer
  const [ref, setRef] = useState<MixRef>(() => {
    const ind = pick(INDUSTRIES);
    return { industry: ind.id, palette: pick(palettePool(ind)).id, font: pick(ind.fonts), style: pick(STYLES).id, archetype: pick(archetypesFor(ind.id)).id };
  });
  const [locks, setLocks] = useState<Record<Dim, boolean>>({ industry: true, palette: false, font: false, style: false, layout: false });
  const [device, setDevice] = useState<'desktop' | 'mobile'>('desktop');
  const mixInd = INDUSTRY_MAP[ref.industry];
  const mix = designMeta(mixId(ref))!;
  const shuffle = (base: MixRef = ref, lk = locks) => {
    const i = INDUSTRY_MAP[base.industry];
    const pals = palettePool(i).filter((p) => p.id !== base.palette);
    const arcs = archetypesFor(i.id);
    const others = i.fonts.filter((f) => f !== base.font);
    setRef({
      industry: base.industry,
      palette: lk.palette ? base.palette : pick(pals.length ? pals : PALETTES).id,
      font: lk.font ? base.font : pick(others.length ? others : i.fonts),
      style: lk.style ? base.style : pick(STYLES.filter((s) => s.id !== base.style)).id,
      archetype: lk.layout && arcs.some((a) => a.id === base.archetype) ? base.archetype : pick(arcs.filter((a) => a.id !== base.archetype)).id,
    });
  };
  const step = (dim: Dim, dir: 1 | -1) => {
    const lists: Record<Dim, string[]> = { industry: INDUSTRIES.map((x) => x.id), palette: PALETTES.map((x) => x.id), font: FONTS.map((x) => x.id), style: STYLES.map((x) => x.id), layout: archetypesFor(ref.industry).map((a) => a.id) };
    const key = dim === 'layout' ? 'archetype' : dim;
    const list = lists[dim];
    const cur = list.indexOf(ref[key] as string);
    const v = list[(cur + dir + list.length) % list.length];
    if (dim === 'industry') shuffle({ ...ref, industry: v }, { ...locks, industry: true });
    else setRef({ ...ref, [key]: v } as MixRef);
  };
  // Debounced preview so typing the name stays smooth.
  const [html, setHtml] = useState('');
  useEffect(() => {
    if (tab !== 'mix') return;
    const h = setTimeout(() => setHtml(previewHtml(previewSite(mixId(ref), d))), 120);
    return () => clearTimeout(h);
  }, [tab, ref, d.name, d.city, d.phone, d.whatsapp]);

  // ---- create
  const create = async (tm: CatalogTemplate) => {
    if (d.name.trim().length < 2) {
      setPreview(null);
      setError('Enter your business name first. It appears on every page.');
      document.getElementById('biz-name')?.focus();
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const r = await post('/api/sites', {
        name: d.name.trim(),
        templateId: tm.id,
        ownerId: ownerId || undefined,
        instant: { industry: tm.industry, city: d.city.trim() || undefined, phone: d.phone.trim() || undefined, whatsapp: d.whatsapp.trim() || undefined, ai: d.ai || undefined },
      });
      navigate(`/sites/${r.site.id}/edit?new=1`);
    } catch (e) {
      setBusy(false);
      if ((e as any).status === 402) setError((e as Error).message);
      else toastError(e);
    }
  };

  const swatch = (c: CatalogTemplate['colors']) => (
    <span className="swatches" aria-hidden>
      {[c.primary, c.secondary, c.accent, c.surface].map((x, i) => (
        <i key={i} style={{ background: x }} />
      ))}
    </span>
  );
  const font = FONTS.find((f) => f.id === ref.font)!;
  const arcList = archetypesFor(ref.industry);

  const details = (
    <div className="details-grid">
      <TextInput id="biz-name" label="Business name" placeholder="e.g. Sharma Sweets" value={d.name} maxLength={120} onChange={(e) => setD({ ...d, name: e.target.value })} />
      <TextInput label="City" placeholder="e.g. Indore" value={d.city} maxLength={80} onChange={(e) => setD({ ...d, city: e.target.value })} />
      <TextInput label="Phone" type="tel" placeholder="+91 98765 43210" value={d.phone} maxLength={30} onChange={(e) => setD({ ...d, phone: e.target.value })} />
      <TextInput label="WhatsApp" type="tel" placeholder="Same as phone" value={d.whatsapp} maxLength={30} onChange={(e) => setD({ ...d, whatsapp: e.target.value })} />
    </div>
  );
  const extras = (
    <>
      {meta.data?.aiAvailable && <Switch checked={d.ai} onChange={(v) => setD({ ...d, ai: v })} label="Rewrite the page text for my business with AI" help="Optional. Off by default: every template already comes with complete, hand-written text." />}
      {user?.role === 'distributor' && (clients.data?.clients.length ?? 0) > 0 && (
        <Field label="Create for" help="The client owns the website and sees it in their dashboard.">
          {(id) => (
            <select id={id} className="select" value={ownerId} onChange={(e) => setOwnerId(e.target.value)}>
              <option value="">My own account</option>
              {clients.data!.clients.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.email})
                </option>
              ))}
            </select>
          )}
        </Field>
      )}
    </>
  );

  return (
    <div className="page wide">
      <PageHead
        title="Create a website"
        sub="Pick a template made for your type of business. Every page comes written and designed, and you can change anything later."
        actions={
          <Segmented
            label="How to start"
            value={tab}
            onChange={setTab}
            options={[
              { value: 'templates', label: 'Templates' },
              { value: 'mix', label: 'Design mixer' },
            ]}
          />
        }
      />
      {error && (
        <div style={{ marginBottom: '1rem' }}>
          <Callout tone={error.includes('plan') ? 'info' : 'bad'}>
            {error}
            {error.includes('plan') && (
              <>
                {' '}
                <a href="/billing">See plans</a>
              </>
            )}
          </Callout>
        </div>
      )}

      {tab === 'templates' && (
        <div className="stack" style={{ '--gap': '1.25rem' } as any}>
          <div className="panel panel-pad stack" style={{ '--gap': '.75rem' } as any}>
            {details}
            {extras}
            {user?.role === 'user' && limits && <p className="tiny muted">Your plan includes {limits.sites} website{limits.sites === 1 ? '' : 's'} with up to {limits.pages} pages each.</p>}
          </div>
          <div className="row wrap" style={{ '--gap': '.6rem' } as any}>
            <select className="select" style={{ width: 'auto' }} aria-label="Business type" value={industry} onChange={(e) => setIndustry(e.target.value)}>
              <option value="">All business types</option>
              {groups.map((g) => (
                <optgroup key={g} label={g}>
                  {INDUSTRIES.filter((i) => i.group === g).map((i) => (
                    <option key={i.id} value={i.id}>
                      {i.name}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
            <select className="select" style={{ width: 'auto' }} aria-label="Colour mood" value={mood} onChange={(e) => setMood(e.target.value)}>
              <option value="">Any colours</option>
              {MOODS.map((m) => (
                <option key={m} value={m}>
                  {MOOD_NAMES[m]}
                </option>
              ))}
            </select>
            <div className="search-box">
              <Search aria-hidden />
              <input className="input" type="search" placeholder="Search by name, colour or type" aria-label="Search templates" value={q} maxLength={60} onChange={(e) => setQ(e.target.value)} />
            </div>
            <span className="small muted">
              {num(results.total)} template{results.total === 1 ? '' : 's'}
            </span>
          </div>
          <Chips<string>
            label="Layout"
            value={layout}
            onChange={(v) => setLayout(layout === v ? '' : v)}
            options={[{ value: '', label: 'All layouts' }, ...layouts.map((a) => ({ value: a.id, label: a.name }))]}
          />
          {layout && <p className="small muted" style={{ marginTop: '-.5rem' }}>{ARCHETYPE_MAP[layout as Archetype].summary}.</p>}
          {results.items.length ? (
            <div className="tpl-grid live">
              {results.items.map((x) => (
                <article key={x.id} className="tpl">
                  <button type="button" className="tpl-open" onClick={() => setPreview(x)} aria-label={`Preview ${x.name}, ${x.industryName} template`}>
                    <LiveThumb id={x.id} details={d} label={`${x.name} preview`} />
                  </button>
                  <div className="meta">
                    <div className="row" style={{ '--gap': '.5rem', alignItems: 'center' } as any}>
                      {swatch(x.colors)}
                      <b className="ellipsis">{x.name}</b>
                    </div>
                    <span>
                      {x.emoji} {x.industryName} · {x.archetypeName} layout · {x.pages.length} pages
                    </span>
                    <div className="row" style={{ '--gap': '.4rem', marginTop: '.35rem' } as any}>
                      <Button size="sm" icon={<Eye />} onClick={() => setPreview(x)}>
                        Preview
                      </Button>
                      <Button size="sm" variant="primary" busy={busy} onClick={() => create(x)}>
                        Use
                      </Button>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          ) : (
            <Callout tone="info">No templates match these filters. Try another colour mood or clear the search.</Callout>
          )}
          {results.items.length < results.total && (
            <div>
              <Button onClick={() => setPages(pages + 1)}>Show 24 more</Button>
            </div>
          )}
        </div>
      )}

      {tab === 'mix' && (
        <div className="mixer">
          <div className="mixer-controls">
            {details}
            <Field label="Type of business">
              {(id) => (
                <select id={id} className="select" value={ref.industry} onChange={(e) => shuffle({ ...ref, industry: e.target.value }, locks)}>
                  {groups.map((g) => (
                    <optgroup key={g} label={g}>
                      {INDUSTRIES.filter((i) => i.group === g).map((i) => (
                        <option key={i.id} value={i.id}>
                          {i.emoji} {i.name}
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </select>
              )}
            </Field>
            {extras}
            <div className="stack" style={{ '--gap': '.6rem', marginTop: '.5rem' } as any}>
              <div className="equation" aria-label={`${COUNTS.industries} business types times ${COUNTS.palettes} colour palettes times ${COUNTS.fonts} type pairs times ${COUNTS.styles} styles times ${COUNTS.layouts} layouts: ${num(TOTAL_TEMPLATES)} designs`}>
                <span>{COUNTS.industries}</span>
                <span className="op">×</span>
                <span>{COUNTS.palettes}</span>
                <span className="op">×</span>
                <span>{COUNTS.fonts}</span>
                <span className="op">×</span>
                <span>{COUNTS.styles}</span>
                <span className="op">×</span>
                <span>{COUNTS.layouts}</span>
                <span className="op">≈</span>
                <span className="total">{num(TOTAL_TEMPLATES)}</span>
              </div>
              <p className="small muted">Business types, colour palettes, type pairs, styles and layouts. Lock what you like and shuffle the rest.</p>
            </div>
            <div className="reels">
              <Reel k="Business" value={`${mixInd.emoji} ${mixInd.name}`} idx={INDUSTRIES.indexOf(mixInd)} total={INDUSTRIES.length} locked={locks.industry} onPrev={() => step('industry', -1)} onNext={() => step('industry', 1)} onLock={() => setLocks({ ...locks, industry: !locks.industry })} />
              <Reel k="Colours" swatch={swatch(mix.colors)} value={mix.paletteName} idx={PALETTES.findIndex((p) => p.id === ref.palette)} total={PALETTES.length} locked={locks.palette} onPrev={() => step('palette', -1)} onNext={() => step('palette', 1)} onLock={() => setLocks({ ...locks, palette: !locks.palette })} />
              <Reel k="Type" value={<span style={{ fontFamily: `'${font.heading}', var(--f-ui)`, fontWeight: font.hwt }}>{font.name}</span>} idx={FONTS.indexOf(font)} total={FONTS.length} locked={locks.font} onPrev={() => step('font', -1)} onNext={() => step('font', 1)} onLock={() => setLocks({ ...locks, font: !locks.font })} />
              <Reel k="Style" value={mix.styleName} idx={STYLES.findIndex((s) => s.id === ref.style)} total={STYLES.length} locked={locks.style} onPrev={() => step('style', -1)} onNext={() => step('style', 1)} onLock={() => setLocks({ ...locks, style: !locks.style })} />
              <Reel k="Layout" value={mix.archetypeName} idx={arcList.findIndex((a) => a.id === ref.archetype)} total={arcList.length} locked={locks.layout} onPrev={() => step('layout', -1)} onNext={() => step('layout', 1)} onLock={() => setLocks({ ...locks, layout: !locks.layout })} />
            </div>
            <p className="small muted">{mix.summary}.</p>
            <div className="row wrap">
              <Button icon={<Shuffle />} onClick={() => shuffle()}>
                Shuffle design
              </Button>
              <span className="spacer" />
              <Button variant="primary" size="lg" icon={d.ai ? <Sparkles /> : <Wand2 />} busy={busy} onClick={() => create(mix)}>
                Create my website
              </Button>
            </div>
          </div>
          <div className="mixer-stage">
            {html && <Stage html={html} device={device} title="Live preview of your website" />}
            <div className="stage-tools">
              <Segmented label="Preview device" value={device} onChange={setDevice} options={[{ value: 'desktop', label: <Monitor />, title: 'Desktop' }, { value: 'mobile', label: <Smartphone />, title: 'Mobile' }]} />
              <Button size="sm" icon={<Eye />} onClick={() => setPreview(mix)}>
                All pages
              </Button>
            </div>
          </div>
        </div>
      )}
      <PreviewModal t={preview} details={d} onClose={() => setPreview(null)} onUse={create} busy={busy} />
    </div>
  );
}
