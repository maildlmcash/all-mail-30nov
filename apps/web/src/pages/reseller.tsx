// Reseller (white label) panel: clients, own brand and panel domain, own plans and prices, own payment account.
import { useState } from 'react';
import { Globe2, Plus, RefreshCw, Trash2, Users } from 'lucide-react';
import { del, patch, post, put } from '../lib/api';
import { Link, navigate, useTitle } from '../lib/router';
import { useSession } from '../lib/session';
import { ago, date, dateTime, money, num } from '../lib/format';
import { Button, Callout, confirmDialog, CopyField, Empty, Loadable, Modal, OrderStatus, PageHead, Panel, PayoutStatus, Segmented, SelectInput, StatusBadge, TextInput, toast, useAction, useData } from '../ui/kit';
import { RefundDialog, type RefundableOrder } from '../ui/refund';
import { BrandForm, PlanManager } from './admin';
import { GatewayEditor } from './site';
import type { PlanView } from './account';

export function Reseller({ params }: { params: Record<string, string> }) {
  const { branding, user } = useSession();
  const tab = params.tab ?? '';
  useTitle('Reseller', branding.name);
  if (user?.role !== 'distributor') return <div className="page"><Callout tone="bad">This area is for reseller accounts.</Callout></div>;
  return (
    <div className="page wide">
      {tab === '' && <Overview />}
      {tab === 'clients' && <Clients />}
      {tab === 'brand' && <Brand />}
      {tab === 'plans' && <PlanManager base="/api/distributor/plans" title="Plans & prices" sub="What your clients can buy. Set your own prices; payments go to your own gateway account." />}
      {tab === 'payments' && <Payments />}
    </div>
  );
}

function Overview() {
  const state = useData<{ tenant: { id: string; name: string; commissionPct: number; wallet: number; panelDomain: string | null; status: string }; clients: number; sites: number; published: number; leads7d: number; revenue: number }>('/api/distributor/overview');
  return (
    <Loadable state={state}>
      {(o) => (
        <>
          <PageHead title={o.tenant.name} sub="Your white-label business at a glance." actions={<Button variant="primary" icon={<Plus />} onClick={() => navigate('/reseller/clients?add=1')}>Add client</Button>} />
          <div className="stack" style={{ '--gap': '1.25rem' } as any}>
            <div className="stats">
              <div className="stat">
                <div className="label">Clients</div>
                <div className="value">{num(o.clients)}</div>
              </div>
              <div className="stat">
                <div className="label">Websites</div>
                <div className="value">{num(o.sites)}</div>
              </div>
              <div className="stat">
                <div className="label">Live</div>
                <div className="value">{num(o.published)}</div>
              </div>
              <div className="stat">
                <div className="label">Leads, 7 days</div>
                <div className="value">{num(o.leads7d)}</div>
              </div>
              <div className="stat">
                <div className="label">Plan sales</div>
                <div className="value">{money(o.revenue)}</div>
              </div>
            </div>
            {!o.tenant.panelDomain && (
              <Callout title="Put the dashboard on your own domain">
                Your clients can sign in at an address like panel.youragency.in, with your brand and no mention of ours. <Link to="/reseller/brand">Connect a domain</Link>
              </Callout>
            )}
            <div className="cols" style={{ '--min': '280px' } as any}>
              <Panel title="Your panel address">
                {o.tenant.panelDomain ? <CopyField value={`https://${o.tenant.panelDomain}`} label="Panel address" /> : <p className="muted">Not connected yet.</p>}
              </Panel>
              <Panel title="Wallet" sub={`Commission of ${o.tenant.commissionPct}% is added when clients buy plans through the platform’s payment account.`}>
                <div style={{ fontSize: '1.8rem', fontWeight: 700 }}>{money(o.tenant.wallet)}</div>
                <p className="small" style={{ margin: '.5rem 0 0' }}>
                  <Link to="/reseller/payments">Withdraw to your bank or UPI</Link>
                </p>
              </Panel>
            </div>
          </div>
        </>
      )}
    </Loadable>
  );
}

interface Client { id: string; email: string; name: string; status: string; planId: string | null; planExpiresAt: string | null; createdAt: string; lastLoginAt: string | null; sites: number }

function Clients() {
  const state = useData<{ clients: Client[] }>('/api/distributor/clients');
  const plans = useData<{ plans: PlanView[] }>('/api/distributor/plans');
  const [create, setCreate] = useState<{ name: string; email: string; password: string; planId: string } | null>(() => (new URLSearchParams(location.search).get('add') ? { name: '', email: '', password: '', planId: '' } : null));
  const [edit, setEdit] = useState<(Client & { months: number; pw: string }) | null>(null);
  const [q, setQ] = useState('');
  const { busy, run } = useAction();
  const planName = (id: string | null) => plans.data?.plans.find((p) => p.id === id)?.name ?? 'Free';
  return (
    <>
      <PageHead title="Clients" sub="Businesses you build websites for. They sign in to your branded dashboard." actions={<Button variant="primary" icon={<Plus />} onClick={() => setCreate({ name: '', email: '', password: '', planId: '' })}>Add client</Button>} />
      <input className="input" type="search" style={{ maxWidth: 320, marginBottom: '1rem' }} placeholder="Search clients" aria-label="Search clients" value={q} onChange={(e) => setQ(e.target.value)} />
      <Panel pad={false}>
        <Loadable state={state}>
          {({ clients }) => {
            const list = clients.filter((c) => `${c.name} ${c.email}`.toLowerCase().includes(q.toLowerCase()));
            return clients.length === 0 ? (
              <Empty icon={<Users />} title="No clients yet" action={<Button variant="primary" icon={<Plus />} onClick={() => setCreate({ name: '', email: '', password: '', planId: '' })}>Add your first client</Button>}>
                Add a client, then build their website from New website with “Create for”.
              </Empty>
            ) : (
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Client</th>
                      <th>Plan</th>
                      <th className="num">Websites</th>
                      <th>Last sign-in</th>
                      <th>Status</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {list.map((c) => (
                      <tr key={c.id}>
                        <td>
                          <div style={{ fontWeight: 600 }}>{c.name}</div>
                          <div className="small muted">{c.email}</div>
                        </td>
                        <td>
                          {planName(c.planId)}
                          {c.planExpiresAt && <div className="tiny muted">until {date(c.planExpiresAt)}</div>}
                        </td>
                        <td className="num">{c.sites}</td>
                        <td className="muted">{ago(c.lastLoginAt)}</td>
                        <td>
                          <StatusBadge status={c.status} />
                        </td>
                        <td>
                          <Button size="sm" onClick={() => setEdit({ ...c, months: 12, pw: '' })}>
                            Manage
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
          }}
        </Loadable>
      </Panel>
      <Modal
        open={!!create}
        onClose={() => setCreate(null)}
        title="Add client"
        footer={
          <>
            <Button onClick={() => setCreate(null)}>Cancel</Button>
            <Button variant="primary" busy={busy === 'new'} onClick={async () => (await run('new', () => post('/api/distributor/clients', { ...create, planId: create!.planId || null }), 'Client added. Share the sign-in details with them privately.')) && (setCreate(null), state.reload())}>
              Add client
            </Button>
          </>
        }
      >
        {create && (
          <div className="stack">
            <TextInput label="Business or person name" value={create.name} onChange={(e) => setCreate({ ...create, name: e.target.value })} autoFocus />
            <TextInput label="Email" type="email" value={create.email} onChange={(e) => setCreate({ ...create, email: e.target.value })} />
            <TextInput label="Password" type="text" autoComplete="off" value={create.password} help="At least 10 characters. They can change it after signing in." onChange={(e) => setCreate({ ...create, password: e.target.value })} />
            <SelectInput label="Plan" value={create.planId} onChange={(e) => setCreate({ ...create, planId: e.target.value })} options={[{ value: '', label: 'Free' }, ...(plans.data?.plans ?? []).filter((p) => p.active).map((p) => ({ value: p.id, label: `${p.name} (${p.price ? money(p.price, p.currency) : 'free'})` }))]} />
          </div>
        )}
      </Modal>
      <Modal open={!!edit} onClose={() => setEdit(null)} title={edit?.name ?? ''}>
        {edit && (
          <div className="stack">
            <p className="small muted">
              {edit.email}, client since {date(edit.createdAt)}
            </p>
            <form
              className="stack"
              onSubmit={async (e) => {
                e.preventDefault();
                if (await run('plan', () => patch(`/api/distributor/clients/${edit.id}`, { planId: edit.planId || null, months: edit.planId ? edit.months : undefined }), 'Plan updated')) state.reload();
              }}
            >
              <div className="cols" style={{ '--min': '160px' } as any}>
                <SelectInput label="Plan" value={edit.planId ?? ''} onChange={(e) => setEdit({ ...edit, planId: e.target.value || null })} options={[{ value: '', label: 'Free' }, ...(plans.data?.plans ?? []).map((p) => ({ value: p.id, label: p.name }))]} />
                {edit.planId && <TextInput label="For how many months" type="number" min={1} max={36} value={edit.months} onChange={(e) => setEdit({ ...edit, months: Number(e.target.value) })} />}
              </div>
              <div>
                <Button type="submit" busy={busy === 'plan'}>
                  Save plan
                </Button>
              </div>
              <p className="tiny muted">Use this when the client pays you directly, for example by bank transfer.</p>
            </form>
            <form
              className="row wrap"
              style={{ alignItems: 'flex-end' }}
              onSubmit={async (e) => {
                e.preventDefault();
                if (await run('pw', () => patch(`/api/distributor/clients/${edit.id}`, { password: edit.pw }), 'New password set')) setEdit({ ...edit, pw: '' });
              }}
            >
              <div style={{ flex: 1, minWidth: 200 }}>
                <TextInput label="Set a new password" type="text" autoComplete="off" value={edit.pw} onChange={(e) => setEdit({ ...edit, pw: e.target.value })} />
              </div>
              <Button type="submit" busy={busy === 'pw'} disabled={edit.pw.length < 10}>
                Set password
              </Button>
            </form>
            <div className="row wrap">
              <Button icon={<Globe2 />} onClick={() => navigate('/new')}>
                Build a website for them
              </Button>
              <Button
                variant={edit.status === 'active' ? 'danger' : 'default'}
                busy={busy === 'st'}
                onClick={async () => {
                  const next = edit.status === 'active' ? 'suspended' : 'active';
                  if (next === 'suspended' && !(await confirmDialog({ title: `Suspend ${edit.name}?`, body: 'They are signed out and their websites go offline until you reactivate them.', confirm: 'Suspend', danger: true }))) return;
                  if (await run('st', () => patch(`/api/distributor/clients/${edit.id}`, { status: next }), next === 'active' ? 'Reactivated' : 'Suspended')) {
                    setEdit({ ...edit, status: next });
                    state.reload();
                  }
                }}
              >
                {edit.status === 'active' ? 'Suspend client' : 'Reactivate client'}
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </>
  );
}

function Brand() {
  const state = useData<{ branding: any; panelDomain: string | null; domains: { id: string; hostname: string; status: string; lastError: string | null; records: { type: string; name: string; value: string; purpose: string }[] }[]; defaultUrl: string }>('/api/distributor/branding');
  const [host, setHost] = useState('');
  const { busy, run } = useAction();
  return (
    <>
      <PageHead title="Brand & domain" sub="Your clients see only your name, logo, colours and domain. Nothing mentions the platform behind it." />
      <Loadable state={state}>
        {(b) => (
          <div className="split">
            <Panel title="Your brand">
              <BrandForm initial={b.branding} save={(x) => put('/api/distributor/branding', { ...x, hidePlatform: true })} reseller />
            </Panel>
            <div className="stack" style={{ '--gap': '1.25rem' } as any}>
              <Panel title="Panel domain" sub="Where your clients sign in, for example panel.youragency.in.">
                {b.domains.length === 0 ? (
                  <form
                    className="stack"
                    onSubmit={async (e) => {
                      e.preventDefault();
                      if (await run('add', () => post('/api/distributor/domain', { hostname: host }))) {
                        setHost('');
                        state.reload();
                      }
                    }}
                  >
                    <TextInput label="Domain" placeholder="panel.youragency.in" value={host} onChange={(e) => setHost(e.target.value)} />
                    <div>
                      <Button type="submit" variant="primary" busy={busy === 'add'} disabled={host.length < 4}>
                        Connect
                      </Button>
                    </div>
                  </form>
                ) : (
                  b.domains.map((d) => (
                    <div key={d.id} className="stack">
                      <div className="row">
                        <b className="ellipsis">{d.hostname}</b>
                        <span className="spacer" />
                        <StatusBadge status={d.status} />
                      </div>
                      {d.status !== 'active' && (
                        <>
                          <div className="dns">
                            {d.records.map((r) => (
                              <div className="dns-row" key={r.type + r.name} style={{ gridTemplateColumns: '1fr' }}>
                                <b>{r.type}</b>
                                <CopyField value={r.name} label={`${r.type} name`} />
                                <CopyField value={r.value} label={`${r.type} value`} />
                              </div>
                            ))}
                          </div>
                          <Button
                            icon={<RefreshCw />}
                            busy={busy === d.id}
                            onClick={async () => {
                              const r: any = await run(d.id, () => post(`/api/domains/${d.id}/verify`));
                              if (r?.ok) toast('Connected. Your panel is live on this domain.');
                              else if (r) toast(r.error || 'Records not found yet. DNS can take a few hours.', 'info', 7000);
                              state.reload();
                            }}
                          >
                            Check now
                          </Button>
                        </>
                      )}
                      {d.status === 'active' && <CopyField value={`https://${d.hostname}`} label="Panel address" />}
                      <Button variant="ghost" icon={<Trash2 />} onClick={async () => (await confirmDialog({ title: `Disconnect ${d.hostname}?`, body: 'Clients will need to sign in at the default address until you connect a domain again.', confirm: 'Disconnect', danger: true })) && run('rm', () => del(`/api/domains/${d.id}`), 'Disconnected').then(state.reload)}>
                        Disconnect
                      </Button>
                    </div>
                  ))
                )}
              </Panel>
              <Panel title="Default address">
                <p className="small muted">Until your domain is connected, clients can sign in here. They still see your brand once signed in.</p>
                <CopyField value={b.defaultUrl} label="Default address" />
              </Panel>
            </div>
          </div>
        )}
      </Loadable>
    </>
  );
}

/** Withdraw the commission balance: one request at a time, paid by the platform by bank transfer or UPI. */
function Payouts() {
  const state = useData<{ balance: number; minimum: number; items: { id: string; amount: number; method: string; destination: string; status: string; reference: string | null; note: string | null; createdAt: string; decidedAt: string | null }[] }>('/api/distributor/payouts');
  const [f, setF] = useState({ method: 'upi' as 'upi' | 'bank', amount: '', upi: '', accountName: '', accountNumber: '', ifsc: '' });
  const { busy, run } = useAction();
  return (
    <Panel title="Withdraw your commission" sub="Ask for your balance to be paid out. The platform pays by bank transfer or UPI, usually within a few working days.">
      <Loadable state={state}>
        {(p) => {
          const waiting = p.items.some((x) => x.status === 'requested');
          return (
            <div className="stack" style={{ '--gap': '1rem' } as any}>
              <div>
                <div className="small muted">Available balance</div>
                <div style={{ fontSize: '1.8rem', fontWeight: 700 }}>{money(p.balance)}</div>
              </div>
              {waiting ? (
                <Callout>Your request is being handled. You can ask again once it is paid or answered.</Callout>
              ) : p.balance < p.minimum ? (
                <p className="small muted" style={{ margin: 0 }}>You can withdraw once your balance reaches {money(p.minimum)}.</p>
              ) : (
                <form
                  className="stack"
                  style={{ '--gap': '.8rem' } as any}
                  onSubmit={async (e) => {
                    e.preventDefault();
                    const amount = Number(f.amount || p.balance);
                    const body = f.method === 'upi' ? { method: 'upi', amount, upi: f.upi } : { method: 'bank', amount, accountName: f.accountName, accountNumber: f.accountNumber, ifsc: f.ifsc };
                    if (await run('payout', () => post('/api/distributor/payouts', body), 'Payout requested')) {
                      setF({ ...f, amount: '' });
                      state.reload();
                    }
                  }}
                >
                  <TextInput label="Amount" type="number" min={p.minimum} max={p.balance} step="1" inputMode="numeric" placeholder={String(Math.floor(p.balance))} value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} help={`Between ${money(p.minimum)} and ${money(p.balance)}. Leave empty for the full balance.`} />
                  <Segmented label="Pay me by" value={f.method} onChange={(v) => setF({ ...f, method: v })} options={[{ value: 'upi', label: 'UPI' }, { value: 'bank', label: 'Bank transfer' }]} />
                  {f.method === 'upi' ? (
                    <TextInput label="UPI ID" placeholder="name@bank" value={f.upi} maxLength={100} autoComplete="off" onChange={(e) => setF({ ...f, upi: e.target.value })} />
                  ) : (
                    <>
                      <TextInput label="Account holder name" value={f.accountName} maxLength={120} autoComplete="off" onChange={(e) => setF({ ...f, accountName: e.target.value })} />
                      <div className="cols" style={{ '--min': '180px' } as any}>
                        <TextInput label="Account number" inputMode="numeric" value={f.accountNumber} maxLength={18} autoComplete="off" onChange={(e) => setF({ ...f, accountNumber: e.target.value.replace(/\D/g, '') })} />
                        <TextInput label="IFSC" value={f.ifsc} maxLength={11} autoComplete="off" onChange={(e) => setF({ ...f, ifsc: e.target.value.toUpperCase() })} />
                      </div>
                    </>
                  )}
                  <p className="tiny muted" style={{ margin: 0 }}>Payment details are stored encrypted and shown only to the platform owner who pays you.</p>
                  <div>
                    <Button type="submit" variant="primary" busy={busy === 'payout'}>
                      Request payout
                    </Button>
                  </div>
                </form>
              )}
              {p.items.length > 0 && (
                <div className="table-wrap">
                  <table className="table">
                    <thead>
                      <tr>
                        <th>Requested</th>
                        <th className="num">Amount</th>
                        <th>To</th>
                        <th>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {p.items.map((x) => (
                        <tr key={x.id}>
                          <td className="nowrap">{dateTime(x.createdAt)}</td>
                          <td className="num">{money(x.amount)}</td>
                          <td className="small">{x.destination}</td>
                          <td>
                            <PayoutStatus status={x.status} />
                            {x.reference && <div className="tiny muted">Ref {x.reference}</div>}
                            {x.note && <div className="tiny muted">{x.note}</div>}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          );
        }}
      </Loadable>
    </Panel>
  );
}

function Payments() {
  const state = useData<{ gateways: any[]; orders: (RefundableOrder & { email: string; status: string; createdAt: string; refundable: boolean })[] }>('/api/distributor/payments');
  const [refund, setRefund] = useState<RefundableOrder | null>(null);
  return (
    <>
      <PageHead title="Payments" sub="Connect your own Razorpay, Stripe or UPI. Your clients pay you directly when they choose a plan." />
      <Loadable state={state}>
        {(p) => (
          <div className="stack" style={{ '--gap': '1.25rem' } as any}>
            <Panel title="Your payment account">
              <GatewayEditor gateways={p.gateways} save={(id, fields) => put(`/api/distributor/payments/${id}`, { fields }).then(state.reload)} />
            </Panel>
            <Panel title="Plan payments from your clients" pad={false}>
              {p.orders.length === 0 ? (
                <Empty title="No payments yet" />
              ) : (
                <div className="table-wrap">
                  <table className="table">
                    <thead>
                      <tr>
                        <th>Date</th>
                        <th>Plan</th>
                        <th>Client</th>
                        <th className="num">Amount</th>
                        <th>Status</th>
                        <th />
                      </tr>
                    </thead>
                    <tbody>
                      {p.orders.map((o) => (
                        <tr key={o.id}>
                          <td className="nowrap">{dateTime(o.createdAt)}</td>
                          <td>{o.description}</td>
                          <td className="muted">{o.email}</td>
                          <td className="num">
                            {money(o.amount, o.currency)}
                            {o.refunded > 0 && <div className="tiny muted">−{money(o.refunded, o.currency)} refunded</div>}
                          </td>
                          <td>
                            <OrderStatus status={o.status} />
                          </td>
                          <td>
                            {o.refundable && (
                              <Button size="sm" onClick={() => setRefund({ ...o, kind: 'plan' })}>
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
            {refund && <RefundDialog key={refund.id} order={refund} url={`/api/distributor/orders/${refund.id}/refund`} onClose={() => setRefund(null)} onDone={state.reload} />}
          </div>
        )}
      </Loadable>
    </>
  );
}
