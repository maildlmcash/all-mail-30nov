// A tiny history router: path patterns with :params, query helpers, <Link>.
import { useEffect, useSyncExternalStore, type AnchorHTMLAttributes, type MouseEvent } from 'react';

const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());
window.addEventListener('popstate', notify);

let blocker: (() => boolean) | null = null;
/** Lets a page (the editor) ask before navigating away with unsaved work. */
export const setNavBlocker = (fn: (() => boolean) | null) => (blocker = fn);

export function navigate(to: string, opts: { replace?: boolean } = {}) {
  if (blocker && !blocker()) return;
  if (to === location.pathname + location.search) return;
  history[opts.replace ? 'replaceState' : 'pushState'](null, '', to);
  notify();
  if (!opts.replace) window.scrollTo(0, 0);
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
const snapshot = () => location.pathname + location.search;

export function useLocation() {
  const full = useSyncExternalStore(subscribe, snapshot);
  const url = new URL(full, location.origin);
  return { path: url.pathname, query: url.searchParams, full };
}

export function match(pattern: string, path: string): Record<string, string> | null {
  const p = pattern.split('/').filter(Boolean);
  const s = path.split('/').filter(Boolean);
  if (p.length !== s.length && !pattern.endsWith('*')) return null;
  const out: Record<string, string> = {};
  for (let i = 0; i < p.length; i++) {
    if (p[i] === '*') return out;
    if (p[i].startsWith(':')) out[p[i].slice(1)] = decodeURIComponent(s[i] ?? '');
    else if (p[i] !== s[i]) return null;
  }
  return out;
}

export function Link({ to, replace, exact, onClick, ...rest }: AnchorHTMLAttributes<HTMLAnchorElement> & { to: string; replace?: boolean; exact?: boolean }) {
  const { path } = useLocation();
  const target = to.split('?')[0];
  const current = target === '/' || exact ? path === target : path === target || path.startsWith(target + '/');
  const handle = (e: MouseEvent<HTMLAnchorElement>) => {
    onClick?.(e);
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || rest.target) return;
    e.preventDefault();
    navigate(to, { replace });
  };
  return <a href={to} aria-current={current ? 'page' : undefined} onClick={handle} {...rest} />;
}

export function useTitle(title: string, brand: string) {
  useEffect(() => {
    document.title = title ? `${title} – ${brand}` : brand;
  }, [title, brand]);
}

export function setQuery(params: Record<string, string | null>) {
  const u = new URL(location.href);
  for (const [k, v] of Object.entries(params)) v === null || v === '' ? u.searchParams.delete(k) : u.searchParams.set(k, v);
  navigate(u.pathname + u.search, { replace: true });
}
