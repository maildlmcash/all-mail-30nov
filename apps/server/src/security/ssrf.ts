// Outbound requests to user-supplied URLs (webhooks) can never reach private networks:
// DNS is resolved inside the socket's own lookup, so a rebinding DNS answer cannot slip a private IP in later.
import dns from 'node:dns';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import { config } from '../config.ts';

export function isPrivateIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    return a === 0 || a === 10 || a === 127 || a >= 224 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || (a === 192 && b === 0) || (a === 198 && (b === 18 || b === 19));
  }
  if (net.isIPv6(ip)) {
    const x = ip.toLowerCase();
    if (x === '::' || x === '::1') return true;
    if (x.startsWith('::ffff:')) return isPrivateIp(x.slice(7));
    return /^(fc|fd|fe8|fe9|fea|feb|ff)/.test(x);
  }
  return true;
}

export function checkOutboundUrl(raw: string): URL {
  const u = new URL(raw);
  if (u.protocol !== 'https:' && !(config.allowPrivateWebhooks && u.protocol === 'http:')) throw new Error('Only https:// URLs are allowed');
  if (u.username || u.password) throw new Error('URLs with credentials are not allowed');
  if (u.port && !['443', '8443'].includes(u.port) && !config.allowPrivateWebhooks) throw new Error('Only ports 443 and 8443 are allowed');
  return u;
}

const guardedLookup: any = (hostname: string, opts: any, cb: any) => {
  if (typeof opts === 'function') (cb = opts), (opts = {});
  dns.lookup(hostname, { all: true }, (err, addrs) => {
    if (err) return cb(err);
    const list = addrs as dns.LookupAddress[];
    if (!config.allowPrivateWebhooks && (!list.length || list.some((a) => isPrivateIp(a.address)))) return cb(new Error('Destination address is not allowed'));
    if (opts?.all) return cb(null, list);
    cb(null, list[0].address, list[0].family);
  });
};

export function safePost(rawUrl: string, body: string, headers: Record<string, string>, timeoutMs = 8000): Promise<{ status: number; body: string }> {
  const u = checkOutboundUrl(rawUrl);
  const mod = u.protocol === 'https:' ? https : http;
  return new Promise((resolve, reject) => {
    const req = mod.request(u, { method: 'POST', headers: { ...headers, 'content-length': String(Buffer.byteLength(body)) }, lookup: guardedLookup, timeout: timeoutMs }, (res) => {
      let data = '';
      res.setEncoding('utf8');
      res.on('data', (c) => {
        if (data.length < 2048) data += c;
      });
      res.on('end', () => resolve({ status: res.statusCode ?? 0, body: data.slice(0, 2048) }));
    });
    req.on('timeout', () => req.destroy(new Error('Timed out')));
    req.on('error', reject);
    req.end(body);
  });
}
