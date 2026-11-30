// OpenAPI 3.1 description of the public API (served at /api/v1/openapi.json).
type Op = { m: string; p: string; s: string; scope?: string; body?: Record<string, unknown>; params?: string[]; query?: string[] };

const OPS: Op[] = [
  { m: 'get', p: '/me', s: 'Current key owner, scopes and plan limits' },
  { m: 'get', p: '/templates', s: 'Browse 4,500 designer templates (150 per business type)', query: ['industry', 'layout', 'mood', 'q', 'page', 'pageSize'] },
  { m: 'get', p: '/templates/{id}', s: 'One template: layout, colours, type and pages' },
  { m: 'get', p: '/sites', s: 'List sites', scope: 'sites:read', query: ['q', 'limit', 'offset'] },
  { m: 'post', p: '/sites', s: 'Create a site from a template, the instant generator or raw JSON', scope: 'sites:write', body: { name: { type: 'string' }, templateId: { type: 'string' }, ownerId: { type: 'string', description: 'Distributors: create for a client (needs clients:write)' }, instant: { type: 'object', properties: { industry: { type: 'string' }, city: { type: 'string' }, phone: { type: 'string' }, email: { type: 'string' }, whatsapp: { type: 'string' }, mood: { type: 'string' }, style: { type: 'string' }, layout: { type: 'string', description: 'classic, editorial, bento, express, showcase, minimal, story, bold, signature or local' } } }, site: { type: 'object' } } },
  { m: 'get', p: '/sites/{id}', s: 'Get a site with its draft JSON', scope: 'sites:read', params: ['id'] },
  { m: 'put', p: '/sites/{id}', s: 'Replace the draft JSON', scope: 'sites:write', params: ['id'], body: { draft: { type: 'object' } } },
  { m: 'post', p: '/sites/{id}/publish', s: 'Publish the current draft', scope: 'sites:publish', params: ['id'] },
  { m: 'delete', p: '/sites/{id}', s: 'Delete a site', scope: 'sites:write', params: ['id'] },
  { m: 'get', p: '/sites/{id}/forms', s: 'Form submissions (leads)', scope: 'forms:read', params: ['id'], query: ['since', 'limit'] },
  { m: 'get', p: '/sites/{id}/domains', s: 'Custom domains of a site', scope: 'sites:read', params: ['id'] },
  { m: 'post', p: '/sites/{id}/domains', s: 'Connect a custom domain (returns DNS records)', scope: 'domains:write', params: ['id'], body: { hostname: { type: 'string' } } },
  { m: 'post', p: '/domains/{id}/verify', s: 'Check DNS and activate a domain', scope: 'domains:write', params: ['id'] },
  { m: 'get', p: '/clients', s: 'Distributor: list clients', scope: 'clients:read' },
  { m: 'post', p: '/clients', s: 'Distributor: create a client account', scope: 'clients:write', body: { name: { type: 'string' }, email: { type: 'string' }, password: { type: 'string' }, planId: { type: 'string' } } },
  { m: 'patch', p: '/clients/{id}', s: 'Distributor: suspend, activate or change plan', scope: 'clients:write', params: ['id'], body: { status: { type: 'string', enum: ['active', 'suspended'] }, planId: { type: 'string' }, months: { type: 'integer' } } },
  { m: 'get', p: '/webhooks', s: 'List webhooks', scope: 'webhooks:write' },
  { m: 'post', p: '/webhooks', s: 'Create a webhook (secret returned once)', scope: 'webhooks:write', body: { url: { type: 'string' }, events: { type: 'array', items: { type: 'string' } } } },
  { m: 'delete', p: '/webhooks/{id}', s: 'Delete a webhook', scope: 'webhooks:write', params: ['id'] },
];

export function openApiSpec(baseUrl: string) {
  const paths: Record<string, any> = {};
  for (const o of OPS) {
    paths[o.p] ??= {};
    paths[o.p][o.m] = {
      summary: o.s,
      description: o.scope ? `Required scope: \`${o.scope}\`` : undefined,
      parameters: [...(o.params ?? []).map((n) => ({ name: n, in: 'path', required: true, schema: { type: 'string' } })), ...(o.query ?? []).map((n) => ({ name: n, in: 'query', required: false, schema: { type: 'string' } }))],
      requestBody: o.body ? { required: true, content: { 'application/json': { schema: { type: 'object', properties: o.body } } } } : undefined,
      responses: { '200': { description: 'OK – `{ "data": … }`' }, '201': { description: 'Created' }, '401': { description: 'Missing or invalid key' }, '403': { description: 'Missing scope' }, '429': { description: 'Rate limited (120 requests/minute per key)' } },
    };
  }
  return {
    openapi: '3.1.0',
    info: {
      title: 'ALL IN WEB CREATE API',
      version: '1.0.0',
      description:
        'Create, edit and publish websites, manage clients (white-label resellers), domains, leads and webhooks. Webhook deliveries carry `X-AIW-Signature: t=<unix>,v1=<hex HMAC-SHA256 of "<t>.<raw body>" with your webhook secret>`; reject signatures older than 5 minutes.',
    },
    servers: [{ url: `${baseUrl}/api/v1` }],
    components: { securitySchemes: { apiKey: { type: 'http', scheme: 'bearer', description: 'aiw_live_<prefix>_<secret>' } } },
    security: [{ apiKey: [] }],
    paths,
  };
}
