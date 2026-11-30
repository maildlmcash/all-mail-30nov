// Optional AI copywriting. If the admin adds an Anthropic or OpenAI key, instant sites get custom copy;
// otherwise the hand-written industry content packs are used. Output is validated before use.
import { INDUSTRY_MAP, type ContentPack } from '@aiw/templates';
import type { DB } from '../db/index.ts';
import { getSetting } from '../core.ts';
import { decrypt } from '../security/crypto.ts';

interface AiSettings { provider?: 'anthropic' | 'openai'; model?: string; keyEnc?: string }

const str = (v: unknown, n: number) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, n) : null);
const triple = (a: unknown, n: number[]) => (Array.isArray(a) && a.length === n.length && a.every((x, i) => typeof x === 'string' && x.length <= n[i]) ? (a as string[]) : null);

function validate(raw: any, base: ContentPack): Partial<ContentPack> | null {
  if (!raw || typeof raw !== 'object') return null;
  const out: Partial<ContentPack> = {};
  const hero = triple(raw.hero, [60, 90, 220, 30, 30]);
  if (hero) out.hero = hero as ContentPack['hero'];
  const tl = str(raw.tagline, 120);
  if (tl) out.tagline = tl;
  const feats = Array.isArray(raw.features) ? raw.features.map((f: any) => triple(f, [8, 60, 160])).filter(Boolean) : [];
  if (feats.length >= 3) out.features = feats.slice(0, 6) as ContentPack['features'];
  if (Array.isArray(raw.about) && typeof raw.about[0] === 'string' && typeof raw.about[1] === 'string' && Array.isArray(raw.about[2]))
    out.about = [raw.about[0].slice(0, 80), raw.about[1].slice(0, 900), raw.about[2].filter((x: unknown) => typeof x === 'string').slice(0, 6).map((x: string) => x.slice(0, 80))];
  const svcs = Array.isArray(raw.services) ? raw.services.map((s: any) => (Array.isArray(s) && typeof s[0] === 'string' && typeof s[1] === 'string' ? [s[0].slice(0, 60), s[1].slice(0, 160), /^\d{1,9}$/.test(String(s[2] ?? '')) ? String(s[2]) : ''] : null)).filter(Boolean) : [];
  if (svcs.length >= 3) out.services = svcs.slice(0, 8) as ContentPack['services'];
  const faq = Array.isArray(raw.faq) ? raw.faq.map((f: any) => triple(f, [140, 400])).filter(Boolean) : [];
  if (faq.length >= 3) out.faq = faq.slice(0, 8) as ContentPack['faq'];
  const cta = triple(raw.cta, [80, 160, 30]);
  if (cta) out.cta = cta as ContentPack['cta'];
  return Object.keys(out).length >= 3 ? { ...out, testimonials: base.testimonials } : null;
}

export async function aiContent(db: DB, b: { name: string; industry: string; city?: string; lang?: string; tagline?: string }): Promise<Partial<ContentPack> | null> {
  const s = await getSetting<AiSettings>(db, 'ai', {});
  if (!s.provider || !s.keyEnc) return null;
  const base = INDUSTRY_MAP[b.industry] ?? INDUSTRY_MAP.consultant;
  const key = decrypt(s.keyEnc, 'setting:ai');
  const language = b.lang === 'hi' ? 'Hindi (Devanagari script)' : 'English';
  const example = JSON.stringify({ tagline: base.tagline, hero: base.hero, features: base.features, about: base.about, services: base.services, faq: base.faq, cta: base.cta });
  const prompt = `Write website copy for a small business. Business name: "${b.name.slice(0, 80)}". Industry: ${base.name}. City: ${String(b.city ?? '').slice(0, 60) || 'not given'}. ${b.tagline ? `Tagline idea: "${b.tagline.slice(0, 100)}". ` : ''}Language: ${language}.
Return ONLY a JSON object with exactly this shape (same keys and array lengths, prices as plain numbers in INR or empty strings), written specifically for this business, honest and without invented awards or statistics:
${example}`;
  try {
    const ctl = AbortSignal.timeout(25_000);
    let text = '';
    if (s.provider === 'anthropic') {
      const r = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        signal: ctl,
        headers: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01' },
        body: JSON.stringify({ model: s.model || 'claude-haiku-5-5', max_tokens: 2500, messages: [{ role: 'user', content: prompt }] }),
      });
      if (!r.ok) return null;
      const j: any = await r.json();
      text = j?.content?.find((c: any) => c.type === 'text')?.text ?? '';
    } else {
      if (!s.model) return null;
      const r = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        signal: ctl,
        headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
        body: JSON.stringify({ model: s.model, response_format: { type: 'json_object' }, messages: [{ role: 'user', content: prompt }] }),
      });
      if (!r.ok) return null;
      const j: any = await r.json();
      text = j?.choices?.[0]?.message?.content ?? '';
    }
    const m = text.match(/\{[\s\S]*\}/);
    return m ? validate(JSON.parse(m[0]), base) : null;
  } catch {
    return null;
  }
}
