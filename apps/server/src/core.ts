import type { FastifyReply, FastifyRequest } from 'fastify';
import { z, type ZodTypeAny } from 'zod';
import type { DB } from './db/index.ts';
import { json, now } from './db/index.ts';
import { config } from './config.ts';
import { safeEqual, sha256, token } from './security/crypto.ts';

export class HttpError extends Error {
  constructor(public statusCode: number, message: string, public code?: string) {
    super(message);
  }
}
export const fail = (status: number, message: string, code?: string): never => {
  throw new HttpError(status, message, code);
};

export function parse<S extends ZodTypeAny>(schema: S, data: unknown): z.infer<S> {
  const r = schema.safeParse(data ?? {});
  if (!r.success) {
    const i = r.error.issues[0];
    fail(400, `${i.path.join('.') || 'input'}: ${i.message}`, 'validation');
  }
  return r.data as z.infer<S>;
}

export const ipOf = (req: FastifyRequest) => String(req.ip || '').slice(0, 64);

// ---------------------------------------------------------------- host routing
export interface HostInfo { kind: 'app' | 'site' | 'unknown'; host: string; tenantId?: string; siteId?: string; slug?: string; base?: string }
export const PLATFORM = 'tn_platform';
/** hostname -> verified custom domain (site) or distributor panel domain. Refreshed on change and every minute. */
export const hostMap = new Map<string, { kind: 'site' | 'panel'; targetId: string; tenantId: string }>();

export async function refreshHostMap(db: DB) {
  const rows = await db.all("SELECT hostname, kind, target_id, tenant_id FROM domains WHERE status = 'active'");
  hostMap.clear();
  for (const r of rows) hostMap.set(r.hostname, { kind: r.kind, targetId: r.target_id, tenantId: r.tenant_id });
}

export function classifyHost(rawHost: string | undefined): HostInfo {
  const host = String(rawHost ?? '').toLowerCase().trim();
  const hn = host.replace(/:\d+$/, '').replace(/\.$/, '');
  if (host === config.appHost || hn === config.appHostname) return { kind: 'app', host: hn, tenantId: PLATFORM };
  const d = hostMap.get(hn);
  if (d?.kind === 'panel') return { kind: 'app', host: hn, tenantId: d.tenantId };
  if (d?.kind === 'site') return { kind: 'site', host: hn, siteId: d.targetId, tenantId: d.tenantId };
  // Path mode has a single host for the dashboard (plus the platform's preview URLs); sites live under /s/<name>.
  if (config.pathSites) return { kind: 'app', host: hn, tenantId: PLATFORM };
  const sd = config.sitesDomain;
  if (hn.endsWith('.' + sd)) {
    const slug = hn.slice(0, -(sd.length + 1));
    if (/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(slug)) return { kind: 'site', host: hn, slug };
  }
  return { kind: 'unknown', host: hn };
}
export const hostOf = (req: FastifyRequest): HostInfo => (req.raw as any).aiw ?? classifyHost(req.headers.host);

// ---------------------------------------------------------------- sessions
export const SID = 'aiw_sid';
export const CSRF = 'aiw_csrf';
const IDLE_MS = 12 * 3600_000;
const ABS_MS = 7 * 24 * 3600_000;

export interface User {
  id: string; tenant_id: string; email: string; name: string; role: 'super_admin' | 'admin' | 'distributor' | 'user'; status: string;
  plan_id: string | null; plan_expires_at: string | null; totp_enabled: number; totp_secret_enc: string | null; totp_last_step: number;
  backup_codes: string; failed_logins: number; locked_until: string | null; password_hash: string; created_at: string; last_login_at: string | null;
  notify?: string;
}
export interface Auth { user: User; sessionId: string; csrf: string; mfaPending: boolean }

const cookieOpts = (maxAgeMs: number, httpOnly: boolean) => ({ httpOnly, secure: config.https, sameSite: 'strict' as const, path: '/', maxAge: Math.floor(maxAgeMs / 1000) });

export async function createSession(db: DB, user: User, req: FastifyRequest, reply: FastifyReply, mfaPending = false) {
  const tok = token(32);
  const csrf = token(24);
  const t = now();
  await db.run('INSERT INTO sessions (id, user_id, csrf, ip, user_agent, mfa_pending, created_at, last_seen_at, expires_at) VALUES (?,?,?,?,?,?,?,?,?)', [
    sha256(tok), user.id, csrf, ipOf(req), String(req.headers['user-agent'] ?? '').slice(0, 300), mfaPending ? 1 : 0, t, t, new Date(Date.now() + ABS_MS).toISOString(),
  ]);
  reply.setCookie(SID, tok, cookieOpts(ABS_MS, true));
  reply.setCookie(CSRF, csrf, cookieOpts(ABS_MS, false));
  return csrf;
}

export async function destroySession(db: DB, req: FastifyRequest, reply: FastifyReply) {
  const tok = req.cookies[SID];
  if (tok) await db.run('DELETE FROM sessions WHERE id = ?', [sha256(tok)]);
  reply.clearCookie(SID, { path: '/' });
  reply.clearCookie(CSRF, { path: '/' });
}

export async function loadAuth(db: DB, req: FastifyRequest): Promise<Auth | null> {
  if ((req as any)._auth !== undefined) return (req as any)._auth;
  let result: Auth | null = null;
  const tok = req.cookies[SID];
  if (tok && tok.length < 100) {
    const s = await db.get('SELECT * FROM sessions WHERE id = ?', [sha256(tok)]);
    const t = Date.now();
    if (s && Date.parse(s.expires_at) > t && t - Date.parse(s.last_seen_at) < IDLE_MS) {
      const u = await db.get<User>('SELECT * FROM users WHERE id = ?', [s.user_id]);
      if (u && u.status === 'active') {
        if (t - Date.parse(s.last_seen_at) > 60_000) await db.run('UPDATE sessions SET last_seen_at = ? WHERE id = ?', [now(), s.id]);
        result = { user: u, sessionId: s.id, csrf: s.csrf, mfaPending: !!s.mfa_pending };
      }
    } else if (s) await db.run('DELETE FROM sessions WHERE id = ?', [s.id]);
  }
  (req as any)._auth = result;
  return result;
}

/** Logged-in user with a completed 2FA step. Also enforces CSRF + same-origin on state-changing requests. */
export async function requireUser(db: DB, req: FastifyRequest, roles?: User['role'][]): Promise<Auth> {
  const a = await loadAuth(db, req);
  if (!a) fail(401, 'Please sign in', 'auth');
  if (a!.mfaPending) fail(401, 'Two-factor verification required', 'mfa');
  if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
    const h = String(req.headers['x-csrf-token'] ?? '');
    if (!h || !safeEqual(h, a!.csrf)) fail(403, 'Security check failed. Please reload the page.', 'csrf');
    const origin = req.headers.origin;
    if (origin) {
      let oh = '';
      try {
        oh = new URL(origin).host.toLowerCase();
      } catch {
        /* "null" or malformed origin */
      }
      if (oh !== String(req.headers.host).toLowerCase()) fail(403, 'Cross-origin request blocked', 'origin');
    }
  }
  if (roles && !roles.includes(a!.user.role)) fail(403, 'You do not have access to this area');
  return a!;
}

export const isAdmin = (u: Pick<User, 'role'>) => u.role === 'super_admin' || u.role === 'admin';

export const publicUser = (u: User) => ({
  id: u.id, email: u.email, name: u.name, role: u.role, status: u.status, tenantId: u.tenant_id, planId: u.plan_id, planExpiresAt: u.plan_expires_at,
  twoFactor: !!u.totp_enabled, createdAt: u.created_at, lastLoginAt: u.last_login_at, notifyLeads: json<any>(u.notify, {}).leads !== false,
});

// ---------------------------------------------------------------- plans & limits
export interface Limits { sites: number; pages: number; customDomain: boolean; removeBadge: boolean; customCode: boolean; ecommerce: boolean; mobileApp: boolean; api: boolean; storageMb: number; aiBuilds: number }
export const FREE_LIMITS: Limits = { sites: 1, pages: 6, customDomain: false, removeBadge: false, customCode: false, ecommerce: false, mobileApp: false, api: false, storageMb: 100, aiBuilds: 3 };
export const UNLIMITED: Limits = { sites: 100000, pages: 50, customDomain: true, removeBadge: true, customCode: true, ecommerce: true, mobileApp: true, api: true, storageMb: 100000, aiBuilds: 100000 };

export async function limitsFor(db: DB, user: Pick<User, 'role' | 'plan_id' | 'plan_expires_at'>): Promise<Limits> {
  if (isAdmin(user) || user.role === 'distributor') return UNLIMITED;
  if (!user.plan_id) return FREE_LIMITS;
  if (user.plan_expires_at && Date.parse(user.plan_expires_at) < Date.now()) return FREE_LIMITS;
  const p = await db.get('SELECT limits FROM plans WHERE id = ?', [user.plan_id]);
  return p ? { ...FREE_LIMITS, ...json(p.limits, {}) } : FREE_LIMITS;
}

export async function getSetting<T>(db: DB, key: string, d: T): Promise<T> {
  const r = await db.get('SELECT value FROM settings WHERE key = ?', [key]);
  return r ? json(r.value, d) : d;
}
export async function setSetting(db: DB, key: string, value: unknown) {
  await db.run('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value', [key, JSON.stringify(value)]);
}

export interface Branding { name: string; logo?: string; primary: string; accent: string; supportEmail?: string; hidePlatform?: boolean; allowSignup?: boolean }
export async function brandingFor(db: DB, tenantId: string): Promise<Branding> {
  const platform = await getSetting<Branding>(db, 'branding', { name: config.brandName, primary: '#0B6E79', accent: '#F0A30A', allowSignup: true });
  if (!tenantId || tenantId === PLATFORM) return platform;
  const t = await db.get('SELECT name, branding, status FROM tenants WHERE id = ?', [tenantId]);
  if (!t || t.status !== 'active') return platform;
  return { ...platform, name: t.name, ...json(t.branding, {}) };
}
