// Shared UI building blocks. Native elements first (dialog, details, input) for accessibility.
import {
  createContext, useCallback, useContext, useEffect, useId, useRef, useState, useSyncExternalStore,
  type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes,
} from 'react';
import { AlertTriangle, Check, CheckCircle2, Copy, Info, Loader2, X, XCircle } from 'lucide-react';
import { errMsg, get } from '../lib/api';

// ---------------------------------------------------------------- buttons
type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'accent' | 'ghost' | 'danger' | 'default'; size?: 'sm' | 'lg'; icon?: ReactNode; busy?: boolean; block?: boolean };
export function Button({ variant = 'default', size, icon, busy, block, className = '', children, disabled, ...rest }: BtnProps) {
  const cls = ['btn', variant !== 'default' && `btn-${variant}`, size && `btn-${size}`, !children && 'btn-icon', block && 'btn-block', className].filter(Boolean).join(' ');
  return (
    <button type="button" className={cls} disabled={disabled || busy} aria-busy={busy || undefined} {...rest}>
      {busy ? <Loader2 className="spin" aria-hidden /> : icon}
      {children}
    </button>
  );
}

export const Spinner = ({ label = 'Loading' }: { label?: string }) => (
  <div className="loading" role="status">
    <Loader2 className="spin" aria-hidden />
    <span className="sr-only">{label}</span>
  </div>
);

// ---------------------------------------------------------------- form fields
export function Field({ label, help, error, children, id, className = '' }: { label?: ReactNode; help?: ReactNode; error?: string | null; children: (id: string) => ReactNode; id?: string; className?: string }) {
  const auto = useId();
  const fid = id ?? auto;
  return (
    <div className={`field ${className}`}>
      {label && (
        <label className="label" htmlFor={fid}>
          {label}
        </label>
      )}
      {children(fid)}
      {error ? <div className="err" role="alert">{error}</div> : help ? <div className="help">{help}</div> : null}
    </div>
  );
}

export function TextInput({ label, help, error, className = '', id, ...rest }: InputHTMLAttributes<HTMLInputElement> & { label?: ReactNode; help?: ReactNode; error?: string | null }) {
  return <Field id={id} label={label} help={help} error={error} className={className}>{(fid) => <input id={fid} className="input" aria-invalid={error ? true : undefined} {...rest} />}</Field>;
}
export function TextArea({ label, help, error, code, className = '', id, ...rest }: TextareaHTMLAttributes<HTMLTextAreaElement> & { label?: ReactNode; help?: ReactNode; error?: string | null; code?: boolean }) {
  return <Field id={id} label={label} help={help} error={error} className={className}>{(fid) => <textarea id={fid} className={`textarea${code ? ' code' : ''}`} spellCheck={code ? false : undefined} {...rest} />}</Field>;
}
export function SelectInput({ label, help, options, className = '', id, ...rest }: SelectHTMLAttributes<HTMLSelectElement> & { label?: ReactNode; help?: ReactNode; options: { value: string; label: string }[] }) {
  return (
    <Field id={id} label={label} help={help} className={className}>
      {(fid) => (
        <select id={fid} className="select" {...rest}>
          {options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      )}
    </Field>
  );
}

export function Switch({ checked, onChange, label, help, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: ReactNode; help?: ReactNode; disabled?: boolean }) {
  return (
    <label className="switch">
      <input type="checkbox" role="switch" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span className="track" aria-hidden />
      <span>
        <span style={{ fontWeight: 500 }}>{label}</span>
        {help && <span className="help" style={{ display: 'block', fontSize: '.82rem', color: 'var(--muted)' }}>{help}</span>}
      </span>
    </label>
  );
}

export function Chips<T extends string>({ value, onChange, options, label }: { value: T | T[]; onChange: (v: T) => void; options: { value: T; label: ReactNode }[]; label: string }) {
  const sel = (v: T) => (Array.isArray(value) ? value.includes(v) : value === v);
  return (
    <div className="chips" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" className="chip" aria-pressed={sel(o.value)} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Segmented<T extends string>({ value, onChange, options, label }: { value: T; onChange: (v: T) => void; options: { value: T; label: ReactNode; title?: string }[]; label: string }) {
  return (
    <div className="seg" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" aria-pressed={value === o.value} title={o.title} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function ColorInput({ value, onChange, label }: { value: string; onChange: (v: string) => void; label: string }) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  return (
    <Field label={label}>
      {(id) => (
        <div className="color-input">
          <input type="color" aria-label={`${label} picker`} value={/^#[0-9a-f]{6}$/i.test(value) ? value : '#000000'} onChange={(e) => onChange(e.target.value.toUpperCase())} />
          <input
            id={id}
            className="input input-sm mono"
            value={text}
            maxLength={7}
            onChange={(e) => {
              setText(e.target.value);
              if (/^#[0-9a-f]{6}$/i.test(e.target.value)) onChange(e.target.value.toUpperCase());
            }}
          />
        </div>
      )}
    </Field>
  );
}

// ---------------------------------------------------------------- feedback
export function Badge({ tone, children, plain }: { tone?: 'good' | 'warn' | 'bad' | 'brand' | 'accent'; children: ReactNode; plain?: boolean }) {
  return <span className={`badge${tone ? ' ' + tone : ''}${plain ? ' plain' : ''}`}>{children}</span>;
}
export function StatusBadge({ status }: { status: string }) {
  const map: Record<string, [any, string]> = {
    published: ['good', 'Live'], draft: [undefined, 'Draft'], suspended: ['bad', 'Suspended'], active: ['good', 'Active'], pending: ['warn', 'Waiting for DNS'],
    paid: ['good', 'Paid'], created: ['warn', 'Awaiting payment'], failed: ['bad', 'Failed'], requested: ['warn', 'Requested'], approved: ['brand', 'Approved'],
    building: ['brand', 'Building'], ready: ['good', 'Ready'], rejected: ['bad', 'Rejected'], error: ['bad', 'Error'],
  };
  const [tone, label] = map[status] ?? [undefined, status];
  return <Badge tone={tone}>{label}</Badge>;
}
/** Order states read differently from site or domain states ("pending" means waiting for the buyer here). */
export function OrderStatus({ status }: { status: string }) {
  const map: Record<string, [any, string]> = {
    created: ['warn', 'Not paid'], pending: ['warn', 'Awaiting payment'], paid: ['good', 'Paid'], failed: ['bad', 'Failed'],
    refunded: [undefined, 'Refunded'], partially_refunded: ['accent', 'Partly refunded'],
  };
  const [tone, label] = map[status] ?? [undefined, status];
  return <Badge tone={tone}>{label}</Badge>;
}
export function PayoutStatus({ status }: { status: string }) {
  const map: Record<string, [any, string]> = { requested: ['warn', 'Waiting'], paid: ['good', 'Paid'], rejected: ['bad', 'Not approved'] };
  const [tone, label] = map[status] ?? [undefined, status];
  return <Badge tone={tone}>{label}</Badge>;
}

export function Callout({ tone = 'info', children, title }: { tone?: 'info' | 'warn' | 'bad' | 'good'; children: ReactNode; title?: ReactNode }) {
  const Icon = tone === 'bad' ? XCircle : tone === 'warn' ? AlertTriangle : tone === 'good' ? CheckCircle2 : Info;
  return (
    <div className={`callout ${tone}`} role={tone === 'bad' ? 'alert' : undefined}>
      <Icon aria-hidden />
      <div className="stack" style={{ '--gap': '.25rem' } as any}>
        {title && <b>{title}</b>}
        <div>{children}</div>
      </div>
    </div>
  );
}

export function Empty({ icon, title, children, action }: { icon?: ReactNode; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="empty">
      {icon}
      <h3>{title}</h3>
      {children && <p>{children}</p>}
      {action}
    </div>
  );
}

// ---------------------------------------------------------------- toasts
type Toast = { id: number; tone: 'good' | 'bad' | 'info'; text: ReactNode };
let toasts: Toast[] = [];
const tl = new Set<() => void>();
let tid = 0;
export function toast(text: ReactNode, tone: Toast['tone'] = 'good', ms = 4200) {
  const id = ++tid;
  toasts = [...toasts, { id, tone, text }].slice(-4);
  tl.forEach((l) => l());
  setTimeout(() => dismiss(id), ms);
}
export const toastError = (e: unknown) => toast(errMsg(e), 'bad', 6500);
function dismiss(id: number) {
  toasts = toasts.filter((t) => t.id !== id);
  tl.forEach((l) => l());
}
export function Toasts() {
  const list = useSyncExternalStore(
    (l) => {
      tl.add(l);
      return () => tl.delete(l);
    },
    () => toasts,
  );
  return (
    <div className="toasts" aria-live="polite">
      {list.map((t) => (
        <div key={t.id} className={`toast ${t.tone}`} role={t.tone === 'bad' ? 'alert' : 'status'}>
          <div className="msg">{t.text}</div>
          <button type="button" aria-label="Dismiss" onClick={() => dismiss(t.id)}>
            <X size={16} />
          </button>
        </div>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------- modal (native <dialog>)
export function Modal({ open, onClose, title, children, footer, size }: { open: boolean; onClose: () => void; title: ReactNode; children: ReactNode; footer?: ReactNode; size?: 'lg' | 'xl' }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      className={`modal${size ? ' ' + size : ''}`}
      onClose={onClose}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === ref.current) onClose();
      }}
    >
      {open && (
        <div style={{ display: 'flex', flexDirection: 'column', height: size === 'xl' ? '100%' : undefined, maxHeight: 'inherit' }}>
          <div className="modal-head">
            <h2>{title}</h2>
            <span className="spacer" />
            <button type="button" className="mini" aria-label="Close" onClick={onClose}>
              <X />
            </button>
          </div>
          <div className="modal-body" style={{ flex: 1 }}>
            {children}
          </div>
          {footer && <div className="modal-foot">{footer}</div>}
        </div>
      )}
    </dialog>
  );
}

// Promise-based confirm dialog: `if (await confirmDialog({...}))`
type ConfirmReq = { title: string; body?: ReactNode; confirm?: string; danger?: boolean; resolve: (v: boolean) => void };
let pending: ConfirmReq | null = null;
const cl = new Set<() => void>();
export function confirmDialog(o: Omit<ConfirmReq, 'resolve'>): Promise<boolean> {
  return new Promise((resolve) => {
    pending = { ...o, resolve };
    cl.forEach((l) => l());
  });
}
export function ConfirmHost() {
  const req = useSyncExternalStore(
    (l) => {
      cl.add(l);
      return () => cl.delete(l);
    },
    () => pending,
  );
  const done = (v: boolean) => {
    req?.resolve(v);
    pending = null;
    cl.forEach((l) => l());
  };
  return (
    <Modal
      open={!!req}
      onClose={() => done(false)}
      title={req?.title ?? ''}
      footer={
        <>
          <Button onClick={() => done(false)}>Cancel</Button>
          <Button variant={req?.danger ? 'danger' : 'primary'} onClick={() => done(true)} autoFocus>
            {req?.confirm ?? 'Confirm'}
          </Button>
        </>
      }
    >
      <div className="muted">{req?.body}</div>
    </Modal>
  );
}

// ---------------------------------------------------------------- copy + menu
export function CopyField({ value, label, secret }: { value: string; label?: string; secret?: boolean }) {
  const [done, setDone] = useState(false);
  const [show, setShow] = useState(!secret);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setDone(true);
      setTimeout(() => setDone(false), 1500);
    } catch {
      toast('Copy is blocked by the browser. Select the text and copy it.', 'info');
    }
  };
  return (
    <div className="copy" aria-label={label}>
      <code>{show ? value : '•'.repeat(Math.min(32, value.length))}</code>
      {secret && (
        <button type="button" className="btn btn-sm btn-ghost" onClick={() => setShow(!show)}>
          {show ? 'Hide' : 'Show'}
        </button>
      )}
      <button type="button" className="btn btn-sm" onClick={copy} aria-label={`Copy ${label ?? ''}`}>
        {done ? <Check /> : <Copy />}
        {done ? 'Copied' : 'Copy'}
      </button>
    </div>
  );
}

export function Menu({ button, children, align = 'down', label }: { button: (p: { onClick: () => void; 'aria-expanded': boolean; 'aria-haspopup': 'menu' }) => ReactNode; children: (close: () => void) => ReactNode; align?: 'up' | 'down'; label: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const off = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', off);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('mousedown', off);
      document.removeEventListener('keydown', esc);
    };
  }, [open]);
  return (
    <div className="menu" ref={ref}>
      {button({ onClick: () => setOpen(!open), 'aria-expanded': open, 'aria-haspopup': 'menu' })}
      {open && (
        <div className={`menu-pop ${align}`} role="menu" aria-label={label}>
          {children(() => setOpen(false))}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- data loading
export function useData<T = any>(url: string | null, deps: unknown[] = []) {
  const [state, setState] = useState<{ data: T | null; error: string | null; loading: boolean }>({ data: null, error: null, loading: !!url });
  const [n, setN] = useState(0);
  useEffect(() => {
    if (!url) return;
    const ctl = new AbortController();
    setState((s) => ({ ...s, loading: true, error: null }));
    get<T>(url, ctl.signal)
      .then((data) => setState({ data, error: null, loading: false }))
      .catch((e) => e?.name !== 'AbortError' && setState((s) => ({ ...s, error: errMsg(e), loading: false })));
    return () => ctl.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url, n, ...deps]);
  const reload = useCallback(() => setN((x) => x + 1), []);
  return { ...state, reload, setData: (fn: (d: T) => T) => setState((s) => (s.data ? { ...s, data: fn(s.data) } : s)) };
}

export function Loadable<T>({ state, children }: { state: { data: T | null; error: string | null; loading: boolean; reload: () => void }; children: (d: T) => ReactNode }) {
  if (state.error && !state.data)
    return (
      <Callout tone="bad" title="This page could not load">
        {state.error}{' '}
        <button className="linkish" type="button" onClick={state.reload}>
          Try again
        </button>
      </Callout>
    );
  if (!state.data) return <Spinner />;
  return <>{children(state.data)}</>;
}

/** Runs an async action with busy state and error toast. */
export function useAction() {
  const [busy, setBusy] = useState<string | null>(null);
  const run = useCallback(async <T,>(key: string, fn: () => Promise<T>, ok?: ReactNode): Promise<T | undefined> => {
    setBusy(key);
    try {
      const r = await fn();
      if (ok) toast(ok);
      return r;
    } catch (e) {
      toastError(e);
      return undefined;
    } finally {
      setBusy(null);
    }
  }, []);
  return { busy, run };
}

// ---------------------------------------------------------------- page scaffolding
export function PageHead({ title, sub, actions, crumb }: { title: ReactNode; sub?: ReactNode; actions?: ReactNode; crumb?: ReactNode }) {
  return (
    <header className="page-head">
      <div style={{ minWidth: 0 }}>
        {crumb}
        <h1>{title}</h1>
        {sub && <p className="sub">{sub}</p>}
      </div>
      {actions && <div className="actions">{actions}</div>}
    </header>
  );
}

const PanelCtx = createContext(false);
export function Panel({ title, sub, actions, children, pad = true }: { title?: ReactNode; sub?: ReactNode; actions?: ReactNode; children: ReactNode; pad?: boolean }) {
  const nested = useContext(PanelCtx);
  return (
    <section className="panel" style={nested ? { borderRadius: 'var(--r-m)' } : undefined}>
      {title && (
        <div className="panel-head">
          <div style={{ minWidth: 0, flex: 1 }}>
            <h2 style={{ fontSize: '1.05rem' }}>{title}</h2>
            {sub && <p>{sub}</p>}
          </div>
          {actions}
        </div>
      )}
      <PanelCtx.Provider value>{pad ? <div className="panel-pad">{children}</div> : children}</PanelCtx.Provider>
    </section>
  );
}
