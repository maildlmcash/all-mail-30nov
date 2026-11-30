# ALL IN WEB CREATE

Wix जैसा पूरा website builder platform — **Admin panel, User panel, अलग Distributor (white-label reseller) panel, public API**, 4,500 ready-made templates (हर business type के 150) + 39 लाख design combinations, visual editor, अपना domain + free SSL, payments, one-click SEO, PWA और Android/iOS app project — सब एक codebase में।

> English summary: a multi-tenant website builder. Customers create a complete business website in seconds, edit it visually, publish it on a free subdomain or their own domain, take payments and collect leads. Resellers run the same platform under their own brand, domain, prices and payment account. Admins control everything, including a tamper-evident security log.

---

## क्या-क्या बना है

| Panel | मुख्य काम |
|---|---|
| **Customer (User)** | Business का नाम + type डालें → पूरा multi-page website सेकंडों में। Visual editor (click/double-click से text edit, sections को सीधे page पर drag करके या arrow keys से reorder, upload से पहले image crop/rotate, बड़ी photos अपने-आप छोटी, photos से GPS/camera details हटाई जाती हैं, 22 section types, 48 colour palettes, 30 font pairs जिनमें Hindi/Devanagari भी), undo/redo, autosave, versions + restore, publish, अपना domain, leads (CSV), visitors chart, one-click SEO fix, payments (Razorpay / Stripe / UPI QR) + refunds, नए lead/booking की email alert, PWA install, Play Store/App Store app project, static ZIP export, QR code, API keys, webhooks, 2-step sign-in |
| **Distributor (white label)** | अपना brand नाम, logo, colours, अपना panel domain (जैसे `panel.agency.in`) — clients को platform का नाम कहीं नहीं दिखता। Clients बनाना/suspend करना/plan देना/password reset, अपने plans और prices, अपना payment gateway, refunds, commission wallet + payout request (UPI/bank), reseller API (`clients:*`) |
| **Admin** | Users, resellers, सभी websites (suspend/restore), plans, plugins को पूरे platform पर on/off, mobile app build queue, payments + orders + refunds, reseller payouts (UTR के साथ paid/decline), domains (force-verify), tamper-proof security log + integrity check, brand, AI writing settings, email (SMTP या Resend) — password reset links और lead alerts |
| **Public API** | REST + OpenAPI 3.1 (`/api/v1/openapi.json`), scoped API keys (IP allowlist, expiry), signed webhooks, 120 req/min per key |

**Templates:** 30 business types × 150 = **4,500 ready-made templates** (जैसे `salon-007`), 10 layout families में, हर एक का अपना नाम, रंग, fonts और पूरा लिखा हुआ content (AI नहीं — हाथ से लिखे content banks)। Gallery में business type, colour mood, layout और search से filter करें। "Mixer" में 57 palettes, 30 font pairs, 8 styles और 10 layouts मिलाकर (हर business type के लिए उसके लायक रंग और layouts) कुल **39,39,840** combinations। Law/CA/clinic/dentist templates में Bar Council, ICAI और NMC नियमों के हिसाब से testimonials, ratings और offers नहीं होते। Sample reviews/numbers तब तक live site पर नहीं दिखते जब तक owner उन्हें confirm न करे।

**Verification:** सभी 4,500 templates के हर page की static जाँच (links, SEO, headings, words), हर template का home page Chrome में 390 px और 1280 px पर (overflow, script errors, colour contrast) — 0 issues।

**Responsive:** fluid type (`clamp`), container queries, `dvh`, safe-area insets (notch), foldables, dark mode, reduced-motion, CSS-only mobile menu, WCAG contrast auto-fix। Desktop पर links सामान्य रूप से खुलते हैं, mobile पर tap-friendly बड़े targets और sticky header।

**Screenshots:** `docs/preview/` — design mixer, gallery, editor, published site, website overview, reseller brand, admin overview, mobile.

---

## जल्दी शुरू करें (development)

ज़रूरी: **Node.js 22.13+** (built-in `node:sqlite` इस्तेमाल होता है)।

```bash
npm install
npm run dev
```

- Terminal में एक **one-time setup link** आएगा — उसे खोलें और owner (super admin) account बनाएं।
- Dashboard: <http://localhost:5173>
- Published sites: `http://<site-address>.localhost:8080` (Chrome/Edge में `*.localhost` अपने-आप काम करता है)
- `SITES_DOMAIN` खाली हो तो websites `APP_URL/s/<site-address>` पर खुलती हैं (DNS की ज़रूरत नहीं)
- Dev में **Test payment gateway** चालू रहता है (असली पैसा नहीं), ताकि plans/shop checkout try कर सकें।

Production build को locally चलाना:

```bash
npm run build
ADMIN_EMAIL=you@example.com ADMIN_PASSWORD='a-long-passphrase' npm start   # http://localhost:8080
```

## Tests

```bash
npm test                 # 25 tests: crypto, TOTP (RFC 6238 vectors), XSS escaping, सभी 30 industries, zip, पूरा API flow, /s/<name> sandbox
npm run typecheck
```

PostgreSQL पर वही API suite: `TEST_DATABASE_URL=postgres://user:pass@host:5432/db node --import tsx --test tests/api.test.ts`

---

## Vercel पर deploy

Repo में `vercel.json` और `scripts/vercel-build.mjs` हैं: build में dashboard Vercel CDN पर static जाता है और पूरा server **एक Vercel Function** बनता है (Build Output API v3)।

1. Vercel पर GitHub repo import करें (Framework: Other — `vercel.json` बाकी संभाल लेता है)।
2. Environment variables:
   - `MASTER_KEY` — `openssl rand -base64 32` (ज़रूरी; बाद में कभी न बदलें)
   - `SETUP_TOKEN` — कोई लंबा random text; पहला owner account `https://<project>.vercel.app/setup?token=<SETUP_TOKEN>` से बनता है
   - `TRUST_PROXY=1`, `CNAME_TARGET=cname.vercel-dns.com`, `PUBLIC_IP=76.76.21.21`
3. **Storage → Create Database → Neon (Postgres)** को project से जोड़ें — `DATABASE_URL` अपने-आप आ जाता है। जब तक database नहीं जुड़ता, app temporary SQLite पर चलता है और dashboard में "Demo storage" दिखता है (हर instance का data अलग और अस्थायी — सिर्फ़ देखने के लिए)। तुरंत test के लिए [neon.new](https://neon.new) का free database भी चलता है (72 घंटे में claim करना होता है)। Database के पास वाला function region चुनें (जैसे Neon `us-east-2` → Vercel `cle1`, Neon Singapore → `sin1`)।
4. **Storage → Blob** store जोड़ें — uploaded images वहाँ रहती हैं (`BLOB_READ_WRITE_TOKEN`)।

Vercel पर `SITES_DOMAIN` न रखें तो websites `https://<project>.vercel.app/s/<name>` पर खुलती हैं (wildcard DNS की ज़रूरत नहीं)। ऐसे pages browser sandbox में चलते हैं — उनकी scripts dashboard की cookies नहीं पढ़ सकतीं; इसी वजह से उन पर install-as-app (PWA) बंद रहता है और कुछ embeds (Maps/YouTube) सीमित चल सकते हैं। असली production में अपना `SITES_DOMAIN` (wildcard) लगाएँ। Customer का custom domain Vercel project के Domains में भी जोड़ना होगा।

## Production deploy (Docker + Caddy + PostgreSQL)

1. `.env.example` को `.env` में copy करें और भरें — खासकर `APP_URL`, `SITES_DOMAIN`, `MASTER_KEY` (`openssl rand -base64 32`), `DATABASE_URL`, `PUBLIC_IP`.
2. DNS:
   - `app.yourbrand.com` → server IP (dashboard)
   - `*.yoursites.com` → server IP (free website addresses)
   - `cname.yoursites.com` → server IP (customers इसे CNAME target की तरह use करते हैं)
3. `deploy/Caddyfile` में अपने domains डालें। Wildcard certificate के लिए Caddy को DNS provider module के साथ build करें (Cloudflare example दिया है)।
4. `docker compose up -d --build`

**Customer domains:** customer `www.theirshop.in` जोड़ता है → dashboard TXT + A/CNAME records दिखाता है → "Check now" पर TXT verify होता है → Caddy पहली visit पर SSL लेता है। Caddy हर certificate से पहले app से पूछता है (`/internal/tls-ask`), app सिर्फ verified domains के लिए हाँ कहता है — इसलिए कोई random domains के लिए certificates नहीं निकलवा सकता।

**Backups:** PostgreSQL database + `DATA_DIR/media` (uploaded images) + `MASTER_KEY`। MASTER_KEY खोने पर payment keys, plugin secrets, 2FA secrets पढ़े नहीं जा सकते।

**कई servers पर:** PostgreSQL ज़रूरी है। Audit log PostgreSQL advisory lock से सुरक्षित है। Live-site cache (30 सेकंड) और rate limits हर instance में अलग रहते हैं — sticky sessions या एक instance से शुरू करें; Redis pub/sub roadmap में है।

---

## Payments

| Gateway | कैसे | Confirm कैसे होता है |
|---|---|---|
| Razorpay | Payment Links | Return signature (`plink|ref|status|payment_id`) + webhook HMAC |
| Stripe | Checkout Session | Session lookup + `Stripe-Signature` webhook |
| UPI | QR / `upi://` link | Merchant "Received" दबाकर confirm करता है |
| Test | सिर्फ dev/test | Signed token |

हर owner (website, reseller, platform) का अपना gateway — पैसा सीधे उसके account में। Webhook URL dashboard में copy करने को मिलता है। Keys AES-256-GCM से encrypted रहती हैं।

## Mobile apps

- **PWA:** हर website पहले से installable (manifest, service worker, offline page)।
- **Store app:** Website › Mobile app में app name + ID भरें → **Capacitor project ZIP** download करें। उसमें GitHub Actions workflow है जो Android APK/AAB (signing के साथ) और iOS build बनाता है। या customer "Request a store build" दबाए — Admin › Mobile apps में queue दिखती है।
- Android App Links (`assetlinks.json`) और iOS Universal Links (`apple-app-site-association`) अपने-आप serve होते हैं।
- ध्यान दें: Apple सिर्फ website दिखाने वाले apps reject कर सकता है (guideline 4.2) — bookings, push offers, loyalty जैसी चीज़ें जोड़ने की सलाह दें।

## API & webhooks

```bash
curl -H "Authorization: Bearer aiw_live_XXXXXXXX_..." https://app.yourbrand.com/api/v1/sites
```

Webhook header: `X-AIW-Signature: t=<unix>,v1=<hex>` जहाँ `v1 = HMAC-SHA256(secret, t + "." + rawBody)`। 5 मिनट से पुराने reject करें। Events: `site.created`, `site.published`, `site.deleted`, `form.submitted`, `order.paid`, `domain.verified`, `client.created`, `app.build.requested`।

---

## Code का नक्शा

```
packages/renderer   Site JSON → HTML (browser editor और server दोनों में वही code), SEO, plugins, PWA, CSP
packages/templates  4,500-template catalogue + 39 लाख combinations का engine, 30 industry content banks (Bar Council/ICAI/NMC-safe law/CA/clinic templates)
apps/server         Fastify 5 API: auth, sites, publishing, domains, payments, admin, reseller, public API, security
apps/web            React 19 dashboard: mixer, gallery, visual editor, site settings, account, admin, reseller panels
tests/              node:test — unit + end-to-end API
deploy/             Caddyfile (auto HTTPS, on-demand TLS)
```

Security की पूरी जानकारी: [SECURITY.md](SECURITY.md)

## अभी क्या बाकी है (ईमानदार सूची)

- **Email भेजना** (password reset mail, lead notification mail) built-in नहीं — अभी admin/reseller password set करते हैं, और leads webhook से किसी भी email/WhatsApp tool में भेजे जा सकते हैं।
- Canvas पर सीधे drag-and-drop नहीं — sections का order Sections panel में drag या ↑↓ से बदलता है।
- Blog/collections, bookings calendar, multi-language pages, team members per site, image crop — roadmap में (plan doc का Section 13 देखें)।
- Store submission (Play Console / App Store Connect) automatic नहीं — workflow build बनाता है, upload आपके store account से होता है।
