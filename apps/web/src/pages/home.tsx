import { useState } from 'react';
import { Copy, ExternalLink, Globe2, MoreHorizontal, Pencil, Plus, Settings2, Trash2 } from 'lucide-react';
import { del, post } from '../lib/api';
import { Link, navigate, useTitle } from '../lib/router';
import { useSession } from '../lib/session';
import { ago, hostOf } from '../lib/format';
import { Button, Callout, confirmDialog, Empty, Loadable, Menu, PageHead, StatusBadge, toast, toastError, useData } from '../ui/kit';

export interface SiteSummary {
  id: string; name: string; slug: string; status: string; templateId: string | null; url: string; ownerId: string; tenantId: string;
  publishedVersion: number; publishedAt: string | null; createdAt: string; updatedAt: string;
}

export function SiteThumb({ site, href }: { site: SiteSummary; href: string }) {
  return (
    <div className="thumb">
      <iframe title={`Preview of ${site.name}`} src={`/api/sites/${site.id}/preview?v=${encodeURIComponent(site.updatedAt)}`} loading="lazy" tabIndex={-1} aria-hidden />
      <Link to={href} className="cover" aria-label={`Edit ${site.name}`} tabIndex={-1} />
    </div>
  );
}

function SiteCard({ site, onChanged }: { site: SiteSummary; onChanged: () => void }) {
  const duplicate = async () => {
    try {
      const r = await post(`/api/sites/${site.id}/duplicate`);
      toast(`Copied as “${r.site.name}”`);
      onChanged();
    } catch (e) {
      toastError(e);
    }
  };
  const remove = async () => {
    if (!(await confirmDialog({ title: `Delete ${site.name}?`, body: 'The website goes offline and its pages, leads and versions are deleted. This cannot be undone.', confirm: 'Delete website', danger: true }))) return;
    try {
      await del(`/api/sites/${site.id}`);
      toast('Website deleted');
      onChanged();
    } catch (e) {
      toastError(e);
    }
  };
  return (
    <article className="site-card">
      <SiteThumb site={site} href={`/sites/${site.id}/edit`} />
      <div className="body">
        <div className="row">
          <Link to={`/sites/${site.id}`} className="name ellipsis">
            {site.name}
          </Link>
          <span className="spacer" />
          <StatusBadge status={site.status} />
        </div>
        <a className="url ellipsis" href={site.url} target="_blank" rel="noopener noreferrer">
          {hostOf(site.url)}
        </a>
        <div className="foot">
          <span className="tiny muted">Edited {ago(site.updatedAt)}</span>
          <span className="spacer" />
          <Link to={`/sites/${site.id}/edit`} className="btn btn-sm btn-primary">
            <Pencil /> Edit
          </Link>
          <Menu
            label={`More actions for ${site.name}`}
            button={(p) => (
              <button type="button" className="btn btn-sm btn-icon" aria-label={`More actions for ${site.name}`} {...p}>
                <MoreHorizontal />
              </button>
            )}
          >
            {(close) => (
              <>
                <Link to={`/sites/${site.id}`} role="menuitem" onClick={close}>
                  <Settings2 /> Manage
                </Link>
                {site.status === 'published' && (
                  <a href={site.url} target="_blank" rel="noopener noreferrer" role="menuitem" onClick={close}>
                    <ExternalLink /> View live site
                  </a>
                )}
                <Link to={`/sites/${site.id}/domains`} role="menuitem" onClick={close}>
                  <Globe2 /> Connect a domain
                </Link>
                <button type="button" role="menuitem" onClick={() => (close(), duplicate())}>
                  <Copy /> Duplicate
                </button>
                <hr />
                <button type="button" role="menuitem" onClick={() => (close(), remove())} style={{ color: 'var(--bad)' }}>
                  <Trash2 style={{ color: 'var(--bad)' }} /> Delete
                </button>
              </>
            )}
          </Menu>
        </div>
      </div>
    </article>
  );
}

export function Home() {
  const { branding, user, limits, plan } = useSession();
  useTitle('Websites', branding.name);
  const [q, setQ] = useState('');
  const state = useData<{ sites: SiteSummary[] }>(`/api/sites?q=${encodeURIComponent(q)}`);
  const first = user?.name.split(' ')[0];
  return (
    <div className="page wide">
      <PageHead
        title={first ? `Namaste, ${first}` : 'Your websites'}
        sub={user?.role === 'user' ? 'Edit, publish and grow your websites.' : 'Every website you manage, newest first.'}
        actions={
          <Button variant="primary" icon={<Plus />} onClick={() => navigate('/new')}>
            New website
          </Button>
        }
      />
      <Loadable state={state}>
        {({ sites }) => {
          const own = sites.filter((s) => s.ownerId === user?.id).length;
          const atLimit = user?.role === 'user' && limits && own >= limits.sites;
          return (
            <div className="stack" style={{ '--gap': '1.25rem' } as any}>
              {atLimit && (
                <Callout tone="info" title={`Your ${plan?.name ?? 'Free'} plan includes ${limits!.sites} website${limits!.sites === 1 ? '' : 's'}`}>
                  To create another one, <Link to="/billing">choose a bigger plan</Link>.
                </Callout>
              )}
              {(sites.length > 6 || q) && (
                <input className="input" style={{ maxWidth: 360 }} type="search" placeholder="Search by name or address" aria-label="Search websites" value={q} onChange={(e) => setQ(e.target.value)} />
              )}
              {sites.length === 0 && !q ? (
                <div className="panel">
                  <Empty
                    icon={<Globe2 />}
                    title="Create your first website"
                    action={
                      <Button variant="primary" size="lg" icon={<Plus />} onClick={() => navigate('/new')}>
                        Create a website
                      </Button>
                    }
                  >
                    Tell us your business name and type. Pages, text, photos and a contact form are ready in seconds, and you can change everything after.
                  </Empty>
                </div>
              ) : sites.length === 0 ? (
                <p className="muted">No websites match “{q}”.</p>
              ) : (
                <div className="site-grid">
                  {sites.map((s) => (
                    <SiteCard key={s.id} site={s} onChanged={state.reload} />
                  ))}
                  {!atLimit && (
                    <Link to="/new" className="new-tile">
                      <Plus aria-hidden />
                      New website
                    </Link>
                  )}
                </div>
              )}
            </div>
          );
        }}
      </Loadable>
    </div>
  );
}
