// Live preview. The page is rendered in the browser by the same engine that publishes it, inside a sandboxed iframe
// (no scripts can run there). The editor attaches its own listeners from outside for selection and inline typing,
// and patches styles and markup in place so the preview never flashes or loses its scroll position.
import { useEffect, useRef, useState } from 'react';
import { BLOCKS, renderPage, renderParts, type Page, type SiteDoc } from '@aiw/renderer';

export interface CanvasApi { scrollTo: (blockId: string) => void }

interface Props {
  doc: SiteDoc;
  page: Page;
  sel: string | null;
  device: 'desktop' | 'tablet' | 'mobile';
  onSelect: (id: string | null) => void;
  onText: (blockId: string, path: string, text: string) => void;
  onKey: (e: KeyboardEvent) => void;
  apiRef: { current: CanvasApi | null };
}

const MULTILINE = new Set(['textarea', 'richtext']);

export function Canvas({ doc, page, sel, device, onSelect, onText, onKey, apiRef }: Props) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [srcDoc, setSrcDoc] = useState(() => renderPage(doc, page, { mode: 'preview' }));
  const [ready, setReady] = useState(false);
  const editing = useRef<{ el: HTMLElement; bid: string; path: string; before: string } | null>(null);
  const latest = useRef({ doc, page, sel, onSelect, onText, onKey });
  latest.current = { doc, page, sel, onSelect, onText, onKey };

  // A different page gets a fresh document.
  useEffect(() => {
    setReady(false);
    setSrcDoc(renderPage(latest.current.doc, latest.current.page, { mode: 'preview' }));
  }, [page.id]);

  const applySel = (d: Document, scroll = false) => {
    d.querySelectorAll('.aiw-sel').forEach((n) => n.classList.remove('aiw-sel'));
    const s = latest.current.sel;
    if (!s) return;
    const el = d.querySelector(`[data-bid="${CSS.escape(s)}"]`);
    el?.classList.add('aiw-sel');
    if (scroll && el) el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  };

  // Patch the live document on every change (skipped while someone is typing inside it).
  useEffect(() => {
    const d = frame.current?.contentDocument;
    if (!ready || !d || editing.current) return;
    const parts = renderParts(doc, page, { mode: 'preview' });
    const css = d.getElementById('aiw-css');
    if (css && css.textContent !== parts.css) css.textContent = parts.css;
    const fl = d.getElementById('aiw-fonts') as HTMLLinkElement | null;
    const href = parts.fontsHref || 'data:text/css,';
    if (fl && fl.getAttribute('href') !== href) fl.setAttribute('href', href);
    if (d.body.className !== parts.bodyClass) d.body.className = parts.bodyClass;
    d.documentElement.lang = doc.settings.lang || 'en';
    const root = d.getElementById('aiw-root');
    if (root && root.innerHTML !== parts.body) root.innerHTML = parts.body;
    applySel(d);
  }, [doc, page, ready]);

  useEffect(() => {
    const d = frame.current?.contentDocument;
    if (ready && d) applySel(d);
  }, [sel, ready]);

  useEffect(() => {
    apiRef.current = {
      scrollTo: (id) => {
        const d = frame.current?.contentDocument;
        if (d) applySel(d, !!id);
      },
    };
  });

  const onLoad = () => {
    const d = frame.current?.contentDocument;
    if (!d) return;
    let hov: Element | null = null;
    const blockEl = (t: EventTarget | null) => (t instanceof d.defaultView!.Element ? t.closest('[data-bid]') : null);

    d.addEventListener('mouseover', (e) => {
      const b = blockEl(e.target);
      if (b === hov) return;
      hov?.classList.remove('aiw-hov');
      hov = b;
      if (b && !b.classList.contains('aiw-sel')) b.classList.add('aiw-hov');
    });
    d.addEventListener('mouseleave', () => {
      hov?.classList.remove('aiw-hov');
      hov = null;
    });
    d.addEventListener(
      'click',
      (e) => {
        const t = e.target as Element;
        if (editing.current?.el.contains(t)) return;
        // Links, buttons and labels never navigate inside the editor.
        if (t.closest('a,button,label,summary,input,select,textarea')) e.preventDefault();
        const b = blockEl(t);
        latest.current.onSelect(b ? b.getAttribute('data-bid') : null);
      },
      true,
    );
    d.addEventListener('submit', (e) => e.preventDefault(), true);
    d.addEventListener('dblclick', (e) => {
      const el = (e.target as Element).closest('[data-edit]') as HTMLElement | null;
      const b = el ? blockEl(el) : null;
      if (!el || !b) return;
      e.preventDefault();
      const bid = b.getAttribute('data-bid')!;
      const path = el.getAttribute('data-edit')!;
      editing.current = { el, bid, path, before: el.innerText };
      try {
        el.contentEditable = 'plaintext-only';
      } catch {
        el.contentEditable = 'true';
      }
      if (el.contentEditable !== 'plaintext-only') el.contentEditable = 'true';
      el.focus();
      const blk = latest.current.page.blocks.find((x) => x.id === bid);
      const fieldType = BLOCKS[blk?.type ?? '']?.fields.find((f) => f.key === path.split('.')[0])?.type;
      const list = BLOCKS[blk?.type ?? '']?.fields.find((f) => f.key === path.split('.')[0])?.fields?.find((f) => f.key === path.split('.').pop());
      (el as any)._multi = MULTILINE.has(String(list?.type ?? fieldType));
      const finish = (commit: boolean) => {
        const cur = editing.current;
        if (!cur || cur.el !== el) return;
        el.removeEventListener('blur', onBlur);
        el.removeEventListener('keydown', onKeyDown);
        el.contentEditable = 'false';
        el.removeAttribute('contenteditable');
        editing.current = null;
        const text = el.innerText.replace(/ /g, ' ').replace(/\n{3,}/g, '\n\n').trim();
        if (commit && text !== cur.before.trim()) latest.current.onText(cur.bid, cur.path, text);
        else el.innerText = cur.before;
      };
      const onBlur = () => finish(true);
      const onKeyDown = (ev: KeyboardEvent) => {
        if (ev.key === 'Escape') {
          ev.preventDefault();
          finish(false);
        } else if (ev.key === 'Enter' && !ev.shiftKey && !(el as any)._multi) {
          ev.preventDefault();
          finish(true);
        }
        ev.stopPropagation();
      };
      el.addEventListener('blur', onBlur);
      el.addEventListener('keydown', onKeyDown);
    });
    d.addEventListener('keydown', (e) => {
      if (!editing.current) latest.current.onKey(e);
    });
    setReady(true);
    applySel(d);
  };

  const empty = page.blocks.length === 0;
  return (
    <div className={`ed-device ${device}`}>
      <iframe ref={frame} title={`Editing ${page.title}`} sandbox="allow-same-origin" srcDoc={srcDoc} onLoad={onLoad} />
      {empty && (
        <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', pointerEvents: 'none', color: '#5d6677', textAlign: 'center', padding: '2rem' }}>
          <div>
            <b style={{ display: 'block', fontSize: '1.1rem', color: '#1c2230' }}>This page is empty</b>
            Add a section from the library on the left.
          </div>
        </div>
      )}
    </div>
  );
}
