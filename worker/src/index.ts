/**
 * FIVE SEASONS — Salon ERP, POS & Booking API (Cloudflare Workers + D1 + R2).
 * One authoritative database for the public website, reception, owner dashboard and staff portal.
 */
import { Hono } from 'hono';
import type { AppEnv, Env } from './env';
import { HttpError } from './lib/http';
import { nowMs } from './lib/db';
import { requireUser } from './lib/auth';
import { publicRoutes } from './routes/public';
import { accountRoutes } from './routes/accounts';
import { ops } from './routes/admin-ops';
import { finance } from './routes/admin-finance';
import { system, oauthCallback } from './routes/admin-system';
import { processOutbox } from './services/notify';
import { releaseExpiredHolds } from './services/booking';
import { importBusyBlocks } from './services/gcal';

const app = new Hono<AppEnv>();

const SECURITY_HEADERS: Record<string, string> = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'X-Frame-Options': 'DENY',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
};

// Tenant resolution: custom domain → tenant, otherwise the default tenant. Every query is tenant-scoped.
app.use('*', async (c, next) => {
  c.set('requestId', crypto.randomUUID());
  const host = new URL(c.req.url).hostname;
  let tenantId = c.env.DEFAULT_TENANT_ID;
  if (!/localhost|127\.0\.0\.1|workers\.dev$/.test(host)) {
    const t = await c.env.DB.prepare('SELECT id, status FROM tenants WHERE custom_domain = ?').bind(host).first<{ id: string; status: string }>();
    if (t) tenantId = t.id;
  }
  const tenant = await c.env.DB.prepare('SELECT status FROM tenants WHERE id = ?').bind(tenantId).first<{ status: string }>();
  if (!tenant) return c.json({ error: 'Salon not found', code: 'tenant_not_found' }, 404);
  if (tenant.status === 'suspended' && c.req.path.startsWith('/api/')) return c.json({ error: 'This salon account is suspended', code: 'tenant_suspended' }, 403);
  c.set('tenantId', tenantId);
  c.set('actor', null);
  await next();
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) c.res.headers.set(k, v);
});

// CORS: only configured origins (same-origin needs none).
app.use('/api/*', async (c, next) => {
  const origin = c.req.header('Origin');
  const allowed = (c.env.ALLOWED_ORIGINS ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  const ok = origin && allowed.includes(origin);
  if (c.req.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: ok
        ? { 'Access-Control-Allow-Origin': origin!, 'Access-Control-Allow-Credentials': 'true', 'Access-Control-Allow-Methods': 'GET,POST,PUT,PATCH,DELETE', 'Access-Control-Allow-Headers': 'Content-Type, Idempotency-Key, X-CSRF-Token', 'Access-Control-Max-Age': '600' }
        : {},
    });
  }
  // Reject cross-site mutations from unknown origins (defence in depth on top of CSRF tokens).
  if (origin && !ok && origin !== new URL(c.req.url).origin && c.req.method !== 'GET') return c.json({ error: 'Origin not allowed', code: 'bad_origin' }, 403);
  await next();
  if (ok) {
    c.res.headers.set('Access-Control-Allow-Origin', origin!);
    c.res.headers.set('Access-Control-Allow-Credentials', 'true');
    c.res.headers.set('Vary', 'Origin');
  }
  if (!c.res.headers.has('Cache-Control')) c.res.headers.set('Cache-Control', 'no-store');
});

app.get('/api/v1/health', async (c) => {
  const db = await c.env.DB.prepare('SELECT 1 AS ok').first<{ ok: number }>();
  return c.json({ ok: db?.ok === 1, environment: c.env.ENVIRONMENT, time: new Date().toISOString() });
});

app.route('/api/v1', publicRoutes);
app.route('/api/v1', accountRoutes);
app.route('/api/v1', oauthCallback);

const admin = new Hono<AppEnv>();
admin.use('*', requireUser);
admin.route('/', ops);
admin.route('/', finance);
admin.route('/', system);
app.route('/api/v1/admin', admin);

// Minimal OpenAPI document generated from the registered routes (see docs/API.md for payloads).
app.get('/api/v1/openapi.json', (c) => {
  const paths: Record<string, Record<string, { summary: string; security?: unknown[] }>> = {};
  for (const r of app.routes) {
    if (!r.path.startsWith('/api/v1') || r.method === 'ALL') continue;
    const p = r.path.replace(/:(\w+)/g, '{$1}');
    paths[p] ??= {};
    paths[p][r.method.toLowerCase()] = { summary: `${r.method} ${p}`, ...(p.startsWith('/api/v1/admin') ? { security: [{ cookieAuth: [] }] } : {}) };
  }
  return c.json({ openapi: '3.1.0', info: { title: 'Five Seasons Salon ERP API', version: '1.0.0' }, components: { securitySchemes: { cookieAuth: { type: 'apiKey', in: 'cookie', name: 'fs_staff_session' } } }, paths });
});

// Public media from R2 (only assets marked public).
app.get('/media/:id', async (c) => {
  if (!c.env.MEDIA_BUCKET) return c.notFound();
  const m = await c.env.DB.prepare("SELECT r2_key, content_type FROM media_assets WHERE id = ? AND tenant_id = ? AND visibility = 'public'").bind(c.req.param('id'), c.get('tenantId')).first<{ r2_key: string; content_type: string }>();
  if (!m) return c.notFound();
  const obj = await c.env.MEDIA_BUCKET.get(m.r2_key);
  if (!obj) return c.notFound();
  return new Response(obj.body, { headers: { 'Content-Type': m.content_type, 'Cache-Control': 'public, max-age=31536000, immutable' } });
});

app.all('/api/*', (c) => c.json({ error: 'Endpoint not found', code: 'not_found' }, 404));

// Everything else: the React app (website + /admin + /staff), served by Workers Static Assets.
app.all('*', async (c) => {
  if (!c.env.ASSETS) return c.text('Static assets are not bound', 404);
  const res = await c.env.ASSETS.fetch(c.req.raw);
  const out = new Response(res.body, res);
  const path = new URL(c.req.url).pathname;
  if (path.startsWith('/assets/')) out.headers.set('Cache-Control', 'public, max-age=31536000, immutable');
  else if (path.startsWith('/admin') || path.startsWith('/staff')) out.headers.set('Cache-Control', 'no-store');
  return out;
});

app.onError((err, c) => {
  if (err instanceof HttpError) return c.json({ error: err.message, code: err.code, details: err.details }, err.status);
  if (err && typeof err === 'object' && 'issues' in err) return c.json({ error: 'Invalid request', code: 'validation_failed', details: (err as { issues: unknown }).issues }, 422);
  console.error(JSON.stringify({ level: 'error', requestId: c.get('requestId'), path: c.req.path, message: err instanceof Error ? err.message : String(err), stack: err instanceof Error ? err.stack : undefined }));
  return c.json({ error: 'Something went wrong. Nothing was charged or booked twice — please try again.', code: 'internal_error', requestId: c.get('requestId') }, 500);
});

async function runJob(env: Env, name: string, fn: () => Promise<unknown>) {
  try {
    const detail = await fn();
    await env.DB.prepare('INSERT INTO scheduled_jobs (name, last_run_at, last_status, last_detail) VALUES (?,?,?,?) ON CONFLICT(name) DO UPDATE SET last_run_at = excluded.last_run_at, last_status = excluded.last_status, last_detail = excluded.last_detail').bind(name, nowMs(), 'ok', JSON.stringify(detail ?? null).slice(0, 300)).run();
  } catch (err) {
    console.error(`[cron] ${name} failed`, err);
    await env.DB.prepare('INSERT INTO scheduled_jobs (name, last_run_at, last_status, last_detail) VALUES (?,?,?,?) ON CONFLICT(name) DO UPDATE SET last_run_at = excluded.last_run_at, last_status = excluded.last_status, last_detail = excluded.last_detail').bind(name, nowMs(), 'error', String(err).slice(0, 300)).run();
  }
}

export default {
  fetch: app.fetch,
  async scheduled(event: ScheduledController, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(
      (async () => {
        await runJob(env, 'release_expired_holds', () => releaseExpiredHolds(env.DB));
        await runJob(env, 'process_outbox', () => processOutbox(env, 50));
        // Busy-time import every 30 minutes keeps Google API usage low.
        if (new Date(event.scheduledTime).getUTCMinutes() % 30 < 5) await runJob(env, 'import_busy_blocks', () => importBusyBlocks(env));
      })()
    );
  },
};

export { app };
