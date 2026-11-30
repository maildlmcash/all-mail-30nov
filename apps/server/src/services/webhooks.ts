import type { DB } from '../db/index.ts';
import { json, now } from '../db/index.ts';
import type { User } from '../core.ts';
import { decrypt, hmacHex, rid } from '../security/crypto.ts';
import { safePost } from '../security/ssrf.ts';

export const EVENTS = ['site.created', 'site.published', 'site.deleted', 'form.submitted', 'order.paid', 'domain.verified', 'client.created', 'app.build.requested', 'ping'] as const;

/** Fire-and-forget: deliver an event to the user's webhooks and to their distributor's webhooks. */
export function emit(db: DB, owner: Pick<User, 'id' | 'tenant_id'>, event: string, data: unknown) {
  void (async () => {
    const tenant = await db.get('SELECT owner_user_id FROM tenants WHERE id = ?', [owner.tenant_id]);
    const users = [owner.id, tenant?.owner_user_id].filter((x, i, a) => x && a.indexOf(x) === i);
    for (const uid of users) {
      const hooks = await db.all('SELECT * FROM webhooks WHERE user_id = ? AND active = 1', [uid]);
      for (const h of hooks) {
        const evs: string[] = json(h.events, []);
        if (evs.includes(event) || evs.includes('*')) deliver(db, h, event, { ...((data as object) ?? {}), _forUser: owner.id }).catch(() => undefined);
      }
    }
  })().catch(() => undefined);
}

export async function deliver(db: DB, hook: any, event: string, data: unknown, attempt = 1): Promise<{ ok: boolean; status?: number; error?: string }> {
  const id = rid('evt');
  const body = JSON.stringify({ id, event, created_at: now(), data });
  const ts = Math.floor(Date.now() / 1000);
  const secret = decrypt(hook.secret_enc, `webhook:${hook.id}`);
  const sig = hmacHex(secret, `${ts}.${body}`);
  const t0 = Date.now();
  let status = 0, error = '';
  try {
    const r = await safePost(hook.url, body, {
      'content-type': 'application/json',
      'user-agent': 'AllInWeb-Webhooks/1.0',
      'x-aiw-event': event,
      'x-aiw-delivery': id,
      'x-aiw-signature': `t=${ts},v1=${sig}`,
    });
    status = r.status;
  } catch (e: any) {
    error = String(e?.message ?? e).slice(0, 200);
  }
  const ok = status >= 200 && status < 300;
  await db.run('INSERT INTO webhook_deliveries (id, webhook_id, event, status_code, ok, attempt, ms, error, created_at) VALUES (?,?,?,?,?,?,?,?,?)', [
    rid('dlv'), hook.id, event, status || null, ok ? 1 : 0, attempt, Date.now() - t0, error || null, now(),
  ]);
  if (!ok && attempt < 3) setTimeout(() => deliver(db, hook, event, data, attempt + 1).catch(() => undefined), attempt === 1 ? 10_000 : 60_000).unref();
  return { ok, status, error };
}

/** Helper for receivers (documented in API docs): verify X-AIW-Signature within 5 minutes. */
export function verifySignature(secret: string, header: string, rawBody: string, toleranceSec = 300): boolean {
  const parts = Object.fromEntries(String(header).split(',').map((p) => p.split('=') as [string, string]));
  const ts = Number(parts.t);
  if (!ts || Math.abs(Date.now() / 1000 - ts) > toleranceSec) return false;
  return hmacHex(secret, `${ts}.${rawBody}`) === parts.v1;
}
