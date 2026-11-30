// One website: overview, domains, leads, visitors, Google (SEO), payments, mobile app and settings.
import { useState, type ReactNode } from 'react';
import {
  ArrowLeft, Check, CheckCircle2, Download, ExternalLink, Globe2, History, Inbox, Pencil, RefreshCw, Rocket, Smartphone, Trash2, Wand2, XCircle,
} from 'lucide-react';
import { del, patch, post, put } from '../lib/api';
import { Link, navigate, useTitle } from '../lib/router';
import { useSession } from '../lib/session';
import { ago, date, dateTime, hostOf, money, num } from '../lib/format';
import {
  Badge, Button, Callout, confirmDialog, CopyField, Empty, Loadable, PageHead, Panel, SelectInput, StatusBadge, TextInput, toast, useAction, useData,
  OrderStatus,
} from '../ui/kit';
import { ColumnChart, HBars } from '../ui/chart';
import { RefundDialog, type RefundableOrder } from '../ui/refund';
import { SiteThumb, type SiteSummary } from './home';

interface Domain { id: string; hostname: string; status: string; lastError: string | null; verifiedAt: string | null; records: { type: string; name: string; value: string; purpose: string }[] }
interface Detail { site: SiteSummary; draft: any; domains: Domain[]; hasUnpublished: boolean }

const TABS = [
  ['', 'Overview'],
  ['domains', 'Domains'],
  ['leads', 'Leads'],
  ['visitors', 'Visitors'],
  ['seo', 'Google'],
  ['payments', 'Payments'],
  ['app', 'Mobile app'],
  ['settings', 'Settings'],
] as const;

export function SitePage({ params }: { params: Record<string, string> }) {
  const { branding } = useSession();
  const tab = params.tab ?? '';
  const state = useData<Detail>(`/api/sites/${params.id}`);
  useTitle(state.data?.site.name ?? 'Website', branding.name);
  return (
    <div className="page">
      <Loadable state={state}>
        {(d) => (
          <>
            <PageHead
              crumb={
                <Link to="/" className="crumb">
                  <ArrowLeft /> All websites
                </Link>
              }
              title={d.site.name}
              sub={
                <span className="row wrap" style={{ '--gap': '.5rem' } as any}>
                  <StatusBadge status={d.site.status} />
                  <a className="pill-link" href={d.site.url} target="_blank" rel="noopener noreferrer">
                    {hostOf(d.domains.find((x) => x.status === 'active') ? `https://${d.domains.find((x) => x.status === 'active')!.hostname}` : d.site.url)}
                    <ExternalLink />
                  </a>
                </span>
              }
              actions={
                <>
                  <PublishButton d={d} reload={state.reload} />
                  <Button variant="primary" icon={<Pencil />} onClick={() => navigate(`/sites/${d.site.id}/edit`)}>
                    Edit website
                  </Button>
                </>
              }
            />
            <nav className="tabs" aria-label="Website sections">
              {TABS.map(([k, l]) => (
                <Link key={k} to={`/sites/${d.site.id}${k ? '/' + k : ''}`} exact>
                  {l}
                </Link>
              ))}
            </nav>
            {tab === '' && <Overview d={d} reload={state.reload} />}
            {tab === 'domains' && <Domains site={d.site} />}
            {tab === 'leads' && <Leads site={d.site} />}
            {tab === 'visitors' && <Visitors site={d.site} />}
            {tab === 'seo' && <Seo site={d.site} />}
            {tab === 'payments' && <Payments site={d.site} />}
            {tab === 'app' && <MobileApp site={d.site} />}
            {tab === 'settings' && <SiteSettings d={d} reload={state.reload} />}
          </>
        )}
      </Loadable>
    </div>
  );
}

function PublishButton({ d, reload }: { d: Detail; reload: () => void }) {
  const { busy, run } = useAction();
  if (d.site.status === 'suspended') return <Badge tone="bad">Suspended by the platform</Badge>;
  const needs = d.site.status !== 'published' || d.hasUnpublished;
  return (
    <Button icon={<Rocket />} busy={busy === 'pub'} disabled={!needs} onClick={() => run('pub', () => post(`/api/sites/${d.site.id}/publish`), 'Published').then(reload)}>
      {needs ? (d.site.status === 'published' ? 'Publish changes' : 'Publish') : 'Up to date'}
    </Button>
  );
}

function Overview({ d, reload }: { d: Detail; reload: () => void }) {
  const a = useData<{ total: number; leads: number; series: { day: string; views: number }[] }>(`/api/sites/${d.site.id}/analytics?days=30`);
  const versions = useData<{ versions: { id: string; version: number; created_at: string }[] }>(`/api/sites/${d.site.id}/versions`);
  const { busy, run } = useAction();
  return (
    <div className="split">
      <div className="stack" style={{ '--gap': '1.25rem' } as any}>
        {d.site.status !== 'published' && (
          <Callout tone="info" title="Not live yet">
            Your website is saved as a draft. Publish it to put it online at {hostOf(d.site.url)}.
          </Callout>
        )}
        {d.site.status === 'published' && d.hasUnpublished && <Callout tone="warn">You have changes that are not live yet. Publish to update the website.</Callout>}
        <div className="stats">
          <div className="stat">
            <div className="label">Visits, last 30 days</div>
            <div className="value">{a.data ? num(a.data.total) : '–'}</div>
          </div>
          <div className="stat">
            <div className="label">Leads, last 30 days</div>
            <div className="value">{a.data ? num(a.data.leads) : '–'}</div>
          </div>
          <div className="stat">
            <div className="label">Pages</div>
            <div className="value">{d.draft.pages.length}</div>
          </div>
          <div className="stat">
            <div className="label">Last published</div>
            <div className="value" style={{ fontSize: '1.05rem', marginTop: '.45rem' }}>
              {d.site.publishedAt ? ago(d.site.publishedAt) : 'Never'}
            </div>
          </div>
        </div>
        <Panel title="Visits per day" sub="Counted on the server, without cookies or tracking scripts.">
          {a.data ? <ColumnChart title="Visits per day" unit="visits" data={a.data.series.map((s) => ({ key: s.day, label: new Date(s.day).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }), value: s.views }))} /> : <div className="skeleton" style={{ height: 220 }} />}
        </Panel>
        <Panel title="Published versions" sub="Every publish is kept. Restoring copies that version into your draft; publish again to make it live." pad={false}>
          <Loadable state={versions}>
            {({ versions: v }) =>
              v.length === 0 ? (
                <Empty icon={<History />} title="No versions yet">
                  Versions appear here each time you publish.
                </Empty>
              ) : (
                <div className="list">
                  {v.map((x, i) => (
                    <div className="item" key={x.id}>
                      <div className="grow">
                        <div className="title">
                          Version {x.version} {i === 0 && <Badge tone="good">Live</Badge>}
                        </div>
                        <div className="small muted">{dateTime(x.created_at)}</div>
                      </div>
                      <Button
                        size="sm"
                        busy={busy === x.id}
                        onClick={async () => {
                          if (!(await confirmDialog({ title: `Restore version ${x.version}?`, body: 'Your current draft is replaced with this version. The live website does not change until you publish.', confirm: 'Restore to draft' }))) return;
                          await run(x.id, () => post(`/api/sites/${d.site.id}/versions/${x.id}/restore`), `Version ${x.version} copied to your draft`);
                          reload();
                        }}
                      >
                        Restore
                      </Button>
                    </div>
                  ))}
                </div>
              )
            }
          </Loadable>
        </Panel>
      </div>
      <div className="stack" style={{ '--gap': '1.25rem' } as any}>
        <div className="site-card">
          <SiteThumb site={d.site} href={`/sites/${d.site.id}/edit`} />
          <div className="body">
            <span className="small muted">Free address</span>
            <CopyField value={d.site.url} label="Website address" />
          </div>
        </div>
        <Panel title="Share with a QR code" sub="Print it on menus, visiting cards and shop windows.">
          <div className="row top wrap">
            <img className="qr" src={`/api/sites/${d.site.id}/qr.svg`} alt={`QR code that opens ${d.site.url}`} width={168} height={168} />
            <a className="btn btn-sm" href={`/api/sites/${d.site.id}/qr.svg`} download={`${d.site.slug}-qr.svg`}>
              <Download /> Download
            </a>
          </div>
        </Panel>
        <Panel title="Next steps">
          <ul className="stack" style={{ '--gap': '.6rem', margin: 0, padding: 0, listStyle: 'none' } as any}>
            {[
              [d.site.status === 'published', 'Publish your website', `/sites/${d.site.id}/edit`],
              [d.domains.some((x) => x.status === 'active'), 'Connect your own domain', `/sites/${d.site.id}/domains`],
              [false, 'Check how you look on Google', `/sites/${d.site.id}/seo`],
            ].map(([done, label, to]) => (
              <li key={label as string} className="row">
                {done ? <CheckCircle2 size={18} color="var(--good)" aria-label="Done" /> : <span style={{ width: 18, height: 18, borderRadius: 99, border: '2px solid var(--line)' }} aria-hidden />}
                <Link to={to as string}>{label as string}</Link>
              </li>
            ))}
          </ul>
        </Panel>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- domains
function Domains({ site }: { site: SiteSummary }) {
  const { limits } = useSession();
  const state = useData<{ domains: Domain[]; subdomain: string }>(`/api/sites/${site.id}/domains`);
  const [host, setHost] = useState('');
  const { busy, run } = useAction();
  const add = async () => {
    const r = await run('add', () => post(`/api/sites/${site.id}/domains`, { hostname: host }));
    if (r) {
      setHost('');
      state.reload();
    }
  };
  const verify = async (dm: Domain) => {
    const r: any = await run(dm.id, () => post(`/api/domains/${dm.id}/verify`));
    if (r?.ok) toast(`${dm.hostname} is connected. Secure HTTPS is set up automatically on the first visit.`);
    else if (r) toast(r.error || 'DNS records not found yet. Changes can take up to a few hours to spread.', 'info', 7000);
    state.reload();
  };
  return (
    <Loadable state={state}>
      {({ domains, subdomain }) => (
        <div className="stack" style={{ '--gap': '1.25rem' } as any}>
          <Panel title="Free address" sub="Always works, even after you connect your own domain.">
            <CopyField value={subdomain} label="Free address" />
          </Panel>
          <Panel title="Your own domain" sub="Use a domain you bought from any registrar, such as GoDaddy, Hostinger, BigRock or Namecheap.">
            {!limits?.customDomain ? (
              <Callout title="Custom domains are on paid plans">
                <Link to="/billing">Choose a plan</Link> to connect a domain like www.yourbusiness.in. SSL is included free.
              </Callout>
            ) : (
              <form
                className="row wrap"
                onSubmit={(e) => {
                  e.preventDefault();
                  add();
                }}
              >
                <input className="input" style={{ flex: 1, minWidth: 220 }} placeholder="www.yourbusiness.in" aria-label="Domain name" value={host} onChange={(e) => setHost(e.target.value)} />
                <Button type="submit" variant="primary" icon={<Globe2 />} busy={busy === 'add'} disabled={host.trim().length < 4}>
                  Connect domain
                </Button>
              </form>
            )}
          </Panel>
          {domains.map((dm) => (
            <Panel
              key={dm.id}
              title={dm.hostname}
              sub={dm.status === 'active' ? `Connected ${date(dm.verifiedAt)}` : 'Add these records at your domain provider, then check.'}
              actions={
                <div className="row">
                  <StatusBadge status={dm.status} />
                  {dm.status !== 'active' && (
                    <Button size="sm" icon={<RefreshCw />} busy={busy === dm.id} onClick={() => verify(dm)}>
                      Check now
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant="ghost"
                    icon={<Trash2 />}
                    aria-label={`Remove ${dm.hostname}`}
                    onClick={async () => {
                      if (!(await confirmDialog({ title: `Disconnect ${dm.hostname}?`, body: 'Visitors to this domain will no longer reach your website. You can connect it again later.', confirm: 'Disconnect', danger: true }))) return;
                      await run('rm', () => del(`/api/domains/${dm.id}`), 'Domain disconnected');
                      state.reload();
                    }}
                  />
                </div>
              }
            >
              <div className="dns">
                {dm.records.map((r) => (
                  <div className="dns-row" key={r.type + r.name}>
                    <b>{r.type}</b>
                    <div style={{ minWidth: 0 }}>
                      <div className="tiny muted">Name / host</div>
                      <CopyField value={r.name} label={`${r.type} record name`} />
                    </div>
                    <div style={{ minWidth: 0 }}>
                      <div className="tiny muted">{r.purpose}</div>
                      <CopyField value={r.value} label={`${r.type} record value`} />
                    </div>
                  </div>
                ))}
              </div>
              {dm.lastError && dm.status !== 'active' && (
                <p className="small" style={{ color: 'var(--bad)', marginTop: '.75rem' }}>
                  Last check: {dm.lastError}
                </p>
              )}
            </Panel>
          ))}
        </div>
      )}
    </Loadable>
  );
}

// ---------------------------------------------------------------- leads
function Leads({ site }: { site: SiteSummary }) {
  const state = useData<{ total: number; unread: number; items: { id: string; page: string; data: Record<string, string>; read: boolean; createdAt: string }[] }>(`/api/sites/${site.id}/forms?limit=200`);
  const { run } = useAction();
  return (
    <Loadable state={state}>
      {({ total, unread, items }) => (
        <Panel
          title={`${num(total)} lead${total === 1 ? '' : 's'}`}
          sub={unread ? `${num(unread)} new` : 'All caught up'}
          pad={false}
          actions={
            <div className="row">
              {unread > 0 && (
                <Button size="sm" icon={<Check />} onClick={() => run('read', () => post(`/api/sites/${site.id}/forms/read-all`)).then(state.reload)}>
                  Mark all as read
                </Button>
              )}
              <a className="btn btn-sm" href={`/api/sites/${site.id}/forms.csv`} download>
                <Download /> Download CSV
              </a>
            </div>
          }
        >
          {items.length === 0 ? (
            <Empty icon={<Inbox />} title="No leads yet">
              Messages, booking requests and newsletter sign-ups from your website appear here. A webhook can send them to your own system too.
            </Empty>
          ) : (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Received</th>
                    <th>Name</th>
                    <th>Contact</th>
                    <th>Message or booking</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {items.map((l) => (
                    <tr key={l.id} style={l.read ? undefined : { fontWeight: 600 }}>
                      <td className="nowrap">{dateTime(l.createdAt)}</td>
                      <td>{l.data.name || '–'}</td>
                      <td>
                        <div className="stack" style={{ '--gap': '.1rem' } as any}>
                          {l.data.email && <a href={`mailto:${l.data.email}`}>{l.data.email}</a>}
                          {l.data.phone && <a href={`tel:${l.data.phone}`}>{l.data.phone}</a>}
                        </div>
                      </td>
                      <td style={{ maxWidth: 420, whiteSpace: 'pre-wrap', fontWeight: 400 }}>
                        {l.data.type === 'booking' ? (
                          <div className="stack" style={{ '--gap': '.25rem' } as any}>
                            <span>
                              <Badge tone="brand">Booking</Badge> <b>{l.data.service || 'Appointment'}</b>
                            </span>
                            <span>
                              {l.data.date ? new Date(l.data.date + 'T00:00:00').toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }) : ''} {l.data.time ? `· ${l.data.time}` : ''}
                            </span>
                            {l.data.message && <span className="muted">{l.data.message}</span>}
                          </div>
                        ) : (
                          l.data.message || <span className="muted">Newsletter sign-up</span>
                        )}
                      </td>
                      <td>
                        <button
                          type="button"
                          className="mini"
                          aria-label="Delete lead"
                          onClick={async () => {
                            if (await confirmDialog({ title: 'Delete this lead?', confirm: 'Delete', danger: true })) run('d', () => del(`/api/sites/${site.id}/forms/${l.id}`)).then(state.reload);
                          }}
                        >
                          <Trash2 />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
      )}
    </Loadable>
  );
}

// ---------------------------------------------------------------- visitors
function Visitors({ site }: { site: SiteSummary }) {
  const [days, setDays] = useState(30);
  const state = useData<{ total: number; leads: number; series: { day: string; views: number }[]; top: { path: string; views: number }[] }>(`/api/sites/${site.id}/analytics?days=${days}`);
  return (
    <div className="stack" style={{ '--gap': '1.25rem' } as any}>
      <div className="row">
        <select className="select" style={{ width: 'auto' }} aria-label="Date range" value={days} onChange={(e) => setDays(Number(e.target.value))}>
          <option value={7}>Last 7 days</option>
          <option value={30}>Last 30 days</option>
          <option value={90}>Last 90 days</option>
          <option value={365}>Last 12 months</option>
        </select>
        <span className="small muted">Bots are not counted. No cookies are used.</span>
      </div>
      <Loadable state={state}>
        {(a) => (
          <div style={{ opacity: state.loading ? 0.6 : 1, transition: 'opacity .2s' }} className="stack">
            <div className="stats">
              <div className="stat">
                <div className="label">Page visits</div>
                <div className="value">{num(a.total)}</div>
              </div>
              <div className="stat">
                <div className="label">Leads</div>
                <div className="value">{num(a.leads)}</div>
              </div>
              <div className="stat">
                <div className="label">Leads per 100 visits</div>
                <div className="value">{a.total ? ((a.leads / a.total) * 100).toFixed(1) : '0'}</div>
              </div>
            </div>
            <Panel title="Visits per day">
              <ColumnChart title="Visits per day" unit="visits" data={a.series.map((s) => ({ key: s.day, label: new Date(s.day).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }), value: s.views }))} />
            </Panel>
            <Panel title="Most visited pages">{a.top.length ? <HBars unit="visits" rows={a.top.map((t) => ({ label: t.path, value: t.views }))} /> : <p className="muted">No visits in this period yet.</p>}</Panel>
          </div>
        )}
      </Loadable>
    </div>
  );
}

// ---------------------------------------------------------------- SEO
function Seo({ site }: { site: SiteSummary }) {
  const state = useData<{ score: number; checks: { ok: boolean; level: string; label: string; page?: string; fix?: string }[] }>(`/api/sites/${site.id}/seo`);
  const { busy, run } = useAction();
  return (
    <Loadable state={state}>
      {({ score, checks }) => {
        const bad = checks.filter((c) => !c.ok);
        const tone = score >= 85 ? 'good' : score >= 60 ? 'warn' : 'bad';
        return (
          <div className="split">
            <Panel title="Checks" sub="Based on your current draft." pad={false}>
              <div className="list">
                {[...bad, ...checks.filter((c) => c.ok)].map((c, i) => (
                  <div className="item" key={i}>
                    {c.ok ? <CheckCircle2 size={18} color="var(--good)" aria-label="Passed" /> : <XCircle size={18} color={c.level === 'error' ? 'var(--bad)' : 'var(--warn)'} aria-label="Needs work" />}
                    <div className="grow">
                      <div>{c.label}</div>
                      {(c.page !== undefined || c.fix) && (
                        <div className="small muted">
                          {c.page !== undefined && <>Page /{c.page} </>}
                          {c.fix}
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </Panel>
            <div className="stack" style={{ '--gap': '1.25rem' } as any}>
              <Panel title="Google readiness">
                <div className="stack">
                  <div className="row" style={{ alignItems: 'baseline' }}>
                    <span style={{ fontSize: '3rem', fontWeight: 700, lineHeight: 1 }}>{score}</span>
                    <span className="muted">out of 100</span>
                  </div>
                  <div className={`meter ${tone === 'good' ? '' : tone}`} role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={score} aria-label="SEO score">
                    <span style={{ width: `${score}%` }} />
                  </div>
                  <p className="small muted">{bad.length ? `${bad.length} thing${bad.length === 1 ? '' : 's'} to improve.` : 'Everything we check looks good.'}</p>
                  <Button
                    variant="primary"
                    icon={<Wand2 />}
                    busy={busy === 'fix'}
                    disabled={!bad.length}
                    onClick={async () => {
                      const r: any = await run('fix', () => post(`/api/sites/${site.id}/seo/auto`));
                      if (r) toast(r.changes ? `${r.changes} improvement${r.changes === 1 ? '' : 's'} made to your draft. Publish to make them live.` : 'Nothing left to fix automatically.');
                      state.reload();
                    }}
                  >
                    Fix automatically
                  </Button>
                  <p className="tiny muted">Writes missing page titles, descriptions and image descriptions from your content. You can edit them in the editor.</p>
                </div>
              </Panel>
              <Panel title="Already handled for you">
                <ul className="small stack" style={{ '--gap': '.4rem', margin: 0, paddingLeft: '1.1rem' } as any}>
                  <li>Sitemap and robots file kept up to date</li>
                  <li>Business details in Google’s structured format</li>
                  <li>Fast pages with no tracking scripts by default</li>
                  <li>Share previews for WhatsApp, Facebook and X</li>
                  <li>Mobile-friendly layouts on every page</li>
                </ul>
              </Panel>
            </div>
          </div>
        );
      }}
    </Loadable>
  );
}

// ---------------------------------------------------------------- payments
interface Gw { id: string; name: string; description: string; configured: boolean; available: boolean; webhookUrl: string; fields: { key: string; label: string; secret: boolean; placeholder?: string; value: string }[] }

export function GatewayEditor({ gateways, save }: { gateways: Gw[]; save: (id: string, fields: Record<string, string> | null) => Promise<unknown> }) {
  const [open, setOpen] = useState<string | null>(null);
  const [vals, setVals] = useState<Record<string, string>>({});
  const { busy, run } = useAction();
  return (
    <div className="stack">
      {gateways
        .filter((g) => g.id !== 'test')
        .map((g) => (
          <div key={g.id} className="panel" style={{ borderRadius: 'var(--r-m)' }}>
            <div className="list">
              <div className="item wrap-sm">
                <div className="grow">
                  <div className="title">{g.name}</div>
                  <div className="small muted">{g.description}</div>
                </div>
                {g.configured ? <Badge tone="good">Connected</Badge> : <Badge>Not set up</Badge>}
                <Button size="sm" onClick={() => (setOpen(open === g.id ? null : g.id), setVals(Object.fromEntries(g.fields.map((f) => [f.key, f.value]))))}>
                  {open === g.id ? 'Close' : g.configured ? 'Edit' : 'Set up'}
                </Button>
              </div>
            </div>
            {open === g.id && (
              <form
                className="stack panel-pad"
                style={{ borderTop: '1px solid var(--line-2)' }}
                onSubmit={async (e) => {
                  e.preventDefault();
                  const r = await run('save', () => save(g.id, vals), `${g.name} saved`);
                  if (r) setOpen(null);
                }}
              >
                {g.fields.map((f) => (
                  <TextInput
                    key={f.key}
                    label={f.label}
                    type={f.secret ? 'password' : 'text'}
                    autoComplete="off"
                    placeholder={f.placeholder}
                    value={vals[f.key] ?? ''}
                    help={f.secret ? 'Stored encrypted. Leave the dots to keep the saved value.' : undefined}
                    onChange={(e) => setVals({ ...vals, [f.key]: e.target.value })}
                  />
                ))}
                {g.webhookUrl && g.id !== 'upi' && (
                  <div className="field">
                    <span className="label">Webhook URL for your {g.name} dashboard</span>
                    <CopyField value={g.webhookUrl} label="Webhook URL" />
                    <span className="help">Payments are confirmed even if the customer closes the page before returning.</span>
                  </div>
                )}
                <div className="row">
                  <Button type="submit" variant="primary" busy={busy === 'save'}>
                    Save
                  </Button>
                  {g.configured && (
                    <Button variant="danger" busy={busy === 'rm'} onClick={() => run('rm', () => save(g.id, null), `${g.name} disconnected`).then(() => setOpen(null))}>
                      Disconnect
                    </Button>
                  )}
                </div>
              </form>
            )}
          </div>
        ))}
    </div>
  );
}

function Payments({ site }: { site: SiteSummary }) {
  const state = useData<{ gateways: Gw[]; ecommerce: boolean }>(`/api/sites/${site.id}/payments`);
  const orders = useData<{ orders: (RefundableOrder & { status: string; paymentRef: string | null; createdAt: string; refundable: boolean })[] }>(`/api/sites/${site.id}/orders`);
  const { busy, run } = useAction();
  const [refund, setRefund] = useState<RefundableOrder | null>(null);
  return (
    <Loadable state={state}>
      {(p) => (
        <div className="stack" style={{ '--gap': '1.25rem' } as any}>
          {!p.ecommerce && (
            <Callout title="Online payments are on paid plans">
              <Link to="/billing">Choose a plan</Link> to take payments for products on your website. Visitors can still call or WhatsApp you on the free plan.
            </Callout>
          )}
          <Panel title="Take payments" sub="Add a Products section in the editor, set prices, and each Buy button opens a secure checkout. Money goes straight to your own account.">
            {p.ecommerce ? <GatewayEditor gateways={p.gateways} save={(id, fields) => put(`/api/sites/${site.id}/payments/${id}`, { fields }).then(state.reload)} /> : <p className="muted">Available after upgrading.</p>}
          </Panel>
          <Panel title="Orders" pad={false}>
            <Loadable state={orders}>
              {({ orders: list }) =>
                list.length === 0 ? (
                  <Empty title="No orders yet">Orders from Buy buttons on your website appear here.</Empty>
                ) : (
                  <div className="table-wrap">
                    <table className="table">
                      <thead>
                        <tr>
                          <th>Date</th>
                          <th>Item</th>
                          <th className="num">Amount</th>
                          <th>Paid with</th>
                          <th>Status</th>
                          <th />
                        </tr>
                      </thead>
                      <tbody>
                        {list.map((o) => (
                          <tr key={o.id}>
                            <td className="nowrap">{dateTime(o.createdAt)}</td>
                            <td>{o.description}</td>
                            <td className="num">
                              {money(o.amount, o.currency)}
                              {o.refunded > 0 && <div className="tiny muted">−{money(o.refunded, o.currency)} refunded</div>}
                            </td>
                            <td>{o.gateway.toUpperCase()}</td>
                            <td>
                              <OrderStatus status={o.status} />
                            </td>
                            <td className="nowrap">
                              {o.gateway === 'upi' && (o.status === 'pending' || o.status === 'created') && (
                                <Button size="sm" busy={busy === o.id} onClick={() => run(o.id, () => post(`/api/sites/${site.id}/orders/${o.id}/mark-paid`), 'Marked as paid').then(orders.reload)}>
                                  Received
                                </Button>
                              )}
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
                )
              }
            </Loadable>
          </Panel>
          {refund && <RefundDialog key={refund.id} order={refund} url={`/api/sites/${site.id}/orders/${refund.id}/refund`} onClose={() => setRefund(null)} onDone={orders.reload} />}
        </div>
      )}
    </Loadable>
  );
}

// ---------------------------------------------------------------- mobile app
function MobileApp({ site }: { site: SiteSummary }) {
  const state = useData<{ app: { appName: string; appId: string; androidSha256?: string[]; iosTeamId?: string; iosAppStoreId?: string }; enabled: boolean; published: boolean; url: string; builds: { id: string; platform: string; status: string; note: string; createdAt: string }[] }>(`/api/sites/${site.id}/app`);
  const [f, setF] = useState<any>(null);
  const [platform, setPlatform] = useState('both');
  const { busy, run } = useAction();
  return (
    <Loadable state={state}>
      {(a) => {
        const form = f ?? { appName: a.app.appName, appId: a.app.appId, androidSha256: (a.app.androidSha256 ?? []).join('\n'), iosTeamId: a.app.iosTeamId ?? '', iosAppStoreId: a.app.iosAppStoreId ?? '' };
        return (
          <div className="split">
            <div className="stack" style={{ '--gap': '1.25rem' } as any}>
              <Panel title="Installable web app" sub="Already on for every website: visitors can add it to their home screen from the browser menu.">
                <p className="small muted">Works on Android, iPhone and computers, opens full-screen, and shows a friendly page when the phone is offline.</p>
              </Panel>
              <Panel title="Play Store and App Store app" sub="A real app that opens your website, with your name and icon.">
                {!a.enabled ? (
                  <Callout title="Store apps are on the Business plan">
                    <Link to="/billing">See plans</Link>
                  </Callout>
                ) : (
                  <form
                    className="stack"
                    onSubmit={async (e) => {
                      e.preventDefault();
                      const r = await run('save', () => put(`/api/sites/${site.id}/app`, { ...form, androidSha256: String(form.androidSha256).split(/\s+/).filter(Boolean) }), 'App details saved');
                      if (r) state.reload();
                    }}
                  >
                    <TextInput label="App name" value={form.appName} maxLength={40} onChange={(e) => setF({ ...form, appName: e.target.value })} />
                    <TextInput label="App ID" value={form.appId} help="Reverse domain, like in.sharmasweets.app. It cannot change after the app is in a store." onChange={(e) => setF({ ...form, appId: e.target.value.toLowerCase() })} />
                    <details>
                      <summary className="small" style={{ cursor: 'pointer', fontWeight: 600 }}>
                        Links that open in the app (optional)
                      </summary>
                      <div className="stack" style={{ marginTop: '.75rem' }}>
                        <TextInput label="Android signing certificate SHA-256" placeholder="AB:CD:…" value={form.androidSha256} onChange={(e) => setF({ ...form, androidSha256: e.target.value })} help="From Play Console › App integrity. Lets links to your site open in the Android app." />
                        <TextInput label="Apple Team ID" value={form.iosTeamId} maxLength={10} onChange={(e) => setF({ ...form, iosTeamId: e.target.value.toUpperCase() })} />
                        <TextInput label="App Store ID" value={form.iosAppStoreId} onChange={(e) => setF({ ...form, iosAppStoreId: e.target.value.replace(/\D/g, '') })} help="Shows a “Get the app” banner to iPhone visitors." />
                      </div>
                    </details>
                    <div className="row wrap">
                      <Button type="submit" variant="primary" busy={busy === 'save'}>
                        Save app details
                      </Button>
                      {a.published ? (
                        <a className="btn" href={`/api/sites/${site.id}/app/package.zip`} download>
                          <Download /> Download app project
                        </a>
                      ) : (
                        <span className="small muted">Publish the website to download the app project.</span>
                      )}
                    </div>
                  </form>
                )}
              </Panel>
            </div>
            <div className="stack" style={{ '--gap': '1.25rem' } as any}>
              <Panel title="Ask us to build and upload it" sub="The platform team builds, signs and submits the app for you.">
                {a.enabled ? (
                  <div className="stack">
                    <SelectInput label="Stores" value={platform} onChange={(e) => setPlatform(e.target.value)} options={[{ value: 'both', label: 'Android and iPhone' }, { value: 'android', label: 'Android (Play Store)' }, { value: 'ios', label: 'iPhone (App Store)' }]} />
                    <Button icon={<Smartphone />} busy={busy === 'req'} disabled={!a.published} onClick={() => run('req', () => post(`/api/sites/${site.id}/app/builds`, { platform }), 'Request sent. You will see progress here.').then(state.reload)}>
                      Request a store build
                    </Button>
                    <p className="tiny muted">Apple accepts apps that add value beyond a website, for example bookings, push offers or loyalty. We will advise you before submitting.</p>
                  </div>
                ) : (
                  <p className="muted small">Available on the Business plan.</p>
                )}
              </Panel>
              {a.builds.length > 0 && (
                <Panel title="Build requests" pad={false}>
                  <div className="list">
                    {a.builds.map((b) => (
                      <div className="item" key={b.id}>
                        <div className="grow">
                          <div className="title">{b.platform === 'both' ? 'Android and iPhone' : b.platform === 'ios' ? 'iPhone' : 'Android'}</div>
                          <div className="small muted">
                            {date(b.createdAt)}
                            {b.note && <> – {b.note}</>}
                          </div>
                        </div>
                        <StatusBadge status={b.status} />
                      </div>
                    ))}
                  </div>
                </Panel>
              )}
            </div>
          </div>
        );
      }}
    </Loadable>
  );
}

// ---------------------------------------------------------------- settings
function SiteSettings({ d, reload }: { d: Detail; reload: () => void }) {
  const [name, setName] = useState(d.site.name);
  const [slug, setSlug] = useState(d.site.slug);
  const { busy, run } = useAction();
  const u = new URL(d.site.url);
  const pathMode = u.pathname.startsWith('/s/');
  const sitesDomain = u.host.replace(/^[^.]+\./, '');
  return (
    <div className="stack" style={{ '--gap': '1.25rem', maxWidth: 760 } as any}>
      <Panel title="Name and free address">
        <form
          className="stack"
          onSubmit={async (e) => {
            e.preventDefault();
            const r = await run('save', () => patch(`/api/sites/${d.site.id}`, { name, slug }), 'Saved');
            if (r) reload();
          }}
        >
          <TextInput label="Website name" value={name} onChange={(e) => setName(e.target.value)} help="Only you see this name. Your business name is set in the editor." />
          <Field2 label="Free address">
            <div className="input-group">
              {pathMode && (
                <span className="addon" style={{ borderLeft: '1px solid var(--line)', borderRight: 0, borderRadius: 'var(--r-m) 0 0 var(--r-m)' }}>
                  {u.host}/s/
                </span>
              )}
              <input className="input" style={pathMode ? { borderRadius: '0 var(--r-m) var(--r-m) 0' } : undefined} value={slug} aria-label="Address" onChange={(e) => setSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''))} />
              {!pathMode && <span className="addon">.{sitesDomain}</span>}
            </div>
          </Field2>
          {slug !== d.site.slug && <Callout tone="warn">The old address stops working right away. Update any printed QR codes and links.</Callout>}
          <div>
            <Button type="submit" variant="primary" busy={busy === 'save'}>
              Save
            </Button>
          </div>
        </form>
      </Panel>
      <Panel title="Download your website" sub="Every page as plain HTML with your images, a sitemap and the site data. Host it anywhere; you are never locked in.">
        <a className="btn" href={`/api/sites/${d.site.id}/export.zip`} download>
          <Download /> Download ZIP
        </a>
      </Panel>
      <Panel title="Copy">
        <Button
          busy={busy === 'dup'}
          onClick={async () => {
            const r: any = await run('dup', () => post(`/api/sites/${d.site.id}/duplicate`), 'Copied');
            if (r) navigate(`/sites/${r.site.id}`);
          }}
        >
          Duplicate this website
        </Button>
      </Panel>
      <Panel title="Take offline or delete">
        <div className="row wrap">
          {d.site.status === 'published' && (
            <Button busy={busy === 'off'} onClick={() => run('off', () => post(`/api/sites/${d.site.id}/unpublish`), 'Website is offline').then(reload)}>
              Take offline
            </Button>
          )}
          <Button
            variant="danger"
            icon={<Trash2 />}
            onClick={async () => {
              if (!(await confirmDialog({ title: `Delete ${d.site.name}?`, body: 'The website, its pages, leads, orders and versions are deleted for good.', confirm: 'Delete website', danger: true }))) return;
              const r = await run('del', () => del(`/api/sites/${d.site.id}`), 'Website deleted');
              if (r) navigate('/');
            }}
          >
            Delete website
          </Button>
        </div>
      </Panel>
    </div>
  );
}

function Field2({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="field">
      <span className="label">{label}</span>
      {children}
    </div>
  );
}

