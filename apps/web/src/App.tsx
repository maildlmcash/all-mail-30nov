import { lazy, Suspense, useEffect, type ComponentType } from 'react';
import { match, navigate, useLocation } from './lib/router';
import { SessionProvider, useSession } from './lib/session';
import { Shell } from './ui/Shell';
import { ConfirmHost, Empty, Spinner, Toasts } from './ui/kit';
import { Home } from './pages/home';
import { Forgot, Login, Register, Reset, Setup } from './pages/auth';

const NewSite = lazy(() => import('./pages/new-site').then((m) => ({ default: m.NewSite })));
const Editor = lazy(() => import('./editor/Editor').then((m) => ({ default: m.Editor })));
const SitePage = lazy(() => import('./pages/site').then((m) => ({ default: m.SitePage })));
const Account = lazy(() => import('./pages/account').then((m) => ({ default: m.Account })));
const Billing = lazy(() => import('./pages/account').then((m) => ({ default: m.Billing })));
const Admin = lazy(() => import('./pages/admin').then((m) => ({ default: m.Admin })));
const Reseller = lazy(() => import('./pages/reseller').then((m) => ({ default: m.Reseller })));

type R = { path: string; C: ComponentType<{ params: Record<string, string> }>; public?: boolean; bare?: boolean };
const ROUTES: R[] = [
  { path: '/login', C: Login, public: true },
  { path: '/register', C: Register, public: true },
  { path: '/setup', C: Setup, public: true },
  { path: '/forgot', C: Forgot, public: true },
  { path: '/reset', C: Reset, public: true },
  { path: '/', C: Home },
  { path: '/new', C: NewSite },
  { path: '/sites/:id/edit', C: Editor, bare: true },
  { path: '/sites/:id', C: SitePage },
  { path: '/sites/:id/:tab', C: SitePage },
  { path: '/account', C: Account },
  { path: '/account/:tab', C: Account },
  { path: '/billing', C: Billing },
  { path: '/admin', C: Admin },
  { path: '/admin/:tab', C: Admin },
  { path: '/reseller', C: Reseller },
  { path: '/reseller/:tab', C: Reseller },
];

function Router() {
  const { path, full } = useLocation();
  const s = useSession();
  let hit: { r: R; params: Record<string, string> } | null = null;
  for (const r of ROUTES) {
    const params = match(r.path, path);
    if (params) {
      hit = { r, params };
      break;
    }
  }
  const needsLogin = s.ready && !s.user && hit && !hit.r.public;
  const loggedInOnPublic = s.ready && s.user && hit?.r.public;
  useEffect(() => {
    if (needsLogin) navigate(s.setupRequired ? '/setup' : `/login?next=${encodeURIComponent(full)}`, { replace: true });
    if (loggedInOnPublic) {
      const next = new URLSearchParams(location.search).get('next');
      navigate(next && next.startsWith('/') && !next.startsWith('//') ? next : '/', { replace: true });
    }
  }, [needsLogin, loggedInOnPublic, full, s.setupRequired]);

  if (!s.ready || needsLogin || loggedInOnPublic) return <Spinner />;
  if (!hit)
    return (
      <Shell>
        <div className="page">
          <Empty title="This page does not exist" action={<a href="/">Go to your websites</a>}>
            The link may be old or mistyped.
          </Empty>
        </div>
      </Shell>
    );
  const { C } = hit.r;
  const page = (
    <Suspense fallback={<Spinner />}>
      <C params={hit.params} />
    </Suspense>
  );
  if (hit.r.public || hit.r.bare) return page;
  return <Shell>{page}</Shell>;
}

export function App() {
  return (
    <SessionProvider>
      <Router />
      <Toasts />
      <ConfirmHost />
    </SessionProvider>
  );
}
