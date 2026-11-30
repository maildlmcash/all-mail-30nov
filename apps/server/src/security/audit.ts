// Tamper-evident audit log: every entry stores an HMAC over its content and the previous entry's hash.
// Editing or deleting any row breaks the chain, and the chain cannot be re-forged without the master key.
import type { DB } from '../db/index.ts';
import { hmacHex, subkey } from './crypto.ts';

const KEY = subkey('audit-chain');
let chain: Promise<unknown> = Promise.resolve();

export interface AuditEntry { actor?: string | null; tenant?: string | null; action: string; target?: string | null; ip?: string | null; meta?: Record<string, unknown> }

const digest = (prev: string, seq: number, ts: string, e: Required<Omit<AuditEntry, 'meta'>> & { meta: string }) =>
  hmacHex(KEY, [prev, seq, ts, e.actor, e.tenant, e.action, e.target, e.ip, e.meta].join('\u001f'));

export function audit(db: DB, e: AuditEntry): Promise<void> {
  const write = () =>
    db.tx(async (t) => {
      // Several server instances on one PostgreSQL database take turns, so the chain never forks.
      if (t.kind === 'pg') await t.get('SELECT pg_advisory_xact_lock(727274) AS l');
      const last = await t.get<{ seq: number; hash: string }>('SELECT seq, hash FROM audit_log ORDER BY seq DESC LIMIT 1');
      const seq = Number(last?.seq ?? 0) + 1;
      const prev = last?.hash ?? 'GENESIS';
      const ts = new Date().toISOString();
      const row = { actor: e.actor ?? '', tenant: e.tenant ?? '', action: e.action, target: e.target ?? '', ip: e.ip ?? '', meta: JSON.stringify(e.meta ?? {}) };
      await t.run('INSERT INTO audit_log (seq, ts, actor_id, tenant_id, action, target, ip, meta, prev_hash, hash) VALUES (?,?,?,?,?,?,?,?,?,?)', [
        seq, ts, row.actor, row.tenant, row.action, row.target, row.ip, row.meta, prev, digest(prev, seq, ts, row),
      ]);
    });
  const p = chain.then(write, write);
  chain = p.catch(() => undefined);
  return p.then(() => undefined);
}

export async function verifyAudit(db: DB): Promise<{ ok: boolean; count: number; brokenAt?: number }> {
  let prev = 'GENESIS', count = 0, after = 0;
  for (;;) {
    const rows = await db.all('SELECT * FROM audit_log WHERE seq > ? ORDER BY seq LIMIT 1000', [after]);
    if (!rows.length) break;
    for (const r of rows) {
      const seq = Number(r.seq);
      if (seq !== count + 1 || r.prev_hash !== prev) return { ok: false, count, brokenAt: seq };
      const h = digest(prev, seq, r.ts, { actor: r.actor_id ?? '', tenant: r.tenant_id ?? '', action: r.action, target: r.target ?? '', ip: r.ip ?? '', meta: r.meta });
      if (h !== r.hash) return { ok: false, count, brokenAt: seq };
      prev = r.hash;
      count = seq;
      after = seq;
    }
  }
  return { ok: true, count };
}
