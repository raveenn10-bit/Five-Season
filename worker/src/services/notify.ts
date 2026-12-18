import type { Env } from '../env';
import { newId, nowMs } from '../lib/db';
import { syncCalendarJob } from './gcal';

export const SMS_EVENTS = [
  'booking_confirmed',
  'booking_rescheduled',
  'booking_cancelled',
  'reminder_24h',
  'reminder_1h',
  'payment_receipt',
  'loyalty_earned',
  'balance_reminder',
  'birthday',
  'promotion',
  'otp',
] as const;
export type SmsEvent = (typeof SMS_EVENTS)[number];

export const DEFAULT_TEMPLATES: Record<SmsEvent, string> = {
  booking_confirmed:
    'Five Seasons: Hi {name}, your booking {ref} with {staff} is confirmed for {date} at {time}. Manage: {link}',
  booking_rescheduled: 'Five Seasons: Booking {ref} moved to {date} at {time} with {staff}. See you then!',
  booking_cancelled: 'Five Seasons: Booking {ref} on {date} at {time} has been cancelled. Book again anytime: {site}',
  reminder_24h: 'Reminder: Five Seasons tomorrow {date} at {time} with {staff}. Ref {ref}. Call 0758337924 to change.',
  reminder_1h: 'Five Seasons: see you in 1 hour ({time}) with {staff}. Kuruduwatta, Akmeemana.',
  payment_receipt:
    'Thank you for visiting Five Seasons!\nBill: {bill}\nDiscount: {discount}\nTotal: {total}\nPaid: {paid}\nChange: {change}\nOutstanding: {outstanding}\nPoints earned: {points}\nWe look forward to seeing you again!',
  loyalty_earned: 'Five Seasons: you earned {points} points. Balance {balance} points (worth {value}).',
  balance_reminder: 'Five Seasons: a balance of {outstanding} is due on invoice {invoice}. Thank you!',
  birthday: 'Happy Birthday {name}! Warm wishes from all of us at Five Seasons.',
  promotion: '{message} Reply STOP to opt out.',
  otp: 'Your Five Seasons verification code is {code}. It expires in 5 minutes. Never share this code.',
};

export function renderTemplate(body: string, vars: Record<string, string | number>): string {
  return body.replace(/\{(\w+)\}/g, (_, k) => (vars[k] !== undefined ? String(vars[k]) : ''));
}

/** GSM-7 vs Unicode segment estimate (Sinhala text is Unicode → 70/67 chars per segment). */
export function smsSegments(text: string): number {
  // eslint-disable-next-line no-control-regex
  const unicode = /[^\x00-\x7F£¥èéùìòÇØøÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ¤¡ÄÖÑÜ§¿äöñüà]/.test(text);
  const single = unicode ? 70 : 160;
  const multi = unicode ? 67 : 153;
  return text.length <= single ? 1 : Math.ceil(text.length / multi);
}

export interface OutboxItem {
  channel: 'sms' | 'google_calendar';
  event: string;
  dedupeKey: string;
  payload: Record<string, unknown>;
  at?: number;
}

/** INSERT OR IGNORE keeps the outbox idempotent: the same dedupe key is never queued twice. */
export function enqueue(db: D1Database, tenantId: string, item: OutboxItem): D1PreparedStatement {
  const now = nowMs();
  return db
    .prepare(
      `INSERT OR IGNORE INTO notification_outbox (id, tenant_id, channel, event, dedupe_key, payload_json, status, attempts, next_attempt_at, created_at, updated_at)
       VALUES (?,?,?,?,?,?, 'queued', 0, ?, ?, ?)`
    )
    .bind(newId('obx'), tenantId, item.channel, item.event, item.dedupeKey, JSON.stringify(item.payload), item.at ?? now, now, now);
}

export function cancelQueuedForAppointment(db: D1Database, tenantId: string, appointmentId: string, events: string[]) {
  const ph = events.map(() => '?').join(',');
  return db
    .prepare(
      `UPDATE notification_outbox SET status = 'cancelled', updated_at = ? WHERE tenant_id = ? AND status = 'queued'
       AND event IN (${ph}) AND json_extract(payload_json, '$.appointmentId') = ?`
    )
    .bind(nowMs(), tenantId, ...events, appointmentId);
}

interface OutboxRow {
  id: string;
  tenant_id: string;
  channel: string;
  event: string;
  payload_json: string;
  attempts: number;
}

async function sendSms(env: Env, row: OutboxRow, payload: Record<string, unknown>): Promise<'sent' | 'skipped'> {
  const db = env.DB;
  const tenantId = row.tenant_id;
  const to = String(payload.to ?? '');
  if (!/^947\d{8}$/.test(to)) throw new Error('Invalid recipient');

  // Reminders are re-validated at send time so a cancelled/rescheduled booking never gets a stale reminder.
  if (payload.appointmentId && (row.event === 'reminder_24h' || row.event === 'reminder_1h')) {
    const appt = await db
      .prepare('SELECT status, start_at FROM appointments WHERE id = ? AND tenant_id = ?')
      .bind(payload.appointmentId, tenantId)
      .first<{ status: string; start_at: number }>();
    if (!appt || !['confirmed', 'pending'].includes(appt.status) || appt.start_at !== payload.startAt) return 'skipped';
  }

  const tpl = await db
    .prepare('SELECT body, enabled FROM sms_templates WHERE tenant_id = ? AND event = ?')
    .bind(tenantId, row.event)
    .first<{ body: string; enabled: number }>();
  if (tpl && !tpl.enabled && row.event !== 'otp') return 'skipped';
  const body = tpl?.body ?? DEFAULT_TEMPLATES[row.event as SmsEvent] ?? String(payload.message ?? '');
  const message = renderTemplate(body, (payload.vars ?? {}) as Record<string, string | number>);

  const settings = await db.prepare("SELECT value_json FROM settings WHERE tenant_id = ? AND key = 'smsTestMode'").bind(tenantId).first<{ value_json: string }>();
  const testMode = settings ? JSON.parse(settings.value_json) !== false : true;
  const now = nowMs();

  if (testMode || !env.TEXTLK_API_TOKEN) {
    await db
      .prepare('INSERT INTO sms_logs (id, tenant_id, outbox_id, recipient, event, message, segments, status, provider_response, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)')
      .bind(newId('sms'), tenantId, row.id, to, row.event, message, smsSegments(message), 'test_mode', env.TEXTLK_API_TOKEN ? 'SMS test mode is ON (Settings → SMS)' : 'TEXTLK_API_TOKEN not configured', now)
      .run();
    if (env.ENVIRONMENT === 'development') console.log(`[sms:test] to=${to} ${message}`);
    return 'sent';
  }

  // Text.lk API v3 (verified docs: https://text.lk/docs/send-sms/) — Bearer token, JSON body.
  const res = await fetch('https://app.text.lk/api/v3/sms/send', {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.TEXTLK_API_TOKEN}`, 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ recipient: to, sender_id: env.TEXTLK_SENDER_ID || 'FIVESEASONS', type: 'plain', message }),
  });
  const text = await res.text();
  let parsed: { status?: string; message?: string; data?: { uid?: string } } = {};
  try {
    parsed = JSON.parse(text);
  } catch {
    /* non-JSON response */
  }
  const ok = res.ok && parsed.status !== 'error';
  await db
    .prepare('INSERT INTO sms_logs (id, tenant_id, outbox_id, recipient, event, message, segments, provider_uid, status, provider_response, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)')
    .bind(newId('sms'), tenantId, row.id, to, row.event, message, smsSegments(message), parsed.data?.uid ?? null, ok ? 'accepted' : 'failed', text.slice(0, 500), now)
    .run();
  if (!ok) throw new Error(`Text.lk rejected the request (${res.status}): ${parsed.message ?? text.slice(0, 120)}`);
  return 'sent';
}

const BACKOFF_MIN = [1, 5, 15, 60, 240];

/** Processes due outbox rows. Failures are retried with backoff and never affect bookings or payments. */
export async function processOutbox(env: Env, limit = 25, onlyIds?: string[]): Promise<{ processed: number; failed: number }> {
  const db = env.DB;
  const now = nowMs();
  const rows = onlyIds?.length
    ? await db
        .prepare(`SELECT id, tenant_id, channel, event, payload_json, attempts FROM notification_outbox WHERE id IN (${onlyIds.map(() => '?').join(',')}) AND status = 'queued'`)
        .bind(...onlyIds)
        .all<OutboxRow>()
    : await db
        .prepare("SELECT id, tenant_id, channel, event, payload_json, attempts FROM notification_outbox WHERE status = 'queued' AND next_attempt_at <= ? ORDER BY next_attempt_at LIMIT ?")
        .bind(now, limit)
        .all<OutboxRow>();
  let processed = 0;
  let failed = 0;
  for (const row of rows.results) {
    // Claim the row so concurrent cron runs never double-send.
    const claim = await db.prepare("UPDATE notification_outbox SET status = 'processing', updated_at = ? WHERE id = ? AND status = 'queued'").bind(now, row.id).run();
    if (!claim.meta.changes) continue;
    try {
      const payload = JSON.parse(row.payload_json) as Record<string, unknown>;
      const outcome = row.channel === 'sms' ? await sendSms(env, row, payload) : await syncCalendarJob(env, row.tenant_id, row.event, payload);
      await db.prepare('UPDATE notification_outbox SET status = ?, attempts = attempts + 1, last_error = NULL, updated_at = ? WHERE id = ?').bind(outcome, nowMs(), row.id).run();
      processed++;
    } catch (err) {
      failed++;
      const attempts = row.attempts + 1;
      const final = attempts >= BACKOFF_MIN.length;
      await db
        .prepare('UPDATE notification_outbox SET status = ?, attempts = ?, last_error = ?, next_attempt_at = ?, updated_at = ? WHERE id = ?')
        .bind(final ? 'failed' : 'queued', attempts, (err instanceof Error ? err.message : String(err)).slice(0, 300), nowMs() + BACKOFF_MIN[Math.min(attempts, BACKOFF_MIN.length - 1)] * 60_000, nowMs(), row.id)
        .run();
    }
  }
  return { processed, failed };
}
