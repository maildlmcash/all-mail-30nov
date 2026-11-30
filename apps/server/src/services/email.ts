// Outgoing email: password resets, new lead / booking alerts and admin test messages.
// Providers: any SMTP server (nodemailer) or the Resend HTTP API. Every attempt is logged in email_outbox
// (recipient, subject, status) without the message body, so reset links never sit in the database.
import { lookup } from 'node:dns/promises';
import nodemailer from 'nodemailer';
import { waitUntil } from '@vercel/functions';
import { config } from '../config.ts';
import type { DB } from '../db/index.ts';
import { now } from '../db/index.ts';
import { getSetting } from '../core.ts';
import { decrypt, rid } from '../security/crypto.ts';
import { isPrivateIp } from '../security/ssrf.ts';

export interface EmailSettings {
  provider?: 'smtp' | 'resend';
  fromName?: string;
  fromEmail?: string;
  replyTo?: string;
  smtp?: { host: string; port: number; secure: boolean; user?: string; passEnc?: string };
  resendKeyEnc?: string;
}

export const getEmailSettings = (db: DB) => getSetting<EmailSettings>(db, 'email', {});
export const emailReady = (s: EmailSettings) => !!s.provider && !!s.fromEmail && ((s.provider === 'smtp' && !!s.smtp?.host) || (s.provider === 'resend' && !!s.resendKeyEnc));

export interface Mail {
  to: string;
  subject: string;
  text: string;
  html?: string;
  kind: 'password_reset' | 'lead' | 'test';
  ref?: string;
  replyTo?: string;
  fromName?: string;
}

const oneLine = (s: string, n: number) => String(s ?? '').replace(/[\r\n\t]+/g, ' ').trim().slice(0, n);
export const isEmail = (s: string) => /^[^\s@<>()",;:]+@[^\s@<>()",;:]+\.[^\s@<>()",;:]+$/.test(s) && s.length <= 160;
const esc = (s: string) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** SMTP hosts must be public: an admin setting must not turn the server into a probe of its own network. */
async function checkSmtpHost(host: string) {
  if (process.env.ALLOW_PRIVATE_SMTP === '1') return;
  const { address } = await lookup(host);
  if (isPrivateIp(address)) throw new Error('SMTP host resolves to a private address');
}

async function deliver(s: EmailSettings, m: Mail) {
  const fromName = oneLine(m.fromName || s.fromName || config.brandName, 80).replace(/["<>]/g, '');
  const from = `"${fromName}" <${s.fromEmail}>`;
  const replyTo = m.replyTo && isEmail(m.replyTo) ? m.replyTo : s.replyTo && isEmail(s.replyTo) ? s.replyTo : undefined;
  const subject = oneLine(m.subject, 200);
  if (s.provider === 'resend') {
    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      signal: AbortSignal.timeout(10_000),
      headers: { authorization: `Bearer ${decrypt(s.resendKeyEnc!, 'setting:email')}`, 'content-type': 'application/json' },
      body: JSON.stringify({ from, to: [m.to], subject, text: m.text, html: m.html, reply_to: replyTo }),
    });
    if (!r.ok) throw new Error(`Resend answered ${r.status}: ${(await r.text()).slice(0, 200)}`);
    return;
  }
  const smtp = s.smtp!;
  await checkSmtpHost(smtp.host);
  const t = nodemailer.createTransport({
    host: smtp.host,
    port: smtp.port || 587,
    secure: !!smtp.secure,
    requireTLS: !smtp.secure,
    auth: smtp.user ? { user: smtp.user, pass: smtp.passEnc ? decrypt(smtp.passEnc, 'setting:email') : '' } : undefined,
    connectionTimeout: 8000,
    greetingTimeout: 8000,
    socketTimeout: 12_000,
  });
  await t.sendMail({ from, to: m.to, subject, text: m.text, html: m.html, replyTo });
}

/** Sends one email and records the attempt. Never throws: callers decide what a failure means. */
export async function sendMail(db: DB, m: Mail): Promise<{ ok: boolean; error?: string }> {
  const s = await getEmailSettings(db);
  const row = async (status: string, error: string | null) =>
    db.run('INSERT INTO email_outbox (id, to_addr, subject, kind, ref, status, error, created_at) VALUES (?,?,?,?,?,?,?,?)', [rid('mail'), oneLine(m.to, 160), oneLine(m.subject, 200), m.kind, m.ref ?? null, status, error, now()]).catch(() => undefined);
  if (!isEmail(m.to)) {
    await row('failed', 'Invalid recipient');
    return { ok: false, error: 'Invalid recipient' };
  }
  if (!emailReady(s)) {
    await row('skipped', 'Email is not set up');
    return { ok: false, error: 'Email is not set up' };
  }
  try {
    await deliver(s, m);
    await row('sent', null);
    return { ok: true };
  } catch (e) {
    const error = oneLine((e as Error).message || 'Sending failed', 300);
    await row('failed', error);
    return { ok: false, error };
  }
}

/** Runs work after the response is sent (kept alive on serverless hosts). */
export function inBackground(p: Promise<unknown>) {
  const safe = p.catch(() => undefined);
  if (config.serverless) waitUntil(safe);
}

/** A plain, accessible HTML version of a short message: heading, paragraphs, an optional table and button. */
export function mailHtml(o: { brand: string; heading: string; paras: string[]; rows?: [string, string][]; button?: { text: string; url: string }; foot?: string }) {
  const rows = o.rows?.length
    ? `<table role="presentation" cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin:16px 0;width:100%">${o.rows.map(([k, v]) => `<tr><td style="padding:6px 12px 6px 0;color:#5b6372;vertical-align:top;white-space:nowrap">${esc(k)}</td><td style="padding:6px 0;color:#111827">${esc(v).replace(/\n/g, '<br>')}</td></tr>`).join('')}</table>`
    : '';
  const btn = o.button ? `<p style="margin:20px 0"><a href="${esc(o.button.url)}" style="display:inline-block;background:#0B6E79;color:#ffffff;text-decoration:none;font-weight:600;padding:12px 18px;border-radius:8px">${esc(o.button.text)}</a></p>` : '';
  return `<!doctype html><html lang="en"><body style="margin:0;padding:24px;background:#f4f6f8;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;font-size:15px;line-height:1.55;color:#111827"><div style="max-width:560px;margin:0 auto;background:#ffffff;border-radius:12px;padding:28px"><p style="margin:0 0 18px;font-weight:700;color:#0B6E79">${esc(o.brand)}</p><h1 style="font-size:20px;line-height:1.3;margin:0 0 12px">${esc(o.heading)}</h1>${o.paras.map((p) => `<p style="margin:0 0 12px">${esc(p)}</p>`).join('')}${rows}${btn}${o.foot ? `<p style="margin:20px 0 0;color:#5b6372;font-size:13px">${esc(o.foot)}</p>` : ''}</div></body></html>`;
}
