import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// src/ and dist/ both sit three levels below the repository root.
export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const env = process.env;
/** Running as a Vercel Function: read-only code, writable /tmp only, instances come and go. */
const serverless = !!env.VERCEL;

const dataDir = path.resolve(env.DATA_DIR || (serverless ? '/tmp/aiw' : path.join(ROOT, 'data')));
mkdirSync(path.join(dataDir, 'media'), { recursive: true });

function loadMasterKey(): Buffer {
  if (env.MASTER_KEY) {
    const k = Buffer.from(env.MASTER_KEY, 'base64');
    if (k.length !== 32) throw new Error('MASTER_KEY must be 32 random bytes, base64 encoded (openssl rand -base64 32)');
    return k;
  }
  if (serverless) throw new Error('Set the MASTER_KEY environment variable (openssl rand -base64 32). Serverless instances cannot keep a generated key.');
  const f = path.join(dataDir, 'master.key');
  if (!existsSync(f)) {
    writeFileSync(f, randomBytes(32).toString('base64'), { mode: 0o600 });
    console.warn(`[security] Generated ${f}. In production set MASTER_KEY from a secrets manager instead.`);
  }
  return Buffer.from(readFileSync(f, 'utf8').trim(), 'base64');
}

const defaultAppUrl = serverless && env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${env.VERCEL_PROJECT_PRODUCTION_URL}` : `http://localhost:${env.PORT || 8080}`;
const appUrl = new URL(env.APP_URL || defaultAppUrl);
const https = appUrl.protocol === 'https:';
// With SITES_DOMAIN every website gets <name>.SITES_DOMAIN. Without it, websites live at APP_URL/s/<name>
// (no wildcard DNS needed; pages are sandboxed so they can never act on the dashboard).
const sitesDomain = (env.SITES_DOMAIN ?? '').trim().toLowerCase();
const databaseUrl = env.DATABASE_URL || env.POSTGRES_URL || `sqlite:${path.join(dataDir, 'app.db')}`;

export const config = {
  port: Number(env.PORT || 8080),
  host: env.HOST || '0.0.0.0',
  isProd: env.NODE_ENV === 'production',
  appUrl: appUrl.origin,
  appHost: appUrl.host.toLowerCase(),
  appHostname: appUrl.hostname.toLowerCase(),
  https,
  sitesDomain,
  pathSites: !sitesDomain,
  serverless,
  /** SQLite inside a serverless /tmp folder disappears when the instance is recycled. */
  ephemeral: serverless && !databaseUrl.startsWith('postgres'),
  setupToken: env.SETUP_TOKEN || '',
  blobToken: env.BLOB_READ_WRITE_TOKEN || '',
  sitesScheme: env.SITES_SCHEME || appUrl.protocol.replace(':', ''),
  sitesPort: env.SITES_PORT ?? appUrl.port ?? '',
  publicIp: env.PUBLIC_IP || '',
  cnameTarget: env.CNAME_TARGET || (sitesDomain ? `cname.${sitesDomain}` : appUrl.hostname),
  dataDir,
  mediaDir: path.join(dataDir, 'media'),
  databaseUrl,
  masterKey: loadMasterKey(),
  trustProxy: env.TRUST_PROXY === '1' || env.TRUST_PROXY === 'true',
  brandName: env.BRAND_NAME || 'All In Web Create',
  webDist: path.resolve(env.WEB_DIST || path.join(ROOT, 'apps/web/dist')),
  scryptLogN: Number(env.SCRYPT_LOG_N || 17),
  allowPrivateWebhooks: env.WEBHOOK_ALLOW_PRIVATE === '1',
  domainVerifyBypass: env.DOMAIN_VERIFY_BYPASS === '1',
  // Simulated checkout never takes money, so it must be impossible to switch on by accident in a real
  // deployment: on by default only when running locally outside production, otherwise opt-in.
  enableTestGateway: env.ENABLE_TEST_GATEWAY === '1' || (env.ENABLE_TEST_GATEWAY !== '0' && !serverless && env.NODE_ENV !== 'production'),
  logLevel: env.LOG_LEVEL || (env.NODE_ENV === 'production' ? 'info' : 'warn'),
};

/** Public URL of a site on its free address. */
export const siteUrl = (slug: string) =>
  config.pathSites ? `${config.appUrl}/s/${slug}` : `${config.sitesScheme}://${slug}.${config.sitesDomain}${config.sitesPort ? ':' + config.sitesPort : ''}`;

export const RESERVED_SLUGS = new Set(['www', 'app', 'api', 'admin', 'mail', 'smtp', 'cdn', 'static', 'assets', 'media', 'sites', 'cname', 'help', 'support', 'status', 'docs', 'dashboard', 'login', 'billing', 'ns1', 'ns2', 'internal', 'test', 'demo-admin']);
