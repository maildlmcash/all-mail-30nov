// Who is signed in, their plan limits and the brand (platform or reseller) to paint the dashboard with.
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { get, post, setAuthLostHandler } from './api';

// Kept local so the dashboard shell does not load the site engine up front.
function lum(hex: string) {
  const h = /^#[0-9a-f]{6}$/i.test(hex) ? hex : '#000000';
  const [r, g, b] = [1, 3, 5].map((i) => {
    const v = parseInt(h.slice(i, i + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
const onColor = (bg: string) => {
  const l = lum(bg);
  return 1.05 / (l + 0.05) >= (l + 0.05) / (lum('#0B0D12') + 0.05) ? '#FFFFFF' : '#0B0D12';
};

export interface Branding { name: string; logo?: string; primary: string; accent: string; supportEmail?: string; allowSignup?: boolean }
export interface Limits { sites: number; pages: number; customDomain: boolean; removeBadge: boolean; customCode: boolean; ecommerce: boolean; mobileApp: boolean; api: boolean; storageMb: number; aiBuilds: number }
export interface Me {
  id: string; email: string; name: string; role: 'super_admin' | 'admin' | 'distributor' | 'user'; status: string; tenantId: string;
  planId: string | null; planExpiresAt: string | null; twoFactor: boolean; createdAt: string; lastLoginAt: string | null; notifyLeads?: boolean;
}
interface SessionState {
  ready: boolean;
  user: Me | null;
  limits: Limits | null;
  plan: { id: string; name: string } | null;
  tenant: { id: string; kind: string; name: string } | null;
  branding: Branding;
  isAdmin: boolean;
  setupRequired: boolean;
  /** Server runs without a permanent database (demo deployments). */
  ephemeral: boolean;
  /** "Forgot password" emails can be sent (email is set up on the server). */
  emailReset: boolean;
  refresh: () => Promise<void>;
  logout: () => Promise<void>;
}

const DEFAULT_BRAND: Branding = { name: 'All In Web Create', primary: '#0B6E79', accent: '#F0A30A', allowSignup: true };
const Ctx = createContext<SessionState | null>(null);

function paint(b: Branding) {
  const r = document.documentElement.style;
  r.setProperty('--brand', b.primary);
  r.setProperty('--brand-ink', onColor(b.primary));
  r.setProperty('--accent', b.accent);
  r.setProperty('--accent-ink', onColor(b.accent));
  if (b.primary.toLowerCase() !== '#0b6e79') r.setProperty('--chart', b.primary);
  else r.removeProperty('--chart');
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', b.primary);
  const icon = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
  if (icon && b.logo && /^(https:\/\/|\/media\/)/.test(b.logo)) icon.href = b.logo;
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const [s, set] = useState<Omit<SessionState, 'refresh' | 'logout'>>({ ready: false, user: null, limits: null, plan: null, tenant: null, branding: DEFAULT_BRAND, isAdmin: false, setupRequired: false, ephemeral: false, emailReset: false });

  const refresh = useCallback(async () => {
    try {
      const me = await get('/api/auth/me');
      let setupRequired = false;
      let ephemeral = !!me.ephemeral;
      let emailReset = false;
      let branding: Branding = me.branding ?? DEFAULT_BRAND;
      if (!me.user) {
        const pb = await get('/api/public/branding');
        branding = pb.branding;
        setupRequired = pb.setupRequired;
        ephemeral = !!pb.ephemeral;
        emailReset = !!pb.emailReset;
      }
      paint(branding);
      set({ ready: true, user: me.user, limits: me.limits ?? null, plan: me.plan ?? null, tenant: me.tenant ?? null, branding, isAdmin: !!me.isAdmin, setupRequired, ephemeral, emailReset });
    } catch {
      set((p) => ({ ...p, ready: true }));
    }
  }, []);

  const logout = useCallback(async () => {
    await post('/api/auth/logout').catch(() => undefined);
    await refresh();
  }, [refresh]);

  useEffect(() => {
    refresh();
    setAuthLostHandler(() => refresh());
  }, [refresh]);

  return <Ctx.Provider value={{ ...s, refresh, logout }}>{children}</Ctx.Provider>;
}

export function useSession() {
  const c = useContext(Ctx);
  if (!c) throw new Error('SessionProvider missing');
  return c;
}

/** Theme preference for the dashboard itself (auto follows the device). */
export function applyThemePref(p?: string) {
  let v = p;
  try {
    if (p !== undefined) localStorage.setItem('aiw-theme', p);
    else v = localStorage.getItem('aiw-theme') ?? 'auto';
  } catch {
    v = p ?? 'auto';
  }
  if (v === 'light' || v === 'dark') document.documentElement.dataset.theme = v;
  else delete document.documentElement.dataset.theme;
  return v ?? 'auto';
}
