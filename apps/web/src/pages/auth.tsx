import { lazy, Suspense, useState, type FormEvent, type ReactNode } from 'react';
import { ApiError, errMsg, post } from '../lib/api';
import { Link, navigate, useLocation, useTitle } from '../lib/router';
import { useSession } from '../lib/session';
import { BrandMark } from '../ui/Shell';
import { Button, Callout, TextInput } from '../ui/kit';
import { num } from '../lib/format';

const Showcase = lazy(() => import('./showcase'));

function AuthLayout({ children }: { children: ReactNode }) {
  const { branding, ephemeral } = useSession();
  return (
    <div className="auth">
      <div className="auth-side">
        <div className="brand" style={{ padding: 0 }}>
          <BrandMark />
          <span>{branding.name}</span>
        </div>
        {ephemeral && <Callout tone="warn" title="Demo storage">This server has no permanent database yet. Accounts and websites can reset until one is connected.</Callout>}
        {children}
        <p className="tiny faint">
          Protected with strong encryption, two-step sign-in and a tamper-proof security log.
          {branding.supportEmail && (
            <>
              {' '}
              Need help? <a href={`mailto:${branding.supportEmail}`}>{branding.supportEmail}</a>
            </>
          )}
        </p>
      </div>
      <aside className="auth-show" aria-label="What you can build">
        <h2>A complete website for your business, ready in seconds.</h2>
        <p>Choose your type of business and every page is built for you — services, gallery, contact form, WhatsApp button and Google-ready SEO — in a design you can change any time.</p>
        <Suspense fallback={<div className="auth-preview" />}>
          <Showcase />
        </Suspense>
        <div className="auth-facts">
          <span>
            <b>{num(1382400)}</b> design combinations
          </span>
          <span>
            <b>30</b> business types
          </span>
          <span>Hindi and English fonts</span>
          <span>Your own domain with free SSL</span>
        </div>
      </aside>
    </div>
  );
}

const pwHelp = 'At least 10 characters. A short sentence works well.';

export function Login() {
  const { refresh, branding, setupRequired } = useSession();
  const { query } = useLocation();
  useTitle('Sign in', branding.name);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [mfa, setMfa] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (!mfa) {
        const r = await post('/api/auth/login', { email, password });
        if (r.mfa) {
          setMfa(true);
          setBusy(false);
          return;
        }
      } else await post('/api/auth/2fa', { code });
      await refresh();
    } catch (err) {
      setError(errMsg(err));
      if (err instanceof ApiError && mfa && err.status === 401 && /sign in again/i.test(err.message)) setMfa(false);
    }
    setBusy(false);
  };

  return (
    <AuthLayout>
      <form className="auth-form" onSubmit={submit} noValidate>
        {!mfa ? (
          <>
            <div className="stack" style={{ '--gap': '.5rem' } as any}>
              <h1>Sign in</h1>
              <p className="muted">Welcome back. Your websites are waiting.</p>
            </div>
            {setupRequired && <Callout tone="warn">This platform has no administrator yet. Open the one-time setup link printed in the server log.</Callout>}
            {query.get('reset') && <Callout tone="good">Your password was changed. Sign in with the new one.</Callout>}
            {error && <Callout tone="bad">{error}</Callout>}
            <TextInput label="Email" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} autoFocus />
            <TextInput label="Password" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
            <Button type="submit" variant="primary" size="lg" busy={busy} block>
              Sign in
            </Button>
            <p className="small muted">Forgot your password? Ask your account manager or the site administrator to set a new one for you.</p>
            {branding.allowSignup !== false && (
              <p className="small">
                New here? <Link to="/register">Create a free account</Link>
              </p>
            )}
          </>
        ) : (
          <>
            <div className="stack" style={{ '--gap': '.5rem' } as any}>
              <h1>Two-step sign-in</h1>
              <p className="muted">Enter the 6-digit code from your authenticator app, or one of your backup codes.</p>
            </div>
            {error && <Callout tone="bad">{error}</Callout>}
            <TextInput label="Code" className="" inputMode="text" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value.trim())} autoFocus maxLength={12} style={{ letterSpacing: '.3em', textAlign: 'center', fontSize: '1.3rem' }} />
            <Button type="submit" variant="primary" size="lg" busy={busy} block disabled={code.length < 6}>
              Verify and sign in
            </Button>
            <button type="button" className="linkish small" onClick={() => (setMfa(false), setCode(''), setError(null))}>
              Use a different account
            </button>
          </>
        )}
      </form>
    </AuthLayout>
  );
}

export function Register() {
  const { refresh, branding } = useSession();
  useTitle('Create account', branding.name);
  const [f, setF] = useState({ name: '', email: '', password: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await post('/api/auth/register', f);
      await refresh();
      navigate('/new');
    } catch (err) {
      setError(errMsg(err));
    }
    setBusy(false);
  };
  if (branding.allowSignup === false)
    return (
      <AuthLayout>
        <div className="auth-form">
          <h1>Sign-ups are closed</h1>
          <p className="muted">New accounts are created by the team that runs this platform. Contact them to get access.</p>
          <Link to="/login">Back to sign in</Link>
        </div>
      </AuthLayout>
    );
  return (
    <AuthLayout>
      <form className="auth-form" onSubmit={submit} noValidate>
        <div className="stack" style={{ '--gap': '.5rem' } as any}>
          <h1>Create your account</h1>
          <p className="muted">Free to start. Your first website takes about a minute.</p>
        </div>
        {error && <Callout tone="bad">{error}</Callout>}
        <TextInput label="Your name" autoComplete="name" required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} autoFocus />
        <TextInput label="Email" type="email" autoComplete="email" required value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} />
        <TextInput label="Password" type="password" autoComplete="new-password" required value={f.password} help={pwHelp} onChange={(e) => setF({ ...f, password: e.target.value })} />
        <Button type="submit" variant="primary" size="lg" busy={busy} block>
          Create account
        </Button>
        <p className="small">
          Already have an account? <Link to="/login">Sign in</Link>
        </p>
      </form>
    </AuthLayout>
  );
}

export function Setup() {
  const { refresh, branding } = useSession();
  const { query } = useLocation();
  useTitle('Set up', branding.name);
  const [f, setF] = useState({ name: '', email: '', password: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const token = query.get('token') ?? '';
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await post('/api/auth/setup', { token, ...f });
      await refresh();
      navigate('/admin');
    } catch (err) {
      setError(errMsg(err));
    }
    setBusy(false);
  };
  return (
    <AuthLayout>
      <form className="auth-form" onSubmit={submit} noValidate>
        <div className="stack" style={{ '--gap': '.5rem' } as any}>
          <h1>Set up your platform</h1>
          <p className="muted">Create the owner account. It controls users, resellers, plans, payments and security.</p>
        </div>
        {!token && <Callout tone="warn">Open the one-time setup link from the server log. It contains a token this form needs.</Callout>}
        {error && <Callout tone="bad">{error}</Callout>}
        <TextInput label="Your name" autoComplete="name" required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} autoFocus />
        <TextInput label="Email" type="email" autoComplete="email" required value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} />
        <TextInput label="Password" type="password" autoComplete="new-password" required value={f.password} help={pwHelp} onChange={(e) => setF({ ...f, password: e.target.value })} />
        <Button type="submit" variant="primary" size="lg" busy={busy} block disabled={!token}>
          Create owner account
        </Button>
      </form>
    </AuthLayout>
  );
}
