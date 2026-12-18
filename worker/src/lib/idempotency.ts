import type { Context } from 'hono';
import type { AppEnv } from '../env';
import { nowMs, sha256Hex } from './db';
import { conflict } from './http';

/**
 * Replays the stored response for a repeated Idempotency-Key. A key reused with a different
 * request body is rejected (409) instead of silently returning the wrong result.
 */
export async function withIdempotency(c: Context<AppEnv>, rawBody: string, run: () => Promise<{ status: number; body: unknown }>) {
  const key = c.req.header('Idempotency-Key');
  const tenantId = c.get('tenantId');
  const endpoint = new URL(c.req.url).pathname;
  if (!key) {
    const out = await run();
    return c.json(out.body as object, out.status as 200);
  }
  const hash = await sha256Hex(rawBody);
  const prior = await c.env.DB.prepare('SELECT request_hash, response_status, response_body FROM idempotency_keys WHERE tenant_id = ? AND key = ? AND endpoint = ?')
    .bind(tenantId, key, endpoint)
    .first<{ request_hash: string; response_status: number; response_body: string }>();
  if (prior) {
    if (prior.request_hash !== hash) throw conflict('This request key was already used for a different request', 'idempotency_mismatch');
    return new Response(prior.response_body, { status: prior.response_status, headers: { 'Content-Type': 'application/json', 'Idempotent-Replay': 'true' } });
  }
  const out = await run();
  if (out.status < 500) {
    await c.env.DB.prepare('INSERT OR IGNORE INTO idempotency_keys (tenant_id, key, endpoint, request_hash, response_status, response_body, created_at) VALUES (?,?,?,?,?,?,?)')
      .bind(tenantId, key, endpoint, hash, out.status, JSON.stringify(out.body), nowMs())
      .run();
  }
  return c.json(out.body as object, out.status as 200);
}
