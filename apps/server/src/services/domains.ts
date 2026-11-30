import { promises as dns } from 'node:dns';
import { domainToASCII } from 'node:url';
import { config } from '../config.ts';
import type { DB } from '../db/index.ts';
import { now } from '../db/index.ts';
import { fail, refreshHostMap } from '../core.ts';
import { rid, token } from '../security/crypto.ts';

const HOST_RE = /^(?=.{4,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{1,62}$/;

export function normalizeHostname(input: unknown): string | null {
  let h = String(input ?? '').trim().toLowerCase();
  h = h.replace(/^https?:\/\//, '').replace(/\/.*$/, '').replace(/:\d+$/, '').replace(/\.$/, '');
  h = domainToASCII(h);
  return HOST_RE.test(h) ? h : null;
}

const isApex = (h: string) => {
  const l = h.split('.');
  return l.length === 2 || (l.length === 3 && /^(co|org|net|gov|ac|edu|gen|firm|ind)$/.test(l[1]) && l[2].length === 2);
};

export async function addDomain(db: DB, kind: 'site' | 'panel', targetId: string, tenantId: string, raw: unknown) {
  const host = normalizeHostname(raw);
  if (!host) fail(400, 'Enter a valid domain like www.example.com');
  if (host === config.appHostname || host!.endsWith('.' + config.sitesDomain) || host === config.sitesDomain) fail(400, 'This domain belongs to the platform');
  if (await db.get('SELECT 1 AS x FROM domains WHERE hostname = ?', [host])) fail(409, 'This domain is already connected to another site');
  const id = rid('dom');
  await db.run('INSERT INTO domains (id, kind, target_id, tenant_id, hostname, verify_token, status, created_at) VALUES (?,?,?,?,?,?,?,?)', [id, kind, targetId, tenantId, host, token(16), 'pending', now()]);
  return (await db.get('SELECT * FROM domains WHERE id = ?', [id]))!;
}

export function dnsRecords(d: { hostname: string; verify_token: string }) {
  const apex = isApex(d.hostname);
  return [
    { type: 'TXT', name: `_aiw-challenge.${d.hostname}`, value: `aiw-verify=${d.verify_token}`, purpose: 'Proves you own the domain' },
    apex
      ? { type: 'A', name: d.hostname, value: config.publicIp || '<your server IP>', purpose: 'Points the domain to our servers' }
      : { type: 'CNAME', name: d.hostname, value: config.cnameTarget, purpose: 'Points the domain to our servers' },
  ];
}

export const domainView = (d: any) => ({ id: d.id, hostname: d.hostname, kind: d.kind, status: d.status, lastError: d.last_error, verifiedAt: d.verified_at, createdAt: d.created_at, records: dnsRecords(d) });

/** Looks up the TXT challenge. Only verified domains are routed and get SSL certificates. */
export async function verifyDomain(db: DB, d: any, force = false): Promise<{ ok: boolean; error?: string }> {
  let ok = force || config.domainVerifyBypass;
  let error = '';
  if (!ok) {
    try {
      const txt = (await dns.resolveTxt(`_aiw-challenge.${d.hostname}`)).map((r) => r.join(''));
      ok = txt.includes(`aiw-verify=${d.verify_token}`);
      if (!ok) error = 'TXT record found but the value does not match yet';
    } catch (e: any) {
      error = e?.code === 'ENOTFOUND' || e?.code === 'ENODATA' ? 'TXT record not found yet. DNS changes can take up to a few hours.' : 'DNS lookup failed, please try again';
    }
  }
  await db.run('UPDATE domains SET status = ?, last_error = ?, last_checked_at = ?, verified_at = ? WHERE id = ?', [ok ? 'active' : 'pending', ok ? null : error, now(), ok ? now() : d.verified_at, d.id]);
  if (d.kind === 'panel' && ok) await db.run('UPDATE tenants SET panel_domain = ? WHERE id = ?', [d.hostname, d.target_id]);
  await refreshHostMap(db);
  return { ok, error: ok ? undefined : error };
}
