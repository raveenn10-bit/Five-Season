import type { Context, MiddlewareHandler } from 'hono';
import { getCookie, setCookie, deleteCookie } from 'hono/cookie';
import { permissionsFor, type Permission, type Role } from '../../../shared/domain/permissions';
import type { Actor, AppEnv } from '../env';
import { forbidden, HttpError, unauthorized } from './http';
import { newId, nowMs, randomToken, sha256Hex } from './db';

const ITERATIONS = 100_000; // Workers WebCrypto PBKDF2 maximum
const SESSION_TTL_MS = 12 * 60 * 60 * 1000;
const CUSTOMER_SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export const STAFF_COOKIE = 'fs_staff_session';
export const CUSTOMER_COOKIE = 'fs_customer_session';

const b64 = (buf: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(buf)));
const unb64 = (s: string) => Uint8Array.from(atob(s), (ch) => ch.charCodeAt(0));

async function pbkdf2(password: string, salt: Uint8Array, iterations: number): Promise<ArrayBuffer> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  return crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, key, 256);
}

export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return `pbkdf2$${ITERATIONS}$${b64(salt)}$${b64(await pbkdf2(password, salt, ITERATIONS))}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [algo, iter, salt, hash] = stored.split('$');
  if (algo !== 'pbkdf2' || !salt || !hash) return false;
  const actual = new Uint8Array(await pbkdf2(password, unb64(salt), Number(iter)));
  const expected = unb64(hash);
  if (actual.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < actual.length; i++) diff |= actual[i] ^ expected[i];
  return diff === 0;
}

export function validatePasswordStrength(pw: string): string | null {
  if (pw.length < 10) return 'Password must be at least 10 characters';
  if (!/[A-Za-z]/.test(pw) || !/\d/.test(pw)) return 'Password must contain letters and numbers';
  return null;
}

const secureCookies = (c: Context<AppEnv>) => c.env.ENVIRONMENT !== 'development';

export async function startSession(c: Context<AppEnv>, subjectType: 'user' | 'customer', subjectId: string, tenantId: string) {
  const token = randomToken(32);
  const csrf = randomToken(16);
  const ttl = subjectType === 'user' ? SESSION_TTL_MS : CUSTOMER_SESSION_TTL_MS;
  await c.env.DB.prepare(
    'INSERT INTO sessions (id, tenant_id, subject_type, subject_id, csrf_token, created_at, expires_at, ip, user_agent) VALUES (?,?,?,?,?,?,?,?,?)'
  )
    .bind(await sha256Hex(token), tenantId, subjectType, subjectId, csrf, nowMs(), nowMs() + ttl, c.req.header('CF-Connecting-IP') ?? null, (c.req.header('User-Agent') ?? '').slice(0, 200))
    .run();
  setCookie(c, subjectType === 'user' ? STAFF_COOKIE : CUSTOMER_COOKIE, token, {
    httpOnly: true,
    secure: secureCookies(c),
    sameSite: 'Lax',
    path: '/',
    maxAge: Math.floor(ttl / 1000),
  });
  return { csrf };
}

export async function endSession(c: Context<AppEnv>, kind: 'user' | 'customer') {
  const name = kind === 'user' ? STAFF_COOKIE : CUSTOMER_COOKIE;
  const token = getCookie(c, name);
  if (token) {
    await c.env.DB.prepare('UPDATE sessions SET revoked_at = ? WHERE id = ?').bind(nowMs(), await sha256Hex(token)).run();
  }
  deleteCookie(c, name, { path: '/', secure: secureCookies(c) });
}

async function loadActor(c: Context<AppEnv>, kind: 'user' | 'customer'): Promise<Actor | null> {
  const token = getCookie(c, kind === 'user' ? STAFF_COOKIE : CUSTOMER_COOKIE);
  if (!token) return null;
  const sid = await sha256Hex(token);
  const s = await c.env.DB.prepare(
    'SELECT id, tenant_id, subject_type, subject_id, csrf_token, expires_at, revoked_at FROM sessions WHERE id = ?'
  )
    .bind(sid)
    .first<{ id: string; tenant_id: string; subject_type: string; subject_id: string; csrf_token: string; expires_at: number; revoked_at: number | null }>();
  if (!s || s.revoked_at || s.expires_at < nowMs() || s.subject_type !== kind || s.tenant_id !== c.get('tenantId')) return null;

  if (kind === 'customer') {
    const cust = await c.env.DB.prepare('SELECT id, full_name FROM customers WHERE id = ? AND tenant_id = ? AND deleted_at IS NULL')
      .bind(s.subject_id, s.tenant_id)
      .first<{ id: string; full_name: string }>();
    if (!cust) return null;
    return { kind, id: cust.id, tenantId: s.tenant_id, label: cust.full_name, roles: [], permissions: new Set(), staffId: null, sessionId: sid, csrf: s.csrf_token };
  }
  const u = await c.env.DB.prepare(
    `SELECT u.id, u.display_name, u.active, (SELECT id FROM staff WHERE user_id = u.id AND tenant_id = u.tenant_id) AS staff_id,
            (SELECT group_concat(role_id) FROM user_roles WHERE user_id = u.id) AS roles
       FROM users u WHERE u.id = ? AND u.tenant_id = ?`
  )
    .bind(s.subject_id, s.tenant_id)
    .first<{ id: string; display_name: string; active: number; staff_id: string | null; roles: string | null }>();
  if (!u || !u.active) return null;
  const roles = (u.roles ?? '').split(',').filter(Boolean) as Role[];
  return { kind, id: u.id, tenantId: s.tenant_id, label: u.display_name, roles, permissions: permissionsFor(roles), staffId: u.staff_id, sessionId: sid, csrf: s.csrf_token };
}

const MUTATING = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/** Requires a signed-in staff user; enforces CSRF double-submit on mutations. */
export const requireUser: MiddlewareHandler<AppEnv> = async (c, next) => {
  const actor = await loadActor(c, 'user');
  if (!actor) throw unauthorized();
  if (MUTATING.has(c.req.method) && c.req.header('X-CSRF-Token') !== actor.csrf) throw new HttpError(403, 'Security token mismatch — please reload the page', 'csrf');
  c.set('actor', actor);
  await next();
};

export const requireCustomer: MiddlewareHandler<AppEnv> = async (c, next) => {
  const actor = await loadActor(c, 'customer');
  if (!actor) throw unauthorized('Please sign in with your mobile number');
  if (MUTATING.has(c.req.method) && c.req.header('X-CSRF-Token') !== actor.csrf) throw new HttpError(403, 'Security token mismatch — please reload the page', 'csrf');
  c.set('actor', actor);
  await next();
};

export const currentUser = (c: Context<AppEnv>) => loadActor(c, 'user');
export const currentCustomer = (c: Context<AppEnv>) => loadActor(c, 'customer');

export function requirePerm(...perms: Permission[]): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const actor = c.get('actor');
    if (!actor || actor.kind !== 'user') throw unauthorized();
    if (!perms.some((p) => actor.permissions.has(p))) throw forbidden();
    await next();
  };
}

export function actorOf(c: Context<AppEnv>): Actor {
  const a = c.get('actor');
  if (!a) throw unauthorized();
  return a;
}

/** Fixed-window rate limiter stored in D1 (cheap; good enough for abuse prevention). */
export async function rateLimit(c: Context<AppEnv>, name: string, limit: number, windowMs: number) {
  const ip = c.req.header('CF-Connecting-IP') ?? 'local';
  const bucket = `${name}:${ip}`;
  const now = nowMs();
  const row = await c.env.DB.prepare(
    `INSERT INTO rate_limits (bucket, count, window_start) VALUES (?, 1, ?)
     ON CONFLICT(bucket) DO UPDATE SET
       count = CASE WHEN window_start < ? THEN 1 ELSE count + 1 END,
       window_start = CASE WHEN window_start < ? THEN ? ELSE window_start END
     RETURNING count`
  )
    .bind(bucket, now, now - windowMs, now - windowMs, now)
    .first<{ count: number }>();
  if ((row?.count ?? 0) > limit) throw new HttpError(429, 'Too many requests — please wait a moment and try again', 'rate_limited');
}

export async function verifyTurnstile(c: Context<AppEnv>, token: string | undefined) {
  if (!c.env.TURNSTILE_SECRET) return; // not configured (development)
  if (!token) throw new HttpError(400, 'Please complete the security check', 'turnstile_required');
  const form = new FormData();
  form.append('secret', c.env.TURNSTILE_SECRET);
  form.append('response', token);
  const ip = c.req.header('CF-Connecting-IP');
  if (ip) form.append('remoteip', ip);
  const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body: form });
  const out = (await res.json()) as { success: boolean };
  if (!out.success) throw new HttpError(400, 'Security check failed — please try again', 'turnstile_failed');
}

export { newId };
