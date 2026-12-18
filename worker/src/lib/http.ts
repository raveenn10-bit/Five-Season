import type { Context } from 'hono';
import type { ZodSchema, ZodError } from 'zod';
import type { AppEnv } from '../env';

export class HttpError extends Error {
  constructor(
    public status: 400 | 401 | 403 | 404 | 409 | 410 | 422 | 429 | 500 | 503,
    message: string,
    public code = 'error',
    public details?: unknown
  ) {
    super(message);
  }
}

export const badRequest = (m: string, details?: unknown) => new HttpError(400, m, 'bad_request', details);
export const notFound = (m = 'Not found') => new HttpError(404, m, 'not_found');
export const conflict = (m: string, code = 'conflict') => new HttpError(409, m, code);
export const forbidden = (m = 'You do not have permission for this action') => new HttpError(403, m, 'forbidden');
export const unauthorized = (m = 'Please sign in') => new HttpError(401, m, 'unauthorized');

function zodDetails(err: ZodError) {
  return err.issues.map((i) => ({ path: i.path.join('.'), message: i.message }));
}

export async function body<T>(c: Context<AppEnv>, schema: ZodSchema<T, import('zod').ZodTypeDef, unknown>): Promise<T> {
  let raw: unknown;
  try {
    raw = await c.req.json();
  } catch {
    throw badRequest('Request body must be valid JSON');
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) throw new HttpError(422, 'Please check the highlighted fields', 'validation_failed', zodDetails(parsed.error));
  return parsed.data;
}

export function query<T>(c: Context<AppEnv>, schema: ZodSchema<T, import('zod').ZodTypeDef, unknown>): T {
  const parsed = schema.safeParse(c.req.query());
  if (!parsed.success) throw new HttpError(422, 'Invalid query parameters', 'validation_failed', zodDetails(parsed.error));
  return parsed.data;
}

export function isUniqueViolation(err: unknown): boolean {
  const m = err instanceof Error ? err.message : String(err);
  return /UNIQUE constraint failed|PRIMARY KEY/i.test(m);
}
export function isCheckViolation(err: unknown, marker?: string): boolean {
  const m = err instanceof Error ? err.message : String(err);
  return /CHECK constraint failed/i.test(m) && (!marker || m.includes(marker));
}

export function paginate(c: Context<AppEnv>, maxLimit = 100) {
  const limit = Math.min(maxLimit, Math.max(1, Number(c.req.query('limit') ?? 25) || 25));
  const offset = Math.max(0, Number(c.req.query('offset') ?? 0) || 0);
  return { limit, offset };
}
