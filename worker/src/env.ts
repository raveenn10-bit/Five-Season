import type { Role, Permission } from '../../shared/domain/permissions';

export interface Env {
  DB: D1Database;
  MEDIA_BUCKET?: R2Bucket;
  ASSETS?: Fetcher;
  ENVIRONMENT: 'development' | 'staging' | 'production';
  DEFAULT_TENANT_ID: string;
  PUBLIC_SITE_URL: string;
  ALLOWED_ORIGINS?: string;
  // Secrets (wrangler secret put …) — never exposed to the browser
  SETUP_TOKEN?: string;
  TEXTLK_API_TOKEN?: string;
  TEXTLK_SENDER_ID?: string;
  TURNSTILE_SECRET?: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  TOKEN_ENC_KEY?: string; // base64 32 bytes, encrypts OAuth tokens at rest
}

export interface Actor {
  kind: 'user' | 'customer';
  id: string;
  tenantId: string;
  label: string;
  roles: Role[];
  permissions: Set<Permission>;
  staffId: string | null;
  sessionId: string;
  csrf: string;
}

export type AppEnv = {
  Bindings: Env;
  Variables: {
    tenantId: string;
    actor: Actor | null;
    requestId: string;
  };
};
