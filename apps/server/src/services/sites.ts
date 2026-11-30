import { normSite, slugify, type SiteDoc } from '@aiw/renderer';
import { buildSite, instantSite, templateIndustry, INDUSTRY_MAP, type Mood, type HeroVariant } from '@aiw/templates';
import { RESERVED_SLUGS, siteUrl } from '../config.ts';
import type { DB } from '../db/index.ts';
import { json, now } from '../db/index.ts';
import { fail, isAdmin, limitsFor, type User } from '../core.ts';
import { rid, token } from '../security/crypto.ts';
import { audit } from '../security/audit.ts';
import { emit } from './webhooks.ts';
import { aiContent } from './ai.ts';
import { invalidateSite } from './publish.ts';

export interface SiteRow { id: string; tenant_id: string; owner_id: string; name: string; slug: string; template_id: string | null; draft: string; published: string | null; published_version: number; published_at: string | null; status: string; created_at: string; updated_at: string }

export const siteSummary = (s: SiteRow) => ({
  id: s.id, name: s.name, slug: s.slug, status: s.status, templateId: s.template_id, url: siteUrl(s.slug), ownerId: s.owner_id, tenantId: s.tenant_id,
  publishedVersion: s.published_version, publishedAt: s.published_at, createdAt: s.created_at, updatedAt: s.updated_at,
});

export async function uniqueSlug(db: DB, name: string, wanted?: string): Promise<string> {
  let base = slugify(wanted || name, 40) || 'site';
  if (RESERVED_SLUGS.has(base) || base.length < 3) base = `${base}-site`.replace(/^-/, '');
  let slug = base;
  for (let i = 0; i < 20; i++) {
    if (!(await db.get('SELECT 1 AS x FROM sites WHERE slug = ?', [slug]))) return slug;
    slug = `${base}-${token(3).toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 4) || i}`;
  }
  return `${base}-${Date.now().toString(36)}`;
}

/** Access rule: platform admins see everything, distributors see their tenant, users see their own sites. */
export function canAccess(user: User, s: Pick<SiteRow, 'owner_id' | 'tenant_id'>) {
  return isAdmin(user) || s.owner_id === user.id || (user.role === 'distributor' && s.tenant_id === user.tenant_id);
}

export async function getSiteFor(db: DB, user: User, id: string): Promise<SiteRow> {
  const s = await db.get<SiteRow>('SELECT * FROM sites WHERE id = ?', [id]);
  if (!s || !canAccess(user, s)) fail(404, 'Site not found');
  return s!;
}

export async function listSitesFor(db: DB, user: User, q = '', limit = 100, offset = 0) {
  const like = `%${q.toLowerCase()}%`;
  const where = isAdmin(user) ? '1=1' : user.role === 'distributor' ? 'tenant_id = ?' : 'owner_id = ?';
  const args: unknown[] = isAdmin(user) ? [] : [user.role === 'distributor' ? user.tenant_id : user.id];
  const rows = await db.all<SiteRow>(`SELECT * FROM sites WHERE ${where} AND (LOWER(name) LIKE ? OR slug LIKE ?) ORDER BY updated_at DESC LIMIT ? OFFSET ?`, [...args, like, like, limit, offset]);
  return rows.map(siteSummary);
}

export interface CreateInput {
  name: string;
  slug?: string;
  templateId?: string;
  blank?: boolean;
  instant?: { industry: string; city?: string; phone?: string; email?: string; whatsapp?: string; mood?: string; style?: string; hero?: string; layout?: string; ai?: boolean; lang?: string; tagline?: string };
  doc?: unknown;
}

export async function createSite(db: DB, owner: User, input: CreateInput, actor: User = owner, ip = '') {
  const limits = await limitsFor(db, owner);
  const count = Number((await db.get('SELECT COUNT(*) AS n FROM sites WHERE owner_id = ?', [owner.id]))?.n ?? 0);
  if (count >= limits.sites) fail(402, `Your plan allows ${limits.sites} site(s). Upgrade to create more.`, 'limit');
  const name = input.name.trim().slice(0, 120);
  let doc: SiteDoc;
  let templateId: string | null = null;
  let aiUsed = false;
  // Catalogue ids ("salon-007"), mixer ids ("salon.rose.inter.soft.bento") and v0.1 ids all resolve to a business type.
  const tIndustry = input.templateId ? templateIndustry(input.templateId) : null;
  if (input.templateId && !tIndustry && !input.instant && !input.doc) fail(400, 'Unknown template. Use an id from GET /api/v1/templates.', 'template');
  if (input.doc) doc = normSite(input.doc);
  else if (tIndustry) {
    // A template chosen in the gallery or mixer, filled with the customer's details (and optional AI copy).
    const i = input.instant;
    const override = i?.ai ? await aiContent(db, { name, industry: tIndustry, city: i.city, lang: i.lang, tagline: i.tagline }) : null;
    aiUsed = !!override;
    doc = buildSite(input.templateId!, { name, city: i?.city, phone: i?.phone, email: i?.email, whatsapp: i?.whatsapp, tagline: i?.tagline, lang: i?.lang }, override ?? undefined);
    templateId = input.templateId!;
  } else if (input.instant) {
    const i = input.instant;
    const override = i.ai ? await aiContent(db, { name, industry: i.industry, city: i.city, lang: i.lang, tagline: i.tagline }) : null;
    aiUsed = !!override;
    const r = instantSite({ name, industry: i.industry, city: i.city, phone: i.phone, email: i.email, whatsapp: i.whatsapp, tagline: i.tagline, lang: i.lang, mood: i.mood as Mood, style: i.style, hero: i.hero as HeroVariant, layout: i.layout }, override ?? undefined);
    doc = r.site;
    templateId = r.templateId;
  } else {
    doc = input.blank ? normSite({ name, business: { name }, pages: [{ slug: '', title: 'Home', blocks: [] }] }) : buildSite('consultant-001', { name });
    templateId = input.blank ? null : 'consultant-001';
  }
  doc.name = name;
  doc.business.name = doc.business.name && doc.business.name !== 'My site' ? doc.business.name : name;
  const id = rid('site');
  const slug = await uniqueSlug(db, name, input.slug);
  const t = now();
  await db.run('INSERT INTO sites (id, tenant_id, owner_id, name, slug, template_id, draft, status, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)', [
    id, owner.tenant_id, owner.id, name, slug, templateId, JSON.stringify(doc), 'draft', t, t,
  ]);
  await audit(db, { actor: actor.id, tenant: owner.tenant_id, action: 'site.create', target: id, ip, meta: { templateId, ai: aiUsed } });
  const row = (await db.get<SiteRow>('SELECT * FROM sites WHERE id = ?', [id]))!;
  emit(db, owner, 'site.created', siteSummary(row));
  return { site: siteSummary(row), draft: doc, aiUsed };
}

export async function saveDraft(db: DB, user: User, s: SiteRow, raw: unknown) {
  const owner = (await db.get<User>('SELECT * FROM users WHERE id = ?', [s.owner_id]))!;
  const limits = await limitsFor(db, owner);
  const doc = normSite(raw);
  if (doc.pages.length > limits.pages) fail(402, `Your plan allows ${limits.pages} pages per site.`, 'limit');
  const t = now();
  await db.run('UPDATE sites SET draft = ?, name = ?, updated_at = ? WHERE id = ?', [JSON.stringify(doc), doc.name.slice(0, 120) || s.name, t, s.id]);
  return { draft: doc, updatedAt: t };
}

export async function publishSite(db: DB, user: User, s: SiteRow, ip = '') {
  if (s.status === 'suspended') fail(403, 'This site is suspended. Contact support.');
  const version = s.published_version + 1;
  const t = now();
  await db.tx(async (tx) => {
    await tx.run("UPDATE sites SET published = draft, published_version = ?, published_at = ?, status = 'published', updated_at = ? WHERE id = ?", [version, t, t, s.id]);
    await tx.run('INSERT INTO site_versions (id, site_id, version, data, created_by, created_at) VALUES (?,?,?,?,?,?)', [rid('ver'), s.id, version, s.draft, user.id, t]);
    // keep the 30 most recent versions
    await tx.run('DELETE FROM site_versions WHERE site_id = ? AND version <= ?', [s.id, version - 30]);
  });
  invalidateSite(s.id);
  await audit(db, { actor: user.id, tenant: s.tenant_id, action: 'site.publish', target: s.id, ip, meta: { version } });
  const row = (await db.get<SiteRow>('SELECT * FROM sites WHERE id = ?', [s.id]))!;
  const owner = (await db.get<User>('SELECT * FROM users WHERE id = ?', [s.owner_id]))!;
  emit(db, owner, 'site.published', siteSummary(row));
  return siteSummary(row);
}

export async function deleteSite(db: DB, user: User, s: SiteRow, ip = '') {
  await db.tx(async (tx) => {
    for (const t of ['site_versions', 'form_submissions', 'analytics_daily', 'app_builds']) await tx.run(`DELETE FROM ${t} WHERE site_id = ?`, [s.id]);
    await tx.run("DELETE FROM domains WHERE kind = 'site' AND target_id = ?", [s.id]);
    await tx.run("DELETE FROM secrets WHERE owner_kind = 'site' AND owner_id = ?", [s.id]);
    await tx.run('DELETE FROM sites WHERE id = ?', [s.id]);
  });
  invalidateSite(s.id);
  await audit(db, { actor: user.id, tenant: s.tenant_id, action: 'site.delete', target: s.id, ip, meta: { slug: s.slug } });
  const owner = await db.get<User>('SELECT * FROM users WHERE id = ?', [s.owner_id]);
  if (owner) emit(db, owner, 'site.deleted', { id: s.id, slug: s.slug });
}

export const draftOf = (s: SiteRow): SiteDoc => normSite(json(s.draft, {}));
export const industries = () => Object.values(INDUSTRY_MAP).map((i) => ({ id: i.id, name: i.name, emoji: i.emoji, group: i.group }));
