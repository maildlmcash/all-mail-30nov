// Thin fetch wrapper: JSON in/out, CSRF header on writes, typed errors.
export class ApiError extends Error {
  constructor(message: string, public status: number, public code?: string) {
    super(message);
  }
}

const csrf = () => decodeURIComponent(document.cookie.match(/(?:^|;\s*)aiw_csrf=([^;]+)/)?.[1] ?? '');
let onAuthLost: (() => void) | null = null;
export const setAuthLostHandler = (fn: () => void) => (onAuthLost = fn);

export async function api<T = any>(path: string, opts: { method?: string; body?: unknown; signal?: AbortSignal } = {}): Promise<T> {
  const method = opts.method ?? (opts.body !== undefined ? 'POST' : 'GET');
  const isForm = typeof FormData !== 'undefined' && opts.body instanceof FormData;
  const headers: Record<string, string> = { accept: 'application/json' };
  if (opts.body !== undefined && !isForm) headers['content-type'] = 'application/json';
  if (method !== 'GET' && method !== 'HEAD') headers['x-csrf-token'] = csrf();
  let res: Response;
  try {
    res = await fetch(path, { method, headers, credentials: 'same-origin', signal: opts.signal, body: isForm ? (opts.body as FormData) : opts.body !== undefined ? JSON.stringify(opts.body) : undefined });
  } catch (e: any) {
    if (e?.name === 'AbortError') throw e;
    throw new ApiError('No connection. Check your internet and try again.', 0, 'network');
  }
  const type = res.headers.get('content-type') ?? '';
  const data: any = type.includes('json') ? await res.json().catch(() => ({})) : await res.text();
  if (!res.ok) {
    const err = new ApiError((data && data.error) || `Request failed (${res.status})`, res.status, data?.code);
    if (res.status === 401 && data?.code === 'auth') onAuthLost?.();
    throw err;
  }
  return data as T;
}

export const get = <T = any>(path: string, signal?: AbortSignal) => api<T>(path, { signal });
export const post = <T = any>(path: string, body: unknown = {}) => api<T>(path, { method: 'POST', body });
export const put = <T = any>(path: string, body: unknown = {}) => api<T>(path, { method: 'PUT', body });
export const patch = <T = any>(path: string, body: unknown = {}) => api<T>(path, { method: 'PATCH', body });
export const del = <T = any>(path: string) => api<T>(path, { method: 'DELETE' });

export const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e));
