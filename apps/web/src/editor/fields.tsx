// Field editors generated from each block's field definitions (text, image, list, link, …).
import { useRef, useState, type ReactNode } from 'react';
import { ArrowDown, ArrowUp, Copy, Crop, ImagePlus, Images, Plus, Sparkles, Trash2, Upload } from 'lucide-react';
import type { Field, SiteDoc } from '@aiw/renderer';
import { api, del, errMsg } from '../lib/api';
import { bytes } from '../lib/format';
import { Button, Callout, ColorInput, Field as FieldBox, Modal, Spinner, Switch, toast, toastError, useData } from '../ui/kit';
import { CropDialog, prepareImage } from './crop';

export interface FieldCtx { doc: SiteDoc; siteId: string }

const isImageUrl = (v: string) => /^(https:\/\/|http:\/\/|\/media\/|data:image\/)/.test(v);

const IMAGE_TYPE = /^image\/(png|jpe?g|gif|webp|avif)$/;

/** Uploads an image. Unless it was prepared already (cropped), large photos are shrunk first. */
export async function uploadImage(input: File, siteId?: string, prepared = false): Promise<string | null> {
  if (!IMAGE_TYPE.test(input.type)) {
    toast('Use a PNG, JPG, GIF, WebP or AVIF image.', 'bad');
    return null;
  }
  const file = prepared ? input : await prepareImage(input);
  if (file.size > 8 * 1024 * 1024) {
    toast(file.type === 'image/gif' ? 'That GIF is larger than 8 MB. Use a shorter or smaller one.' : 'That image is larger than 8 MB. Resize it and try again.', 'bad');
    return null;
  }
  const fd = new FormData();
  if (siteId) fd.append('siteId', siteId);
  fd.append('file', file);
  try {
    const r = await api('/api/media', { method: 'POST', body: fd });
    return r.url as string;
  } catch (e) {
    toastError(e);
    return null;
  }
}

export function MediaLibrary({ open, onClose, onPick, siteId }: { open: boolean; onClose: () => void; onPick: (url: string) => void; siteId?: string }) {
  const lib = useData<{ used: number; items: { id: string; url: string; name: string; size: number }[] }>(open ? '/api/media' : null, [open]);
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const upload = async (files: FileList | null) => {
    if (!files?.length) return;
    setBusy(true);
    for (const f of Array.from(files).slice(0, 10)) await uploadImage(f, siteId);
    setBusy(false);
    lib.reload();
  };
  return (
    <Modal open={open} onClose={onClose} title="Your images" size="lg">
      <div className="stack">
        <div
          className={`dropzone${over ? ' over' : ''}`}
          role="button"
          tabIndex={0}
          onClick={() => input.current?.click()}
          onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && input.current?.click()}
          onDragOver={(e) => (e.preventDefault(), setOver(true))}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setOver(false);
            upload(e.dataTransfer.files);
          }}
        >
          {busy ? <Spinner label="Uploading" /> : <Upload />}
          <b>Drop images here or click to upload</b>
          <span className="small">PNG, JPG, GIF, WebP or AVIF. Large photos are made smaller, and location details inside photos are removed.</span>
          <input ref={input} type="file" accept="image/png,image/jpeg,image/gif,image/webp,image/avif" multiple hidden onChange={(e) => upload(e.target.files)} />
        </div>
        {lib.data && (
          <>
            <p className="small muted">{bytes(lib.data.used)} used</p>
            {lib.data.items.length === 0 ? (
              <p className="muted">No images yet.</p>
            ) : (
              <div className="media-grid">
                {lib.data.items.map((m) => (
                  <div key={m.id} style={{ position: 'relative' }}>
                    <button type="button" onClick={() => (onPick(m.url), onClose())} aria-label={`Use ${m.name}`}>
                      <img src={m.url} alt="" loading="lazy" />
                    </button>
                    <button
                      type="button"
                      className="mini"
                      style={{ position: 'absolute', top: 4, right: 4, background: 'var(--panel)' }}
                      aria-label={`Delete ${m.name}`}
                      onClick={async () => {
                        try {
                          await del(`/api/media/${m.id}`);
                          lib.reload();
                        } catch (e) {
                          toastError(e);
                        }
                      }}
                    >
                      <Trash2 />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </div>
    </Modal>
  );
}

export function ImageInput({ label, value, onChange, siteId, help }: { label: string; value: string; onChange: (v: string) => void; siteId: string; help?: ReactNode }) {
  const [lib, setLib] = useState(false);
  const [busy, setBusy] = useState(false);
  const [crop, setCrop] = useState<File | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const v = String(value ?? '');
  const canCrop = /^(https:\/\/|\/media\/)/.test(v) && !/\.gif(\?|$)/i.test(v);
  const cropCurrent = async () => {
    setBusy(true);
    try {
      const r = await fetch(v, { mode: 'cors', credentials: 'omit' });
      const b = await r.blob();
      if (!r.ok || !IMAGE_TYPE.test(b.type)) throw new Error();
      setCrop(new File([b], decodeURIComponent(v.split('/').pop()?.split('?')[0] || 'image'), { type: b.type }));
    } catch {
      toast('This image is stored on another website, so it cannot be cropped here. Download it, then upload it again.', 'bad');
    } finally {
      setBusy(false);
    }
  };
  return (
    <FieldBox label={label} help={help}>
      {(id) => (
        <div className="stack" style={{ '--gap': '.5rem' } as any}>
          <div className="img-field">
            {isImageUrl(v) ? <img className="pv" src={v} alt="" /> : <div className="pv" style={{ display: 'grid', placeItems: 'center', fontSize: '.7rem', color: 'var(--muted)' }}>{v.startsWith('art:') || !v ? 'Artwork' : '—'}</div>}
            <div className="row wrap" style={{ '--gap': '.35rem' } as any}>
              <Button size="sm" icon={<ImagePlus />} busy={busy} onClick={() => file.current?.click()}>
                Upload
              </Button>
              <Button size="sm" icon={<Images />} onClick={() => setLib(true)}>
                Library
              </Button>
              {canCrop && (
                <Button size="sm" variant="ghost" icon={<Crop />} onClick={cropCurrent} disabled={busy}>
                  Crop
                </Button>
              )}
              <Button size="sm" variant="ghost" icon={<Sparkles />} onClick={() => onChange(`art:${Math.random().toString(36).slice(2, 8)}`)} title="A colourful generated artwork in your brand colours">
                Artwork
              </Button>
            </div>
          </div>
          <input id={id} className="input input-sm" placeholder="https://… or choose above" value={v.startsWith('art:') ? '' : v} onChange={(e) => onChange(e.target.value)} />
          <input
            ref={file}
            type="file"
            accept="image/png,image/jpeg,image/gif,image/webp,image/avif"
            hidden
            onChange={async (e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (!f) return;
              if (!IMAGE_TYPE.test(f.type)) {
                toast('Use a PNG, JPG, GIF, WebP or AVIF image.', 'bad');
                return;
              }
              // GIFs go straight up so their animation is kept; everything else can be cropped first.
              if (f.type !== 'image/gif') return setCrop(f);
              setBusy(true);
              const url = await uploadImage(f, siteId);
              setBusy(false);
              if (url) onChange(url);
            }}
          />
          <MediaLibrary open={lib} onClose={() => setLib(false)} onPick={onChange} siteId={siteId} />
          {crop && (
            <CropDialog
              file={crop}
              onCancel={() => setCrop(null)}
              onDone={async (f) => {
                const url = await uploadImage(f, siteId, true);
                if (url) {
                  onChange(url);
                  setCrop(null);
                }
              }}
            />
          )}
        </div>
      )}
    </FieldBox>
  );
}

export function LinkInput({ label, value, onChange, doc }: { label: string; value: string; onChange: (v: string) => void; doc: SiteDoc }) {
  const anchors = doc.pages.flatMap((p) => p.blocks.filter((b) => b.style?.anchor).map((b) => `#${b.style!.anchor}`));
  const id = `dl-${label.replace(/\W/g, '')}`;
  return (
    <FieldBox label={label} help="A page like /contact, a section like #about, a phone number tel:+91…, or a full web address.">
      {(fid) => (
        <>
          <input id={fid} className="input input-sm" list={id} value={value ?? ''} onChange={(e) => onChange(e.target.value)} placeholder="/contact" />
          <datalist id={id}>
            {doc.pages.map((p) => (
              <option key={p.id} value={'/' + p.slug}>
                {p.title}
              </option>
            ))}
            {anchors.map((a) => (
              <option key={a} value={a} />
            ))}
            {doc.business.phone && <option value={`tel:${doc.business.phone.replace(/\s/g, '')}`}>Call {doc.business.phone}</option>}
            {doc.business.whatsapp && <option value={`https://wa.me/${doc.business.whatsapp.replace(/\D/g, '')}`}>WhatsApp chat</option>}
          </datalist>
        </>
      )}
    </FieldBox>
  );
}

function emptyItem(fields: Field[]) {
  const o: Record<string, unknown> = {};
  for (const f of fields) o[f.key] = f.type === 'toggle' ? false : f.type === 'list' ? [] : f.type === 'number' ? 0 : '';
  return o;
}

export function ListEditor({ field, value, onChange, ctx }: { field: Field; value: any[]; onChange: (v: any[]) => void; ctx: FieldCtx }) {
  const items = Array.isArray(value) ? value : [];
  const max = field.max ?? 24;
  const [open, setOpen] = useState<number | null>(null);
  const set = (i: number, k: string, v: unknown) => onChange(items.map((it, j) => (j === i ? { ...it, [k]: v } : it)));
  const move = (i: number, dir: -1 | 1) => {
    const next = [...items];
    const [x] = next.splice(i, 1);
    next.splice(i + dir, 0, x);
    onChange(next);
    setOpen(i + dir);
  };
  return (
    <div className="field">
      <span className="label">{field.label}</span>
      <div className="list-items">
        {items.map((it, i) => (
          <details key={i} className="list-item" open={open === i} onToggle={(e) => (e.currentTarget as HTMLDetailsElement).open && setOpen(i)}>
            <summary>
              <span className="ellipsis">{String((field.itemLabel && it?.[field.itemLabel]) || it?.title || it?.name || it?.label || `Item ${i + 1}`)}</span>
              <button type="button" className="mini" aria-label="Move up" disabled={i === 0} onClick={(e) => (e.preventDefault(), move(i, -1))}>
                <ArrowUp />
              </button>
              <button type="button" className="mini" aria-label="Move down" disabled={i === items.length - 1} onClick={(e) => (e.preventDefault(), move(i, 1))}>
                <ArrowDown />
              </button>
              <button type="button" className="mini" aria-label="Duplicate item" disabled={items.length >= max} onClick={(e) => (e.preventDefault(), onChange([...items.slice(0, i + 1), structuredClone(it), ...items.slice(i + 1)]))}>
                <Copy />
              </button>
              <button type="button" className="mini" aria-label="Remove item" onClick={(e) => (e.preventDefault(), onChange(items.filter((_, j) => j !== i)))}>
                <Trash2 />
              </button>
            </summary>
            {open === i && (
              <div className="inner">
                {(field.fields ?? []).map((f) => (
                  <FieldEditor key={f.key} field={f} value={it?.[f.key]} onChange={(v) => set(i, f.key, v)} ctx={ctx} />
                ))}
              </div>
            )}
          </details>
        ))}
      </div>
      <Button size="sm" icon={<Plus />} disabled={items.length >= max} onClick={() => (onChange([...items, emptyItem(field.fields ?? [])]), setOpen(items.length))}>
        Add {field.label.toLowerCase().replace(/s$/, '')}
      </Button>
    </div>
  );
}

export function FieldEditor({ field: f, value, onChange, ctx }: { field: Field; value: any; onChange: (v: any) => void; ctx: FieldCtx }) {
  switch (f.type) {
    case 'text':
      return <FieldBox label={f.label} help={f.help}>{(id) => <input id={id} className="input input-sm" value={value ?? ''} placeholder={f.placeholder} onChange={(e) => onChange(e.target.value)} />}</FieldBox>;
    case 'textarea':
      return <FieldBox label={f.label} help={f.help}>{(id) => <textarea id={id} className="textarea" rows={3} style={{ minHeight: 72 }} value={value ?? ''} placeholder={f.placeholder} onChange={(e) => onChange(e.target.value)} />}</FieldBox>;
    case 'richtext':
      return (
        <FieldBox label={f.label} help={f.help ?? 'Use **bold**, *italic*, [link text](https://…), lines starting with - for lists and ## for headings.'}>
          {(id) => <textarea id={id} className="textarea" rows={7} value={value ?? ''} onChange={(e) => onChange(e.target.value)} />}
        </FieldBox>
      );
    case 'code':
      return (
        <FieldBox label={f.label} help={f.help}>
          {(id) => <textarea id={id} className="textarea code" rows={8} value={value ?? ''} onChange={(e) => onChange(e.target.value)} />}
        </FieldBox>
      );
    case 'number':
      return <FieldBox label={f.label} help={f.help}>{(id) => <input id={id} type="number" className="input input-sm" value={value ?? ''} onChange={(e) => onChange(e.target.value === '' ? '' : Number(e.target.value))} />}</FieldBox>;
    case 'url':
      return <LinkInput label={f.label} value={value} onChange={onChange} doc={ctx.doc} />;
    case 'select':
      return (
        <FieldBox label={f.label} help={f.help}>
          {(id) => (
            <select id={id} className="select input-sm" value={value ?? f.options?.[0]?.value ?? ''} onChange={(e) => onChange(e.target.value)}>
              {(f.options ?? []).map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          )}
        </FieldBox>
      );
    case 'toggle':
      return <Switch checked={value !== false && value !== undefined && value !== ''} onChange={onChange} label={f.label} help={f.help} />;
    case 'color':
      return <ColorInput label={f.label} value={value || '#000000'} onChange={onChange} />;
    case 'image':
      return <ImageInput label={f.label} value={value} onChange={onChange} siteId={ctx.siteId} help={f.help} />;
    case 'list':
      return <ListEditor field={f} value={value} onChange={onChange} ctx={ctx} />;
    default:
      return <Callout tone="warn">Unsupported field: {errMsg(f.type)}</Callout>;
  }
}
