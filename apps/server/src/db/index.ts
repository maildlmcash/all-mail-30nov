// Tiny portable data layer: the same SQL runs on SQLite (node:sqlite, zero native deps) and PostgreSQL (pg).
import { AsyncLocalStorage } from 'node:async_hooks';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { MIGRATIONS } from './schema.ts';

export interface DB {
  kind: 'sqlite' | 'pg';
  all<T = any>(sql: string, params?: unknown[]): Promise<T[]>;
  get<T = any>(sql: string, params?: unknown[]): Promise<T | undefined>;
  run(sql: string, params?: unknown[]): Promise<{ changes: number }>;
  exec(sql: string): Promise<void>;
  tx<T>(fn: (db: DB) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

const normParams = (p: unknown[] = []) =>
  p.map((v) => (v === undefined ? null : typeof v === 'boolean' ? (v ? 1 : 0) : v !== null && typeof v === 'object' && !(v instanceof Uint8Array) ? JSON.stringify(v) : v));

/** Serialises writes so an async transaction can never interleave with other writes on the single SQLite connection. */
function mutex() {
  let last = Promise.resolve();
  return <T>(fn: () => Promise<T>): Promise<T> => {
    const run = last.then(fn, fn);
    last = run.then(() => undefined, () => undefined);
    return run;
  };
}

async function openSqlite(file: string): Promise<DB> {
  mkdirSync(path.dirname(file), { recursive: true });
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;');
  const cache = new Map<string, any>();
  const prep = (sql: string) => {
    let s = cache.get(sql);
    if (!s) {
      s = db.prepare(sql);
      if (cache.size > 500) cache.clear();
      cache.set(sql, s);
    }
    return s;
  };
  const lock = mutex();
  const inTx = new AsyncLocalStorage<boolean>();
  const self: DB = {
    kind: 'sqlite',
    async all(sql, params) {
      return prep(sql).all(...normParams(params));
    },
    async get(sql, params) {
      return prep(sql).get(...normParams(params)) ?? undefined;
    },
    async run(sql, params) {
      const go = async () => ({ changes: Number(prep(sql).run(...normParams(params)).changes) });
      return inTx.getStore() ? go() : lock(go);
    },
    async exec(sql) {
      const go = async () => void db.exec(sql);
      return inTx.getStore() ? go() : lock(go);
    },
    tx(fn) {
      if (inTx.getStore()) return fn(self);
      return lock(() =>
        inTx.run(true, async () => {
          db.exec('BEGIN IMMEDIATE');
          try {
            const r = await fn(self);
            db.exec('COMMIT');
            return r;
          } catch (e) {
            db.exec('ROLLBACK');
            throw e;
          }
        }),
      );
    },
    async close() {
      db.close();
    },
  };
  return self;
}

async function openPg(url: string): Promise<DB> {
  const pg = (await import('pg')).default;
  const pool = new pg.Pool({ connectionString: url, max: Number(process.env.PG_POOL || 10) });
  const conv = (sql: string) => {
    let i = 0;
    return sql.replace(/\?/g, () => `$${++i}`);
  };
  const wrap = (q: { query: (s: string, p: unknown[]) => Promise<any> }): Omit<DB, 'tx' | 'close'> => ({
    kind: 'pg',
    async all(sql, params) {
      return (await q.query(conv(sql), normParams(params))).rows;
    },
    async get(sql, params) {
      return (await q.query(conv(sql), normParams(params))).rows[0];
    },
    async run(sql, params) {
      return { changes: (await q.query(conv(sql), normParams(params))).rowCount ?? 0 };
    },
    async exec(sql) {
      await q.query(sql, []);
    },
  });
  const base = wrap(pool);
  return {
    ...base,
    async tx(fn) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const inner: DB = { ...wrap(client), tx: (f) => f(inner), close: async () => {} };
        const r = await fn(inner);
        await client.query('COMMIT');
        return r;
      } catch (e) {
        await client.query('ROLLBACK');
        throw e;
      } finally {
        client.release();
      }
    },
    async close() {
      await pool.end();
    },
  };
}

export async function openDb(url: string): Promise<DB> {
  const db = url.startsWith('postgres') ? await openPg(url) : await openSqlite(url.replace(/^sqlite:/, ''));
  await migrate(db);
  return db;
}

async function migrate(db: DB) {
  await db.exec('CREATE TABLE IF NOT EXISTS migrations (id TEXT PRIMARY KEY, applied_at TEXT NOT NULL)');
  const done = new Set((await db.all<{ id: string }>('SELECT id FROM migrations')).map((r) => r.id));
  for (const m of MIGRATIONS) {
    if (done.has(m.id)) continue;
    await db.tx(async (t) => {
      for (const stmt of m.sql.split(/;\s*\n/).map((s) => s.trim()).filter(Boolean)) await t.exec(stmt);
      await t.run('INSERT INTO migrations (id, applied_at) VALUES (?, ?)', [m.id, new Date().toISOString()]);
    });
  }
}

export const now = () => new Date().toISOString();
export const json = <T = any>(s: unknown, d: T): T => {
  if (typeof s !== 'string') return (s as T) ?? d;
  try {
    return JSON.parse(s);
  } catch {
    return d;
  }
};
