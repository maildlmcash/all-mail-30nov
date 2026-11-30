import type { FastifyInstance } from 'fastify';
import { config } from '../config.ts';
import QRCode from 'qrcode';
import { z } from 'zod';
import type { DB } from '../db/index.ts';
import { json, now } from '../db/index.ts';
import {
  brandingFor, createSession, destroySession, fail, getSetting, hostOf, ipOf, isAdmin, limitsFor, loadAuth, parse, PLATFORM, publicUser, requireUser, setSetting, type User,
} from '../core.ts';
import { burnTime, hashPassword, needsRehash, passwordProblem, verifyPassword } from '../security/password.ts';
import { decrypt, encrypt, rid, safeEqual, sha256, token } from '../security/crypto.ts';
import { hashBackupCode, makeBackupCodes, newTotpSecret, otpauthUri, verifyTotp } from '../security/totp.ts';
import { audit } from '../security/audit.ts';
import { emit } from '../services/webhooks.ts';
import { emailReady, getEmailSettings, inBackground, mailHtml, sendMail } from '../services/email.ts';

const email = z.string().trim().toLowerCase().email().max(160);

export default async function authRoutes(app: FastifyInstance, db: DB) {
  /** Branding for the login screen: platform or the distributor that owns this panel domain. */
  app.get('/api/public/branding', async (req) => {
    const tenantId = hostOf(req).tenantId ?? PLATFORM;
    const b = await brandingFor(db, tenantId);
    const setup = !!(await getSetting(db, 'setup_token', null));
    return { branding: { name: b.name, logo: b.logo, primary: b.primary, accent: b.accent, supportEmail: b.supportEmail, allowSignup: b.allowSignup !== false }, setupRequired: setup, tenantId, ephemeral: config.ephemeral, emailReset: emailReady(await getEmailSettings(db)) };
  });

  /**
   * Forgotten password: always answers the same way (no account enumeration) and does the work after the
   * response, so timing reveals nothing either. Links are single-use, expire in 30 minutes, and only point at
   * the platform address or the verified panel domain of the account's own reseller.
   */
  app.post('/api/auth/forgot', { config: { rateLimit: { max: 5, timeWindow: '15 minutes' } } }, async (req) => {
    const b = parse(z.object({ email }), req.body);
    const ip = ipOf(req);
    const host = hostOf(req);
    inBackground(
      (async () => {
        const u = await db.get<User>('SELECT * FROM users WHERE email = ?', [b.email]);
        const hostTenant = host.tenantId ?? PLATFORM;
        if (!u || u.status !== 'active' || (hostTenant !== PLATFORM && u.tenant_id !== hostTenant)) return;
        const recent = Number((await db.get('SELECT COUNT(*) AS n FROM password_resets WHERE user_id = ? AND created_at > ?', [u.id, new Date(Date.now() - 3600_000).toISOString()]))?.n ?? 0);
        if (recent >= 3) return;
        const tok = token(32);
        await db.run('INSERT INTO password_resets (id, user_id, token_hash, expires_at, ip, created_at) VALUES (?,?,?,?,?,?)', [rid('pwr'), u.id, sha256(tok), new Date(Date.now() + 30 * 60_000).toISOString(), ip, now()]);
        const base = hostTenant !== PLATFORM && hostTenant === u.tenant_id ? `${config.https ? 'https' : 'http'}://${host.host}` : config.appUrl;
        const link = `${base.replace(/\/$/, '')}/reset?token=${encodeURIComponent(tok)}`;
        const brand = (await brandingFor(db, u.tenant_id)).name;
        const r = await sendMail(db, {
          kind: 'password_reset',
          ref: u.id,
          to: u.email,
          fromName: brand,
          subject: `Reset your ${brand} password`,
          text: `Hello ${u.name},\n\nSomeone asked to reset the password for your ${brand} account (${u.email}). If it was you, open this link within 30 minutes:\n\n${link}\n\nIf you did not ask, ignore this email. Your password stays the same.`,
          html: mailHtml({ brand, heading: 'Reset your password', paras: [`Hello ${u.name},`, `Someone asked to reset the password for your ${brand} account (${u.email}). If it was you, use the button within 30 minutes.`], button: { text: 'Choose a new password', url: link }, foot: 'If you did not ask, ignore this email. Your password stays the same.' }),
        });
        await audit(db, { actor: u.id, tenant: u.tenant_id, action: 'password.reset_requested', target: u.id, ip, meta: { sent: r.ok } });
      })(),
    );
    return { ok: true };
  });

  app.post('/api/auth/reset', { config: { rateLimit: { max: 10, timeWindow: '15 minutes' } } }, async (req) => {
    const b = parse(z.object({ token: z.string().min(20).max(200), password: z.string().max(200) }), req.body);
    const expired = 'This link has expired or was already used. Ask for a new one.';
    const row = await db.get('SELECT * FROM password_resets WHERE token_hash = ?', [sha256(b.token)]);
    if (!row || row.used_at || Date.parse(row.expires_at) < Date.now()) fail(400, expired);
    const u = await db.get<User>('SELECT * FROM users WHERE id = ?', [row.user_id]);
    if (!u || u.status !== 'active') fail(400, expired);
    const pp = passwordProblem(b.password, u!.email);
    if (pp) fail(400, pp);
    // Single use, even if two requests race.
    if ((await db.run('UPDATE password_resets SET used_at = ? WHERE id = ? AND used_at IS NULL', [now(), row.id])).changes !== 1) fail(400, expired);
    await db.run('UPDATE users SET password_hash = ?, failed_logins = 0, locked_until = NULL WHERE id = ?', [await hashPassword(b.password), u!.id]);
    await db.run('UPDATE password_resets SET used_at = ? WHERE user_id = ? AND used_at IS NULL', [now(), u!.id]);
    await db.run('DELETE FROM sessions WHERE user_id = ?', [u!.id]);
    await audit(db, { actor: u!.id, tenant: u!.tenant_id, action: 'password.reset', target: u!.id, ip: ipOf(req) });
    return { ok: true };
  });

  /** First-run: create the super admin with the one-time token printed in the server log. */
  app.post('/api/auth/setup', { config: { rateLimit: { max: 5, timeWindow: '10 minutes' } } }, async (req, reply) => {
    const b = parse(z.object({ token: z.string().min(10).max(200), name: z.string().trim().min(2).max(80), email, password: z.string() }), req.body);
    const stored = await getSetting<string | null>(db, 'setup_token', null);
    if (!stored || !safeEqual(sha256(b.token), stored)) fail(403, 'Invalid or used setup link');
    if (await db.get("SELECT 1 AS x FROM users WHERE role = 'super_admin'")) fail(409, 'Setup is already complete');
    const pp = passwordProblem(b.password, b.email);
    if (pp) fail(400, pp);
    const id = rid('usr');
    await db.run('INSERT INTO users (id, tenant_id, email, name, password_hash, role, created_at) VALUES (?,?,?,?,?,?,?)', [id, PLATFORM, b.email, b.name, await hashPassword(b.password), 'super_admin', now()]);
    await db.run("DELETE FROM settings WHERE key = 'setup_token'");
    const u = (await db.get<User>('SELECT * FROM users WHERE id = ?', [id]))!;
    await audit(db, { actor: id, tenant: PLATFORM, action: 'setup.complete', target: id, ip: ipOf(req) });
    const csrf = await createSession(db, u, req, reply);
    return { user: publicUser(u), csrf };
  });

  app.post('/api/auth/register', { config: { rateLimit: { max: 5, timeWindow: '10 minutes' } } }, async (req, reply) => {
    const b = parse(z.object({ name: z.string().trim().min(2).max(80), email, password: z.string() }), req.body);
    const tenantId = hostOf(req).tenantId ?? PLATFORM;
    const brand = await brandingFor(db, tenantId);
    if (brand.allowSignup === false) fail(403, 'New sign-ups are currently closed');
    const pp = passwordProblem(b.password, b.email);
    if (pp) fail(400, pp);
    if (await db.get('SELECT 1 AS x FROM users WHERE email = ?', [b.email])) {
      await burnTime(b.password);
      fail(409, 'An account with this email already exists. Try signing in.');
    }
    const id = rid('usr');
    await db.run('INSERT INTO users (id, tenant_id, email, name, password_hash, role, created_at) VALUES (?,?,?,?,?,?,?)', [id, tenantId, b.email, b.name, await hashPassword(b.password), 'user', now()]);
    const u = (await db.get<User>('SELECT * FROM users WHERE id = ?', [id]))!;
    await audit(db, { actor: id, tenant: tenantId, action: 'user.register', target: id, ip: ipOf(req) });
    emit(db, u, 'client.created', { id, email: b.email, name: b.name, tenantId });
    const csrf = await createSession(db, u, req, reply);
    return { user: publicUser(u), csrf };
  });

  app.post('/api/auth/login', { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (req, reply) => {
    const b = parse(z.object({ email, password: z.string().min(1).max(200) }), req.body);
    const ip = ipOf(req);
    const u = await db.get<User>('SELECT * FROM users WHERE email = ?', [b.email]);
    if (!u) {
      await burnTime(b.password);
      fail(401, 'Incorrect email or password');
    }
    const user = u!;
    if (user.locked_until && Date.parse(user.locked_until) > Date.now()) fail(429, 'Too many failed attempts. Try again in a few minutes.');
    if (!(await verifyPassword(b.password, user.password_hash))) {
      const n = user.failed_logins + 1;
      const lockMin = n >= 8 ? Math.min(60, 5 * 2 ** (n - 8)) : 0;
      await db.run('UPDATE users SET failed_logins = ?, locked_until = ? WHERE id = ?', [n, lockMin ? new Date(Date.now() + lockMin * 60_000).toISOString() : null, user.id]);
      await audit(db, { actor: user.id, tenant: user.tenant_id, action: 'login.failed', target: user.id, ip, meta: { attempts: n } });
      fail(401, 'Incorrect email or password');
    }
    if (user.status !== 'active') fail(403, 'This account is suspended. Please contact support.');
    const hostTenant = hostOf(req).tenantId ?? PLATFORM;
    if (hostTenant !== PLATFORM && user.tenant_id !== hostTenant) fail(401, 'Incorrect email or password');
    const update: unknown[] = [now(), user.id];
    await db.run('UPDATE users SET failed_logins = 0, locked_until = NULL, last_login_at = ? WHERE id = ?', update);
    if (needsRehash(user.password_hash)) await db.run('UPDATE users SET password_hash = ? WHERE id = ?', [await hashPassword(b.password), user.id]);
    if (user.totp_enabled) {
      const csrf = await createSession(db, user, req, reply, true);
      return { mfa: true, csrf };
    }
    await audit(db, { actor: user.id, tenant: user.tenant_id, action: 'login.success', target: user.id, ip });
    const csrf = await createSession(db, user, req, reply);
    return { user: publicUser(user), csrf };
  });

  app.post('/api/auth/2fa', { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (req, reply) => {
    const a = await loadAuth(db, req);
    if (!a || !a.mfaPending) fail(401, 'Please sign in again');
    if (!safeEqual(String(req.headers['x-csrf-token'] ?? ''), a!.csrf)) fail(403, 'Security check failed');
    const b = parse(z.object({ code: z.string().trim().min(6).max(12) }), req.body);
    const u = a!.user;
    const secret = decrypt(u.totp_secret_enc!, `totp:${u.id}`);
    const step = verifyTotp(secret, b.code, Number(u.totp_last_step));
    let ok = false;
    if (step) {
      await db.run('UPDATE users SET totp_last_step = ? WHERE id = ?', [step, u.id]);
      ok = true;
    } else {
      const codes: string[] = json(u.backup_codes, []);
      const h = hashBackupCode(b.code);
      if (codes.includes(h)) {
        await db.run('UPDATE users SET backup_codes = ? WHERE id = ?', [JSON.stringify(codes.filter((c) => c !== h)), u.id]);
        ok = true;
      }
    }
    if (!ok) {
      await audit(db, { actor: u.id, tenant: u.tenant_id, action: 'login.2fa_failed', target: u.id, ip: ipOf(req) });
      fail(401, 'That code is not valid. Try the latest code from your app.');
    }
    await db.run('DELETE FROM sessions WHERE id = ?', [a!.sessionId]);
    await audit(db, { actor: u.id, tenant: u.tenant_id, action: 'login.success', target: u.id, ip: ipOf(req), meta: { twoFactor: true } });
    const csrf = await createSession(db, u, req, reply);
    return { user: publicUser(u), csrf };
  });

  app.post('/api/auth/logout', async (req, reply) => {
    await destroySession(db, req, reply);
    return { ok: true };
  });

  app.get('/api/auth/me', async (req) => {
    const a = await loadAuth(db, req);
    const tenantId = hostOf(req).tenantId ?? PLATFORM;
    const brand = await brandingFor(db, a?.user.tenant_id ?? tenantId);
    if (!a || a.mfaPending) return { user: null, mfaPending: !!a?.mfaPending, branding: brand };
    const u = a.user;
    const plan = u.plan_id ? await db.get('SELECT id, name, price_paise, billing_interval FROM plans WHERE id = ?', [u.plan_id]) : null;
    const tenant = await db.get('SELECT id, kind, name, commission_pct, wallet_paise FROM tenants WHERE id = ?', [u.tenant_id]);
    return { user: publicUser(u), csrf: a.csrf, limits: await limitsFor(db, u), plan, tenant, branding: brand, isAdmin: isAdmin(u), ephemeral: config.ephemeral };
  });

  app.post('/api/auth/password', async (req) => {
    const a = await requireUser(db, req);
    const b = parse(z.object({ current: z.string().min(1), next: z.string() }), req.body);
    if (!(await verifyPassword(b.current, a.user.password_hash))) fail(400, 'Current password is incorrect');
    const pp = passwordProblem(b.next, a.user.email);
    if (pp) fail(400, pp);
    await db.run('UPDATE users SET password_hash = ? WHERE id = ?', [await hashPassword(b.next), a.user.id]);
    await db.run('DELETE FROM sessions WHERE user_id = ? AND id <> ?', [a.user.id, a.sessionId]);
    await audit(db, { actor: a.user.id, tenant: a.user.tenant_id, action: 'user.password_change', target: a.user.id, ip: ipOf(req) });
    return { ok: true };
  });

  app.post('/api/auth/2fa/setup', async (req) => {
    const a = await requireUser(db, req);
    if (a.user.totp_enabled) fail(400, 'Two-factor authentication is already on');
    const secret = newTotpSecret();
    await db.run('UPDATE users SET totp_secret_enc = ? WHERE id = ?', [encrypt(secret, `totp:${a.user.id}`), a.user.id]);
    const brand = await brandingFor(db, a.user.tenant_id);
    const uri = otpauthUri(secret, a.user.email, brand.name);
    return { secret, otpauth: uri, qr: await QRCode.toString(uri, { type: 'svg', margin: 1, width: 220 }) };
  });

  app.post('/api/auth/2fa/enable', async (req) => {
    const a = await requireUser(db, req);
    const b = parse(z.object({ code: z.string().trim() }), req.body);
    if (!a.user.totp_secret_enc) fail(400, 'Start the setup first');
    const step = verifyTotp(decrypt(a.user.totp_secret_enc!, `totp:${a.user.id}`), b.code, 0);
    if (!step) fail(400, 'That code is not valid. Check the time on your phone and try again.');
    const codes = makeBackupCodes();
    await db.run('UPDATE users SET totp_enabled = 1, totp_last_step = ?, backup_codes = ? WHERE id = ?', [step, JSON.stringify(codes.hashed), a.user.id]);
    await audit(db, { actor: a.user.id, tenant: a.user.tenant_id, action: 'user.2fa_enabled', target: a.user.id, ip: ipOf(req) });
    return { ok: true, backupCodes: codes.plain };
  });

  app.post('/api/auth/2fa/disable', async (req) => {
    const a = await requireUser(db, req);
    const b = parse(z.object({ password: z.string().min(1) }), req.body);
    if (!(await verifyPassword(b.password, a.user.password_hash))) fail(400, 'Password is incorrect');
    await db.run("UPDATE users SET totp_enabled = 0, totp_secret_enc = NULL, backup_codes = '[]' WHERE id = ?", [a.user.id]);
    await audit(db, { actor: a.user.id, tenant: a.user.tenant_id, action: 'user.2fa_disabled', target: a.user.id, ip: ipOf(req) });
    return { ok: true };
  });

  app.get('/api/auth/sessions', async (req) => {
    const a = await requireUser(db, req);
    const rows = await db.all('SELECT id, ip, user_agent, created_at, last_seen_at FROM sessions WHERE user_id = ? AND mfa_pending = 0 ORDER BY last_seen_at DESC', [a.user.id]);
    return { sessions: rows.map((r) => ({ id: r.id.slice(0, 16), ip: r.ip, userAgent: r.user_agent, createdAt: r.created_at, lastSeenAt: r.last_seen_at, current: r.id === a.sessionId })) };
  });

  app.post('/api/auth/sessions/revoke-others', async (req) => {
    const a = await requireUser(db, req);
    const r = await db.run('DELETE FROM sessions WHERE user_id = ? AND id <> ?', [a.user.id, a.sessionId]);
    await audit(db, { actor: a.user.id, tenant: a.user.tenant_id, action: 'user.sessions_revoked', target: a.user.id, ip: ipOf(req), meta: { count: r.changes } });
    return { revoked: r.changes };
  });

  app.delete('/api/auth/sessions/:id', async (req) => {
    const a = await requireUser(db, req);
    const id = String((req.params as any).id);
    if (!/^[a-f0-9]{16}$/.test(id)) fail(400, 'Bad session id');
    await db.run('DELETE FROM sessions WHERE user_id = ? AND id LIKE ? AND id <> ?', [a.user.id, id + '%', a.sessionId]);
    return { ok: true };
  });

  app.patch('/api/auth/profile', async (req) => {
    const a = await requireUser(db, req);
    const b = parse(z.object({ name: z.string().trim().min(2).max(80).optional(), notifyLeads: z.boolean().optional() }), req.body);
    if (b.name) await db.run('UPDATE users SET name = ? WHERE id = ?', [b.name, a.user.id]);
    if (b.notifyLeads !== undefined) await db.run('UPDATE users SET notify = ? WHERE id = ?', [JSON.stringify({ ...json<any>(a.user.notify, {}), leads: b.notifyLeads }), a.user.id]);
    return { ok: true };
  });
}
