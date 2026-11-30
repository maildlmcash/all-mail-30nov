// Crop, rotate and shrink an image in the browser before it is uploaded.
// Re-encoding through a canvas also drops camera metadata such as GPS location.
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent as RPointerEvent } from 'react';
import { RotateCw } from 'lucide-react';
import { Button, Modal, toast } from '../ui/kit';

/** Longest side of an uploaded photo. Larger photos only slow the website down. */
export const MAX_SIDE = 2400;
const MAX_BYTES = 8 * 1024 * 1024;

type Ratio = 'full' | 'free' | '1' | '1.7778' | '1.3333' | '1.5' | '0.8';
const RATIOS: { value: Ratio; label: string }[] = [
  { value: 'full', label: 'Whole image' },
  { value: 'free', label: 'Free' },
  { value: '1', label: 'Square' },
  { value: '1.7778', label: 'Wide 16:9' },
  { value: '1.3333', label: '4:3' },
  { value: '1.5', label: '3:2' },
  { value: '0.8', label: 'Portrait 4:5' },
];
type Rot = 0 | 90 | 180 | 270;
interface Rect { x: number; y: number; w: number; h: number }
type Handle = 'move' | 'nw' | 'ne' | 'sw' | 'se';

const loadImage = (url: string) =>
  new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('This file could not be opened as an image.'));
    img.src = url;
  });

const toBlob = (c: HTMLCanvasElement, type: string, q?: number) => new Promise<Blob | null>((r) => c.toBlob(r, type, q));

/** Draws the chosen part of the image (in rotated coordinates) at up to MAX_SIDE and encodes it. */
async function encode(img: HTMLImageElement, rot: Rot, r: Rect, srcType: string): Promise<Blob> {
  const W = img.naturalWidth;
  const H = img.naturalHeight;
  const s = Math.min(1, MAX_SIDE / Math.max(r.w, r.h));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(r.w * s));
  c.height = Math.max(1, Math.round(r.h * s));
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('Your browser could not prepare the image.');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.scale(s, s);
  ctx.translate(-r.x, -r.y);
  if (rot === 90) ctx.transform(0, 1, -1, 0, H, 0);
  else if (rot === 180) ctx.transform(-1, 0, 0, -1, W, H);
  else if (rot === 270) ctx.transform(0, -1, 1, 0, 0, W);
  ctx.drawImage(img, 0, 0, W, H);
  let b = await toBlob(c, 'image/webp', 0.86);
  // Browsers that cannot write WebP hand back a PNG instead.
  if (!b || b.type !== 'image/webp') b = await toBlob(c, /png|gif|webp|avif/.test(srcType) ? 'image/png' : 'image/jpeg', 0.88);
  if (b && b.size > MAX_BYTES) b = await toBlob(c, 'image/jpeg', 0.85);
  if (!b) throw new Error('Your browser could not prepare the image.');
  return b;
}

const rename = (name: string, type: string) => `${name.replace(/\.[a-z0-9]{2,5}$/i, '') || 'image'}.${type === 'image/webp' ? 'webp' : type === 'image/png' ? 'png' : 'jpg'}`;

/**
 * Makes a file ready to upload without asking anything: photos larger than MAX_SIDE or 8 MB are
 * shrunk, and JPEG/WebP files are re-encoded so camera metadata never reaches the website.
 * GIFs are left alone so animations keep working.
 */
export async function prepareImage(file: File): Promise<File> {
  if (file.type === 'image/gif' || !/^image\/(png|jpe?g|webp|avif)$/.test(file.type)) return file;
  const url = URL.createObjectURL(file);
  try {
    const img = await loadImage(url);
    const big = Math.max(img.naturalWidth, img.naturalHeight) > MAX_SIDE || file.size > MAX_BYTES;
    // Small PNGs (logos, screenshots) are kept byte for byte: re-encoding could blur sharp edges.
    // The server removes their text metadata.
    if (!big && file.type === 'image/png') return file;
    const b = await encode(img, 0, { x: 0, y: 0, w: img.naturalWidth, h: img.naturalHeight }, file.type);
    // A small WebP that would not get smaller is kept; the server removes its metadata.
    if (!big && file.type === 'image/webp' && b.size >= file.size) return file;
    return new File([b], rename(file.name, b.type), { type: b.type });
  } catch {
    return file;
  } finally {
    URL.revokeObjectURL(url);
  }
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Largest box of the given aspect ratio, centred in a W×H area. */
function centred(W: number, H: number, ratio: number): Rect {
  let w = W;
  let h = w / ratio;
  if (h > H) {
    h = H;
    w = h * ratio;
  }
  return { x: (W - w) / 2, y: (H - h) / 2, w, h };
}

export function CropDialog({ file, onCancel, onDone }: { file: File; onCancel: () => void; onDone: (f: File) => void | Promise<void> }) {
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  const [url, setUrl] = useState('');
  const [rot, setRot] = useState<Rot>(0);
  const [ratio, setRatio] = useState<Ratio>('full');
  const [rect, setRect] = useState<Rect>({ x: 0, y: 0, w: 1, h: 1 });
  const [busy, setBusy] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const [avail, setAvail] = useState({ w: 600, h: 420 });
  const drag = useRef<{ handle: Handle; px: number; py: number; start: Rect } | null>(null);

  useEffect(() => {
    const u = URL.createObjectURL(file);
    setUrl(u);
    let live = true;
    loadImage(u)
      .then((i) => {
        if (!live) return;
        setImg(i);
        setRect({ x: 0, y: 0, w: i.naturalWidth, h: i.naturalHeight });
      })
      .catch((e) => {
        toast(e.message, 'bad');
        onCancel();
      });
    return () => {
      live = false;
      URL.revokeObjectURL(u);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [file]);

  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setAvail({ w: Math.max(200, el.clientWidth - 24), h: Math.max(200, Math.min(window.innerHeight * 0.55, 520)) }));
    ro.observe(el);
    return () => ro.disconnect();
  }, [img]);

  const W = img ? (rot % 180 ? img.naturalHeight : img.naturalWidth) : 1;
  const H = img ? (rot % 180 ? img.naturalWidth : img.naturalHeight) : 1;
  const k = Math.min(avail.w / W, avail.h / H);
  const fixed = ratio === 'full' ? W / H : ratio === 'free' ? 0 : Number(ratio);
  const min = Math.max(16, Math.min(W, H) * 0.05);

  const reset = (r: Ratio, w = W, h = H) => {
    if (r === 'full') setRect({ x: 0, y: 0, w, h });
    else if (r !== 'free') setRect(centred(w, h, Number(r)));
  };
  const pickRatio = (r: Ratio) => {
    setRatio(r);
    if (r === 'free') return;
    reset(r);
  };
  const rotate = () => {
    if (!img) return;
    const next = ((rot + 90) % 360) as Rot;
    setRot(next);
    const w = next % 180 ? img.naturalHeight : img.naturalWidth;
    const h = next % 180 ? img.naturalWidth : img.naturalHeight;
    if (ratio === 'free') setRect({ x: 0, y: 0, w, h });
    else reset(ratio, w, h);
  };

  const begin = (handle: Handle) => (e: RPointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    drag.current = { handle, px: e.clientX, py: e.clientY, start: rect };
    if (ratio === 'full' && handle !== 'move') setRatio('free');
  };
  const onMove = (e: RPointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const dx = (e.clientX - d.px) / k;
    const dy = (e.clientY - d.py) / k;
    const s = d.start;
    if (d.handle === 'move') {
      setRect({ ...s, x: clamp(s.x + dx, 0, W - s.w), y: clamp(s.y + dy, 0, H - s.h) });
      return;
    }
    // Resize from a corner; the opposite corner stays put.
    const sx = d.handle.includes('e') ? 1 : -1;
    const sy = d.handle.includes('s') ? 1 : -1;
    const ax = sx > 0 ? s.x : s.x + s.w;
    const ay = sy > 0 ? s.y : s.y + s.h;
    const maxW = sx > 0 ? W - ax : ax;
    const maxH = sy > 0 ? H - ay : ay;
    let w = clamp(s.w + sx * dx, min, maxW);
    let h = clamp(s.h + sy * dy, min, maxH);
    const r = ratio === 'free' ? 0 : fixed;
    if (r) {
      w = Math.max(w, h * r);
      w = Math.min(w, maxW, maxH * r);
      h = w / r;
    }
    setRect({ x: sx > 0 ? ax : ax - w, y: sy > 0 ? ay : ay - h, w, h });
  };
  const end = () => {
    drag.current = null;
  };
  const onKey = (e: KeyboardEvent) => {
    const step = (e.shiftKey ? 0.1 : 0.02) * Math.max(W, H);
    const m: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    const v = m[e.key];
    if (!v) return;
    e.preventDefault();
    setRect((r) => ({ ...r, x: clamp(r.x + v[0], 0, W - r.w), y: clamp(r.y + v[1], 0, H - r.h) }));
  };
  // Size slider: the keyboard way to make the crop smaller or larger around its centre.
  const maxBox = fixed ? centred(W, H, fixed) : { w: W, h: H };
  const pct = Math.round((rect.w / maxBox.w) * 100);
  const setPct = (p: number) => {
    const cx = rect.x + rect.w / 2;
    const cy = rect.y + rect.h / 2;
    const w = Math.max(min, (maxBox.w * p) / 100);
    const h = fixed ? w / fixed : Math.max(min, (maxBox.h * p) / 100);
    if (ratio === 'full') setRatio(fixed ? '1' : 'free');
    setRect({ w, h, x: clamp(cx - w / 2, 0, W - w), y: clamp(cy - h / 2, 0, H - h) });
  };
  const outW = Math.round(Math.min(rect.w, (rect.w * MAX_SIDE) / Math.max(rect.w, rect.h)));
  const outH = Math.round(Math.min(rect.h, (rect.h * MAX_SIDE) / Math.max(rect.w, rect.h)));

  const save = async () => {
    if (!img) return;
    setBusy(true);
    try {
      const whole = rot === 0 && rect.x < 1 && rect.y < 1 && rect.w > img.naturalWidth - 1 && rect.h > img.naturalHeight - 1;
      const out = whole ? await prepareImage(file) : await (async () => {
        const b = await encode(img, rot, rect, file.type);
        return new File([b], rename(file.name, b.type), { type: b.type });
      })();
      await onDone(out);
    } catch (e: any) {
      toast(e?.message || 'The image could not be prepared.', 'bad');
    } finally {
      setBusy(false);
    }
  };

  const dw = W * k;
  const dh = H * k;
  const imgStyle =
    rot % 180
      ? { width: dh, height: dw, left: (dw - dh) / 2, top: (dh - dw) / 2, transform: `rotate(${rot}deg)` }
      : { width: dw, height: dh, left: 0, top: 0, transform: rot ? `rotate(${rot}deg)` : undefined };

  return (
    <Modal
      open
      onClose={onCancel}
      size="lg"
      title="Crop image"
      footer={
        <>
          <Button onClick={onCancel}>Cancel</Button>
          <Button variant="primary" busy={busy} disabled={!img} onClick={save}>
            Upload image
          </Button>
        </>
      }
    >
      <div className="stack" style={{ '--gap': '.9rem' } as any}>
        <div className="row wrap" style={{ '--gap': '.5rem', justifyContent: 'space-between' } as any}>
          <div className="chips" role="group" aria-label="Shape">
            {RATIOS.map((o) => (
              <button key={o.value} type="button" className="chip" aria-pressed={ratio === o.value} onClick={() => pickRatio(o.value)}>
                {o.label}
              </button>
            ))}
          </div>
          <Button size="sm" icon={<RotateCw />} onClick={rotate} disabled={!img}>
            Rotate
          </Button>
        </div>
        <div ref={wrap} className="crop-wrap">
          {img && (
            <div className="crop-stage" style={{ width: dw, height: dh }} onPointerMove={onMove} onPointerUp={end} onPointerCancel={end}>
              <img src={url} alt="" draggable={false} style={imgStyle} />
              <i className="crop-dim" style={{ left: 0, top: 0, width: dw, height: rect.y * k }} />
              <i className="crop-dim" style={{ left: 0, top: (rect.y + rect.h) * k, width: dw, height: dh - (rect.y + rect.h) * k }} />
              <i className="crop-dim" style={{ left: 0, top: rect.y * k, width: rect.x * k, height: rect.h * k }} />
              <i className="crop-dim" style={{ left: (rect.x + rect.w) * k, top: rect.y * k, width: dw - (rect.x + rect.w) * k, height: rect.h * k }} />
              <div
                className="crop-box"
                role="group"
                tabIndex={0}
                aria-label="Crop area. Drag to move it, drag a corner to resize it, or use the arrow keys to move it."
                style={{ left: rect.x * k, top: rect.y * k, width: rect.w * k, height: rect.h * k }}
                onPointerDown={begin('move')}
                onKeyDown={onKey}
              >
                {(['nw', 'ne', 'sw', 'se'] as const).map((h) => (
                  <span key={h} className={`crop-h ${h}`} onPointerDown={begin(h)} aria-hidden="true" />
                ))}
              </div>
            </div>
          )}
        </div>
        <div className="row wrap" style={{ '--gap': '1rem', alignItems: 'center' } as any}>
          <label className="row small" style={{ '--gap': '.5rem', flex: '1 1 220px' } as any}>
            Size
            <input type="range" min={10} max={100} value={clamp(pct, 10, 100)} onChange={(e) => setPct(Number(e.target.value))} style={{ flex: 1 }} aria-valuetext={`${pct}%`} />
          </label>
          <span className="small muted">
            {outW} × {outH} px
            {Math.max(rect.w, rect.h) > MAX_SIDE ? ' (made smaller so the page loads fast)' : ''}
          </span>
        </div>
        <p className="tiny muted" style={{ margin: 0 }}>
          Location and camera details stored inside photos are removed before upload.
        </p>
      </div>
    </Modal>
  );
}
