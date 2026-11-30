import { config } from './config.ts';
import type { DB } from './db/index.ts';
import { now } from './db/index.ts';
import { FREE_LIMITS, getSetting, PLATFORM, setSetting, UNLIMITED } from './core.ts';
import { rid, sha256, token } from './security/crypto.ts';
import { hashPassword } from './security/password.ts';

export const DEFAULT_PLANS = [
  { name: 'Free', price: 0, interval: 'month', sort: 0, limits: FREE_LIMITS },
  { name: 'Pro', price: 499, interval: 'month', sort: 1, limits: { sites: 3, pages: 30, customDomain: true, removeBadge: true, customCode: true, ecommerce: true, mobileApp: false, api: true, storageMb: 2000, aiBuilds: 50 } },
  { name: 'Business', price: 1499, interval: 'month', sort: 2, limits: { ...UNLIMITED, sites: 25, storageMb: 20000, aiBuilds: 500 } },
];

/** Idempotent bootstrap: platform tenant, default plans, and the first super admin (via env or a one-time setup link). */
export async function seed(db: DB, log = true): Promise<{ setupUrl?: string }> {
  if (!(await db.get('SELECT id FROM tenants WHERE id = ?', [PLATFORM]))) {
    await db.run('INSERT INTO tenants (id, kind, name, branding, created_at) VALUES (?,?,?,?,?)', [PLATFORM, 'platform', config.brandName, '{}', now()]);
  }
  if (!(await db.get("SELECT 1 AS x FROM settings WHERE key = 'branding'"))) {
    await setSetting(db, 'branding', { name: config.brandName, primary: '#0B6E79', accent: '#F0A30A', allowSignup: true, hidePlatform: false });
  }
  if (!(await db.get('SELECT 1 AS x FROM plans WHERE tenant_id = ?', [PLATFORM]))) {
    for (const p of DEFAULT_PLANS)
      await db.run('INSERT INTO plans (id, tenant_id, name, price_paise, currency, billing_interval, limits, is_active, sort, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)', [rid('pln'), PLATFORM, p.name, p.price * 100, 'INR', p.interval, JSON.stringify(p.limits), 1, p.sort, now()]);
  }
  const email = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  const pass = process.env.ADMIN_PASSWORD;
  if (email && pass && !(await db.get('SELECT 1 AS x FROM users WHERE email = ?', [email]))) {
    await db.run('INSERT INTO users (id, tenant_id, email, name, password_hash, role, created_at) VALUES (?,?,?,?,?,?,?)', [rid('usr'), PLATFORM, email, 'Super Admin', await hashPassword(pass), 'super_admin', now()]);
    if (log) console.log(`[setup] Super admin ${email} created from ADMIN_EMAIL / ADMIN_PASSWORD.`);
  }
  if (!(await db.get("SELECT 1 AS x FROM users WHERE role = 'super_admin'"))) {
    // SETUP_TOKEN (for serverless, where many instances start) or a fresh token per start; only the hash is stored.
    const t = config.setupToken || token(24);
    await setSetting(db, 'setup_token', sha256(t));
    const setupUrl = `${config.appUrl}/setup?token=${t}`;
    if (log && !config.setupToken) console.log(`\n[setup] No admin yet. Open this one-time link to create the super admin:\n        ${setupUrl}\n`);
    return { setupUrl };
  }
  if (await getSetting(db, 'setup_token', null)) await db.run("DELETE FROM settings WHERE key = 'setup_token'");
  return {};
}
