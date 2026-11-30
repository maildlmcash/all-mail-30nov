// Platform administration: people, resellers, websites, plans, plugins, mobile builds, payments, domains, security, settings.
import { useState } from 'react';
import { Plus, RefreshCw, ShieldAlert, ShieldCheck } from 'lucide-react';
import { del, get, patch, post, put } from '../lib/api';
import { Link, useTitle } from '../lib/router';
import { useSession, type Branding } from '../lib/session';
import { ago, date, dateTime, hostOf, money, num } from '../lib/format';
import {
  Badge, Button, Callout, ColorInput, confirmDialog, Empty, Loadable, Modal, PageHead, Panel, SelectInput, StatusBadge, Switch, TextInput, toast, useAction, useData,
  OrderStatus,
  PayoutStatus,
} from '../ui/kit';
import { ColumnChart } from '../ui/chart';
import { RefundDialog, type RefundableOrder } from '../ui/refund';
import { GatewayEditor } from './site';
import { PlanFeatures, type PlanView } from './account';
import { ImageInput } from '../editor/fields';

const TITLES: Record<string, string> = {
  '': 'Platform overview', users: 'Users', resellers: 'Resellers', sites: 'All websites', plans: 'Plans', plugins: 'Plugins', apps: 'Mobile app builds', payments: 'Payments', domains: 'Domains', security: 'Security log', settings: 'Platform settings',
};

export function Admin({ params }: { params: Record<string, string> }) {
  const { branding, isAdmin } = useSession();
  const tab = params.tab ?? '';
  useTitle(TITLES[tab] ?? 'Admin', branding.name);
  if (!isAdmin) return <div className="page"><Callout tone="bad">This area is for platform administrators.</Callout></div>;
  return (
    <div className="page wide">
      {tab === '' && <Overview />}
      {tab === 'users' && <Users />}
      {tab === 'resellers' && <Resellers />}
      {tab === 'sites' && <AllSites />}
      {tab === 'plans' && <PlanManager base="/api/admin/plans" title="Plans" sub="What customers who sign up directly can buy. Resellers start with a copy and set their own prices." />}
      {tab === 'plugins' && <Plugins />}
      {tab === 'apps' && <AppBuilds />}
      {tab === 'payments' && <PlatformPayments />}
      {tab === 'domains' && <AllDomains />}
      {tab === 'security' && <SecurityLog />}
      {tab === 'settings' && <PlatformSettings />}
      {!(tab in TITLES) && <Callout tone="bad">Unknown section.</Callout>}
    </div>
  );
}

function Overview() {
  const state = useData<any>('/api/admin/overview');
  return (
    <>
      <PageHead title="Platform overview" sub="Everything across all customers and resellers." />
      <Loadable state={state}>
        {(o) => (
          <div className="stack" style={{ '--gap': '1.25rem' } as any}>
            <div className="stats">
              {[
                ['Customers', o.users, '/admin/users'],
                ['Resellers', o.distributors, '/admin/resellers'],
                ['Websites', o.sites, '/admin/sites'],
                ['Live websites', o.published, '/admin/sites'],
                ['Connected domains', o.domains, '/admin/domains'],
                ['Visits, 7 days', o.views7d, null],
                ['Leads, 7 days', o.leads7d, null],
              ].map(([l, v, to]) => (
                <div className="stat" key={l as string}>
                  <div className="label">{to ? <Link to={to as string}>{l as string}</Link> : (l as string)}</div>
                  <div className="value">{num(v as number)}</div>
                </div>
              ))}
            </div>
            {o.pendingBuilds > 0 && (
              <Callout tone="warn" title={`${o.pendingBuilds} mobile app build${o.pendingBuilds === 1 ? '' : 's'} waiting`}>
                <Link to="/admin/apps">Review requests</Link>
              </Callout>
            )}
            <div className="split">
              <Panel title="New accounts per day" sub="Last 30 days">
                <ColumnChart
                  title="New accounts per day"
                  unit="sign-ups"
                  data={Array.from({ length: 30 }, (_, i) => {
                    const day = new Date(Date.now() - (29 - i) * 86400_000).toISOString().slice(0, 10);
                    return { key: day, label: new Date(day).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }), value: o.signups.find((s: any) => s.day === day)?.n ?? 0 };
                  })}
                />
              </Panel>
              <Panel title="Plan revenue" sub="Paid orders, excluding test payments">
                {o.revenue.length ? (
                  o.revenue.map((r: any) => (
                    <div key={r.currency} style={{ fontSize: '1.8rem', fontWeight: 700 }}>
                      {money(r.total, r.currency)}
                    </div>
                  ))
                ) : (
                  <p className="muted">No paid plans yet.</p>
                )}
              </Panel>
            </div>
            <Panel title="Recent activity" pad={false} actions={<Link to="/admin/security" className="btn btn-sm">Full log</Link>}>
              <div className="table-wrap">
                <table className="table">
                  <tbody>
                    {o.recentAudit.map((e: any) => (
                      <tr key={e.seq}>
                        <td className="nowrap muted">{ago(e.ts)}</td>
                        <td>
                          <code>{e.action}</code>
                        </td>
                        <td className="muted ellipsis" style={{ maxWidth: 260 }}>
                          {e.target}
                        </td>
                        <td className="muted">{e.ip}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Panel>
          </div>
        )}
      </Loadable>
    </>
  );
}

interface UserRow { id: string; email: string; name: string; role: string; status: string; tenantId: string; planId: string | null; planExpiresAt: string | null; twoFactor: boolean; createdAt: string; lastLoginAt: string | null; sites: number; tenantName: string }

function Users() {
  const { user: me } = useSession();
  const [q, setQ] = useState('');
  const [role, setRole] = useState('');
  const state = useData<{ total: number; users: UserRow[] }>(`/api/admin/users?q=${encodeURIComponent(q)}&role=${role}`);
  const plans = useData<{ plans: PlanView[] }>('/api/admin/plans');
  const [edit, setEdit] = useState<UserRow | null>(null);
  const [create, setCreate] = useState<{ name: string; email: string; password: string; role: string; planId: string } | null>(null);
  const [pw, setPw] = useState('');
  const { busy, run } = useAction();
  const roleName: Record<string, string> = { super_admin: 'Owner', admin: 'Admin', distributor: 'Reseller', user: 'Customer' };
  return (
    <>
      <PageHead title="Users" sub="Search, suspend, change plans and reset sign-in for anyone on the platform." actions={<Button variant="primary" icon={<Plus />} onClick={() => setCreate({ name: '', email: '', password: '', role: 'user', planId: '' })}>Add user</Button>} />
      <div className="row wrap" style={{ marginBottom: '1rem' }}>
        <input className="input" type="search" style={{ maxWidth: 320 }} placeholder="Name or email" aria-label="Search users" value={q} onChange={(e) => setQ(e.target.value)} />
        <select className="select" style={{ width: 'auto' }} aria-label="Role" value={role} onChange={(e) => setRole(e.target.value)}>
          <option value="">Everyone</option>
          <option value="user">Customers</option>
          <option value="distributor">Resellers</option>
          <option value="admin">Admins</option>
          <option value="super_admin">Owner</option>
        </select>
        {state.data && <span className="small muted">{num(state.data.total)} people</span>}
      </div>
      <Panel pad={false}>
        <Loadable state={state}>
          {({ users }) => (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>Type</th>
                    <th>Belongs to</th>
                    <th className="num">Websites</th>
                    <th>Last sign-in</th>
                    <th>Status</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {users.map((u) => (
                    <tr key={u.id}>
                      <td>
                        <div style={{ fontWeight: 600 }}>{u.name}</div>
                        <div className="small muted">{u.email}</div>
                      </td>
                      <td>
                        {roleName[u.role]} {u.twoFactor && <ShieldCheck size={14} style={{ display: 'inline', color: 'var(--good)' }} aria-label="Two-step sign-in on" />}
                      </td>
                      <td className="muted">{u.tenantName}</td>
                      <td className="num">{u.sites}</td>
                      <td className="muted nowrap">{ago(u.lastLoginAt)}</td>
                      <td>
                        <StatusBadge status={u.status} />
                      </td>
                      <td>
                        <Button size="sm" onClick={() => (setEdit(u), setPw(''))}>
                          Manage
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Loadable>
      </Panel>
      <Modal open={!!edit} onClose={() => setEdit(null)} title={edit?.name ?? ''}>
        {edit && (
          <div className="stack">
            <p className="muted small">
              {edit.email}, joined {date(edit.createdAt)}
            </p>
            {edit.role === 'user' && (
              <SelectInput
                label="Plan"
                value={edit.planId ?? ''}
                onChange={(e) => run('plan', () => patch(`/api/admin/users/${edit.id}`, { planId: e.target.value || null, planExpiresAt: null }), 'Plan changed').then(() => (state.reload(), setEdit({ ...edit, planId: e.target.value || null })))}
                options={[{ value: '', label: 'Free' }, ...(plans.data?.plans ?? []).map((p) => ({ value: p.id, label: `${p.name} (${p.price ? money(p.price, p.currency) : 'free'})` }))]}
              />
            )}
            {me?.role === 'super_admin' && edit.id !== me.id && (
              <SelectInput
                label="Type of account"
                value={edit.role}
                onChange={(e) => run('role', () => patch(`/api/admin/users/${edit.id}`, { role: e.target.value }), 'Account type changed').then(() => (state.reload(), setEdit({ ...edit, role: e.target.value })))}
                options={[{ value: 'user', label: 'Customer' }, { value: 'admin', label: 'Admin' }, { value: 'distributor', label: 'Reseller' }]}
              />
            )}
            <form
              className="row wrap"
              style={{ alignItems: 'flex-end' }}
              onSubmit={async (e) => {
                e.preventDefault();
                if (await run('pw', () => patch(`/api/admin/users/${edit.id}`, { password: pw }), 'Password set. Their devices were signed out.')) setPw('');
              }}
            >
              <div style={{ flex: 1, minWidth: 200 }}>
                <TextInput label="Set a new password" type="text" autoComplete="off" value={pw} onChange={(e) => setPw(e.target.value)} help="Share it privately. They can change it after signing in." />
              </div>
              <Button type="submit" busy={busy === 'pw'} disabled={pw.length < 10}>
                Set password
              </Button>
            </form>
            <div className="row wrap">
              {edit.twoFactor && (
                <Button busy={busy === '2fa'} onClick={async () => (await confirmDialog({ title: 'Turn off two-step sign-in?', body: 'Only do this after confirming the person’s identity, for example if they lost their phone.', confirm: 'Turn off', danger: true })) && run('2fa', () => patch(`/api/admin/users/${edit.id}`, { resetTwoFactor: true }), 'Two-step sign-in turned off').then(state.reload)}>
                  Reset two-step sign-in
                </Button>
              )}
              {edit.id !== me?.id && (
                <Button
                  variant={edit.status === 'active' ? 'danger' : 'default'}
                  busy={busy === 'st'}
                  onClick={async () => {
                    const next = edit.status === 'active' ? 'suspended' : 'active';
                    if (next === 'suspended' && !(await confirmDialog({ title: `Suspend ${edit.name}?`, body: 'They are signed out everywhere and their websites go offline until you reactivate them.', confirm: 'Suspend', danger: true }))) return;
                    if (await run('st', () => patch(`/api/admin/users/${edit.id}`, { status: next }), next === 'active' ? 'Reactivated' : 'Suspended')) {
                      setEdit({ ...edit, status: next });
                      state.reload();
                    }
                  }}
                >
                  {edit.status === 'active' ? 'Suspend account' : 'Reactivate account'}
                </Button>
              )}
            </div>
          </div>
        )}
      </Modal>
      <Modal
        open={!!create}
        onClose={() => setCreate(null)}
        title="Add user"
        footer={
          <>
            <Button onClick={() => setCreate(null)}>Cancel</Button>
            <Button variant="primary" busy={busy === 'new'} onClick={async () => (await run('new', () => post('/api/admin/users', { ...create, planId: create!.planId || null }), 'User added')) && (setCreate(null), state.reload())}>
              Add user
            </Button>
          </>
        }
      >
        {create && (
          <div className="stack">
            <TextInput label="Name" value={create.name} onChange={(e) => setCreate({ ...create, name: e.target.value })} autoFocus />
            <TextInput label="Email" type="email" value={create.email} onChange={(e) => setCreate({ ...create, email: e.target.value })} />
            <TextInput label="Password" type="text" autoComplete="off" value={create.password} help="At least 10 characters." onChange={(e) => setCreate({ ...create, password: e.target.value })} />
            <SelectInput label="Type" value={create.role} onChange={(e) => setCreate({ ...create, role: e.target.value })} options={[{ value: 'user', label: 'Customer' }, ...(me?.role === 'super_admin' ? [{ value: 'admin', label: 'Admin' }] : [])]} />
            {create.role === 'user' && <SelectInput label="Plan" value={create.planId} onChange={(e) => setCreate({ ...create, planId: e.target.value })} options={[{ value: '', label: 'Free' }, ...(plans.data?.plans ?? []).map((p) => ({ value: p.id, label: p.name }))]} />}
          </div>
        )}
      </Modal>
    </>
  );
}

function Resellers() {
  const state = useData<{ distributors: { id: string; name: string; status: string; commissionPct: number; wallet: number; panelDomain: string | null; ownerEmail: string; ownerName: string; clients: number; sites: number; createdAt: string }[] }>('/api/admin/distributors');
  const [create, setCreate] = useState<{ company: string; name: string; email: string; password: string; commissionPct: number } | null>(null);
  const [adjust, setAdjust] = useState<{ id: string; name: string; amount: string; pct: number } | null>(null);
  const { busy, run } = useAction();
  return (
    <>
      <PageHead
        title="Resellers"
        sub="Agencies and partners who sell websites under their own brand, on their own domain, with their own prices and payment account."
        actions={<Button variant="primary" icon={<Plus />} onClick={() => setCreate({ company: '', name: '', email: '', password: '', commissionPct: 20 })}>Add reseller</Button>}
      />
      <Panel pad={false}>
        <Loadable state={state}>
          {({ distributors }) =>
            distributors.length === 0 ? (
              <Empty title="No resellers yet">Add an agency to let them build and sell websites under their own brand.</Empty>
            ) : (
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Reseller</th>
                      <th>Panel address</th>
                      <th className="num">Clients</th>
                      <th className="num">Websites</th>
                      <th className="num">Commission</th>
                      <th className="num">Wallet</th>
                      <th>Status</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {distributors.map((d) => (
                      <tr key={d.id}>
                        <td>
                          <div style={{ fontWeight: 600 }}>{d.name}</div>
                          <div className="small muted">
                            {d.ownerName}, {d.ownerEmail}
                          </div>
                        </td>
                        <td>{d.panelDomain ? <a href={`https://${d.panelDomain}`} target="_blank" rel="noopener noreferrer">{d.panelDomain}</a> : <span className="muted">Not connected</span>}</td>
                        <td className="num">{d.clients}</td>
                        <td className="num">{d.sites}</td>
                        <td className="num">{d.commissionPct}%</td>
                        <td className="num">{money(d.wallet)}</td>
                        <td>
                          <StatusBadge status={d.status} />
                        </td>
                        <td className="nowrap">
                          <Button size="sm" onClick={() => setAdjust({ id: d.id, name: d.name, amount: '', pct: d.commissionPct })}>
                            Manage
                          </Button>{' '}
                          <Button
                            size="sm"
                            variant={d.status === 'active' ? 'danger' : 'default'}
                            busy={busy === d.id}
                            onClick={async () => {
                              const next = d.status === 'active' ? 'suspended' : 'active';
                              if (next === 'suspended' && !(await confirmDialog({ title: `Suspend ${d.name}?`, body: 'The reseller and all their clients are signed out, and their clients’ websites go offline.', confirm: 'Suspend', danger: true }))) return;
                              run(d.id, () => patch(`/api/admin/distributors/${d.id}`, { status: next }), next === 'active' ? 'Reactivated' : 'Suspended').then(state.reload);
                            }}
                          >
                            {d.status === 'active' ? 'Suspend' : 'Reactivate'}
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
          }
        </Loadable>
      </Panel>
      <Modal
        open={!!create}
        onClose={() => setCreate(null)}
        title="Add reseller"
        footer={
          <>
            <Button onClick={() => setCreate(null)}>Cancel</Button>
            <Button variant="primary" busy={busy === 'new'} onClick={async () => (await run('new', () => post('/api/admin/distributors', create), 'Reseller added. They can sign in now.')) && (setCreate(null), state.reload())}>
              Add reseller
            </Button>
          </>
        }
      >
        {create && (
          <div className="stack">
            <TextInput label="Company name" value={create.company} onChange={(e) => setCreate({ ...create, company: e.target.value })} autoFocus help="Shown to their clients instead of your brand." />
            <TextInput label="Contact person" value={create.name} onChange={(e) => setCreate({ ...create, name: e.target.value })} />
            <TextInput label="Email" type="email" value={create.email} onChange={(e) => setCreate({ ...create, email: e.target.value })} />
            <TextInput label="Password" type="text" autoComplete="off" value={create.password} help="At least 10 characters. They can change it later." onChange={(e) => setCreate({ ...create, password: e.target.value })} />
            <TextInput label="Commission on plans sold through your payment account (%)" type="number" min={0} max={90} value={create.commissionPct} onChange={(e) => setCreate({ ...create, commissionPct: Number(e.target.value) })} />
          </div>
        )}
      </Modal>
      <Modal
        open={!!adjust}
        onClose={() => setAdjust(null)}
        title={adjust?.name ?? ''}
        footer={
          <>
            <Button onClick={() => setAdjust(null)}>Close</Button>
            <Button
              variant="primary"
              busy={busy === 'adj'}
              onClick={async () =>
                (await run('adj', () => patch(`/api/admin/distributors/${adjust!.id}`, { commissionPct: adjust!.pct, ...(Number(adjust!.amount) ? { walletAdjust: Number(adjust!.amount) } : {}) }), 'Saved')) && (setAdjust(null), state.reload())
              }
            >
              Save
            </Button>
          </>
        }
      >
        {adjust && (
          <div className="stack">
            <TextInput label="Commission (%)" type="number" min={0} max={90} value={adjust.pct} onChange={(e) => setAdjust({ ...adjust, pct: Number(e.target.value) })} />
            <TextInput label="Add to or take from wallet (₹)" type="number" placeholder="e.g. 500 or -500" value={adjust.amount} onChange={(e) => setAdjust({ ...adjust, amount: e.target.value })} help="For payouts and manual corrections. Every change is recorded in the security log." />
          </div>
        )}
      </Modal>
    </>
  );
}

function AllSites() {
  const [q, setQ] = useState('');
  const state = useData<{ sites: (Record<string, any> & { ownerEmail: string })[] }>(`/api/admin/sites?q=${encodeURIComponent(q)}`);
  const { busy, run } = useAction();
  return (
    <>
      <PageHead title="All websites" sub="Suspend a website that breaks the rules; the owner keeps their account." />
      <input className="input" type="search" style={{ maxWidth: 360, marginBottom: '1rem' }} placeholder="Website, address or owner email" aria-label="Search websites" value={q} onChange={(e) => setQ(e.target.value)} />
      <Panel pad={false}>
        <Loadable state={state}>
          {({ sites }) => (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Website</th>
                    <th>Owner</th>
                    <th>Updated</th>
                    <th>Status</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {sites.map((s) => (
                    <tr key={s.id}>
                      <td>
                        <Link to={`/sites/${s.id}`} style={{ fontWeight: 600 }}>
                          {s.name}
                        </Link>
                        <div className="small">
                          <a href={s.url} target="_blank" rel="noopener noreferrer" className="muted">
                            {hostOf(s.url)}
                          </a>
                        </div>
                      </td>
                      <td className="muted">{s.ownerEmail}</td>
                      <td className="muted nowrap">{ago(s.updatedAt)}</td>
                      <td>
                        <StatusBadge status={s.status} />
                      </td>
                      <td>
                        {s.status === 'suspended' ? (
                          <Button size="sm" busy={busy === s.id} onClick={() => run(s.id, () => patch(`/api/admin/sites/${s.id}`, { status: s.publishedVersion ? 'published' : 'draft' }), 'Website restored').then(state.reload)}>
                            Restore
                          </Button>
                        ) : (
                          <Button size="sm" variant="danger" busy={busy === s.id} onClick={async () => (await confirmDialog({ title: `Suspend ${s.name}?`, body: 'The website goes offline immediately. Its owner can still sign in but cannot publish it.', confirm: 'Suspend', danger: true })) && run(s.id, () => patch(`/api/admin/sites/${s.id}`, { status: 'suspended' }), 'Website suspended').then(state.reload)}>
                            Suspend
                          </Button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Loadable>
      </Panel>
    </>
  );
}

// ---------------------------------------------------------------- plans (shared with resellers)
const EMPTY_PLAN = { name: '', price: 0, currency: 'INR', interval: 'month', active: true, sort: 1, limits: { sites: 1, pages: 10, customDomain: true, removeBadge: false, customCode: false, ecommerce: false, mobileApp: false, api: false, storageMb: 500, aiBuilds: 5 } };

export function PlanManager({ base, title, sub }: { base: string; title: string; sub: string }) {
  const state = useData<{ plans: PlanView[] }>(base);
  const [edit, setEdit] = useState<any>(null);
  const { busy, run } = useAction();
  const L = (k: string, v: unknown) => setEdit({ ...edit, limits: { ...edit.limits, [k]: v } });
  return (
    <>
      <PageHead title={title} sub={sub} actions={<Button variant="primary" icon={<Plus />} onClick={() => setEdit({ ...structuredClone(EMPTY_PLAN) })}>New plan</Button>} />
      <Loadable state={state}>
        {({ plans }) => (
          <div className="plan-grid">
            {plans.map((p) => (
              <div key={p.id} className="plan" style={p.active ? undefined : { opacity: 0.6 }}>
                <div className="row">
                  <h2 style={{ fontSize: '1.1rem' }}>{p.name}</h2>
                  {!p.active && <Badge>Hidden</Badge>}
                </div>
                <div className="price">
                  {p.price ? money(p.price, p.currency) : 'Free'} {p.price > 0 && <small>/ {p.interval}</small>}
                </div>
                <PlanFeatures l={p.limits} />
                <div className="row">
                  <Button size="sm" onClick={() => setEdit(structuredClone(p))}>
                    Edit
                  </Button>
                  <Button size="sm" variant="ghost" onClick={async () => (await confirmDialog({ title: `Remove ${p.name}?`, body: 'If anyone is on this plan it is hidden instead, and they keep it.', confirm: 'Remove', danger: true })) && run(p.id, () => del(`${base}/${p.id}`), 'Plan removed').then(state.reload)}>
                    Remove
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </Loadable>
      <Modal
        open={!!edit}
        onClose={() => setEdit(null)}
        title={edit?.id ? `Edit ${edit.name}` : 'New plan'}
        size="lg"
        footer={
          <>
            <Button onClick={() => setEdit(null)}>Cancel</Button>
            <Button
              variant="primary"
              busy={busy === 'save'}
              onClick={async () => {
                const body = { name: edit.name, price: Number(edit.price), currency: edit.currency, interval: edit.interval, active: edit.active, sort: Number(edit.sort) || 0, limits: { ...EMPTY_PLAN.limits, ...edit.limits } };
                for (const k of ['sites', 'pages', 'storageMb', 'aiBuilds']) (body.limits as any)[k] = Number((body.limits as any)[k]) || 0;
                if (await run('save', () => (edit.id ? put(`${base}/${edit.id}`, body) : post(base, body)), 'Plan saved')) {
                  setEdit(null);
                  state.reload();
                }
              }}
            >
              Save plan
            </Button>
          </>
        }
      >
        {edit && (
          <div className="stack">
            <div className="cols" style={{ '--min': '160px' } as any}>
              <TextInput label="Name" value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} />
              <TextInput label="Price (₹)" type="number" min={0} value={edit.price} onChange={(e) => setEdit({ ...edit, price: e.target.value })} />
              <SelectInput label="Billed" value={edit.interval} onChange={(e) => setEdit({ ...edit, interval: e.target.value })} options={[{ value: 'month', label: 'Monthly' }, { value: 'year', label: 'Yearly' }]} />
              <TextInput label="Order on page" type="number" value={edit.sort} onChange={(e) => setEdit({ ...edit, sort: e.target.value })} />
            </div>
            <div className="cols" style={{ '--min': '160px' } as any}>
              <TextInput label="Websites" type="number" min={0} value={edit.limits.sites} onChange={(e) => L('sites', e.target.value)} />
              <TextInput label="Pages per website" type="number" min={1} max={50} value={edit.limits.pages} onChange={(e) => L('pages', e.target.value)} />
              <TextInput label="Image storage (MB)" type="number" min={10} value={edit.limits.storageMb} onChange={(e) => L('storageMb', e.target.value)} />
              <TextInput label="AI-written websites" type="number" min={0} value={edit.limits.aiBuilds} onChange={(e) => L('aiBuilds', e.target.value)} />
            </div>
            <div className="cols" style={{ '--min': '220px' } as any}>
              {(
                [
                  ['customDomain', 'Own domain'],
                  ['removeBadge', 'Remove “Made with” badge'],
                  ['ecommerce', 'Online payments'],
                  ['customCode', 'Custom code and HTML'],
                  ['api', 'API and webhooks'],
                  ['mobileApp', 'Store mobile app'],
                ] as const
              ).map(([k, l]) => (
                <Switch key={k} checked={!!edit.limits[k]} onChange={(v) => L(k, v)} label={l} />
              ))}
            </div>
            <Switch checked={edit.active} onChange={(v) => setEdit({ ...edit, active: v })} label="Show on the billing page" />
          </div>
        )}
      </Modal>
    </>
  );
}

function Plugins() {
  const state = useData<{ plugins: { id: string; name: string; category: string; icon: string; description: string; disabled: boolean }[] }>('/api/admin/plugins');
  const { run } = useAction();
  return (
    <>
      <PageHead title="Plugins" sub="Turn an integration off for every website at once, for example if a provider has a security problem." />
      <Panel pad={false}>
        <Loadable state={state}>
          {({ plugins }) => (
            <div className="list">
              {plugins.map((p) => (
                <div className="item" key={p.id}>
                  <span aria-hidden style={{ fontSize: '1.3rem' }}>
                    {p.icon}
                  </span>
                  <div className="grow">
                    <div className="title">
                      {p.name} <span className="small muted">{p.category}</span>
                    </div>
                    <div className="small muted">{p.description}</div>
                  </div>
                  <Switch checked={!p.disabled} onChange={(v) => run(p.id, () => put(`/api/admin/plugins/${p.id}`, { disabled: !v }), v ? `${p.name} allowed` : `${p.name} turned off everywhere`).then(state.reload)} label={p.disabled ? 'Off' : 'Allowed'} />
                </div>
              ))}
            </div>
          )}
        </Loadable>
      </Panel>
    </>
  );
}

function AppBuilds() {
  const state = useData<{ builds: { id: string; siteId: string; siteName: string; slug: string; email: string; platform: string; status: string; note: string; config: any; createdAt: string; updatedAt: string }[] }>('/api/admin/app-builds');
  const [edit, setEdit] = useState<{ id: string; status: string; note: string } | null>(null);
  const { busy, run } = useAction();
  return (
    <>
      <PageHead title="Mobile app builds" sub="Requests from customers to build and publish their Android and iPhone apps. Download the app project from the website’s Mobile app tab, build it with the included GitHub workflow, then update the status here." />
      <Panel pad={false}>
        <Loadable state={state}>
          {({ builds }) =>
            builds.length === 0 ? (
              <Empty title="No build requests" />
            ) : (
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Requested</th>
                      <th>Website</th>
                      <th>App</th>
                      <th>Stores</th>
                      <th>Status</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {builds.map((b) => (
                      <tr key={b.id}>
                        <td className="nowrap">{date(b.createdAt)}</td>
                        <td>
                          <Link to={`/sites/${b.siteId}/app`}>{b.siteName}</Link>
                          <div className="small muted">{b.email}</div>
                        </td>
                        <td>
                          {b.config.appName}
                          <div className="small muted">
                            <code>{b.config.appId}</code> v{b.config.version}
                          </div>
                        </td>
                        <td>{b.platform === 'both' ? 'Android, iPhone' : b.platform === 'ios' ? 'iPhone' : 'Android'}</td>
                        <td>
                          <StatusBadge status={b.status} />
                          {b.note && <div className="tiny muted">{b.note}</div>}
                        </td>
                        <td>
                          <Button size="sm" onClick={() => setEdit({ id: b.id, status: b.status, note: b.note ?? '' })}>
                            Update
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
          }
        </Loadable>
      </Panel>
      <Modal
        open={!!edit}
        onClose={() => setEdit(null)}
        title="Update build"
        footer={
          <>
            <Button onClick={() => setEdit(null)}>Cancel</Button>
            <Button variant="primary" busy={busy === 'b'} onClick={async () => (await run('b', () => patch(`/api/admin/app-builds/${edit!.id}`, { status: edit!.status, note: edit!.note }), 'Build updated. The customer sees it in their dashboard.')) && (setEdit(null), state.reload())}>
              Save
            </Button>
          </>
        }
      >
        {edit && (
          <div className="stack">
            <SelectInput label="Status" value={edit.status} onChange={(e) => setEdit({ ...edit, status: e.target.value })} options={['requested', 'approved', 'building', 'ready', 'published', 'rejected'].map((s) => ({ value: s, label: s[0].toUpperCase() + s.slice(1) }))} />
            <TextInput label="Note to the customer" value={edit.note} onChange={(e) => setEdit({ ...edit, note: e.target.value })} placeholder="e.g. Live on Play Store, iOS in review" />
          </div>
        )}
      </Modal>
    </>
  );
}

/** Commission payout requests from resellers: pay them outside the platform, then record the reference here. */
function Payouts() {
  const state = useData<{ items: { id: string; tenant: string; amount: number; method: string; destination: string; status: string; reference: string | null; note: string | null; createdAt: string; decidedAt: string | null }[] }>('/api/admin/payouts');
  const [decide, setDecide] = useState<{ id: string; action: 'paid' | 'rejected'; amount: number; tenant: string; destination: string; reference: string; note: string } | null>(null);
  const { busy, run } = useAction();
  return (
    <Panel title="Reseller payouts" sub="Resellers ask to withdraw their commission. Pay them by bank or UPI, then record the transaction reference." pad={false}>
      <Loadable state={state}>
        {(p) =>
          p.items.length === 0 ? (
            <Empty title="No payout requests yet" />
          ) : (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Requested</th>
                    <th>Reseller</th>
                    <th className="num">Amount</th>
                    <th>Pay to</th>
                    <th>Status</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {p.items.map((x) => (
                    <tr key={x.id}>
                      <td className="nowrap">{dateTime(x.createdAt)}</td>
                      <td>{x.tenant}</td>
                      <td className="num">{money(x.amount)}</td>
                      <td className="small">{x.destination}</td>
                      <td>
                        <PayoutStatus status={x.status} />
                        {x.reference && <div className="tiny muted">Ref {x.reference}</div>}
                      </td>
                      <td className="nowrap">
                        {x.status === 'requested' && (
                          <>
                            <Button size="sm" variant="primary" onClick={() => setDecide({ id: x.id, action: 'paid', amount: x.amount, tenant: x.tenant, destination: x.destination, reference: '', note: '' })}>
                              Mark paid
                            </Button>{' '}
                            <Button size="sm" onClick={() => setDecide({ id: x.id, action: 'rejected', amount: x.amount, tenant: x.tenant, destination: x.destination, reference: '', note: '' })}>
                              Decline
                            </Button>
                          </>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        }
      </Loadable>
      {decide && (
        <Modal
          open
          onClose={() => setDecide(null)}
          title={decide.action === 'paid' ? `Record payment of ${money(decide.amount)} to ${decide.tenant}` : `Decline ${decide.tenant}’s request`}
          footer={
            <>
              <Button onClick={() => setDecide(null)}>Cancel</Button>
              <Button
                variant={decide.action === 'paid' ? 'primary' : 'danger'}
                busy={busy === 'decide'}
                disabled={decide.action === 'paid' && !decide.reference.trim()}
                onClick={async () => {
                  if (await run('decide', () => post(`/api/admin/payouts/${decide.id}`, { action: decide.action, reference: decide.reference, note: decide.note }), decide.action === 'paid' ? 'Payout recorded' : 'Request declined; the amount is back in their balance')) {
                    setDecide(null);
                    state.reload();
                  }
                }}
              >
                {decide.action === 'paid' ? 'Record payment' : 'Decline request'}
              </Button>
            </>
          }
        >
          <div className="stack" style={{ '--gap': '.9rem' } as any}>
            {decide.action === 'paid' ? (
              <>
                <p className="muted" style={{ margin: 0 }}>Send {money(decide.amount)} to {decide.destination} first, then enter the reference from your bank or UPI app.</p>
                <TextInput label="Transaction reference (UTR)" value={decide.reference} maxLength={120} onChange={(e) => setDecide({ ...decide, reference: e.target.value })} autoFocus />
              </>
            ) : (
              <p className="muted" style={{ margin: 0 }}>The {money(decide.amount)} goes back into the reseller’s balance, so they can ask again.</p>
            )}
            <TextInput label="Note for the reseller (optional)" value={decide.note} maxLength={300} onChange={(e) => setDecide({ ...decide, note: e.target.value })} />
          </div>
        </Modal>
      )}
    </Panel>
  );
}

function PlatformPayments() {
  const state = useData<{ gateways: any[]; orders: (RefundableOrder & { kind: string; email: string; status: string; createdAt: string; refundable: boolean })[] }>('/api/admin/payments');
  const [refund, setRefund] = useState<RefundableOrder | null>(null);
  return (
    <>
      <PageHead title="Payments" sub="Your payment account for plans bought directly from you. Resellers connect their own." />
      <Loadable state={state}>
        {(p) => (
          <div className="stack" style={{ '--gap': '1.25rem' } as any}>
            <Panel title="Payment gateways">
              <GatewayEditor gateways={p.gateways} save={(id, fields) => put(`/api/admin/payments/${id}`, { fields }).then(state.reload)} />
            </Panel>
            <Panel title="All orders" pad={false}>
              {p.orders.length === 0 ? (
                <Empty title="No orders yet" />
              ) : (
                <div className="table-wrap">
                  <table className="table">
                    <thead>
                      <tr>
                        <th>Date</th>
                        <th>For</th>
                        <th>Customer</th>
                        <th className="num">Amount</th>
                        <th>Gateway</th>
                        <th>Status</th>
                        <th />
                      </tr>
                    </thead>
                    <tbody>
                      {p.orders.map((o) => (
                        <tr key={o.id}>
                          <td className="nowrap">{dateTime(o.createdAt)}</td>
                          <td>
                            {o.description} <span className="tiny muted">{o.kind === 'plan' ? 'Plan' : 'Shop'}</span>
                          </td>
                          <td className="muted">{o.email}</td>
                          <td className="num">
                            {money(o.amount, o.currency)}
                            {o.refunded > 0 && <div className="tiny muted">−{money(o.refunded, o.currency)} refunded</div>}
                          </td>
                          <td>{o.gateway}</td>
                          <td>
                            <OrderStatus status={o.status} />
                          </td>
                          <td>
                            {o.refundable && (
                              <Button size="sm" onClick={() => setRefund(o)}>
                                Refund
                              </Button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Panel>
            <Payouts />
            {refund && <RefundDialog key={refund.id} order={refund} url={`/api/admin/orders/${refund.id}/refund`} onClose={() => setRefund(null)} onDone={state.reload} />}
          </div>
        )}
      </Loadable>
    </>
  );
}

function AllDomains() {
  const state = useData<{ domains: { id: string; hostname: string; kind: string; status: string; lastError: string | null; verifiedAt: string | null; createdAt: string }[] }>('/api/admin/domains');
  const { busy, run } = useAction();
  return (
    <>
      <PageHead title="Domains" sub="Customer websites and reseller panels on their own domains. Certificates are issued only for verified domains." />
      <Panel pad={false}>
        <Loadable state={state}>
          {({ domains }) =>
            domains.length === 0 ? (
              <Empty title="No domains connected yet" />
            ) : (
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Domain</th>
                      <th>For</th>
                      <th>Added</th>
                      <th>Status</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {domains.map((d) => (
                      <tr key={d.id}>
                        <td style={{ fontWeight: 600 }}>{d.hostname}</td>
                        <td className="muted">{d.kind === 'panel' ? 'Reseller panel' : 'Website'}</td>
                        <td className="muted">{date(d.createdAt)}</td>
                        <td>
                          <StatusBadge status={d.status} />
                          {d.lastError && d.status !== 'active' && <div className="tiny muted">{d.lastError}</div>}
                        </td>
                        <td>
                          {d.status !== 'active' && (
                            <Button size="sm" busy={busy === d.id} onClick={async () => (await confirmDialog({ title: `Activate ${d.hostname} without DNS proof?`, body: 'Only do this after confirming the customer owns the domain, for example for a domain you registered for them.', confirm: 'Activate' })) && run(d.id, () => post(`/api/admin/domains/${d.id}/force-verify`), 'Domain activated').then(state.reload)}>
                              Activate
                            </Button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
          }
        </Loadable>
      </Panel>
    </>
  );
}

function SecurityLog() {
  const [action, setAction] = useState('');
  const state = useData<{ entries: { seq: number; ts: string; actor: string; action: string; target: string; ip: string; meta: any; hash: string }[] }>(`/api/admin/audit?action=${encodeURIComponent(action)}`);
  const [check, setCheck] = useState<{ ok: boolean; count: number; brokenAt?: number } | null>(null);
  const { busy, run } = useAction();
  return (
    <>
      <PageHead
        title="Security log"
        sub="Every sign-in, payment, publish and admin change. Each entry is sealed to the one before it, so edits or deletions are detected."
        actions={
          <Button icon={<RefreshCw />} busy={busy === 'v'} onClick={async () => setCheck((await run('v', () => get('/api/admin/audit/verify'))) ?? null)}>
            Check the log is intact
          </Button>
        }
      />
      {check && (
        <div style={{ marginBottom: '1rem' }}>
          {check.ok ? (
            <Callout tone="good" title="Log intact">
              All {num(check.count)} entries verified. Nothing was changed or removed.
            </Callout>
          ) : (
            <Callout tone="bad" title="The log was tampered with">
              <ShieldAlert size={16} style={{ display: 'inline' }} /> Entry {check.brokenAt} does not match its seal. Investigate access to the database.
            </Callout>
          )}
        </div>
      )}
      <select className="select" style={{ width: 'auto', marginBottom: '1rem' }} aria-label="Filter" value={action} onChange={(e) => setAction(e.target.value)}>
        <option value="">All activity</option>
        <option value="login">Sign-ins</option>
        <option value="admin">Admin changes</option>
        <option value="site">Websites</option>
        <option value="payments">Payment settings</option>
        <option value="order">Orders</option>
        <option value="apikey">API keys</option>
        <option value="domain">Domains</option>
        <option value="distributor">Resellers</option>
      </select>
      <Panel pad={false}>
        <Loadable state={state}>
          {({ entries }) => (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>#</th>
                    <th>When</th>
                    <th>Who</th>
                    <th>What</th>
                    <th>Details</th>
                    <th>IP</th>
                    <th>Seal</th>
                  </tr>
                </thead>
                <tbody>
                  {entries.map((e) => (
                    <tr key={e.seq}>
                      <td className="num muted">{e.seq}</td>
                      <td className="nowrap">{dateTime(e.ts)}</td>
                      <td className="ellipsis" style={{ maxWidth: 200 }}>
                        {e.actor || 'system'}
                      </td>
                      <td>
                        <code>{e.action}</code>
                      </td>
                      <td className="small muted ellipsis" style={{ maxWidth: 280 }} title={JSON.stringify(e.meta)}>
                        {e.target} {Object.keys(e.meta ?? {}).length ? JSON.stringify(e.meta) : ''}
                      </td>
                      <td className="muted">{e.ip}</td>
                      <td className="audit-hash">{e.hash}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Loadable>
      </Panel>
    </>
  );
}

// ---------------------------------------------------------------- brand form (shared with resellers)
export function BrandForm({ initial, save, reseller }: { initial: Branding & { hidePlatform?: boolean }; save: (b: any) => Promise<unknown>; reseller?: boolean }) {
  const [b, setB] = useState<any>({ logo: '', supportEmail: '', allowSignup: true, hidePlatform: true, ...initial });
  const { busy, run } = useAction();
  const { refresh } = useSession();
  return (
    <form
      className="stack"
      onSubmit={async (e) => {
        e.preventDefault();
        if (await run('brand', () => save(b), 'Brand saved')) refresh();
      }}
    >
      <TextInput label="Brand name" value={b.name} onChange={(e) => setB({ ...b, name: e.target.value })} help={reseller ? 'Your clients see this name everywhere instead of ours.' : undefined} />
      <ImageInput label="Logo" value={b.logo} onChange={(v) => setB({ ...b, logo: v })} siteId="" help="Square works best. Shown in the dashboard and browser tab." />
      <div className="cols" style={{ '--min': '180px' } as any}>
        <ColorInput label="Main colour" value={b.primary} onChange={(v) => setB({ ...b, primary: v })} />
        <ColorInput label="Highlight colour" value={b.accent} onChange={(v) => setB({ ...b, accent: v })} />
      </div>
      <TextInput label="Support email" type="email" value={b.supportEmail} onChange={(e) => setB({ ...b, supportEmail: e.target.value })} help="Shown on the sign-in page." />
      <Switch checked={b.allowSignup !== false} onChange={(v) => setB({ ...b, allowSignup: v })} label="Let people create their own account" help={reseller ? 'When off, only you can add clients.' : 'When off, accounts are created by admins and resellers.'} />
      <div>
        <Button type="submit" variant="primary" busy={busy === 'brand'}>
          Save brand
        </Button>
      </div>
    </form>
  );
}

interface EmailCfg { provider: string; fromName: string; fromEmail: string; replyTo: string; smtp: { host: string; port: number; secure: boolean; user: string; hasPass: boolean }; hasResendKey: boolean; ready: boolean }

/** Outgoing email: provider, sender, a test message and the last 100 attempts. */
function EmailSettings({ cfg, reload }: { cfg: EmailCfg; reload: () => void }) {
  const [e, setE] = useState({ provider: cfg.provider, fromName: cfg.fromName, fromEmail: cfg.fromEmail, replyTo: cfg.replyTo, host: cfg.smtp.host, port: String(cfg.smtp.port || 587), secure: cfg.smtp.secure, user: cfg.smtp.user, pass: '', resendKey: '' });
  const [to, setTo] = useState('');
  const outbox = useData<{ items: { id: string; to: string; subject: string; kind: string; status: string; error: string | null; createdAt: string }[] }>('/api/admin/email/outbox');
  const { busy, run } = useAction();
  const KIND: Record<string, string> = { password_reset: 'Password reset', lead: 'Lead alert', test: 'Test' };
  return (
    <Panel title="Email" sub="Sends password-reset links and new lead and booking alerts. Passwords and keys are stored encrypted.">
      <form
        className="stack"
        onSubmit={async (ev) => {
          ev.preventDefault();
          const body = {
            email: {
              provider: e.provider,
              fromName: e.fromName,
              fromEmail: e.fromEmail,
              replyTo: e.replyTo,
              ...(e.provider === 'smtp' ? { smtp: { host: e.host.trim(), port: Number(e.port) || 587, secure: e.secure, user: e.user, ...(e.pass ? { pass: e.pass } : {}) } } : {}),
              ...(e.provider === 'resend' && e.resendKey ? { resendKey: e.resendKey } : {}),
            },
          };
          if (await run('email', () => put('/api/admin/settings', body), 'Email settings saved')) {
            setE({ ...e, pass: '', resendKey: '' });
            reload();
          }
        }}
      >
        <div className="row wrap" style={{ '--gap': '.5rem' } as any}>
          {cfg.ready ? <Badge tone="good">Sending is on</Badge> : <Badge tone="warn">Not set up: forgotten passwords must be reset by an admin</Badge>}
        </div>
        <SelectInput label="Send with" value={e.provider} onChange={(x) => setE({ ...e, provider: x.target.value })} options={[{ value: '', label: 'Off' }, { value: 'smtp', label: 'SMTP server (Gmail, Zoho, Amazon SES, Brevo…)' }, { value: 'resend', label: 'Resend' }]} />
        {e.provider && (
          <>
            <div className="cols" style={{ '--min': '200px' } as any}>
              <TextInput label="Sender name" value={e.fromName} maxLength={80} placeholder="Your brand" onChange={(x) => setE({ ...e, fromName: x.target.value })} />
              <TextInput label="Send from (email)" type="email" value={e.fromEmail} maxLength={160} placeholder="no-reply@yourdomain.com" required onChange={(x) => setE({ ...e, fromEmail: x.target.value })} help="Use an address on a domain your email service has verified." />
            </div>
            <TextInput label="Replies go to (optional)" type="email" value={e.replyTo} maxLength={160} placeholder="support@yourdomain.com" onChange={(x) => setE({ ...e, replyTo: x.target.value })} />
          </>
        )}
        {e.provider === 'smtp' && (
          <>
            <div className="cols" style={{ '--min': '160px' } as any}>
              <TextInput label="SMTP host" value={e.host} maxLength={200} placeholder="smtp.example.com" onChange={(x) => setE({ ...e, host: x.target.value })} />
              <TextInput label="Port" type="number" min={1} max={65535} value={e.port} onChange={(x) => setE({ ...e, port: x.target.value })} help="587 (STARTTLS) or 465 (SSL)" />
            </div>
            <Switch checked={e.secure} onChange={(v) => setE({ ...e, secure: v, port: v && e.port === '587' ? '465' : !v && e.port === '465' ? '587' : e.port })} label="SSL from the start (port 465)" help="Off uses STARTTLS, which is required." />
            <div className="cols" style={{ '--min': '200px' } as any}>
              <TextInput label="Username" value={e.user} maxLength={200} autoComplete="off" onChange={(x) => setE({ ...e, user: x.target.value })} />
              <TextInput label="Password or app password" type="password" value={e.pass} maxLength={300} autoComplete="new-password" placeholder={cfg.smtp.hasPass ? 'Saved. Type to replace.' : ''} onChange={(x) => setE({ ...e, pass: x.target.value })} />
            </div>
          </>
        )}
        {e.provider === 'resend' && <TextInput label="Resend API key" type="password" value={e.resendKey} maxLength={300} autoComplete="new-password" placeholder={cfg.hasResendKey ? 'Saved. Type to replace.' : 're_…'} onChange={(x) => setE({ ...e, resendKey: x.target.value })} />}
        <div>
          <Button type="submit" variant="primary" busy={busy === 'email'}>
            Save
          </Button>
        </div>
      </form>
      {cfg.ready && (
        <form
          className="row wrap"
          style={{ '--gap': '.5rem', marginTop: '1.25rem', alignItems: 'flex-end' } as any}
          onSubmit={async (ev) => {
            ev.preventDefault();
            await run('test', () => post('/api/admin/email/test', { to }), `Test email sent to ${to}`);
            outbox.reload();
          }}
        >
          <TextInput label="Send a test email to" type="email" value={to} maxLength={160} onChange={(x) => setTo(x.target.value)} style={{ minWidth: 240 }} />
          <Button type="submit" busy={busy === 'test'} disabled={!/\S+@\S+\.\S+/.test(to)}>
            Send test
          </Button>
        </form>
      )}
      <h3 className="small" style={{ margin: '1.5rem 0 .5rem', fontWeight: 600 }}>
        Recent emails
      </h3>
      <Loadable state={outbox}>
        {(o) =>
          o.items.length ? (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>When</th>
                    <th>To</th>
                    <th>What</th>
                    <th>Result</th>
                  </tr>
                </thead>
                <tbody>
                  {o.items.slice(0, 20).map((m) => (
                    <tr key={m.id}>
                      <td>{dateTime(m.createdAt)}</td>
                      <td className="ellipsis" style={{ maxWidth: 220 }}>
                        {m.to}
                      </td>
                      <td>{KIND[m.kind] ?? m.kind}</td>
                      <td>{m.status === 'sent' ? <Badge tone="good">Sent</Badge> : m.status === 'skipped' ? <Badge tone="warn">Not sent: email is off</Badge> : <span title={m.error ?? ''}><Badge tone="bad">Failed</Badge> <span className="tiny muted">{m.error}</span></span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="small muted">No emails yet.</p>
          )
        }
      </Loadable>
    </Panel>
  );
}

function PlatformSettings() {
  const state = useData<{ branding: Branding; ai: { provider: string; model: string; hasKey: boolean }; email: EmailCfg; env: { appUrl: string; sitesDomain: string; sitesAddress?: string; https: boolean; testGateway: boolean; database: string } }>('/api/admin/settings');
  const [ai, setAi] = useState<{ provider: string; model: string; apiKey: string } | null>(null);
  const { busy, run } = useAction();
  return (
    <>
      <PageHead title="Platform settings" />
      <Loadable state={state}>
        {(s) => {
          const a = ai ?? { provider: s.ai.provider, model: s.ai.model, apiKey: '' };
          return (
            <div className="split">
              <div className="stack" style={{ '--gap': '1.25rem' } as any}>
                <Panel title="Your brand" sub="The name, logo and colours of the dashboard, sign-in page and “Made with” badge.">
                  <BrandForm initial={s.branding} save={(b) => put('/api/admin/settings', { branding: { ...b, hidePlatform: false } })} />
                </Panel>
                <Panel title="AI writing" sub="Lets customers have their page text written for their business. The key is stored encrypted.">
                  <form
                    className="stack"
                    onSubmit={async (e) => {
                      e.preventDefault();
                      if (await run('ai', () => put('/api/admin/settings', { ai: { provider: a.provider, model: a.model, ...(a.apiKey ? { apiKey: a.apiKey } : {}) } }), 'AI settings saved')) {
                        setAi(null);
                        state.reload();
                      }
                    }}
                  >
                    <SelectInput label="Provider" value={a.provider} onChange={(e) => setAi({ ...a, provider: e.target.value })} options={[{ value: '', label: 'Off' }, { value: 'anthropic', label: 'Anthropic (Claude)' }, { value: 'openai', label: 'OpenAI' }]} />
                    {a.provider && (
                      <>
                        <TextInput label="Model" value={a.model} placeholder={a.provider === 'anthropic' ? 'claude-haiku-5-5' : 'Model name from your OpenAI account'} onChange={(e) => setAi({ ...a, model: e.target.value })} help="Leave empty for the default." />
                        <TextInput label="API key" type="password" autoComplete="off" value={a.apiKey} placeholder={s.ai.hasKey ? 'Saved. Type to replace.' : ''} onChange={(e) => setAi({ ...a, apiKey: e.target.value })} />
                      </>
                    )}
                    <div>
                      <Button type="submit" variant="primary" busy={busy === 'ai'}>
                        Save
                      </Button>
                    </div>
                  </form>
                </Panel>
                <EmailSettings cfg={s.email} reload={state.reload} />
              </div>
              <Panel title="Server">
                <dl className="kv">
                  <dt>Dashboard</dt>
                  <dd className="ellipsis">{s.env.appUrl}</dd>
                  <dt>Free addresses</dt>
                  <dd className="ellipsis">{s.env.sitesAddress ?? `*.${s.env.sitesDomain}`}</dd>
                  <dt>HTTPS</dt>
                  <dd>{s.env.https ? <Badge tone="good">On</Badge> : <Badge tone="warn">Off</Badge>}</dd>
                  <dt>Database</dt>
                  <dd>{s.env.database}</dd>
                  <dt>Test payments</dt>
                  <dd>{s.env.testGateway ? <Badge tone="warn">On – turn off in production</Badge> : <Badge tone="good">Off</Badge>}</dd>
                </dl>
                <p className="tiny muted" style={{ marginTop: '1rem' }}>
                  These come from the server’s environment variables. See the README to change them.
                </p>
              </Panel>
            </div>
          );
        }}
      </Loadable>
    </>
  );
}
