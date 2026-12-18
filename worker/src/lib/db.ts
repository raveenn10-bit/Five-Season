import { ACCOUNTS, assertBalanced, type JournalLine } from '../../../shared/domain/accounting';
import { DEFAULT_LOYALTY, type LoyaltyConfig } from '../../../shared/domain/loyalty';
import { DEFAULT_STATUTORY, type StatutoryRule } from '../../../shared/domain/payroll';
import type { CommissionBasis } from '../../../shared/domain/commission';
import { utcMsToColombo } from '../../../shared/domain/time';
import type { Actor } from '../env';

export const newId = (prefix: string) => `${prefix}_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`;
export const nowMs = () => Date.now();

export async function sha256Hex(value: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function randomToken(bytes = 32): string {
  const arr = crypto.getRandomValues(new Uint8Array(bytes));
  return btoa(String.fromCharCode(...arr)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** Builds the INSERT statements for one balanced, immutable journal entry. */
export function journalStatements(
  db: D1Database,
  tenantId: string,
  e: { sourceType: string; sourceId: string; memo: string; at: number; actorId?: string | null; lines: JournalLine[] }
): D1PreparedStatement[] {
  const lines = assertBalanced(e.lines);
  const entryId = newId('je');
  const stmts = [
    db
      .prepare(
        'INSERT INTO journal_entries (id, tenant_id, entry_date, source_type, source_id, memo, posted_at, posted_by) VALUES (?,?,?,?,?,?,?,?)'
      )
      .bind(entryId, tenantId, utcMsToColombo(e.at).date, e.sourceType, e.sourceId, e.memo, e.at, e.actorId ?? null),
  ];
  for (const l of lines) {
    stmts.push(
      db
        .prepare('INSERT INTO journal_lines (id, tenant_id, entry_id, account_code, debit_cents, credit_cents, memo) VALUES (?,?,?,?,?,?,?)')
        .bind(newId('jl'), tenantId, entryId, ACCOUNTS[l.account].code, l.debitCents, l.creditCents, l.memo ?? null)
    );
  }
  return stmts;
}

export function auditStatement(
  db: D1Database,
  tenantId: string,
  actor: Actor | null,
  action: string,
  entityType: string,
  entityId: string | null,
  before: unknown,
  after: unknown,
  ip?: string | null
): D1PreparedStatement {
  return db
    .prepare(
      'INSERT INTO audit_logs (id, tenant_id, actor_id, actor_label, action, entity_type, entity_id, before_json, after_json, ip, at) VALUES (?,?,?,?,?,?,?,?,?,?,?)'
    )
    .bind(
      newId('aud'),
      tenantId,
      actor?.id ?? null,
      actor?.label ?? 'system',
      action,
      entityType,
      entityId,
      before === undefined ? null : JSON.stringify(before),
      after === undefined ? null : JSON.stringify(after),
      ip ?? null,
      nowMs()
    );
}

export interface TenantSettings {
  slotIntervalMinutes: number;
  unitMinutes: number;
  holdTtlMinutes: number;
  minLeadMinutes: number;
  maxAdvanceDays: number;
  commissionBasis: CommissionBasis;
  taxBps: number;
  loyalty: LoyaltyConfig;
  statutory: StatutoryRule[];
  reminder24h: boolean;
  reminder1h: boolean;
  smsTestMode: boolean;
  modules: { inventory: boolean; loyalty: boolean; sms: boolean; googleCalendar: boolean };
  manualDiscountMaxBps: number;
  cancellationCutoffHours: number;
}

export const DEFAULT_SETTINGS: TenantSettings = {
  slotIntervalMinutes: 60,
  unitMinutes: 15,
  holdTtlMinutes: 5,
  minLeadMinutes: 30,
  maxAdvanceDays: 60,
  commissionBasis: 'net_after_discount',
  taxBps: 0,
  loyalty: DEFAULT_LOYALTY,
  statutory: DEFAULT_STATUTORY,
  reminder24h: true,
  reminder1h: true,
  smsTestMode: true,
  modules: { inventory: false, loyalty: true, sms: true, googleCalendar: false },
  manualDiscountMaxBps: 2000,
  cancellationCutoffHours: 3,
};

export async function loadSettings(db: D1Database, tenantId: string): Promise<TenantSettings> {
  const rows = await db.prepare('SELECT key, value_json FROM settings WHERE tenant_id = ?').bind(tenantId).all<{ key: string; value_json: string }>();
  const merged: Record<string, unknown> = { ...DEFAULT_SETTINGS };
  for (const r of rows.results) {
    try {
      const v = JSON.parse(r.value_json);
      const cur = merged[r.key];
      merged[r.key] = cur && typeof cur === 'object' && !Array.isArray(cur) && v && typeof v === 'object' && !Array.isArray(v) ? { ...cur, ...v } : v;
    } catch {
      /* ignore malformed */
    }
  }
  return merged as unknown as TenantSettings;
}

export function normalizePhone(input: string): string | null {
  const digits = input.replace(/[^\d+]/g, '').replace(/^\+/, '');
  let local: string;
  if (/^947\d{8}$/.test(digits)) local = digits.slice(2);
  else if (/^07\d{8}$/.test(digits)) local = digits.slice(1);
  else if (/^7\d{8}$/.test(digits)) local = digits;
  else return null;
  return `94${local}`;
}

export function maskPhone(phone: string): string {
  return phone.length < 6 ? '****' : `${phone.slice(0, 4)}****${phone.slice(-3)}`;
}

export const json = (v: unknown) => JSON.stringify(v ?? null);
