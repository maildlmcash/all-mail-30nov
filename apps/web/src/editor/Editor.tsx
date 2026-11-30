// The visual editor: document state with undo/redo, autosave with conflict detection, panels, canvas and publishing.
import { useCallback, useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import {
  AlertTriangle, ArrowLeft, Check, CloudOff, Eye, Layers, Loader2, Monitor, Paintbrush, PanelsTopLeft, Plus, Redo2, Rocket, Settings, Smartphone, Tablet, Undo2,
} from 'lucide-react';
import type { SiteDoc } from '@aiw/renderer';
import { ApiError, get, post, put } from '../lib/api';
import { navigate, setNavBlocker, useLocation, useTitle } from '../lib/router';
import { useSession } from '../lib/session';
import { Button, Callout, confirmDialog, Modal, Segmented, Spinner, toast, toastError } from '../ui/kit';
import type { SiteSummary } from '../pages/home';
import { Canvas, type CanvasApi } from './Canvas';
import { AddPanel, DesignPanel, Inspector, LayersPanel, PagesPanel, SettingsPanel } from './panels';
import { blockOf, duplicateBlock, moveBlock, pageOf, removeBlock, sampleSections, setProp } from './ops';

type PanelId = 'layers' | 'add' | 'pages' | 'design' | 'settings';
type SaveState = 'saved' | 'dirty' | 'saving' | 'error' | 'conflict';

export function Editor({ params }: { params: Record<string, string> }) {
  const [data, setData] = useState<{ site: SiteSummary; draft: SiteDoc; hasUnpublished: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [n, setN] = useState(0);
  useEffect(() => {
    setData(null);
    get(`/api/sites/${params.id}`)
      .then(setData)
      .catch((e) => setError(e.message));
  }, [params.id, n]);
  if (error)
    return (
      <div className="page">
        <Callout tone="bad" title="This website could not be opened">
          {error} <a href="/">Back to your websites</a>
        </Callout>
      </div>
    );
  if (!data) return <Spinner label="Opening the editor" />;
  return <EditorInner key={`${params.id}:${n}`} initial={data} reload={() => setN((x) => x + 1)} />;
}

function EditorInner({ initial, reload }: { initial: { site: SiteSummary; draft: SiteDoc; hasUnpublished: boolean }; reload: () => void }) {
  const { branding, limits } = useSession();
  const { query } = useLocation();
  const [site, setSite] = useState(initial.site);
  const [doc, setDoc] = useState<SiteDoc>(initial.draft);
  const [pageId, setPageId] = useState(() => (initial.draft.pages.find((p) => p.slug === '') ?? initial.draft.pages[0]).id);
  const [sel, setSel] = useState<string | null>(null);
  const [panel, setPanel] = useState<PanelId | null>(() => (window.innerWidth < 760 ? null : 'layers'));
  const [inspector, setInspector] = useState(true);
  const [device, setDevice] = useState<'desktop' | 'tablet' | 'mobile'>(() => (window.innerWidth < 760 ? 'mobile' : 'desktop'));
  const [save, setSave] = useState<SaveState>('saved');
  const [unpublished, setUnpublished] = useState(initial.hasUnpublished);
  const [publishing, setPublishing] = useState(false);
  const [welcome, setWelcome] = useState(query.get('new') === '1');
  useTitle(`Editing ${site.name}`, branding.name);

  // ---------------------------------------------------------------- document + history
  const docRef = useRef(doc);
  const hist = useRef({ past: [] as SiteDoc[], future: [] as SiteDoc[], key: '', at: 0 });
  const rev = useRef(0);
  const savedRev = useRef(0);
  const updatedAt = useRef(initial.site.updatedAt);
  const inflight = useRef<Promise<boolean> | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const canvasApi = useRef<CanvasApi | null>(null);

  const flush = useCallback(async (force = false): Promise<boolean> => {
    if (inflight.current) await inflight.current;
    if (savedRev.current === rev.current && !force) return true;
    clearTimeout(timer.current);
    const sending = rev.current;
    setSave('saving');
    const p = put(`/api/sites/${initial.site.id}`, { draft: docRef.current, baseUpdatedAt: force ? undefined : updatedAt.current })
      .then((r) => {
        updatedAt.current = r.updatedAt;
        savedRev.current = sending;
        setUnpublished(true);
        const clean = savedRev.current === rev.current;
        setSave(clean ? 'saved' : 'dirty');
        if (!clean) schedule();
        return true;
      })
      .catch((e) => {
        if (e instanceof ApiError && e.code === 'conflict') setSave('conflict');
        else {
          setSave('error');
          if (e instanceof ApiError && e.status >= 400 && e.status < 500) toastError(e);
          else timer.current = setTimeout(() => flush(), 5000);
        }
        return false;
      })
      .finally(() => (inflight.current = null));
    inflight.current = p;
    return p;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const schedule = useCallback(() => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => flush(), 1200);
  }, [flush]);

  const commit = useCallback(
    (next: SiteDoc) => {
      docRef.current = next;
      setDoc(next);
      rev.current++;
      setSave((s) => (s === 'conflict' ? s : 'dirty'));
      schedule();
    },
    [schedule],
  );

  const change = useCallback(
    (fn: (d: SiteDoc) => void, key?: string) => {
      const prev = docRef.current;
      const next = structuredClone(prev);
      fn(next);
      const h = hist.current;
      const t = Date.now();
      if (!(key && key === h.key && t - h.at < 1200)) {
        h.past.push(prev);
        if (h.past.length > 120) h.past.shift();
      }
      h.future = [];
      h.key = key ?? '';
      h.at = t;
      commit(next);
    },
    [commit],
  );
  const undo = useCallback(() => {
    const h = hist.current;
    const p = h.past.pop();
    if (!p) return;
    h.future.push(docRef.current);
    h.key = '';
    commit(p);
  }, [commit]);
  const redo = useCallback(() => {
    const h = hist.current;
    const f = h.future.pop();
    if (!f) return;
    h.past.push(docRef.current);
    h.key = '';
    commit(f);
  }, [commit]);

  // Unsaved work is never lost silently.
  useEffect(() => {
    const before = (e: BeforeUnloadEvent) => {
      if (savedRev.current !== rev.current) {
        flush();
        e.preventDefault();
      }
    };
    window.addEventListener('beforeunload', before);
    setNavBlocker(() => savedRev.current === rev.current || window.confirm('Your latest changes are still saving. Leave anyway?'));
    return () => {
      window.removeEventListener('beforeunload', before);
      setNavBlocker(null);
    };
  }, [flush]);

  const page = pageOf(doc, pageId);
  const block = blockOf(doc, page.id, sel);
  useEffect(() => {
    if (sel && !block) setSel(null);
  }, [sel, block]);

  const select = useCallback((id: string | null) => {
    setSel(id);
    if (id) setInspector(true);
    if (id && window.innerWidth < 760) setPanel(null);
  }, []);

  // ---------------------------------------------------------------- actions
  const leave = async () => {
    await flush();
    navigate(`/sites/${initial.site.id}`);
  };
  const preview = async () => {
    const w = window.open('about:blank', '_blank');
    await flush();
    if (w) w.location.href = `/api/sites/${initial.site.id}/preview?page=${encodeURIComponent(page.slug)}`;
  };
  const publish = async () => {
    const samples = sampleSections(doc);
    if (samples.length) {
      const list = [...new Map(samples.map((x) => [`${x.what}|${x.page}`, x])).values()];
      const ok = await confirmDialog({
        title: 'Some sections still have sample content',
        body: (
          <>
            <p style={{ marginTop: 0 }}>These stay hidden on your live site until you replace them with your own and confirm them in the section panel:</p>
            <ul style={{ margin: '0 0 .75rem', paddingLeft: '1.2rem' }}>
              {list.slice(0, 12).map((x, i) => (
                <li key={i}>
                  {x.what[0].toUpperCase() + x.what.slice(1)} <span className="muted">({x.page})</span>
                </li>
              ))}
            </ul>
            <p style={{ marginBottom: 0 }}>Everything else will go live now. You can confirm the rest later and publish again.</p>
          </>
        ),
        confirm: 'Publish now',
      });
      if (!ok) return;
    }
    setPublishing(true);
    const ok = await flush();
    if (!ok) {
      setPublishing(false);
      return;
    }
    try {
      const r = await post(`/api/sites/${initial.site.id}/publish`);
      setSite(r.site);
      setUnpublished(false);
      toast(
        <>
          Published.{' '}
          <a href={r.site.url} target="_blank" rel="noopener noreferrer">
            Open your live website
          </a>
        </>,
        'good',
        8000,
      );
    } catch (e) {
      toastError(e);
    }
    setPublishing(false);
  };

  // ---------------------------------------------------------------- keyboard
  const onKey = useCallback(
    (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      const typing = el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === 's') {
        e.preventDefault();
        flush();
        return;
      }
      if (typing) return;
      if (mod && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        e.shiftKey ? redo() : undo();
      } else if (mod && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        redo();
      } else if (mod && e.key.toLowerCase() === 'd' && sel) {
        e.preventDefault();
        change((d) => setSel(duplicateBlock(d, page.id, sel)));
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && sel) {
        e.preventDefault();
        const id = sel;
        setSel(null);
        change((d) => removeBlock(d, page.id, id));
      } else if (e.key === 'Escape') setSel(null);
    },
    [flush, undo, redo, sel, change, page.id],
  );
  useEffect(() => {
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onKey]);

  const fieldCtx = useMemo(() => ({ doc, siteId: initial.site.id }), [doc, initial.site.id]);
  const showInsp = inspector && !!block;
  const tools: [PanelId, string, ReactElement][] = [
    ['layers', 'Sections', <Layers key="l" />],
    ['add', 'Add', <Plus key="a" />],
    ['pages', 'Pages', <PanelsTopLeft key="p" />],
    ['design', 'Design', <Paintbrush key="d" />],
    ['settings', 'Settings', <Settings key="s" />],
  ];
  const togglePanel = (p: PanelId) => {
    setPanel(panel === p ? null : p);
    if (window.innerWidth < 760) setInspector(false);
  };

  const saveLabel: Record<SaveState, ReactElement> = {
    saved: (
      <>
        <Check /> Saved
      </>
    ),
    dirty: <>Unsaved changes</>,
    saving: (
      <>
        <Loader2 className="spin" /> Saving
      </>
    ),
    error: (
      <>
        <CloudOff /> Not saved, retrying
      </>
    ),
    conflict: (
      <>
        <AlertTriangle /> Changed elsewhere
      </>
    ),
  };

  return (
    <div className={`ed${panel ? '' : ' no-panel'}${showInsp ? '' : ' no-insp'}`}>
      <header className="ed-top">
        <Button variant="ghost" icon={<ArrowLeft />} onClick={leave} aria-label="Back to website settings" title="Back" />
        <div className="ed-title">
          <b className="ellipsis">{site.name}</b>
          <span className="hide-sm">{site.status !== 'published' ? 'Not published yet' : unpublished ? 'Changes not live yet' : 'Live and up to date'}</span>
        </div>
        <select className="select input-sm" style={{ width: 'auto', maxWidth: 170, marginLeft: '.5rem' }} aria-label="Page" value={page.id} onChange={(e) => (setPageId(e.target.value), setSel(null))}>
          {doc.pages.map((p) => (
            <option key={p.id} value={p.id}>
              {p.title}
            </option>
          ))}
        </select>
        <span className="spacer" />
        <div className="hide-sm">
          <Segmented
            label="Preview size"
            value={device}
            onChange={setDevice}
            options={[
              { value: 'desktop', label: <Monitor />, title: 'Computer' },
              { value: 'tablet', label: <Tablet />, title: 'Tablet' },
              { value: 'mobile', label: <Smartphone />, title: 'Phone' },
            ]}
          />
        </div>
        <Button variant="ghost" icon={<Undo2 />} onClick={undo} disabled={!hist.current.past.length} aria-label="Undo" title="Undo (Ctrl+Z)" />
        <Button variant="ghost" icon={<Redo2 />} onClick={redo} disabled={!hist.current.future.length} aria-label="Redo" title="Redo (Ctrl+Shift+Z)" className="hide-sm" />
        <span className={`save-state hide-sm${save === 'error' || save === 'conflict' ? ' bad' : ''}`} role="status" aria-live="polite">
          {saveLabel[save]}
        </span>
        <Button icon={<Eye />} onClick={preview} className="hide-sm">
          Preview
        </Button>
        <Button variant="primary" icon={<Rocket />} busy={publishing} onClick={publish}>
          Publish
        </Button>
      </header>

      <nav className="ed-tools" aria-label="Editor panels">
        {tools.map(([id, label, icon]) => (
          <button key={id} type="button" className="tool" aria-pressed={panel === id} onClick={() => togglePanel(id)}>
            {icon}
            {label}
          </button>
        ))}
      </nav>

      <aside className="ed-panel" aria-label="Panel">
        {panel && (
          <>
            <div className="pane-head">
              <h2>{tools.find((t) => t[0] === panel)?.[1]}</h2>
              <span className="spacer" />
              <button type="button" className="mini" aria-label="Close panel" onClick={() => setPanel(null)}>
                ✕
              </button>
            </div>
            {panel === 'layers' && <LayersPanel doc={doc} pageId={page.id} sel={sel} onSelect={(id) => (select(id), canvasApi.current?.scrollTo(id ?? ''))} change={change} />}
            {panel === 'add' && (
              <AddPanel
                pageId={page.id}
                sel={sel}
                change={change}
                onAdded={(id) => {
                  select(id);
                  setTimeout(() => canvasApi.current?.scrollTo(id), 60);
                }}
              />
            )}
            {panel === 'pages' && <PagesPanel doc={doc} pageId={page.id} onPage={(id) => (setPageId(id), setSel(null))} change={change} limits={limits} />}
            {panel === 'design' && <DesignPanel doc={doc} change={change} />}
            {panel === 'settings' && <SettingsPanel doc={doc} change={change} ctx={fieldCtx} limits={limits} />}
          </>
        )}
      </aside>

      <main className="ed-canvas" aria-label="Page preview">
        {welcome && (
          <div style={{ position: 'absolute', zIndex: 5, bottom: '1.25rem', left: '50%', transform: 'translateX(-50%)', width: 'min(560px, calc(100% - 2rem))' }}>
            <div className="callout good" style={{ boxShadow: 'var(--shadow-float)', background: 'var(--panel)' }}>
              <Check aria-hidden />
              <div style={{ flex: 1 }}>
                <b>Your website is ready.</b> Click any section to change it, or double-click text to type on the page. Press Publish when you are happy.
              </div>
              <button type="button" className="mini" aria-label="Dismiss" onClick={() => setWelcome(false)}>
                ✕
              </button>
            </div>
          </div>
        )}
        <Canvas
          doc={doc}
          page={page}
          sel={sel}
          device={device}
          apiRef={canvasApi}
          onKey={onKey}
          onSelect={(id) => {
            select(id);
            setWelcome(false);
          }}
          onText={(bid, path, text) => change((d) => setProp(d, page.id, bid, path, text))}
          onMove={(bid, to) => change((d) => moveBlock(d, page.id, bid, to))}
        />
      </main>

      <aside className="ed-insp" aria-label="Section settings">
        {showInsp && block && <Inspector block={block} pageId={page.id} change={change} ctx={fieldCtx} limits={limits} onClose={() => (setInspector(false), setSel(null))} onSelect={select} />}
      </aside>

      <nav className="ed-mobilebar" aria-label="Editor panels">
        {tools.map(([id, label, icon]) => (
          <button key={id} type="button" className="tool" aria-pressed={panel === id} onClick={() => togglePanel(id)}>
            {icon}
            {label}
          </button>
        ))}
      </nav>

      <Modal
        open={save === 'conflict'}
        onClose={() => undefined}
        title="This website was changed somewhere else"
        footer={
          <>
            <Button onClick={reload}>Load the latest version</Button>
            <Button variant="primary" onClick={() => flush(true)}>
              Keep my version
            </Button>
          </>
        }
      >
        <p>Someone saved this website in another tab or on another device after you opened it. Load their version to continue from it, or keep yours to replace it.</p>
      </Modal>
    </div>
  );
}
