import { useState, type ReactNode } from 'react';
import {
  BadgeIndianRupee, Blocks, Building2, CreditCard, Globe2, KeyRound, LayoutDashboard, LogOut, Monitor, Moon, Palette, Plug, Plus,
  ScrollText, Settings, ShieldCheck, Smartphone, Sun, User, Users, Wallet,
} from 'lucide-react';
import { Link } from '../lib/router';
import { applyThemePref, useSession } from '../lib/session';
import { initials } from '../lib/format';
import { Menu } from './kit';

export function BrandMark({ size = 34 }: { size?: number }) {
  const { branding } = useSession();
  if (branding.logo && /^(https:\/\/|\/media\/)/.test(branding.logo)) return <img className="brand-mark" src={branding.logo} alt="" width={size} height={size} />;
  return (
    <svg className="brand-mark" width={size} height={size} viewBox="0 0 64 64" aria-hidden>
      <rect width="64" height="64" rx="16" fill="var(--brand)" />
      <rect x="14" y="15" width="36" height="9" rx="3" fill="var(--brand-ink)" />
      <rect x="14" y="28" width="22" height="21" rx="3" fill="var(--brand-ink)" opacity=".9" />
      <rect x="40" y="28" width="10" height="21" rx="3" fill="var(--accent)" />
    </svg>
  );
}

interface NavItem { to: string; label: string; icon: ReactNode; exact?: boolean }

function useNav() {
  const { user, isAdmin, limits } = useSession();
  const main: NavItem[] = [
    { to: '/', label: 'Websites', icon: <LayoutDashboard />, exact: true },
    { to: '/new', label: 'New website', icon: <Plus /> },
    ...(user?.role === 'user' ? [{ to: '/billing', label: 'Plan & billing', icon: <CreditCard /> }] : []),
    { to: '/account', label: 'Account', icon: <User />, exact: true },
    ...(limits?.api ? [{ to: '/account/developers', label: 'API & webhooks', icon: <KeyRound /> }] : []),
  ];
  const reseller: NavItem[] =
    user?.role === 'distributor'
      ? [
          { to: '/reseller', label: 'Overview', icon: <Building2 />, exact: true },
          { to: '/reseller/clients', label: 'Clients', icon: <Users /> },
          { to: '/reseller/brand', label: 'Brand & domain', icon: <Palette /> },
          { to: '/reseller/plans', label: 'Plans & prices', icon: <BadgeIndianRupee /> },
          { to: '/reseller/payments', label: 'Payments', icon: <Wallet /> },
        ]
      : [];
  const admin: NavItem[] = isAdmin
    ? [
        { to: '/admin', label: 'Overview', icon: <Monitor />, exact: true },
        { to: '/admin/users', label: 'Users', icon: <Users /> },
        { to: '/admin/resellers', label: 'Resellers', icon: <Building2 /> },
        { to: '/admin/sites', label: 'All websites', icon: <Globe2 /> },
        { to: '/admin/plans', label: 'Plans', icon: <BadgeIndianRupee /> },
        { to: '/admin/plugins', label: 'Plugins', icon: <Plug /> },
        { to: '/admin/apps', label: 'Mobile apps', icon: <Smartphone /> },
        { to: '/admin/payments', label: 'Payments', icon: <Wallet /> },
        { to: '/admin/domains', label: 'Domains', icon: <Blocks /> },
        { to: '/admin/security', label: 'Security log', icon: <ScrollText /> },
        { to: '/admin/settings', label: 'Platform settings', icon: <Settings /> },
      ]
    : [];
  return { main, reseller, admin };
}

function MeMenu({ align = 'up', compact }: { align?: 'up' | 'down'; compact?: boolean }) {
  const { user, logout, plan } = useSession();
  const [theme, setTheme] = useState(() => applyThemePref());
  if (!user) return null;
  const pick = (t: string) => setTheme(applyThemePref(t));
  return (
    <Menu
      label="Account menu"
      align={align}
      button={(p) => (
        <button className="me" type="button" aria-label={compact ? `Account menu for ${user.name}` : undefined} {...p} style={compact ? { width: 'auto' } : undefined}>
          <span className="avatar" aria-hidden>
            {initials(user.name)}
          </span>
          <span style={{ minWidth: 0, lineHeight: 1.25 }} hidden={compact}>
            <span className="ellipsis" style={{ display: 'block', fontWeight: 600 }}>
              {user.name}
            </span>
            <span className="ellipsis tiny muted" style={{ display: 'block' }}>
              {plan?.name ?? (user.role === 'user' ? 'Free plan' : user.role === 'distributor' ? 'Reseller' : 'Administrator')}
            </span>
          </span>
        </button>
      )}
    >
      {(close) => (
        <>
          <div className="tiny muted" style={{ padding: '.4rem .65rem' }}>
            {user.email}
          </div>
          <Link to="/account" role="menuitem" onClick={close}>
            <User /> Account
          </Link>
          <Link to="/account/security" role="menuitem" onClick={close}>
            <ShieldCheck /> Sign-in & security
          </Link>
          <hr />
          <div className="tiny muted" style={{ padding: '.2rem .65rem' }}>
            Appearance
          </div>
          {[
            ['auto', 'Match device', <Monitor key="a" />],
            ['light', 'Light', <Sun key="l" />],
            ['dark', 'Dark', <Moon key="d" />],
          ].map(([v, l, ic]) => (
            <button key={v as string} type="button" role="menuitemradio" aria-checked={theme === v} onClick={() => pick(v as string)}>
              {ic} {l} {theme === v && <span style={{ marginLeft: 'auto' }}>✓</span>}
            </button>
          ))}
          <hr />
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              close();
              logout();
            }}
          >
            <LogOut /> Sign out
          </button>
        </>
      )}
    </Menu>
  );
}

export function Shell({ children }: { children: ReactNode }) {
  const { branding, user, isAdmin, ephemeral } = useSession();
  const { main, reseller, admin } = useNav();
  const account = main.find((n) => n.to === '/account')!;
  const bottom = [main[0], main[1], ...(reseller.length ? [{ ...reseller[0], label: 'Reseller' }] : []), ...(admin.length ? [{ ...admin[0], label: 'Admin' }] : []), account];
  return (
    <div className="app">
      <a href="#main" className="sr-only">
        Skip to content
      </a>
      <nav className="rail" aria-label="Main">
        <Link to="/" className="brand" aria-current={false as any}>
          <BrandMark />
          <span>{branding.name}</span>
        </Link>
        {main.map((n) => (
          <Link key={n.to} to={n.to} exact={n.exact} className="nav-link">
            {n.icon}
            {n.label}
          </Link>
        ))}
        {reseller.length > 0 && <div className="nav-group">Reseller</div>}
        {reseller.map((n) => (
          <Link key={n.to} to={n.to} exact={n.exact} className="nav-link">
            {n.icon}
            {n.label}
          </Link>
        ))}
        {isAdmin && <div className="nav-group">Platform</div>}
        {admin.map((n) => (
          <Link key={n.to} to={n.to} exact={n.exact} className="nav-link">
            {n.icon}
            {n.label}
          </Link>
        ))}
        <div className="rail-foot">{user && <MeMenu />}</div>
      </nav>
      <div className="main">
        <header className="topbar">
          <Link to="/" className="brand">
            <BrandMark size={30} />
            <span>{branding.name}</span>
          </Link>
          <span className="spacer" />
          <MeMenu align="down" compact />
        </header>
        <main id="main" tabIndex={-1} style={{ outline: 'none' }}>
          {ephemeral && (
            <div className="callout warn" role="status" style={{ borderRadius: 0, borderWidth: '0 0 1px 0' }}>
              <b>Demo storage.</b> This server has no permanent database yet, so accounts and websites can reset. Connect a PostgreSQL database to keep them.
            </div>
          )}
          {children}
        </main>
      </div>
      <nav className="bottom-nav" aria-label="Main">
        {bottom.map((n) => (
          <Link key={n.to} to={n.to} exact={n.exact}>
            {n.icon}
            {n.label}
          </Link>
        ))}
      </nav>
    </div>
  );
}
