// Account: profile, sign-in security (password, two-step sign-in, devices), API & webhooks, plan and billing.
import { useState } from 'react';
import { Check, KeyRound, LogOut, Plus, Send, ShieldCheck, Trash2, Webhook, X } from 'lucide-react';
import { del, patch, post } from '../lib/api';
import { Link, useLocation, useTitle } from '../lib/router';
import { useSession, type Limits } from '../lib/session';
import { ago, date, dateTime, money } from '../lib/format';
import { Badge, Button, Callout, confirmDialog, CopyField, Empty, Loadable, Modal, PageHead, Panel, StatusBadge, Switch, TextInput, toast, useAction, useData } from '../ui/kit';

export function Account({ params }: { params: Record<string, string> }) {
  const { branding } = useSession();
  const tab = params.tab ?? '';
  useTitle(tab === 'security' ? 'Sign-in & security' : tab === 'developers' ? 'API & webhooks' : 'Account', branding.name);
  return (
    <div className="page">
      <PageHead title="Account" />
      <nav className="tabs" aria-label="Account sections">
        <Link to="/account" exact>
          Profile
        </Link>
        <Link to="/account/security">Sign-in & security</Link>
        <Link to="/account/developers">API & webhooks</Link>
      </nav>
      {tab === '' && <Profile />}
      {tab === 'security' && <Security />}
      {tab === 'developers' && <Developers />}
    </div>
  );
}

function Profile() {
  const { user, refresh, plan, tenant } = useSession();
  const [name, setName] = useState(user?.name ?? '');
  const { busy, run } = useAction();
  if (!user) return null;
  return (
    <div className="stack" style={{ '--gap': '1.25rem', maxWidth: 720 } as any}>
      <Panel title="Your details">
        <form
          className="stack"
          onSubmit={async (e) => {
            e.preventDefault();
            if (await run('save', () => patch('/api/auth/profile', { name }), 'Saved')) refresh();
          }}
        >
          <TextInput label="Name" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" />
          <TextInput label="Email" value={user.email} disabled help="Contact support to change the email you sign in with." />
          <div>
            <Button type="submit" variant="primary" busy={busy === 'save'} disabled={name.trim() === user.name}>
              Save
            </Button>
          </div>
        </form>
      </Panel>
      <Panel title="Email alerts">
        <Switch
          checked={user.notifyLeads !== false}
          onChange={async (v) => {
            if (await run('notify', () => patch('/api/auth/profile', { notifyLeads: v }), v ? 'Lead alerts on' : 'Lead alerts off')) refresh();
          }}
          label="Email me when someone sends a message, books or subscribes on my websites"
          help={`Alerts go to ${user.email}. Every lead is also kept under Leads on each website.`}
          disabled={busy === 'notify'}
        />
      </Panel>
      <Panel title="Account">
        <dl className="kv">
          <dt>Type</dt>
          <dd>{user.role === 'super_admin' ? 'Platform owner' : user.role === 'admin' ? 'Administrator' : user.role === 'distributor' ? 'Reseller' : 'Customer'}</dd>
          {tenant && tenant.kind === 'distributor' && (
            <>
              <dt>Managed by</dt>
              <dd>{tenant.name}</dd>
            </>
          )}
          <dt>Plan</dt>
          <dd>
            {plan?.name ?? (user.role === 'user' ? 'Free' : 'Everything included')} {user.role === 'user' && <Link to="/billing">Change</Link>}
          </dd>
          <dt>Member since</dt>
          <dd>{date(user.createdAt)}</dd>
          <dt>Two-step sign-in</dt>
          <dd>{user.twoFactor ? <Badge tone="good">On</Badge> : <Link to="/account/security">Turn on</Link>}</dd>
        </dl>
      </Panel>
    </div>
  );
}

function Security() {
  const { user, refresh } = useSession();
  const [pw, setPw] = useState({ current: '', next: '' });
  const [setup, setSetup] = useState<{ secret: string; qr: string } | null>(null);
  const [code, setCode] = useState('');
  const [codes, setCodes] = useState<string[] | null>(null);
  const [disablePw, setDisablePw] = useState('');
  const sessions = useData<{ sessions: { id: string; ip: string; userAgent: string; createdAt: string; lastSeenAt: string; current: boolean }[] }>('/api/auth/sessions');
  const { busy, run } = useAction();
  if (!user) return null;
  const device = (ua: string) => {
    const os = /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iPhone or iPad' : /Windows/.test(ua) ? 'Windows' : /Mac OS/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : 'Unknown device';
    const br = /Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : 'Browser';
    return `${br} on ${os}`;
  };
  return (
    <div className="stack" style={{ '--gap': '1.25rem', maxWidth: 760 } as any}>
      <Panel title="Two-step sign-in" sub="After your password, you also enter a code from an app like Google Authenticator, Microsoft Authenticator or 1Password." actions={user.twoFactor ? <Badge tone="good">On</Badge> : <Badge tone="warn">Off</Badge>}>
        {user.twoFactor ? (
          <form
            className="row wrap"
            onSubmit={async (e) => {
              e.preventDefault();
              if (await run('off', () => post('/api/auth/2fa/disable', { password: disablePw }), 'Two-step sign-in is off')) {
                setDisablePw('');
                refresh();
              }
            }}
          >
            <input className="input" style={{ maxWidth: 280 }} type="password" placeholder="Your password" aria-label="Password to turn off two-step sign-in" autoComplete="current-password" value={disablePw} onChange={(e) => setDisablePw(e.target.value)} />
            <Button type="submit" variant="danger" busy={busy === 'off'} disabled={!disablePw}>
              Turn off
            </Button>
          </form>
        ) : !setup ? (
          <Button variant="primary" icon={<ShieldCheck />} busy={busy === 'setup'} onClick={async () => setSetup((await run('setup', () => post('/api/auth/2fa/setup'))) ?? null)}>
            Turn on two-step sign-in
          </Button>
        ) : (
          <form
            className="row top wrap"
            style={{ '--gap': '1.5rem' } as any}
            onSubmit={async (e) => {
              e.preventDefault();
              const r: any = await run('enable', () => post('/api/auth/2fa/enable', { code }));
              if (r) {
                setCodes(r.backupCodes);
                setSetup(null);
                setCode('');
                refresh();
              }
            }}
          >
            <div className="qr" style={{ width: 200, height: 200 }} dangerouslySetInnerHTML={{ __html: setup.qr }} aria-label="QR code for your authenticator app" />
            <div className="stack" style={{ flex: 1, minWidth: 240 }}>
              <p>1. Scan the code with your authenticator app, or enter this key:</p>
              <CopyField value={setup.secret} label="Setup key" />
              <p>2. Type the 6-digit code it shows.</p>
              <input className="input otp" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} aria-label="6-digit code" />
              <div className="row">
                <Button type="submit" variant="primary" busy={busy === 'enable'} disabled={code.length !== 6}>
                  Turn on
                </Button>
                <Button onClick={() => setSetup(null)}>Cancel</Button>
              </div>
            </div>
          </form>
        )}
      </Panel>
      <Modal
        open={!!codes}
        onClose={() => setCodes(null)}
        title="Save your backup codes"
        footer={
          <Button variant="primary" onClick={() => setCodes(null)}>
            I have saved them
          </Button>
        }
      >
        <div className="stack">
          <p>If you lose your phone, each of these codes signs you in once. Store them somewhere safe, like a password manager. They are not shown again.</p>
          <div className="codes">{codes?.map((c) => <span key={c}>{c}</span>)}</div>
          <CopyField value={codes?.join('\n') ?? ''} label="Backup codes" />
        </div>
      </Modal>

      <Panel title="Password">
        <form
          className="stack"
          onSubmit={async (e) => {
            e.preventDefault();
            if (await run('pw', () => post('/api/auth/password', pw), 'Password changed. Other devices were signed out.')) setPw({ current: '', next: '' });
          }}
        >
          <TextInput label="Current password" type="password" autoComplete="current-password" value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} />
          <TextInput label="New password" type="password" autoComplete="new-password" value={pw.next} help="At least 10 characters. Avoid passwords you use elsewhere." onChange={(e) => setPw({ ...pw, next: e.target.value })} />
          <div>
            <Button type="submit" variant="primary" busy={busy === 'pw'} disabled={!pw.current || pw.next.length < 10}>
              Change password
            </Button>
          </div>
        </form>
      </Panel>

      <Panel
        title="Signed-in devices"
        pad={false}
        actions={
          <Button size="sm" icon={<LogOut />} busy={busy === 'others'} onClick={async () => (await run('others', () => post('/api/auth/sessions/revoke-others'), 'Other devices signed out')) && sessions.reload()}>
            Sign out other devices
          </Button>
        }
      >
        <Loadable state={sessions}>
          {({ sessions: list }) => (
            <div className="list">
              {list.map((s) => (
                <div className="item" key={s.id}>
                  <div className="grow">
                    <div className="title">
                      {device(s.userAgent)} {s.current && <Badge tone="brand">This device</Badge>}
                    </div>
                    <div className="small muted">
                      {s.ip}, active {ago(s.lastSeenAt)}
                    </div>
                  </div>
                  {!s.current && (
                    <Button size="sm" variant="ghost" icon={<X />} aria-label="Sign out this device" onClick={async () => (await run(s.id, () => del(`/api/auth/sessions/${s.id}`))) && sessions.reload()}>
                      Sign out
                    </Button>
                  )}
                </div>
              ))}
            </div>
          )}
        </Loadable>
      </Panel>
    </div>
  );
}

// ---------------------------------------------------------------- developers
const SCOPE_INFO: Record<string, string> = {
  'sites:read': 'Read websites and their content',
  'sites:write': 'Create, edit and delete websites',
  'sites:publish': 'Publish websites',
  'domains:write': 'Connect and verify domains',
  'forms:read': 'Read leads from forms',
  'webhooks:write': 'Manage webhooks',
  'clients:read': 'Read your clients (resellers)',
  'clients:write': 'Create and manage clients (resellers)',
};

function Developers() {
  const { limits, user } = useSession();
  const keys = useData<{ keys: { id: string; name: string; prefix: string; scopes: string[]; ipAllowlist: string[]; expiresAt: string | null; lastUsedAt: string | null; revoked: boolean; createdAt: string }[]; scopes: string[] }>('/api/account/api-keys');
  const hooks = useData<{ webhooks: { id: string; url: string; events: string[]; active: boolean; createdAt: string; deliveries: { event: string; status_code: number; ok: boolean; ms: number; error: string; created_at: string }[] }[]; events: string[] }>('/api/account/webhooks');
  const [newKey, setNewKey] = useState<{ name: string; scopes: string[]; ips: string; days: string } | null>(null);
  const [shownKey, setShownKey] = useState<string | null>(null);
  const [newHook, setNewHook] = useState<{ url: string; events: string[] } | null>(null);
  const [shownSecret, setShownSecret] = useState<string | null>(null);
  const { busy, run } = useAction();
  const reseller = user?.role === 'distributor' || user?.role === 'admin' || user?.role === 'super_admin';
  const origin = location.origin;
  return (
    <div className="stack" style={{ '--gap': '1.25rem' } as any}>
      {!limits?.api && (
        <Callout title="The API is on paid plans">
          <Link to="/billing">Choose a plan</Link> to create websites, read leads and manage domains from your own software.
        </Callout>
      )}
      <Panel
        title="API keys"
        sub="Each key only does what its permissions allow. Keys are stored as a one-way hash, so we can never show a key again."
        pad={false}
        actions={
          <Button size="sm" variant="primary" icon={<Plus />} disabled={!limits?.api} onClick={() => setNewKey({ name: '', scopes: ['sites:read'], ips: '', days: '365' })}>
            New key
          </Button>
        }
      >
        <Loadable state={keys}>
          {({ keys: list }) =>
            list.filter((k) => !k.revoked).length === 0 ? (
              <Empty icon={<KeyRound />} title="No API keys">
                Create one to connect your own systems.
              </Empty>
            ) : (
              <div className="list">
                {list
                  .filter((k) => !k.revoked)
                  .map((k) => (
                    <div className="item" key={k.id}>
                      <div className="grow">
                        <div className="title">{k.name}</div>
                        <div className="small muted">
                          <code>{k.prefix}</code> {k.scopes.join(', ')}
                        </div>
                        <div className="tiny muted">
                          Used {ago(k.lastUsedAt)}. {k.expiresAt ? `Expires ${date(k.expiresAt)}.` : 'Never expires.'} {k.ipAllowlist.length ? `Only from ${k.ipAllowlist.join(', ')}.` : ''}
                        </div>
                      </div>
                      <Button
                        size="sm"
                        variant="danger"
                        onClick={async () => {
                          if (await confirmDialog({ title: `Revoke ${k.name}?`, body: 'Anything using this key stops working immediately.', confirm: 'Revoke key', danger: true })) run(k.id, () => del(`/api/account/api-keys/${k.id}`), 'Key revoked').then(keys.reload);
                        }}
                      >
                        Revoke
                      </Button>
                    </div>
                  ))}
              </div>
            )
          }
        </Loadable>
      </Panel>
      <Modal
        open={!!newKey}
        onClose={() => setNewKey(null)}
        title="New API key"
        footer={
          <>
            <Button onClick={() => setNewKey(null)}>Cancel</Button>
            <Button
              variant="primary"
              busy={busy === 'key'}
              disabled={!newKey || newKey.name.trim().length < 2 || !newKey.scopes.length}
              onClick={async () => {
                const r: any = await run('key', () => post('/api/account/api-keys', { name: newKey!.name, scopes: newKey!.scopes, ipAllowlist: newKey!.ips.split(/[\s,]+/).filter(Boolean), expiresInDays: newKey!.days === 'never' ? null : Number(newKey!.days) }));
                if (r) {
                  setShownKey(r.key);
                  setNewKey(null);
                  keys.reload();
                }
              }}
            >
              Create key
            </Button>
          </>
        }
      >
        {newKey && (
          <div className="stack">
            <TextInput label="Name" placeholder="e.g. CRM sync" value={newKey.name} onChange={(e) => setNewKey({ ...newKey, name: e.target.value })} autoFocus />
            <fieldset className="stack" style={{ '--gap': '.45rem', border: 0, padding: 0, margin: 0 } as any}>
              <legend className="label" style={{ fontWeight: 600, marginBottom: '.4rem' }}>
                Permissions
              </legend>
              {(keys.data?.scopes ?? []).filter((s) => reseller || !s.startsWith('clients:')).map((s) => (
                <label key={s} className="check">
                  <input type="checkbox" checked={newKey.scopes.includes(s)} onChange={(e) => setNewKey({ ...newKey, scopes: e.target.checked ? [...newKey.scopes, s] : newKey.scopes.filter((x) => x !== s) })} />
                  <span>
                    <code>{s}</code> <span className="muted small">{SCOPE_INFO[s]}</span>
                  </span>
                </label>
              ))}
            </fieldset>
            <TextInput label="Allowed IP addresses (optional)" placeholder="203.0.113.7, 198.51.100.0/24" value={newKey.ips} onChange={(e) => setNewKey({ ...newKey, ips: e.target.value })} help="Requests from anywhere else are refused." />
            <div className="field">
              <label className="label" htmlFor="key-exp">
                Expires
              </label>
              <select id="key-exp" className="select" value={newKey.days} onChange={(e) => setNewKey({ ...newKey, days: e.target.value })}>
                <option value="30">In 30 days</option>
                <option value="90">In 90 days</option>
                <option value="365">In 1 year</option>
                <option value="never">Never</option>
              </select>
            </div>
          </div>
        )}
      </Modal>
      <Modal open={!!shownKey} onClose={() => setShownKey(null)} title="Copy your new key" footer={<Button variant="primary" onClick={() => setShownKey(null)}>Done</Button>}>
        <div className="stack">
          <Callout tone="warn">This is the only time the key is shown. Store it in your password manager or server secrets.</Callout>
          <CopyField value={shownKey ?? ''} label="API key" />
          <p className="small muted">Send it as a header:</p>
          <CopyField value={`curl -H "Authorization: Bearer ${shownKey}" ${origin}/api/v1/sites`} label="Example request" />
        </div>
      </Modal>

      <Panel
        title="Webhooks"
        sub="We send an HTTPS POST to your server when something happens: a new lead, a payment, a publish. Each request is signed so you can check it came from us."
        pad={false}
        actions={
          <Button size="sm" variant="primary" icon={<Plus />} disabled={!limits?.api} onClick={() => setNewHook({ url: '', events: ['form.submitted'] })}>
            New webhook
          </Button>
        }
      >
        <Loadable state={hooks}>
          {({ webhooks }) =>
            webhooks.length === 0 ? (
              <Empty icon={<Webhook />} title="No webhooks">
                Add one to send leads to your CRM, Google Sheets or WhatsApp automation.
              </Empty>
            ) : (
              <div className="list">
                {webhooks.map((h) => (
                  <div className="item" key={h.id} style={{ alignItems: 'flex-start' }}>
                    <div className="grow">
                      <div className="title ellipsis">{h.url}</div>
                      <div className="small muted">{h.events.join(', ')}</div>
                      {h.deliveries.length > 0 && (
                        <div className="row wrap tiny" style={{ marginTop: '.4rem', '--gap': '.35rem' } as any}>
                          {h.deliveries.slice(0, 6).map((d, i) => (
                            <Badge key={i} tone={d.ok ? 'good' : 'bad'}>
                              {d.event} {d.status_code || d.error?.slice(0, 18) || 'failed'}
                            </Badge>
                          ))}
                        </div>
                      )}
                    </div>
                    <Button size="sm" icon={<Send />} busy={busy === 't' + h.id} onClick={async () => {
                      const r: any = await run('t' + h.id, () => post(`/api/account/webhooks/${h.id}/test`));
                      if (r) toast(r.ok ? `Delivered (HTTP ${r.status})` : `Not delivered: ${r.error ?? 'HTTP ' + r.status}`, r.ok ? 'good' : 'bad');
                      hooks.reload();
                    }}>
                      Test
                    </Button>
                    <Button size="sm" onClick={() => run('a' + h.id, () => patch(`/api/account/webhooks/${h.id}`, { active: !h.active })).then(hooks.reload)}>
                      {h.active ? 'Pause' : 'Resume'}
                    </Button>
                    <Button size="sm" variant="ghost" icon={<Trash2 />} aria-label="Delete webhook" onClick={async () => (await confirmDialog({ title: 'Delete this webhook?', confirm: 'Delete', danger: true })) && run('d', () => del(`/api/account/webhooks/${h.id}`)).then(hooks.reload)} />
                  </div>
                ))}
              </div>
            )
          }
        </Loadable>
      </Panel>
      <Modal
        open={!!newHook}
        onClose={() => setNewHook(null)}
        title="New webhook"
        footer={
          <>
            <Button onClick={() => setNewHook(null)}>Cancel</Button>
            <Button
              variant="primary"
              busy={busy === 'hook'}
              disabled={!newHook || !/^https:\/\//.test(newHook.url) || !newHook.events.length}
              onClick={async () => {
                const r: any = await run('hook', () => post('/api/account/webhooks', newHook));
                if (r) {
                  setShownSecret(r.secret);
                  setNewHook(null);
                  hooks.reload();
                }
              }}
            >
              Create webhook
            </Button>
          </>
        }
      >
        {newHook && (
          <div className="stack">
            <TextInput label="Your HTTPS address" placeholder="https://example.com/hooks/website" value={newHook.url} onChange={(e) => setNewHook({ ...newHook, url: e.target.value })} help="Private network addresses are blocked for safety." autoFocus />
            <fieldset className="stack" style={{ '--gap': '.45rem', border: 0, padding: 0, margin: 0 } as any}>
              <legend className="label" style={{ fontWeight: 600, marginBottom: '.4rem' }}>
                Events
              </legend>
              {(hooks.data?.events ?? []).filter((e) => e !== 'ping').map((ev) => (
                <label key={ev} className="check">
                  <input type="checkbox" checked={newHook.events.includes(ev)} onChange={(e) => setNewHook({ ...newHook, events: e.target.checked ? [...newHook.events, ev] : newHook.events.filter((x) => x !== ev) })} />
                  <code>{ev}</code>
                </label>
              ))}
            </fieldset>
          </div>
        )}
      </Modal>
      <Modal open={!!shownSecret} onClose={() => setShownSecret(null)} title="Signing secret" footer={<Button variant="primary" onClick={() => setShownSecret(null)}>Done</Button>}>
        <div className="stack">
          <Callout tone="warn">Shown only once. Your server uses it to verify the X-AIW-Signature header.</Callout>
          <CopyField value={shownSecret ?? ''} label="Signing secret" />
          <p className="small muted">
            The header looks like <code>t=1764400000,v1=…</code>. Compute HMAC-SHA256 of <code>t + "." + raw body</code> with this secret, compare it to <code>v1</code>, and reject requests older than 5 minutes.
          </p>
        </div>
      </Modal>

      <Panel title="API reference" sub="REST over HTTPS with JSON. 120 requests per minute per key.">
        <div className="stack">
          <CopyField value={`${origin}/api/v1`} label="Base URL" />
          <p className="small">
            <a href="/api/v1/openapi.json" target="_blank" rel="noopener">
              OpenAPI description
            </a>{' '}
            <span className="muted">works with Postman, Insomnia and code generators.</span>
          </p>
          <div className="table-wrap">
            <table className="table">
              <tbody>
                {[
                  ['GET', '/me', 'Your account, permissions and plan limits'],
                  ['GET', '/templates', 'Browse designs'],
                  ['POST', '/sites', 'Create a website from a design or business details'],
                  ['PUT', '/sites/{id}', 'Replace a website’s content'],
                  ['POST', '/sites/{id}/publish', 'Publish'],
                  ['GET', '/sites/{id}/forms', 'Leads'],
                  ['POST', '/sites/{id}/domains', 'Connect a domain'],
                  ...(reseller ? [['POST', '/clients', 'Create a client account (resellers)']] : []),
                ].map(([m, p, d]) => (
                  <tr key={m + p}>
                    <td>
                      <Badge plain tone={m === 'GET' ? 'brand' : 'accent'}>
                        {m}
                      </Badge>
                    </td>
                    <td>
                      <code>{p}</code>
                    </td>
                    <td className="muted">{d}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </Panel>
    </div>
  );
}

// ---------------------------------------------------------------- billing
export interface PlanView { id: string; name: string; price: number; currency: string; interval: string; limits: Partial<Limits>; active: boolean; sort: number }

export function PlanFeatures({ l }: { l: Partial<Limits> }) {
  const rows: [boolean, string][] = [
    [true, l.sites! >= 1000 ? 'Unlimited websites' : `${l.sites} website${l.sites === 1 ? '' : 's'}`],
    [true, `${l.pages} pages each`],
    [!!l.customDomain, 'Your own domain with SSL'],
    [!!l.removeBadge, 'No “Made with” badge'],
    [!!l.ecommerce, 'Online payments and orders'],
    [!!l.customCode, 'Custom code and HTML'],
    [!!l.api, 'API and webhooks'],
    [!!l.mobileApp, 'Play Store and App Store app'],
    [true, `${(l.storageMb ?? 0) >= 1000 ? `${Math.round((l.storageMb ?? 0) / 1000)} GB` : `${l.storageMb} MB`} for images`],
    [!!l.aiBuilds, `${l.aiBuilds} AI-written websites`],
  ];
  return (
    <ul>
      {rows.map(([ok, label]) => (
        <li key={label} className={ok ? '' : 'no'}>
          {ok ? <Check /> : <X />} {label}
        </li>
      ))}
    </ul>
  );
}

export function Billing() {
  const { branding, refresh, user } = useSession();
  const { query } = useLocation();
  useTitle('Plan & billing', branding.name);
  const state = useData<{ planId: string | null; planExpiresAt: string | null; plans: PlanView[]; orders: { id: string; description: string; amount: number; currency: string; status: string; gateway: string; createdAt: string }[] }>('/api/account/billing');
  const { busy, run } = useAction();
  const flag = query.get('paid') ? 'paid' : query.get('pending') ? 'pending' : query.get('cancelled') ? 'cancelled' : query.get('failed') ? 'failed' : null;
  return (
    <div className="page">
      <PageHead title="Plan & billing" sub="Upgrade or change your plan any time. Prices include all features listed." />
      {flag === 'paid' && (
        <div style={{ marginBottom: '1rem' }}>
          <Callout tone="good">Payment received. Your new plan is active.</Callout>
        </div>
      )}
      {flag === 'pending' && (
        <div style={{ marginBottom: '1rem' }}>
          <Callout tone="warn">We are waiting for the payment to be confirmed. If money was taken, your plan activates within a few minutes.</Callout>
        </div>
      )}
      {flag === 'cancelled' && (
        <div style={{ marginBottom: '1rem' }}>
          <Callout>Payment cancelled. Nothing was charged.</Callout>
        </div>
      )}
      {user && user.role !== 'user' && (
        <div style={{ marginBottom: '1rem' }}>
          <Callout title="Your account includes everything">
            {user.role === 'distributor' ? 'As a reseller you have every feature. Set the plans your clients see in ' : 'Administrators have every feature. Edit the plans customers see in '}
            <Link to={user.role === 'distributor' ? '/reseller/plans' : '/admin/plans'}>Plans</Link>.
          </Callout>
        </div>
      )}
      <Loadable state={state}>
        {(b) => (
          <div className="stack" style={{ '--gap': '1.5rem' } as any}>
            <div className="plan-grid">
              {b.plans.map((p) => {
                const current = user?.role === 'user' && (b.planId === p.id || (!b.planId && p.price === 0));
                return (
                  <div key={p.id} className={`plan${current ? ' current' : ''}`}>
                    <div className="row">
                      <h2 style={{ fontSize: '1.15rem' }}>{p.name}</h2>
                      {current && <Badge tone="brand">Current</Badge>}
                    </div>
                    <div className="price">
                      {money(p.price, p.currency)} <small>{p.price > 0 ? `/ ${p.interval}` : 'forever'}</small>
                    </div>
                    <PlanFeatures l={p.limits} />
                    {!current && user?.role === 'user' && (
                      <Button
                        variant={p.price ? 'primary' : 'default'}
                        busy={busy === p.id}
                        onClick={async () => {
                          const r: any = await run(p.id, () => post('/api/account/billing/checkout', { planId: p.id }));
                          if (r?.activated) {
                            toast(`You are on the ${p.name} plan`);
                            refresh();
                            state.reload();
                          } else if (r?.url) location.href = r.url;
                        }}
                      >
                        {p.price ? `Choose ${p.name}` : `Switch to ${p.name}`}
                      </Button>
                    )}
                    {current && b.planExpiresAt && <p className="small muted">Renews or ends on {date(b.planExpiresAt)}</p>}
                  </div>
                );
              })}
            </div>
            <Panel title="Payment history" pad={false}>
              {b.orders.length === 0 ? (
                <Empty title="No payments yet" />
              ) : (
                <div className="table-wrap">
                  <table className="table">
                    <thead>
                      <tr>
                        <th>Date</th>
                        <th>Description</th>
                        <th className="num">Amount</th>
                        <th>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {b.orders.map((o) => (
                        <tr key={o.id}>
                          <td>{dateTime(o.createdAt)}</td>
                          <td>{o.description}</td>
                          <td className="num">{money(o.amount, o.currency)}</td>
                          <td>
                            <StatusBadge status={o.status} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Panel>
          </div>
        )}
      </Loadable>
    </div>
  );
}
