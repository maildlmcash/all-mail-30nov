// New website: the design mixer (business details × 5 design reels → live preview) and the full design gallery.
import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { ChevronLeft, ChevronRight, Eye, Lock, LockOpen, Monitor, Shuffle, Smartphone, Sparkles, Wand2 } from 'lucide-react';
import { renderPage, type SiteDoc } from '@aiw/renderer';
import {
  buildSite, COUNTS, FONTS, HEROES, INDUSTRIES, INDUSTRY_MAP, listTemplates, MOODS, PALETTES, STYLES, templateId, templateMeta, TOTAL_TEMPLATES,
  type TemplateMeta, type TemplateRef,
} from '@aiw/templates';
import { post } from '../lib/api';
import { navigate, useTitle } from '../lib/router';
import { useSession } from '../lib/session';
import { num } from '../lib/format';
import { Button, Callout, Field, Modal, PageHead, Segmented, Switch, TextInput, toastError, useData } from '../ui/kit';

type Dim = 'industry' | 'palette' | 'font' | 'style' | 'hero';
const HERO_NAMES: Record<string, string> = { split: 'Text with picture', centered: 'Centred headline', cover: 'Full-width photo', minimal: 'Big type, no photo' };
const MOOD_NAMES: Record<string, string> = { light: 'Light', pastel: 'Pastel', vibrant: 'Vibrant', earthy: 'Earthy', luxury: 'Luxury', dark: 'Dark', minimal: 'Minimal', festive: 'Festive' };
const KIND_NAMES: Record<string, string> = { sans: 'Clean sans', serif: 'Classic serif', display: 'Characterful', devanagari: 'Hindi (Devanagari)' };
const pick = <T,>(a: readonly T[]) => a[Math.floor(Math.random() * a.length)];

/** Loads just the glyphs a preview needs from Google Fonts (tiny requests, nothing for the rest of the dashboard). */
function useGoogleFonts(families: { family: string; weight?: number }[], text: string) {
  const key = families.map((f) => `${f.family}:${f.weight ?? 700}`).sort().join('|');
  useEffect(() => {
    const list = [...new Set(families.filter((f) => f.family && f.family !== 'system').map((f) => `family=${encodeURIComponent(f.family).replace(/%20/g, '+')}:wght@${f.weight ?? 700}`))];
    if (!list.length) return;
    const chars = [...new Set(text + 'AaBbCcDdEeFfGgHhIiJjKkLlMmNnOoPpQqRrSsTtUuVvWwXxYyZz0123456789&.,\'’-')].join('');
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = `https://fonts.googleapis.com/css2?${list.join('&')}&text=${encodeURIComponent(chars)}&display=swap`;
    document.head.appendChild(link);
    return () => link.remove();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
}

/** A miniature of a design drawn from its real palette, heading font, button style and hero layout. */
export function TemplateMock({ t, name }: { t: TemplateMeta; name?: string }) {
  const c = t.colors;
  const st = STYLES.find((s) => s.id === t.style)!.theme;
  const r = Math.min(st.radius, 14);
  const btn: CSSProperties =
    st.buttonStyle === 'outline'
      ? { border: `1.5px solid ${c.primary}`, color: c.primary, borderRadius: r / 2 }
      : st.buttonStyle === 'gradient'
        ? { background: `linear-gradient(135deg, ${c.primary}, ${c.secondary})`, color: '#fff', borderRadius: r / 2 }
        : { background: c.primary, color: '#fff', borderRadius: st.buttonStyle === 'pill' ? 99 : r / 2 };
  const font = (f: string) => (f === 'system' ? 'system-ui' : `'${f}', system-ui`);
  const hero = t.hero;
  const cover = hero === 'cover';
  return (
    <div className={`mock ${hero}`} style={{ background: c.bg, color: c.text, fontFamily: font(t.fonts.body) }} aria-hidden>
      <div className="nav" style={{ background: cover ? 'transparent' : c.bg, color: cover ? '#fff' : c.text, position: cover ? 'relative' : undefined, zIndex: 1 }}>
        <b style={{ fontFamily: font(t.fonts.heading), fontWeight: t.fonts.hwt }}>{name || t.industryName}</b>
        <i />
        <i />
        <i />
      </div>
      <div
        className="hero"
        style={
          cover
            ? { background: `linear-gradient(180deg, rgb(0 0 0 / .15), rgb(0 0 0 / .55)), linear-gradient(135deg, ${c.primary}, ${c.secondary})`, color: '#fff', marginTop: '-14%', paddingTop: '14%' }
            : hero === 'minimal'
              ? { background: c.bg }
              : { background: `linear-gradient(180deg, ${c.surface}, ${c.bg})` }
        }
      >
        <h4 style={{ fontFamily: font(t.fonts.heading), fontWeight: t.fonts.hwt, letterSpacing: t.fonts.kind === 'serif' ? '-.01em' : '-.02em' }}>{t.heroTitle}</h4>
        {hero !== 'minimal' && <p>Fresh ideas for {name || 'your business'}</p>}
        <div className="b">
          <span style={btn}>Get started</span>
        </div>
        {hero === 'split' && <div className="pic" style={{ borderRadius: r, background: `linear-gradient(135deg, ${c.accent}, ${c.primary})` }} />}
      </div>
      <div className="row3" style={{ borderRadius: r / 2 }}>
        {[c.surface, c.surface, c.surface].map((bg, i) => (
          <i key={i} style={{ background: bg, boxShadow: st.shadow !== 'none' ? '0 2px 6px rgb(0 0 0 / .08)' : `inset 0 0 0 1px ${c.muted}33`, borderRadius: r / 2 }} />
        ))}
      </div>
    </div>
  );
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

const renderHome = (site: SiteDoc, slug = '') => renderPage(site, site.pages.find((p) => p.slug === slug) ?? site.pages[0], { mode: 'preview' });

interface Details { name: string; city: string; phone: string; whatsapp: string; ai: boolean }

function PreviewModal({ t, details, onClose, onUse, busy }: { t: TemplateMeta | null; details: Details; onClose: () => void; onUse: (t: TemplateMeta) => void; busy: boolean }) {
  const [slug, setSlug] = useState('');
  const [device, setDevice] = useState<'desktop' | 'mobile'>('desktop');
  const site = useMemo(() => (t ? buildSite(t.id, { name: details.name || `${t.industryName} demo`, city: details.city || 'your city', phone: details.phone, whatsapp: details.whatsapp }) : null), [t, details]);
  useEffect(() => setSlug(''), [t]);
  if (!t || !site) return null;
  return (
    <Modal
      open
      size="xl"
      onClose={onClose}
      title={`${t.industryName} design`}
      footer={
        <>
          <span className="small muted" style={{ marginRight: 'auto' }}>
            {t.paletteName} colours, {FONTS.find((f) => f.id === t.font)?.name} type, {t.styleName.toLowerCase()} style
          </span>
          <Button onClick={onClose}>Keep browsing</Button>
          <Button variant="primary" busy={busy} onClick={() => onUse(t)}>
            Use this design
          </Button>
        </>
      }
    >
      <div className="stack" style={{ height: '100%', gridTemplateRows: 'auto 1fr' }}>
        <div className="row wrap">
          <div className="seg" role="tablist" aria-label="Pages">
            {site.pages.map((p) => (
              <button key={p.id} type="button" role="tab" aria-selected={slug === p.slug} aria-pressed={slug === p.slug} onClick={() => setSlug(p.slug)}>
                {p.title}
              </button>
            ))}
          </div>
          <span className="spacer" />
          <Segmented label="Device" value={device} onChange={setDevice} options={[{ value: 'desktop', label: <Monitor />, title: 'Desktop' }, { value: 'mobile', label: <Smartphone />, title: 'Mobile' }]} />
        </div>
        <div style={{ position: 'relative', minHeight: 420, background: 'var(--panel-2)', borderRadius: 12 }}>
          <Stage html={renderHome(site, slug)} device={device} title={`${t.industryName} design preview`} />
        </div>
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
  const [tab, setTab] = useState<'mix' | 'browse'>('mix');
  const [d, setD] = useState<Details>({ name: '', city: '', phone: '', whatsapp: '', ai: false });
  const [ownerId, setOwnerId] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // ---- the mixer
  const [ref, setRef] = useState<TemplateRef>(() => {
    const ind = pick(INDUSTRIES);
    const pals = PALETTES.filter((p) => ind.moods.includes(p.mood));
    return { industry: ind.id, palette: pick(pals).id, font: pick(ind.fonts), style: pick(STYLES).id, hero: pick(HEROES) };
  });
  const [locks, setLocks] = useState<Record<Dim, boolean>>({ industry: true, palette: false, font: false, style: false, hero: false });
  const [device, setDevice] = useState<'desktop' | 'mobile'>('desktop');
  const ind = INDUSTRY_MAP[ref.industry];
  const t = templateMeta(ref);

  const shuffle = (base: TemplateRef = ref, lk = locks) => {
    const i = INDUSTRY_MAP[base.industry];
    const pals = PALETTES.filter((p) => i.moods.includes(p.mood) && p.id !== base.palette);
    const next: TemplateRef = {
      industry: base.industry,
      palette: lk.palette ? base.palette : pick(pals.length ? pals : PALETTES).id,
      font: lk.font ? base.font : pick(i.fonts.filter((f) => f !== base.font).length ? i.fonts.filter((f) => f !== base.font) : i.fonts),
      style: lk.style ? base.style : pick(STYLES.filter((s) => s.id !== base.style)).id,
      hero: lk.hero ? base.hero : pick(HEROES.filter((h) => h !== base.hero)),
    };
    setRef(next);
  };
  const step = (dim: Dim, dir: 1 | -1) => {
    const lists: Record<Dim, string[]> = { industry: INDUSTRIES.map((x) => x.id), palette: PALETTES.map((x) => x.id), font: FONTS.map((x) => x.id), style: STYLES.map((x) => x.id), hero: [...HEROES] };
    const list = lists[dim];
    const i = list.indexOf(ref[dim] as string);
    const v = list[(i + dir + list.length) % list.length];
    if (dim === 'industry') shuffle({ ...ref, industry: v }, { ...locks, industry: true });
    else setRef({ ...ref, [dim]: v } as TemplateRef);
  };
  const setIndustry = (id: string) => shuffle({ ...ref, industry: id }, locks);

  // Debounced preview so typing the name stays smooth.
  const [html, setHtml] = useState('');
  useEffect(() => {
    const h = setTimeout(() => {
      const site = buildSite(templateId(ref), { name: d.name.trim() || `${ind.name} demo`, city: d.city.trim() || 'your city', phone: d.phone, whatsapp: d.whatsapp });
      setHtml(renderHome(site));
    }, 120);
    return () => clearTimeout(h);
  }, [ref, d.name, d.city, d.phone, d.whatsapp, ind.name]);

  const fontsNeeded = useMemo(() => [{ family: FONTS.find((f) => f.id === ref.font)!.heading, weight: FONTS.find((f) => f.id === ref.font)!.hwt }], [ref.font]);
  useGoogleFonts(fontsNeeded, FONTS.find((f) => f.id === ref.font)!.name);

  // ---- create
  const create = async (tm: TemplateMeta) => {
    if (d.name.trim().length < 2) {
      setError('Enter your business name first. It appears on every page.');
      setTab('mix');
      setPreview(null);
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

  // ---- gallery
  const [filters, setFilters] = useState({ industry: '', mood: '', fontKind: '', style: '', hero: '' });
  const [pages, setPages] = useState(1);
  const [seed] = useState(() => String(Math.floor(Math.random() * 1e6)));
  const results = useMemo(() => {
    const q = { industry: filters.industry || undefined, mood: (filters.mood || undefined) as any, fontKind: filters.fontKind || undefined, style: filters.style || undefined, hero: (filters.hero || undefined) as any, seed };
    const first = listTemplates({ ...q, page: 1, pageSize: 24 });
    const items = [...first.items];
    for (let p = 2; p <= pages; p++) items.push(...listTemplates({ ...q, page: p, pageSize: 24 }).items);
    return { total: first.total, items };
  }, [filters, pages, seed]);
  useEffect(() => setPages(1), [filters]);
  const galleryFonts = useMemo(() => (tab === 'browse' ? results.items.map((x) => ({ family: x.fonts.heading, weight: x.fonts.hwt })) : []), [results, tab]);
  useGoogleFonts(galleryFonts, results.items.map((x) => x.heroTitle + x.industryName).join('') + d.name);
  const [preview, setPreview] = useState<TemplateMeta | null>(null);

  const swatch = (
    <span className="swatches" aria-hidden>
      {[t.colors.primary, t.colors.secondary, t.colors.accent, t.colors.surface].map((c, i) => (
        <i key={i} style={{ background: c }} />
      ))}
    </span>
  );
  const font = FONTS.find((f) => f.id === ref.font)!;
  const groups = [...new Set(INDUSTRIES.map((i) => i.group))];

  return (
    <div className="page wide">
      <PageHead
        title="Create a website"
        sub="Tell us about your business. Every page is written and designed for you, and you can change anything later."
        actions={
          <Segmented
            label="How to start"
            value={tab}
            onChange={setTab}
            options={[
              { value: 'mix', label: 'Build for my business' },
              { value: 'browse', label: 'Browse all designs' },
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

      {tab === 'mix' && (
        <div className="mixer">
          <div className="mixer-controls">
            <TextInput id="biz-name" label="Business name" placeholder="e.g. Sharma Sweets" value={d.name} maxLength={120} onChange={(e) => setD({ ...d, name: e.target.value })} autoFocus />
            <Field label="Type of business">
              {(id) => (
                <select id={id} className="select" value={ref.industry} onChange={(e) => setIndustry(e.target.value)}>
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
            <div className="cols" style={{ '--min': '150px' } as any}>
              <TextInput label="City" placeholder="e.g. Indore" value={d.city} onChange={(e) => setD({ ...d, city: e.target.value })} />
              <TextInput label="Phone" type="tel" placeholder="+91 98765 43210" value={d.phone} onChange={(e) => setD({ ...d, phone: e.target.value })} />
              <TextInput label="WhatsApp" type="tel" placeholder="Same as phone" value={d.whatsapp} onChange={(e) => setD({ ...d, whatsapp: e.target.value })} />
            </div>
            {meta.data?.aiAvailable && (
              <Switch checked={d.ai} onChange={(v) => setD({ ...d, ai: v })} label="Write my page text with AI" help="Tailors headlines and descriptions to your business. Takes a few extra seconds." />
            )}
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

            <div className="stack" style={{ '--gap': '.6rem', marginTop: '.5rem' } as any}>
              <div className="equation" aria-label={`${COUNTS.industries} business types times ${COUNTS.palettes} colour palettes times ${COUNTS.fonts} type pairs times ${COUNTS.styles} styles times ${COUNTS.heroes} layouts equals ${num(TOTAL_TEMPLATES)} designs`}>
                <span>{COUNTS.industries}</span>
                <span className="op">×</span>
                <span>{COUNTS.palettes}</span>
                <span className="op">×</span>
                <span>{COUNTS.fonts}</span>
                <span className="op">×</span>
                <span>{COUNTS.styles}</span>
                <span className="op">×</span>
                <span>{COUNTS.heroes}</span>
                <span className="op">=</span>
                <span className="total">{num(TOTAL_TEMPLATES)}</span>
              </div>
              <p className="small muted">Business types, colour palettes, type pairs, styles and layouts. Lock what you like and shuffle the rest.</p>
            </div>
            <div className="reels">
              <Reel k="Business" value={`${ind.emoji} ${ind.name}`} idx={INDUSTRIES.indexOf(ind)} total={COUNTS.industries} locked={locks.industry} onPrev={() => step('industry', -1)} onNext={() => step('industry', 1)} onLock={() => setLocks({ ...locks, industry: !locks.industry })} />
              <Reel k="Colours" swatch={swatch} value={t.paletteName} idx={PALETTES.findIndex((p) => p.id === ref.palette)} total={COUNTS.palettes} locked={locks.palette} onPrev={() => step('palette', -1)} onNext={() => step('palette', 1)} onLock={() => setLocks({ ...locks, palette: !locks.palette })} />
              <Reel k="Type" value={<span style={{ fontFamily: `'${font.heading}', var(--f-ui)`, fontWeight: font.hwt }}>{font.name}</span>} idx={FONTS.indexOf(font)} total={COUNTS.fonts} locked={locks.font} onPrev={() => step('font', -1)} onNext={() => step('font', 1)} onLock={() => setLocks({ ...locks, font: !locks.font })} />
              <Reel k="Style" value={t.styleName} idx={STYLES.findIndex((s) => s.id === ref.style)} total={COUNTS.styles} locked={locks.style} onPrev={() => step('style', -1)} onNext={() => step('style', 1)} onLock={() => setLocks({ ...locks, style: !locks.style })} />
              <Reel k="Layout" value={HERO_NAMES[ref.hero]} idx={HEROES.indexOf(ref.hero)} total={COUNTS.heroes} locked={locks.hero} onPrev={() => step('hero', -1)} onNext={() => step('hero', 1)} onLock={() => setLocks({ ...locks, hero: !locks.hero })} />
            </div>
            <div className="row wrap">
              <Button icon={<Shuffle />} onClick={() => shuffle()}>
                Shuffle design
              </Button>
              <span className="spacer" />
              <Button variant="primary" size="lg" icon={d.ai ? <Sparkles /> : <Wand2 />} busy={busy} onClick={() => create(t)}>
                Create my website
              </Button>
            </div>
            {user?.role === 'user' && limits && <p className="tiny muted">Your plan includes {limits.sites} website{limits.sites === 1 ? '' : 's'} with up to {limits.pages} pages each.</p>}
          </div>
          <div className="mixer-stage">
            {html && <Stage html={html} device={device} title="Live preview of your website" />}
            <div className="stage-tools">
              <Segmented label="Preview device" value={device} onChange={setDevice} options={[{ value: 'desktop', label: <Monitor />, title: 'Desktop' }, { value: 'mobile', label: <Smartphone />, title: 'Mobile' }]} />
              <Button size="sm" icon={<Eye />} onClick={() => setPreview(t)}>
                All pages
              </Button>
            </div>
          </div>
        </div>
      )}

      {tab === 'browse' && (
        <div className="stack" style={{ '--gap': '1.25rem' } as any}>
          <div className="row wrap" style={{ '--gap': '.6rem' } as any}>
            <select className="select" style={{ width: 'auto' }} aria-label="Business type" value={filters.industry} onChange={(e) => setFilters({ ...filters, industry: e.target.value })}>
              <option value="">All business types</option>
              {INDUSTRIES.map((i) => (
                <option key={i.id} value={i.id}>
                  {i.name}
                </option>
              ))}
            </select>
            <select className="select" style={{ width: 'auto' }} aria-label="Colour mood" value={filters.mood} onChange={(e) => setFilters({ ...filters, mood: e.target.value })}>
              <option value="">Any colours</option>
              {MOODS.map((m) => (
                <option key={m} value={m}>
                  {MOOD_NAMES[m]}
                </option>
              ))}
            </select>
            <select className="select" style={{ width: 'auto' }} aria-label="Type style" value={filters.fontKind} onChange={(e) => setFilters({ ...filters, fontKind: e.target.value })}>
              <option value="">Any type</option>
              {Object.entries(KIND_NAMES).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
            <select className="select" style={{ width: 'auto' }} aria-label="Style" value={filters.style} onChange={(e) => setFilters({ ...filters, style: e.target.value })}>
              <option value="">Any style</option>
              {STYLES.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
            <select className="select" style={{ width: 'auto' }} aria-label="Layout" value={filters.hero} onChange={(e) => setFilters({ ...filters, hero: e.target.value })}>
              <option value="">Any layout</option>
              {HEROES.map((h) => (
                <option key={h} value={h}>
                  {HERO_NAMES[h]}
                </option>
              ))}
            </select>
            <span className="small muted">{num(results.total)} designs</span>
          </div>
          <div className="tpl-grid">
            {results.items.map((x) => (
              <button key={x.id} type="button" className="tpl" onClick={() => setPreview(x)} aria-label={`Preview ${x.industryName} design with ${x.paletteName} colours`}>
                <div className="art">
                  <TemplateMock t={x} name={d.name} />
                </div>
                <div className="meta">
                  <b>
                    {x.emoji} {x.industryName}
                  </b>
                  <span>
                    {x.paletteName} colours, {FONTS.find((f) => f.id === x.font)?.name}, {x.styleName.toLowerCase()}
                  </span>
                </div>
              </button>
            ))}
          </div>
          {results.items.length < results.total && (
            <div>
              <Button onClick={() => setPages(pages + 1)}>Show 24 more</Button>
            </div>
          )}
        </div>
      )}
      <PreviewModal t={preview} details={d} onClose={() => setPreview(null)} onUse={create} busy={busy} />
    </div>
  );
}
