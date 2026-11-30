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
  /** Drag on the canvas: move a block to position `to` (index in the list before moving, like the layers panel). */
  onMove?: (blockId: string, to: number) => void;
  onKey: (e: KeyboardEvent) => void;
  apiRef: { current: CanvasApi | null };
}

const MULTILINE = new Set(['textarea', 'richtext']);

export function Canvas({ doc, page, sel, device, onSelect, onText, onKey, onMove, apiRef }: Props) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [srcDoc, setSrcDoc] = useState(() => renderPage(doc, page, { mode: 'preview' }));
  const [ready, setReady] = useState(false);
  const editing = useRef<{ el: HTMLElement; bid: string; path: string; before: string } | null>(null);
  const latest = useRef({ doc, page, sel, onSelect, onText, onKey, onMove });
  latest.current = { doc, page, sel, onSelect, onText, onKey, onMove };
  const placeHandle = useRef<() => void>(() => undefined);

  // A different page gets a fresh document.
  useEffect(() => {
    setReady(false);
    setSrcDoc(renderPage(latest.current.doc, latest.current.page, { mode: 'preview' }));
  }, [page.id]);

  const applySel = (d: Document, scroll = false) => {
    d.querySelectorAll('.aiw-sel').forEach((n) => n.classList.remove('aiw-sel'));
    const s = latest.current.sel;
    if (s) {
      const el = d.querySelector(`[data-bid="${CSS.escape(s)}"]`);
      el?.classList.add('aiw-sel');
      if (scroll && el) el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
    placeHandle.current();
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
    requestAnimationFrame(() => placeHandle.current());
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
        // The move handle keeps the section selected.
        if (t.closest('.aiw-drag')) {
          e.preventDefault();
          return;
        }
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

    // ---- drag a section to a new place, right on the page
    const handle = d.createElement('button');
    handle.type = 'button';
    handle.className = 'aiw-drag';
    handle.setAttribute('aria-label', 'Drag to move this section');
    handle.textContent = '⠿ Move';
    const line = d.createElement('div');
    line.className = 'aiw-drop';
    d.body.append(handle, line);
    const blockEls = () => latest.current.page.blocks.map((b) => d.querySelector(`#aiw-root [data-bid="${CSS.escape(b.id)}"]`) as HTMLElement | null);
    placeHandle.current = () => {
      const id = latest.current.sel;
      const el = id ? (d.querySelector(`#aiw-root [data-bid="${CSS.escape(id)}"]`) as HTMLElement | null) : null;
      if (!el || !latest.current.onMove || latest.current.page.blocks.length < 2 || editing.current) {
        handle.style.display = 'none';
        return;
      }
      const r = el.getBoundingClientRect();
      // Stay inside the visible part of the section while it is scrolled.
      const y = Math.min(Math.max(r.top, 0), r.bottom - 44);
      handle.style.display = 'block';
      handle.style.top = `${Math.max(0, y + d.defaultView!.scrollY + 8)}px`;
      handle.style.left = `${Math.max(4, r.left + 8)}px`;
    };
    let drag: { id: string; from: number; to: number } | null = null;
    let scrollTimer = 0;
    const targetAt = (y: number) => {
      const els = blockEls();
      for (let i = 0; i < els.length; i++) {
        const r = els[i]?.getBoundingClientRect();
        if (r && y < r.top + r.height / 2) return i;
      }
      return els.length;
    };
    const showLine = (to: number) => {
      const els = blockEls();
      const ref = els[Math.min(to, els.length - 1)];
      if (!ref) return;
      const r = ref.getBoundingClientRect();
      const y = (to >= els.length ? r.bottom : r.top) + d.defaultView!.scrollY;
      line.style.display = 'block';
      line.style.top = `${y - 2}px`;
    };
    handle.addEventListener('pointerdown', (e) => {
      const id = latest.current.sel;
      if (!id) return;
      e.preventDefault();
      handle.setPointerCapture(e.pointerId);
      const from = latest.current.page.blocks.findIndex((b) => b.id === id);
      drag = { id, from, to: from };
      d.documentElement.classList.add('aiw-dragging');
    });
    let lastY = 0;
    handle.addEventListener('pointermove', (e) => {
      if (!drag) return;
      lastY = e.clientY;
      drag.to = targetAt(e.clientY);
      showLine(drag.to);
      // Scroll the page while dragging near its top or bottom edge. The timer runs in the dashboard:
      // the preview frame is not allowed to run scripts, so its own timers would never fire.
      const win = d.defaultView!;
      window.clearInterval(scrollTimer);
      const edge = 60;
      const dir = e.clientY < edge ? -1 : e.clientY > win.innerHeight - edge ? 1 : 0;
      if (dir)
        scrollTimer = window.setInterval(() => {
          win.scrollBy({ top: dir * 18, behavior: 'instant' });
          if (drag) {
            drag.to = targetAt(lastY);
            showLine(drag.to);
          }
        }, 16);
    });
    const end = (commit: boolean) => {
      window.clearInterval(scrollTimer);
      line.style.display = 'none';
      d.documentElement.classList.remove('aiw-dragging');
      const g = drag;
      drag = null;
      if (commit && g && g.to !== g.from && g.to !== g.from + 1) latest.current.onMove?.(g.id, g.to);
      placeHandle.current();
    };
    handle.addEventListener('pointerup', () => end(true));
    handle.addEventListener('pointercancel', () => end(false));
    handle.addEventListener('keydown', (e) => {
      // Keyboard alternative: arrow keys move the section one place.
      const id = latest.current.sel;
      if (!id || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
      e.preventDefault();
      e.stopPropagation();
      const i = latest.current.page.blocks.findIndex((b) => b.id === id);
      const to = e.key === 'ArrowUp' ? i - 1 : i + 2;
      if (to >= 0 && to <= latest.current.page.blocks.length) latest.current.onMove?.(id, to);
    });
    // Listen on the document, not the frame's window: the frame may not run scripts, and handlers
    // on its window are blocked. Scroll events reach the document; size changes come from an observer.
    d.addEventListener('scroll', () => placeHandle.current(), { passive: true });
    new ResizeObserver(() => placeHandle.current()).observe(d.documentElement);
    setReady(true);
    applySel(d);
  };

  // Desktop shows the real desktop layout: below 1100px of canvas the page is laid out at 1100px and scaled to fit.
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setSize({ w: e.contentRect.width, h: e.contentRect.height }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const vw = device === 'desktop' && size.w > 0 && size.w < 1100 ? 1100 : 0;
  const scale = vw ? size.w / vw : 1;
  const empty = page.blocks.length === 0;
  return (
    <div className={`ed-device ${device}`} ref={box}>
      <iframe ref={frame} title={`Editing ${page.title}`} sandbox="allow-same-origin" srcDoc={srcDoc} onLoad={onLoad} style={vw ? { width: vw, height: size.h / scale, transform: `scale(${scale})`, transformOrigin: '0 0' } : undefined} />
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
