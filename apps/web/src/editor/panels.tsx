// Editor side panels: layers, block library, pages, design, site settings and the block inspector.
import { useEffect, useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, Copy, Eye, EyeOff, FilePlus2, Home, Lock, Settings2, Trash2, X } from 'lucide-react';
import { BLOCKS, BLOCK_TYPES, PLUGINS, type Block, type BlockStyle, type SiteDoc, type Theme } from '@aiw/renderer';
import { applyDesign, FONTS, PALETTES, STYLES } from '@aiw/templates';
import type { Limits } from '../lib/session';
import { Button, Callout, ColorInput, Field, SelectInput, Switch, TextArea, TextInput } from '../ui/kit';
import { FieldEditor, ImageInput, type FieldCtx } from './fields';
import { addBlock, addPage, blockHint, blockName, duplicateBlock, duplicatePage, moveBlock, pageOf, removeBlock, sampleWhat, setProp, setStyle, uniqueSlug } from './ops';

export type Change = (fn: (d: SiteDoc) => void, key?: string) => void;

// ---------------------------------------------------------------- layers
export function LayersPanel({ doc, pageId, sel, onSelect, change }: { doc: SiteDoc; pageId: string; sel: string | null; onSelect: (id: string | null) => void; change: Change }) {
  const page = pageOf(doc, pageId);
  const [drag, setDrag] = useState<string | null>(null);
  const [drop, setDrop] = useState<{ id: string; after: boolean } | null>(null);
  return (
    <div className="pane-body">
      <p className="small muted">Sections on “{page.title}”, top to bottom. Drag to reorder or click to edit.</p>
      {page.blocks.length === 0 && <Callout>This page is empty. Add a section from the library.</Callout>}
      <div className="layers" role="list">
        {page.blocks.map((b, i) => {
          const hidden = (b.style?.hideOn ?? []).length === 3;
          return (
            <div
              key={b.id}
              role="listitem"
              className={`layer${drag === b.id ? ' dragging' : ''}${drop?.id === b.id ? (drop.after ? ' drop-after' : ' drop-before') : ''}`}
              aria-current={sel === b.id}
              draggable
              tabIndex={0}
              onClick={() => onSelect(b.id)}
              onKeyDown={(e) => e.key === 'Enter' && onSelect(b.id)}
              onDragStart={(e) => {
                setDrag(b.id);
                e.dataTransfer.effectAllowed = 'move';
                e.dataTransfer.setData('text/plain', b.id);
              }}
              onDragEnd={() => (setDrag(null), setDrop(null))}
              onDragOver={(e) => {
                e.preventDefault();
                const r = e.currentTarget.getBoundingClientRect();
                setDrop({ id: b.id, after: e.clientY > r.top + r.height / 2 });
              }}
              onDrop={(e) => {
                e.preventDefault();
                const id = e.dataTransfer.getData('text/plain') || drag;
                if (id && id !== b.id) change((d) => moveBlock(d, pageId, id, i + (drop?.after ? 1 : 0)));
                setDrag(null);
                setDrop(null);
              }}
            >
              <span className="ic" aria-hidden>
                {BLOCKS[b.type]?.icon ?? '▫'}
              </span>
              <span className="nm">
                <span className="ellipsis" style={{ display: 'block', opacity: hidden ? 0.5 : 1 }}>
                  {blockName(b)}
                </span>
                <small className="ellipsis">{b.props?.sample === true ? <span className="sample-tag">Sample · hidden on live site</span> : blockHint(b) || ' '}</small>
              </span>
              <span className="acts">
                <button type="button" className="mini" aria-label="Move up" disabled={i === 0} onClick={(e) => (e.stopPropagation(), change((d) => moveBlock(d, pageId, b.id, i - 1)))}>
                  <ArrowUp />
                </button>
                <button type="button" className="mini" aria-label="Move down" disabled={i === page.blocks.length - 1} onClick={(e) => (e.stopPropagation(), change((d) => moveBlock(d, pageId, b.id, i + 2)))}>
                  <ArrowDown />
                </button>
                <button type="button" className="mini" aria-label={hidden ? 'Show section' : 'Hide section'} onClick={(e) => (e.stopPropagation(), change((d) => setStyle(d, pageId, b.id, 'hideOn', hidden ? [] : ['mobile', 'tablet', 'desktop'])))}>
                  {hidden ? <EyeOff /> : <Eye />}
                </button>
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- block library
export function AddPanel({ pageId, sel, change, onAdded }: { pageId: string; sel: string | null; change: Change; onAdded: (id: string) => void }) {
  const [q, setQ] = useState('');
  const cats = useMemo(() => {
    const m = new Map<string, typeof BLOCK_TYPES>();
    for (const t of BLOCK_TYPES) {
      const def = BLOCKS[t];
      if (q && !`${def.name} ${def.description} ${def.category}`.toLowerCase().includes(q.toLowerCase())) continue;
      m.set(def.category, [...(m.get(def.category) ?? []), t]);
    }
    return [...m];
  }, [q]);
  return (
    <div className="pane-body">
      <input className="input input-sm" type="search" placeholder="Search sections" aria-label="Search sections" value={q} onChange={(e) => setQ(e.target.value)} />
      <p className="small muted">{sel ? 'New sections are added below the selected one.' : 'New sections are added above the footer.'}</p>
      <div className="lib">
        {cats.map(([cat, types]) => (
          <div className="lib-cat" key={cat}>
            <h3>{cat}</h3>
            {types.map((t) => (
              <button
                key={t}
                type="button"
                className="lib-item"
                onClick={() => {
                  let id = '';
                  change((d) => {
                    id = addBlock(d, pageId, t, sel);
                  });
                  onAdded(id);
                }}
              >
                <span className="ic" aria-hidden>
                  {BLOCKS[t].icon}
                </span>
                <span>
                  <b>{BLOCKS[t].name}</b>
                  <span>{BLOCKS[t].description}</span>
                </span>
              </button>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- pages
const PAGE_KINDS = [
  ['blank', 'Blank'],
  ['about', 'About'],
  ['services', 'Services'],
  ['gallery', 'Gallery'],
  ['pricing', 'Pricing'],
  ['faq', 'Questions'],
  ['contact', 'Contact'],
] as const;

export function PagesPanel({ doc, pageId, onPage, change, limits }: { doc: SiteDoc; pageId: string; onPage: (id: string) => void; change: Change; limits: Limits | null }) {
  const [title, setTitle] = useState('');
  const [kind, setKind] = useState<(typeof PAGE_KINDS)[number][0]>('blank');
  const [edit, setEdit] = useState<string | null>(null);
  const max = limits?.pages ?? 50;
  const full = doc.pages.length >= max;
  return (
    <div className="pane-body">
      <div className="layers" role="list">
        {doc.pages.map((p, i) => (
          <div key={p.id} role="listitem" className="stack" style={{ '--gap': 0 } as any}>
            <div className="layer" aria-current={p.id === pageId} tabIndex={0} onClick={() => onPage(p.id)} onKeyDown={(e) => e.key === 'Enter' && onPage(p.id)}>
              <span className="ic" aria-hidden>
                {p.slug === '' ? <Home size={16} /> : '📄'}
              </span>
              <span className="nm">
                <span className="ellipsis" style={{ display: 'block' }}>
                  {p.title}
                </span>
                <small className="ellipsis">/{p.slug}{p.inNav === false ? ' (not in menu)' : ''}</small>
              </span>
              <span className="acts">
                <button type="button" className="mini" aria-label={`Page settings for ${p.title}`} aria-expanded={edit === p.id} onClick={(e) => (e.stopPropagation(), setEdit(edit === p.id ? null : p.id))}>
                  <Settings2 />
                </button>
              </span>
            </div>
            {edit === p.id && (
              <div className="stack" style={{ '--gap': '.75rem', padding: '.75rem', border: '1px solid var(--line)', borderTop: 0, borderRadius: '0 0 var(--r-s) var(--r-s)', background: 'var(--panel-2)' } as any}>
                <TextInput label="Page name" value={p.title} maxLength={80} onChange={(e) => change((d) => void (pageOf(d, p.id).title = e.target.value), `${p.id}.title`)} />
                {p.slug !== '' && (
                  <TextInput
                    label="Address"
                    value={p.slug}
                    help={`Visitors open it at /${p.slug}`}
                    onChange={(e) => change((d) => void (pageOf(d, p.id).slug = e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '-').slice(0, 60)), `${p.id}.slug`)}
                    onBlur={() => change((d) => void (pageOf(d, p.id).slug = uniqueSlug(d, pageOf(d, p.id).slug || pageOf(d, p.id).title, p.id)))}
                  />
                )}
                <Switch checked={p.inNav !== false} onChange={(v) => change((d) => void (pageOf(d, p.id).inNav = v))} label="Show in the menu" />
                <TextInput label="Google title" value={p.seo?.title ?? ''} maxLength={70} help={`${(p.seo?.title ?? '').length}/60 characters. Leave empty to use the page name.`} onChange={(e) => change((d) => void (pageOf(d, p.id).seo = { ...pageOf(d, p.id).seo, title: e.target.value }), `${p.id}.seo.t`)} />
                <TextArea label="Google description" rows={3} value={p.seo?.description ?? ''} maxLength={320} help={`${(p.seo?.description ?? '').length}/155 characters shown in search results.`} onChange={(e) => change((d) => void (pageOf(d, p.id).seo = { ...pageOf(d, p.id).seo, description: e.target.value }), `${p.id}.seo.d`)} />
                <Switch checked={!!p.seo?.noindex} onChange={(v) => change((d) => void (pageOf(d, p.id).seo = { ...pageOf(d, p.id).seo, noindex: v }))} label="Hide from Google" help="For thank-you pages or private offers." />
                <div className="row wrap">
                  <Button size="sm" icon={<ArrowUp />} disabled={i === 0} onClick={() => change((d) => void d.pages.splice(i - 1, 0, d.pages.splice(i, 1)[0]))}>
                    Up
                  </Button>
                  <Button size="sm" icon={<ArrowDown />} disabled={i === doc.pages.length - 1} onClick={() => change((d) => void d.pages.splice(i + 1, 0, d.pages.splice(i, 1)[0]))}>
                    Down
                  </Button>
                  <Button size="sm" icon={<Copy />} disabled={full} onClick={() => change((d) => onPage(duplicatePage(d, p.id)))}>
                    Duplicate
                  </Button>
                  {p.slug !== '' && (
                    <Button
                      size="sm"
                      variant="danger"
                      icon={<Trash2 />}
                      onClick={() => {
                        if (p.id === pageId) onPage((doc.pages.find((x) => x.slug === '') ?? doc.pages[0]).id);
                        change((d) => void (d.pages = d.pages.filter((x) => x.id !== p.id)));
                      }}
                    >
                      Delete
                    </Button>
                  )}
                </div>
              </div>
            )}
          </div>
        ))}
      </div>
      <form
        className="stack"
        style={{ '--gap': '.6rem', paddingTop: '.5rem', borderTop: '1px solid var(--line-2)' } as any}
        onSubmit={(e) => {
          e.preventDefault();
          if (!title.trim() || full) return;
          let id = '';
          change((d) => {
            id = addPage(d, title.trim(), kind);
          });
          onPage(id);
          setTitle('');
        }}
      >
        <h3 className="small" style={{ color: 'var(--muted)' }}>
          Add a page
        </h3>
        <input className="input input-sm" placeholder="Page name, e.g. Our menu" aria-label="New page name" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={80} />
        <div className="chips" role="group" aria-label="Start from">
          {PAGE_KINDS.map(([k, l]) => (
            <button key={k} type="button" className="chip" aria-pressed={kind === k} onClick={() => setKind(k)}>
              {l}
            </button>
          ))}
        </div>
        <Button type="submit" size="sm" icon={<FilePlus2 />} disabled={!title.trim() || full}>
          Add page
        </Button>
        {full && <p className="tiny muted">Your plan allows {max} pages per website.</p>}
      </form>
    </div>
  );
}

// ---------------------------------------------------------------- design
function useSpecimenFonts(enabled: boolean) {
  useEffect(() => {
    if (!enabled) return;
    const fams = [...new Set(FONTS.map((f) => `family=${encodeURIComponent(f.heading).replace(/%20/g, '+')}${f.hw ? `:wght@${f.hwt}` : ''}`))];
    const text = [...new Set(FONTS.map((f) => f.name).join('') + 'Aa')].join('');
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = `https://fonts.googleapis.com/css2?${fams.join('&')}&text=${encodeURIComponent(text)}&display=swap`;
    document.head.appendChild(link);
    return () => link.remove();
  }, [enabled]);
}

export function DesignPanel({ doc, change }: { doc: SiteDoc; change: Change }) {
  const th = doc.theme;
  useSpecimenFonts(true);
  const setTheme = (patch: Partial<Theme>, key?: string) => change((d) => void Object.assign(d.theme, patch), key);
  const apply = (o: { palette?: string; font?: string; style?: string }) => change((d) => void Object.assign(d, applyDesign(d, o)));
  const activePal = PALETTES.find((p) => Object.entries(p.colors).every(([k, v]) => (th.colors as any)[k]?.toLowerCase() === v.toLowerCase()))?.id;
  const activeFont = FONTS.find((f) => f.heading === th.fonts.heading && f.body === th.fonts.body)?.id;
  return (
    <div>
      <div className="pane-group">
        <h3>Colour palettes</h3>
        <div className="pal-grid">
          {PALETTES.map((p) => (
            <button key={p.id} type="button" className="pal" aria-pressed={activePal === p.id} onClick={() => apply({ palette: p.id })} title={p.name}>
              <span className="swatches" aria-hidden>
                {[p.colors.primary, p.colors.secondary, p.colors.accent, p.colors.bg].map((c, i) => (
                  <i key={i} style={{ background: c }} />
                ))}
              </span>
              <span>{p.name}</span>
            </button>
          ))}
        </div>
      </div>
      <div className="pane-group">
        <h3>Your colours</h3>
        <div className="cols" style={{ '--min': '120px', gap: '.6rem' } as any}>
          {(
            [
              ['primary', 'Main'],
              ['secondary', 'Second'],
              ['accent', 'Highlight'],
              ['bg', 'Background'],
              ['surface', 'Panels'],
              ['text', 'Text'],
              ['muted', 'Soft text'],
            ] as const
          ).map(([k, l]) => (
            <ColorInput key={k} label={l} value={th.colors[k]} onChange={(v) => setTheme({ colors: { ...th.colors, [k]: v } }, `c.${k}`)} />
          ))}
        </div>
        <p className="tiny muted">Text on buttons and coloured sections switches between dark and light automatically to stay readable.</p>
      </div>
      <div className="pane-group">
        <h3>Fonts</h3>
        <div className="font-list">
          {FONTS.map((f) => (
            <button key={f.id} type="button" className="font-opt" aria-pressed={activeFont === f.id} onClick={() => apply({ font: f.id })}>
              <b style={{ fontFamily: `'${f.heading}', var(--f-ui)`, fontWeight: f.hwt }}>{f.name}</b>
              <span>{f.kind === 'devanagari' ? 'Hindi + English' : f.kind}</span>
            </button>
          ))}
        </div>
      </div>
      <div className="pane-group">
        <h3>Style</h3>
        <div className="chips">
          {STYLES.map((s) => (
            <button key={s.id} type="button" className="chip" onClick={() => apply({ style: s.id })}>
              {s.name}
            </button>
          ))}
        </div>
        <Field label={`Corner roundness (${th.radius}px)`}>{(id) => <input id={id} className="range" type="range" min={0} max={40} value={th.radius} onChange={(e) => setTheme({ radius: Number(e.target.value) }, 'radius')} />}</Field>
        <SelectInput label="Spacing" value={th.spacing} onChange={(e) => setTheme({ spacing: e.target.value as Theme['spacing'] })} options={[{ value: 'compact', label: 'Compact' }, { value: 'cozy', label: 'Comfortable' }, { value: 'airy', label: 'Airy' }]} />
        <SelectInput label="Buttons" value={th.buttonStyle} onChange={(e) => setTheme({ buttonStyle: e.target.value as Theme['buttonStyle'] })} options={[{ value: 'solid', label: 'Solid' }, { value: 'outline', label: 'Outline' }, { value: 'pill', label: 'Pill' }, { value: 'gradient', label: 'Gradient' }]} />
        <SelectInput label="Shadows" value={th.shadow} onChange={(e) => setTheme({ shadow: e.target.value as Theme['shadow'] })} options={[{ value: 'none', label: 'None' }, { value: 'soft', label: 'Soft' }, { value: 'bold', label: 'Bold' }]} />
        <SelectInput label="Light or dark" value={th.mode} onChange={(e) => setTheme({ mode: e.target.value as Theme['mode'] })} options={[{ value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }, { value: 'auto', label: "Follow the visitor's device" }]} />
        <SelectInput label="Animation" value={th.anim} onChange={(e) => setTheme({ anim: e.target.value as Theme['anim'] })} options={[{ value: 'none', label: 'None' }, { value: 'subtle', label: 'Subtle' }, { value: 'lively', label: 'Lively' }]} />
        <Switch checked={!!th.glass} onChange={(v) => setTheme({ glass: v })} label="Frosted glass panels" />
        <p className="tiny muted">Animations switch off for visitors who ask their device to reduce motion.</p>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- site settings
const MASK = '••••••';
const SOCIAL = ['instagram', 'facebook', 'youtube', 'linkedin', 'x', 'google'] as const;

export function SettingsPanel({ doc, change, ctx, limits }: { doc: SiteDoc; change: Change; ctx: FieldCtx; limits: Limits | null }) {
  const b = doc.business;
  const s = doc.settings;
  const [tab, setTab] = useState<'business' | 'seo' | 'apps' | 'code' | 'app'>('business');
  const setBiz = (k: string, v: string) => change((d) => void ((d.business as any)[k] = v), `biz.${k}`);
  const setSet = (fn: (st: SiteDoc['settings']) => void, key?: string) => change((d) => fn(d.settings), key);
  const cats = [...new Set(PLUGINS.map((p) => p.category))];
  return (
    <div>
      <div className="tabs" style={{ margin: 0, padding: '0 .5rem' }} role="tablist">
        {(
          [
            ['business', 'Business'],
            ['seo', 'Google'],
            ['apps', 'Apps'],
            ['app', 'Install'],
            ['code', 'Code'],
          ] as const
        ).map(([k, l]) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)}>
            {l}
          </button>
        ))}
      </div>
      {tab === 'business' && (
        <div className="pane-body">
          <p className="small muted">Used across your pages, the contact section, the footer and Google results.</p>
          <TextInput label="Business name" value={b.name} onChange={(e) => setBiz('name', e.target.value)} />
          <TextInput label="Tagline" value={b.tagline ?? ''} onChange={(e) => setBiz('tagline', e.target.value)} />
          <ImageInput label="Logo" value={b.logo ?? ''} onChange={(v) => setBiz('logo', v)} siteId={ctx.siteId} />
          <TextInput label="Phone" type="tel" value={b.phone ?? ''} onChange={(e) => setBiz('phone', e.target.value)} />
          <TextInput label="WhatsApp" type="tel" value={b.whatsapp ?? ''} help="Adds a chat button to your site when the WhatsApp app is on." onChange={(e) => setBiz('whatsapp', e.target.value)} />
          <TextInput label="Email" type="email" value={b.email ?? ''} onChange={(e) => setBiz('email', e.target.value)} />
          <TextArea label="Address" rows={2} value={b.address ?? ''} onChange={(e) => setBiz('address', e.target.value)} />
          <TextInput label="City" value={b.city ?? ''} onChange={(e) => setBiz('city', e.target.value)} />
          <TextInput label="Opening hours" placeholder="Mon–Sat 10am–8pm" value={b.hours ?? ''} onChange={(e) => setBiz('hours', e.target.value)} />
          <SelectInput label="Currency for prices" value={b.currency ?? 'INR'} onChange={(e) => setBiz('currency', e.target.value)} options={['INR', 'USD', 'EUR', 'GBP', 'AED', 'SGD', 'AUD', 'CAD', 'NPR', 'LKR', 'BDT'].map((c) => ({ value: c, label: c }))} />
          {SOCIAL.map((k) => (
            <TextInput key={k} label={k === 'x' ? 'X (Twitter)' : k === 'google' ? 'Google Business profile' : k[0].toUpperCase() + k.slice(1)} placeholder="https://…" value={b.social?.[k] ?? ''} onChange={(e) => change((d) => void (d.business.social = { ...(d.business.social ?? {}), [k]: e.target.value }), `soc.${k}`)} />
          ))}
        </div>
      )}
      {tab === 'seo' && (
        <div className="pane-body">
          <p className="small muted">How your website appears on Google and when shared on WhatsApp or social media. Each page also has its own title and description in Pages.</p>
          <TextInput label="Site title" value={s.seo?.siteTitle ?? ''} placeholder={b.name} onChange={(e) => setSet((st) => void (st.seo = { ...st.seo, siteTitle: e.target.value }), 'seo.t')} />
          <TextArea label="Default description" rows={3} value={s.seo?.defaultDescription ?? ''} help={`${(s.seo?.defaultDescription ?? '').length}/155 characters`} onChange={(e) => setSet((st) => void (st.seo = { ...st.seo, defaultDescription: e.target.value }), 'seo.d')} />
          <ImageInput label="Share image" help="Shown in link previews. 1200 × 630 works best." value={s.seo?.ogImage ?? ''} onChange={(v) => setSet((st) => void (st.seo = { ...st.seo, ogImage: v }))} siteId={ctx.siteId} />
          <SelectInput label="Language" value={s.lang} onChange={(e) => setSet((st) => void (st.lang = e.target.value))} options={[['en', 'English'], ['hi', 'हिन्दी (Hindi)'], ['mr', 'मराठी (Marathi)'], ['gu', 'ગુજરાતી (Gujarati)'], ['bn', 'বাংলা (Bengali)'], ['ta', 'தமிழ் (Tamil)'], ['te', 'తెలుగు (Telugu)'], ['kn', 'ಕನ್ನಡ (Kannada)'], ['ml', 'മലയാളം (Malayalam)'], ['pa', 'ਪੰਜਾਬੀ (Punjabi)'], ['ur', 'اردو (Urdu)']].map(([value, label]) => ({ value, label }))} />
          <ImageInput label="Browser tab icon" help="Square image. Leave empty for an icon made from your first letter." value={s.favicon ?? ''} onChange={(v) => setSet((st) => void (st.favicon = v))} siteId={ctx.siteId} />
          <Switch
            checked={!s.branding?.hideBadge}
            disabled={!limits?.removeBadge}
            onChange={(v) => setSet((st) => void (st.branding = { ...st.branding, hideBadge: !v }))}
            label="Show the small “Made with” badge"
            help={limits?.removeBadge ? undefined : 'Paid plans can remove it.'}
          />
        </div>
      )}
      {tab === 'apps' && (
        <div className="pane-body">
          <p className="small muted">Switch on the tools you use. Codes are checked before they go live and each app gets only the network access it needs.</p>
          {cats.map((cat) => (
            <div key={cat} className="stack" style={{ '--gap': '.6rem' } as any}>
              <h3 className="small" style={{ color: 'var(--muted)' }}>
                {cat}
              </h3>
              {PLUGINS.filter((p) => p.category === cat).map((p) => {
                const cfg = s.plugins?.[p.id] ?? {};
                const on = !!cfg.enabled;
                const setCfg = (k: string, v: unknown) => setSet((st) => void (st.plugins = { ...(st.plugins ?? {}), [p.id]: { ...(st.plugins?.[p.id] ?? {}), [k]: v } }), `pl.${p.id}.${k}`);
                return (
                  <div key={p.id} className="panel" style={{ padding: '.75rem', borderRadius: 'var(--r-m)' }}>
                    <Switch
                      checked={on}
                      onChange={(v) => setCfg('enabled', v)}
                      label={
                        <>
                          <span aria-hidden>{p.icon}</span> {p.name}
                        </>
                      }
                      help={p.description}
                    />
                    {on && (
                      <div className="stack" style={{ '--gap': '.6rem', marginTop: '.75rem' } as any}>
                        {p.fields.map((f) =>
                          f.type === 'select' ? (
                            <SelectInput key={f.key} label={f.label} value={cfg[f.key] ?? f.options?.[0] ?? ''} onChange={(e) => setCfg(f.key, e.target.value)} options={(f.options ?? []).map((o) => ({ value: o, label: o }))} />
                          ) : f.type === 'textarea' ? (
                            <TextArea key={f.key} label={f.label} rows={3} value={cfg[f.key] ?? ''} placeholder={f.placeholder} onChange={(e) => setCfg(f.key, e.target.value)} />
                          ) : (
                            <TextInput
                              key={f.key}
                              label={
                                <>
                                  {f.label} {f.secret && <Lock size={12} style={{ display: 'inline' }} aria-label="stored encrypted" />}
                                </>
                              }
                              type={f.secret ? 'password' : 'text'}
                              autoComplete="off"
                              value={cfg[f.key] === MASK ? '' : cfg[f.key] ?? ''}
                              placeholder={cfg[f.key] === MASK ? 'Saved. Type to replace.' : f.placeholder}
                              help={f.secret ? 'Stored encrypted. Never shown again or sent to visitors.' : undefined}
                              onChange={(e) => setCfg(f.key, e.target.value)}
                            />
                          ),
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      )}
      {tab === 'app' && (
        <div className="pane-body">
          <Switch
            checked={!!s.actionBar?.enabled}
            onChange={(v) => setSet((st) => void (st.actionBar = { enabled: v, bookText: st.actionBar?.bookText || 'Book now', bookLink: st.actionBar?.bookLink || '/contact' }))}
            label="Quick action bar on phones"
            help="A bar fixed to the bottom of the screen with Call, WhatsApp and your main button. Uses the phone and WhatsApp numbers from Business details."
          />
          {s.actionBar?.enabled && (
            <>
              <TextInput label="Main button text" maxLength={30} value={s.actionBar?.bookText ?? ''} placeholder="Book now" onChange={(e) => setSet((st) => void (st.actionBar = { ...(st.actionBar ?? { enabled: true }), bookText: e.target.value }), 'ab.t')} />
              <TextInput label="Main button link" value={s.actionBar?.bookLink ?? ''} placeholder="/contact" onChange={(e) => setSet((st) => void (st.actionBar = { ...(st.actionBar ?? { enabled: true }), bookLink: e.target.value }), 'ab.l')} />
            </>
          )}
          <hr className="sep" />
          <p className="small muted">Visitors can install your website on their phone’s home screen. It opens full-screen and works offline with a simple fallback page.</p>
          <Switch checked={s.pwa?.enabled !== false} onChange={(v) => setSet((st) => void (st.pwa = { ...(st.pwa ?? { enabled: true }), enabled: v }))} label="Allow installing as an app" />
          <TextInput label="App name" value={s.pwa?.name ?? ''} placeholder={b.name} onChange={(e) => setSet((st) => void (st.pwa = { ...(st.pwa ?? { enabled: true }), name: e.target.value }), 'pwa.n')} />
          <TextInput label="Short name" help="Shown under the icon. 12 characters or fewer." maxLength={24} value={s.pwa?.shortName ?? ''} onChange={(e) => setSet((st) => void (st.pwa = { ...(st.pwa ?? { enabled: true }), shortName: e.target.value }), 'pwa.s')} />
          <Callout>Store apps for Android and iOS are prepared from the website’s Mobile app tab.</Callout>
        </div>
      )}
      {tab === 'code' && (
        <div className="pane-body">
          <TextArea label="Extra CSS" code value={s.customCode?.css ?? ''} placeholder=".hero h1 { letter-spacing: -0.03em; }" onChange={(e) => setSet((st) => void (st.customCode = { ...st.customCode, css: e.target.value }), 'code.css')} help="Applies to every page, in the editor too." />
          {limits?.customCode ? (
            <>
              <TextArea label="Code in <head>" code value={s.customCode?.head ?? ''} onChange={(e) => setSet((st) => void (st.customCode = { ...st.customCode, head: e.target.value }), 'code.head')} help="Runs only on the published site, never in the editor." />
              <TextArea label="Code before </body>" code value={s.customCode?.bodyEnd ?? ''} onChange={(e) => setSet((st) => void (st.customCode = { ...st.customCode, bodyEnd: e.target.value }), 'code.body')} />
              <Callout tone="warn">Scripts you add here relax your site’s script protection. Only paste code from providers you trust.</Callout>
            </>
          ) : (
            <Callout title="Scripts and HTML need a paid plan">Your own &lt;head&gt; and &lt;body&gt; code and HTML sections are part of paid plans. Extra CSS works on every plan.</Callout>
          )}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- inspector (selected section)
const DEVICES = [
  ['mobile', 'Phones'],
  ['tablet', 'Tablets'],
  ['desktop', 'Computers'],
] as const;

export function Inspector({ block, pageId, change, ctx, onClose, onSelect, limits }: { block: Block; pageId: string; change: Change; ctx: FieldCtx; onClose: () => void; onSelect: (id: string | null) => void; limits: Limits | null }) {
  const def = BLOCKS[block.type];
  const st: BlockStyle = block.style ?? {};
  const [tab, setTab] = useState<'content' | 'style'>('content');
  useEffect(() => setTab('content'), [block.id]);
  if (!def) return null;
  const set = (key: string, v: unknown) => change((d) => setProp(d, pageId, block.id, key, v), `${block.id}.${key}`);
  const sty = (key: keyof BlockStyle, v: unknown) => change((d) => setStyle(d, pageId, block.id, key, v), `${block.id}.s.${key}`);
  return (
    <div>
      <div className="pane-head">
        <span aria-hidden style={{ fontSize: '1.1rem' }}>
          {def.icon}
        </span>
        <h2 className="ellipsis" style={{ flex: 1 }}>
          {def.name}
        </h2>
        <button type="button" className="mini" aria-label="Duplicate section" title="Duplicate (Ctrl+D)" onClick={() => change((d) => onSelect(duplicateBlock(d, pageId, block.id)))}>
          <Copy />
        </button>
        <button
          type="button"
          className="mini"
          aria-label="Delete section"
          title="Delete (Del)"
          onClick={() => {
            onSelect(null);
            change((d) => removeBlock(d, pageId, block.id));
          }}
        >
          <Trash2 />
        </button>
        <button type="button" className="mini" aria-label="Close" onClick={onClose}>
          <X />
        </button>
      </div>
      <div className="tabs" style={{ margin: 0, padding: '0 .5rem' }} role="tablist">
        <button type="button" role="tab" aria-selected={tab === 'content'} onClick={() => setTab('content')}>
          Content
        </button>
        <button type="button" role="tab" aria-selected={tab === 'style'} onClick={() => setTab('style')}>
          Look
        </button>
      </div>
      {tab === 'content' ? (
        <div className="pane-body">
          {block.props.sample === true && (
            <Callout tone="warn" title={`Sample ${sampleWhat(block)}`}>
              <p style={{ margin: '0 0 .6rem' }}>
                The template filled this section with example {sampleWhat(block)}. It stays hidden on your live site until you replace them with your own and confirm. Never publish reviews or numbers that are not real.
              </p>
              <Button size="sm" variant="primary" onClick={() => set('sample', false)}>
                These are real: show on my live site
              </Button>
            </Callout>
          )}
          {block.type === 'hero' && block.props.trustSample === true && (block.props.trust ?? []).length > 0 && (
            <Callout tone="warn" title="Sample numbers under the headline">
              <p style={{ margin: '0 0 .6rem' }}>The numbers below the buttons are examples. They stay hidden on your live site until you change them to your own and confirm.</p>
              <Button size="sm" variant="primary" onClick={() => set('trustSample', false)}>
                These are real: show on my live site
              </Button>
            </Callout>
          )}
          {block.type === 'html' && !limits?.customCode && <Callout tone="warn">HTML sections are published only on paid plans.</Callout>}
          {def.fields.map((f) => (
            <FieldEditor key={f.key} field={f} value={block.props[f.key]} onChange={(v) => set(f.key, v)} ctx={ctx} />
          ))}
          <p className="tiny muted">Tip: double-click text in the preview to type straight onto the page.</p>
        </div>
      ) : (
        <div className="pane-body">
          <SelectInput
            label="Background"
            value={st.bg ?? 'default'}
            onChange={(e) => sty('bg', e.target.value === 'default' ? undefined : e.target.value)}
            options={[
              { value: 'default', label: 'Page background' },
              { value: 'surface', label: 'Soft panel' },
              { value: 'primary', label: 'Main colour' },
              { value: 'dark', label: 'Dark' },
              { value: 'gradient', label: 'Gradient' },
              { value: 'image', label: 'Image' },
            ]}
          />
          {st.bg === 'image' && <ImageInput label="Background image" value={st.bgImage ?? ''} onChange={(v) => sty('bgImage', v)} siteId={ctx.siteId} />}
          <SelectInput label="Space above and below" value={st.padY ?? ''} onChange={(e) => sty('padY', e.target.value || undefined)} options={[{ value: '', label: 'Automatic' }, { value: 'none', label: 'None' }, { value: 's', label: 'Small' }, { value: 'm', label: 'Medium' }, { value: 'l', label: 'Large' }, { value: 'xl', label: 'Extra large' }]} />
          <SelectInput label="Width" value={st.width ?? 'normal'} onChange={(e) => sty('width', e.target.value === 'normal' ? undefined : e.target.value)} options={[{ value: 'narrow', label: 'Narrow' }, { value: 'normal', label: 'Normal' }, { value: 'wide', label: 'Wide' }, { value: 'full', label: 'Full screen' }]} />
          <SelectInput label="Text alignment" value={st.align ?? ''} onChange={(e) => sty('align', e.target.value || undefined)} options={[{ value: '', label: 'Automatic' }, { value: 'left', label: 'Left' }, { value: 'center', label: 'Centre' }]} />
          <SelectInput label="Entrance animation" value={st.anim ?? ''} onChange={(e) => sty('anim', e.target.value || undefined)} options={[{ value: '', label: 'Site default' }, { value: 'none', label: 'None' }, { value: 'fade', label: 'Fade in' }, { value: 'rise', label: 'Rise' }, { value: 'zoom', label: 'Zoom' }]} />
          <fieldset className="stack" style={{ '--gap': '.5rem', border: 0, padding: 0, margin: 0 } as any}>
            <legend className="small" style={{ fontWeight: 600, marginBottom: '.4rem' }}>
              Show on
            </legend>
            {DEVICES.map(([dv, l]) => (
              <Switch
                key={dv}
                checked={!(st.hideOn ?? []).includes(dv)}
                onChange={(v) => sty('hideOn', v ? (st.hideOn ?? []).filter((x) => x !== dv) : [...(st.hideOn ?? []), dv])}
                label={l}
              />
            ))}
          </fieldset>
          <TextInput label="Section link name" help={st.anchor ? `Link to it with #${st.anchor}` : 'Lets buttons scroll here, e.g. “about” makes #about.'} value={st.anchor ?? ''} onChange={(e) => sty('anchor', e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 40))} />
          <TextInput label="CSS class" help="For your own CSS in Settings › Code." value={st.className ?? ''} onChange={(e) => sty('className', e.target.value.replace(/[^a-zA-Z0-9 _-]/g, '').slice(0, 80))} />
        </div>
      )}
    </div>
  );
}
