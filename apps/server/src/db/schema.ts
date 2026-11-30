// Portable schema (SQLite + PostgreSQL). Money is stored in paise (BIGINT), timestamps as ISO-8601 text,
// JSON as text, booleans as 0/1 integers.
export const MIGRATIONS: { id: string; sql: string }[] = [
  {
    id: '001_init',
    sql: `
CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE tenants (id TEXT PRIMARY KEY, kind TEXT NOT NULL, parent_id TEXT, name TEXT NOT NULL, owner_user_id TEXT, branding TEXT NOT NULL DEFAULT '{}', panel_domain TEXT UNIQUE, status TEXT NOT NULL DEFAULT 'active', commission_pct INTEGER NOT NULL DEFAULT 20, wallet_paise BIGINT NOT NULL DEFAULT 0, settings TEXT NOT NULL DEFAULT '{}', created_at TEXT NOT NULL);
CREATE TABLE users (id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, email TEXT NOT NULL UNIQUE, name TEXT NOT NULL, password_hash TEXT NOT NULL, role TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'active', plan_id TEXT, plan_expires_at TEXT, totp_secret_enc TEXT, totp_enabled INTEGER NOT NULL DEFAULT 0, totp_last_step BIGINT NOT NULL DEFAULT 0, backup_codes TEXT NOT NULL DEFAULT '[]', failed_logins INTEGER NOT NULL DEFAULT 0, locked_until TEXT, last_login_at TEXT, created_at TEXT NOT NULL);
CREATE INDEX users_tenant ON users (tenant_id);
CREATE TABLE sessions (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, csrf TEXT NOT NULL, ip TEXT, user_agent TEXT, mfa_pending INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, last_seen_at TEXT NOT NULL, expires_at TEXT NOT NULL);
CREATE INDEX sessions_user ON sessions (user_id);
CREATE TABLE plans (id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, name TEXT NOT NULL, price_paise BIGINT NOT NULL DEFAULT 0, currency TEXT NOT NULL DEFAULT 'INR', billing_interval TEXT NOT NULL DEFAULT 'month', limits TEXT NOT NULL DEFAULT '{}', is_active INTEGER NOT NULL DEFAULT 1, sort INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL);
CREATE INDEX plans_tenant ON plans (tenant_id);
CREATE TABLE sites (id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, owner_id TEXT NOT NULL, name TEXT NOT NULL, slug TEXT NOT NULL UNIQUE, template_id TEXT, draft TEXT NOT NULL, published TEXT, published_version INTEGER NOT NULL DEFAULT 0, published_at TEXT, status TEXT NOT NULL DEFAULT 'draft', created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE INDEX sites_owner ON sites (owner_id);
CREATE INDEX sites_tenant ON sites (tenant_id);
CREATE TABLE site_versions (id TEXT PRIMARY KEY, site_id TEXT NOT NULL, version INTEGER NOT NULL, data TEXT NOT NULL, created_by TEXT, created_at TEXT NOT NULL);
CREATE INDEX site_versions_site ON site_versions (site_id, version);
CREATE TABLE domains (id TEXT PRIMARY KEY, kind TEXT NOT NULL, target_id TEXT NOT NULL, tenant_id TEXT NOT NULL, hostname TEXT NOT NULL UNIQUE, verify_token TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending', last_error TEXT, last_checked_at TEXT, verified_at TEXT, created_at TEXT NOT NULL);
CREATE INDEX domains_target ON domains (target_id);
CREATE TABLE media (id TEXT PRIMARY KEY, owner_id TEXT NOT NULL, site_id TEXT, filename TEXT NOT NULL, mime TEXT NOT NULL, size INTEGER NOT NULL, path TEXT NOT NULL UNIQUE, created_at TEXT NOT NULL);
CREATE INDEX media_owner ON media (owner_id);
CREATE TABLE form_submissions (id TEXT PRIMARY KEY, site_id TEXT NOT NULL, block_id TEXT, page TEXT, data TEXT NOT NULL, ip_hash TEXT, is_read INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL);
CREATE INDEX forms_site ON form_submissions (site_id, created_at);
CREATE TABLE orders (id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, user_id TEXT, site_id TEXT, kind TEXT NOT NULL, ref TEXT, description TEXT, amount_paise BIGINT NOT NULL, currency TEXT NOT NULL, gateway TEXT NOT NULL, gateway_owner TEXT NOT NULL DEFAULT '', gateway_ref TEXT, payment_ref TEXT, status TEXT NOT NULL DEFAULT 'created', customer TEXT NOT NULL DEFAULT '{}', meta TEXT NOT NULL DEFAULT '{}', created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE INDEX orders_site ON orders (site_id, created_at);
CREATE INDEX orders_user ON orders (user_id, created_at);
CREATE TABLE secrets (id TEXT PRIMARY KEY, owner_kind TEXT NOT NULL, owner_id TEXT NOT NULL, name TEXT NOT NULL, value_enc TEXT NOT NULL, updated_at TEXT NOT NULL, UNIQUE (owner_kind, owner_id, name));
CREATE TABLE api_keys (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, tenant_id TEXT NOT NULL, name TEXT NOT NULL, prefix TEXT NOT NULL UNIQUE, key_hash TEXT NOT NULL, scopes TEXT NOT NULL, ip_allowlist TEXT NOT NULL DEFAULT '[]', expires_at TEXT, last_used_at TEXT, revoked INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL);
CREATE INDEX api_keys_user ON api_keys (user_id);
CREATE TABLE webhooks (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, url TEXT NOT NULL, secret_enc TEXT NOT NULL, events TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL);
CREATE INDEX webhooks_user ON webhooks (user_id);
CREATE TABLE webhook_deliveries (id TEXT PRIMARY KEY, webhook_id TEXT NOT NULL, event TEXT NOT NULL, status_code INTEGER, ok INTEGER NOT NULL DEFAULT 0, attempt INTEGER NOT NULL, ms INTEGER, error TEXT, created_at TEXT NOT NULL);
CREATE INDEX deliveries_hook ON webhook_deliveries (webhook_id, created_at);
CREATE TABLE audit_log (seq BIGINT PRIMARY KEY, ts TEXT NOT NULL, actor_id TEXT, tenant_id TEXT, action TEXT NOT NULL, target TEXT, ip TEXT, meta TEXT NOT NULL DEFAULT '{}', prev_hash TEXT NOT NULL, hash TEXT NOT NULL);
CREATE INDEX audit_tenant ON audit_log (tenant_id, seq);
CREATE TABLE analytics_daily (site_id TEXT NOT NULL, day TEXT NOT NULL, path TEXT NOT NULL, views INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (site_id, day, path));
CREATE TABLE app_builds (id TEXT PRIMARY KEY, site_id TEXT NOT NULL, user_id TEXT NOT NULL, platform TEXT NOT NULL, config TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'requested', note TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE INDEX app_builds_site ON app_builds (site_id)
`,
  },
  {
    id: '002_email',
    sql: `
CREATE TABLE email_outbox (id TEXT PRIMARY KEY, to_addr TEXT NOT NULL, subject TEXT NOT NULL, kind TEXT NOT NULL, ref TEXT, status TEXT NOT NULL, error TEXT, created_at TEXT NOT NULL);
CREATE INDEX email_outbox_created ON email_outbox (created_at);
CREATE TABLE password_resets (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, token_hash TEXT NOT NULL UNIQUE, expires_at TEXT NOT NULL, used_at TEXT, ip TEXT, created_at TEXT NOT NULL);
CREATE INDEX password_resets_user ON password_resets (user_id, created_at);
ALTER TABLE users ADD COLUMN notify TEXT NOT NULL DEFAULT '{}'
`,
  },
  {
    id: '003_refunds_payouts',
    sql: `
ALTER TABLE orders ADD COLUMN refunded_paise BIGINT NOT NULL DEFAULT 0;
CREATE TABLE payouts (id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, amount_paise BIGINT NOT NULL, method TEXT NOT NULL, details_enc TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'requested', reference TEXT, note TEXT, requested_by TEXT NOT NULL, decided_by TEXT, created_at TEXT NOT NULL, decided_at TEXT);
CREATE INDEX payouts_tenant ON payouts (tenant_id, created_at)
`,
  },
];
