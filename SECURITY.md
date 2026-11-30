# Security

How ALL IN WEB CREATE protects accounts, customer websites, payments and data. Report vulnerabilities privately to the platform owner's security contact; do not open public issues for them.

## Accounts and sessions
- **Passwords:** scrypt (N=2^17, r=8, p=1 — OWASP's recommended cost), unique salt, automatic re-hash when the cost is raised, a concurrency limit so a login burst cannot exhaust memory. Minimum 10 characters, common-password and email-name checks.
- **No account enumeration:** unknown emails take the same time as wrong passwords and get the same message.
- **Lockout:** after 8 failures, exponential back-off (5 → 60 minutes). Per-IP rate limits on sign-in, sign-up, 2FA and setup.
- **Two-step sign-in:** TOTP (RFC 6238) with replay protection (a code works once) and 8 single-use backup codes stored hashed. Secrets are encrypted at rest.
- **Sessions:** random 256-bit tokens stored only as SHA-256, `HttpOnly; SameSite=Strict; Secure` cookies, 12 h idle and 7 day absolute expiry, "sign out other devices", all sessions revoked on password change or suspension.
- **CSRF:** double-submit token header on every state-changing request plus an Origin check.
- **First admin:** created from environment variables or a one-time setup link whose token is stored hashed and deleted after use.

## Isolation
- **Tenants:** every query is scoped to the owner, the reseller's tenant or an admin. Resellers' clients cannot sign in on other resellers' panel domains.
- **Origins:** customer websites are served from a different registrable domain than the dashboard, so site content can never read dashboard cookies.
- **Editor previews:** rendered in sandboxed iframes without script permission; the preview URL is served with a CSP `sandbox` header.
- **Custom code:** `<head>`/`<body>` code and HTML sections are plan-gated, never run inside the editor, and only on published pages.

## Published websites
- **Content Security Policy** with a fresh nonce per request. Plugins (Analytics, Tag Manager, Pixel, Clarity, chat widgets, Calendly, AdSense, Turnstile) declare exactly which hosts they need; the policy only opens those. Plugin settings are validated against strict patterns, so a "Measurement ID" can never smuggle markup.
- **Escaping everywhere:** all text is HTML-escaped; URLs are filtered (no `javascript:`, `data:` documents, protocol-relative or backslash tricks); JSON-LD is escaped against `</script>` and line separators.
- **Forms:** honeypot field, signed time-trap token (too-fast or replayed submissions are silently dropped), optional Cloudflare Turnstile, per-IP rate limit. CSV exports neutralise spreadsheet formulas.
- **Uploads:** images are identified by their bytes (PNG/JPEG/GIF/WebP/AVIF only; SVG refused), renamed to random names, size- and quota-limited, served with `nosniff` and `default-src 'none'; sandbox`.
- **Headers:** HSTS (preload), `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`, `frame-ancestors`/`X-Frame-Options` on the dashboard.

## Secrets and money
- **Encryption at rest:** payment-gateway keys, plugin secrets, webhook secrets, 2FA secrets and the AI key use AES-256-GCM with a key derived from `MASTER_KEY` and *associated data* binding each secret to its owner, so a value copied to another record will not decrypt.
- **Payments:** amounts are fixed server-side from the product or plan; completion is accepted only from verified gateway signatures (Razorpay HMAC, Stripe signature/session lookup) and marking paid is idempotent.
- **API keys:** shown once, stored as SHA-256, scoped permissions, optional IP allowlist and expiry, per-key rate limit.
- **Outgoing webhooks:** HMAC-signed with a timestamp; delivery only over HTTPS to public addresses — private, loopback, link-local and cloud-metadata IPs are blocked after DNS resolution (DNS-rebinding safe).

## Audit log
Every sign-in, failed sign-in, publish, payment, domain change, API-key and admin action is written to an append-only log where each entry carries an HMAC over its content and the previous entry's seal. Editing or deleting any row is detected by **Admin › Security log › Check the log is intact**. On PostgreSQL an advisory lock keeps the chain linear across several servers.

## Domains and TLS
Custom domains must prove ownership with a DNS TXT record before they are routed or receive a certificate. The reverse proxy asks the app before issuing any on-demand certificate.

## Operating checklist
- Set `MASTER_KEY` from a secrets manager; back it up separately from the database.
- Run behind HTTPS (`APP_URL=https://…`) with `TRUST_PROXY=1` behind your proxy.
- Never set `ENABLE_TEST_GATEWAY`, `DOMAIN_VERIFY_BYPASS` or `WEBHOOK_ALLOW_PRIVATE` in production.
- Turn on two-step sign-in for every admin and reseller account.
- Keep Node.js and dependencies patched (`npm audit`).
