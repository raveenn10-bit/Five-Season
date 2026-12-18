import type { Env, Actor } from '../env';
import { conflict, badRequest, notFound, isUniqueViolation, isCheckViolation, HttpError } from '../lib/http';
import { auditStatement, loadSettings, maskPhone, newId, nowMs, randomToken, sha256Hex, type TenantSettings } from '../lib/db';
import { resolvePrice, type PriceRule } from '../../../shared/domain/pricing';
import { colomboToUtcMs, occupancyUnits, overlaps, utcMsToColombo, MINUTE_MS, minutesToHhmm } from '../../../shared/domain/time';
import { formatLkr } from '../../../shared/domain/money';
import { enqueue, cancelQueuedForAppointment } from './notify';

export type AppointmentStatus = 'pending' | 'confirmed' | 'checked_in' | 'in_progress' | 'completed' | 'cancelled' | 'no_show';
const ACTIVE_STATUSES: AppointmentStatus[] = ['pending', 'confirmed', 'checked_in', 'in_progress'];

export const STATUS_TRANSITIONS: Record<AppointmentStatus, AppointmentStatus[]> = {
  pending: ['confirmed', 'cancelled'],
  confirmed: ['checked_in', 'in_progress', 'cancelled', 'no_show'],
  checked_in: ['in_progress', 'cancelled', 'no_show', 'confirmed'],
  in_progress: ['completed', 'checked_in'],
  completed: [],
  cancelled: [],
  no_show: ['confirmed'],
};

interface ServiceRow {
  id: string;
  name_en: string;
  category_id: string;
  base_duration_minutes: number;
  buffer_minutes: number;
  base_price_cents: number;
  bookable_online: number;
  active: number;
}

export interface PlannedItem {
  serviceId: string;
  staffId: string;
  name: string;
  priceCents: number;
  ruleId: string | null;
  durationMinutes: number;
  bufferMinutes: number;
  startAt: number;
  endAt: number; // service end (what the customer sees)
  occEnd: number; // end including buffer (what is reserved)
}

export async function loadServices(db: D1Database, tenantId: string, ids: string[]): Promise<ServiceRow[]> {
  if (!ids.length) throw badRequest('Select at least one service');
  if (ids.length > 8) throw badRequest('Too many services in one appointment');
  const ph = ids.map(() => '?').join(',');
  const rows = (
    await db
      .prepare(`SELECT id, name_en, category_id, base_duration_minutes, buffer_minutes, base_price_cents, bookable_online, active FROM services WHERE tenant_id = ? AND id IN (${ph})`)
      .bind(tenantId, ...ids)
      .all<ServiceRow>()
  ).results;
  const byId = new Map(rows.map((r) => [r.id, r]));
  return ids.map((id) => {
    const r = byId.get(id);
    if (!r || !r.active) throw badRequest('One of the selected services is no longer available');
    return r;
  });
}

export async function loadPriceRules(db: D1Database, tenantId: string, serviceIds: string[]): Promise<PriceRule[]> {
  const ph = serviceIds.map(() => '?').join(',');
  const rows = (
    await db
      .prepare(`SELECT id, kind, service_id, staff_id, price_cents, duration_minutes, effective_from, effective_to FROM staff_service_prices WHERE tenant_id = ? AND service_id IN (${ph})`)
      .bind(tenantId, ...serviceIds)
      .all<{ id: string; kind: PriceRule['kind']; service_id: string; staff_id: string | null; price_cents: number; duration_minutes: number | null; effective_from: number; effective_to: number | null }>()
  ).results;
  return rows.map((r) => ({
    id: r.id,
    kind: r.kind,
    serviceId: r.service_id,
    staffId: r.staff_id,
    priceCents: r.price_cents,
    durationMinutes: r.duration_minutes,
    effectiveFrom: r.effective_from,
    effectiveTo: r.effective_to,
  }));
}

/** Plans sequential items. `staffForItem` lets multi-staff appointments assign each service separately. */
export function planItems(services: ServiceRow[], rules: PriceRule[], staffForItem: (idx: number) => string, startAt: number): PlannedItem[] {
  let cursor = startAt;
  return services.map((s, idx) => {
    const staffId = staffForItem(idx);
    const p = resolvePrice(rules, { serviceId: s.id, staffId, at: startAt, basePriceCents: s.base_price_cents, baseDurationMinutes: s.base_duration_minutes });
    const item: PlannedItem = {
      serviceId: s.id,
      staffId,
      name: s.name_en,
      priceCents: p.priceCents,
      ruleId: p.ruleId,
      durationMinutes: p.durationMinutes,
      bufferMinutes: s.buffer_minutes,
      startAt: cursor,
      endAt: cursor + p.durationMinutes * MINUTE_MS,
      occEnd: cursor + (p.durationMinutes + s.buffer_minutes) * MINUTE_MS,
    };
    cursor = item.occEnd;
    return item;
  });
}

/** Collapse each staff member's items into runs of atomic units (avoids self-conflict on shared boundary units). */
export function unitRuns(items: Array<{ staffId: string; startAt: number; occEnd: number }>, unitMinutes: number) {
  const byStaff = new Map<string, Set<number>>();
  for (const it of items) {
    const set = byStaff.get(it.staffId) ?? new Set<number>();
    occupancyUnits(it.startAt, it.occEnd, unitMinutes).forEach((u) => set.add(u));
    byStaff.set(it.staffId, set);
  }
  const runs: Array<{ staffId: string; from: number; to: number }> = [];
  for (const [staffId, set] of byStaff) {
    const sorted = [...set].sort((a, b) => a - b);
    let from = sorted[0];
    let prev = sorted[0];
    for (const u of sorted.slice(1)) {
      if (u !== prev + 1) {
        runs.push({ staffId, from, to: prev });
        from = u;
      }
      prev = u;
    }
    runs.push({ staffId, from, to: prev });
  }
  return runs;
}

function reserveRunStatements(db: D1Database, tenantId: string, run: { staffId: string; from: number; to: number }, owner: { holdId?: string; appointmentId?: string; holdExpiresAt?: number }, now: number) {
  return [
    // Release units of expired, unconfirmed holds inside the range first (same transaction).
    db
      .prepare('DELETE FROM staff_slot_reservations WHERE tenant_id = ? AND staff_id = ? AND unit BETWEEN ? AND ? AND appointment_id IS NULL AND hold_expires_at <= ?')
      .bind(tenantId, run.staffId, run.from, run.to, now),
    // One statement, any length: a recursive CTE generates every unit. Any taken unit → UNIQUE violation → whole batch rolls back.
    db
      .prepare(
        `INSERT INTO staff_slot_reservations (tenant_id, staff_id, unit, hold_id, appointment_id, hold_expires_at, created_at)
         WITH RECURSIVE u(x) AS (SELECT ? UNION ALL SELECT x + 1 FROM u WHERE x < ?)
         SELECT ?, ?, x, ?, ?, ?, ? FROM u`
      )
      .bind(run.from, run.to, tenantId, run.staffId, owner.holdId ?? null, owner.appointmentId ?? null, owner.holdExpiresAt ?? null, now),
  ];
}

const guard = (db: D1Database, reason: string, conditionSql: string, ...binds: unknown[]) =>
  db.prepare(`INSERT INTO batch_guard (reason) SELECT ? WHERE ${conditionSql}`).bind(reason, ...binds);

// ── Schedules ──────────────────────────────────────────────────────────
interface DayContext {
  shift: { start: number; end: number; breakStart: number | null; breakEnd: number | null } | null;
  blocks: Array<[number, number]>; // leave, holidays, external busy
  occupied: Map<number, 'appt' | 'hold'>;
}

export async function loadDayContexts(db: D1Database, tenantId: string, staffIds: string[], date: string, unitMinutes: number): Promise<Map<string, DayContext>> {
  const dayStart = colomboToUtcMs(date, '00:00');
  const dayEnd = dayStart + 86_400_000;
  const weekday = utcMsToColombo(dayStart).weekday;
  const ph = staffIds.map(() => '?').join(',');
  const now = nowMs();
  const unitMs = unitMinutes * MINUTE_MS;
  const [shifts, leaves, busy, units] = await db.batch([
    db.prepare(`SELECT staff_id, start_minute, end_minute, break_start_minute, break_end_minute FROM staff_shifts WHERE tenant_id = ? AND weekday = ? AND staff_id IN (${ph})`).bind(tenantId, weekday, ...staffIds),
    db.prepare(`SELECT staff_id, start_at, end_at FROM staff_leaves WHERE tenant_id = ? AND status = 'approved' AND start_at < ? AND end_at > ? AND staff_id IN (${ph})`).bind(tenantId, dayEnd, dayStart, ...staffIds),
    db.prepare(`SELECT staff_id, start_at, end_at FROM external_busy_blocks WHERE tenant_id = ? AND start_at < ? AND end_at > ? AND staff_id IN (${ph})`).bind(tenantId, dayEnd, dayStart, ...staffIds),
    db
      .prepare(`SELECT staff_id, unit, appointment_id FROM staff_slot_reservations WHERE tenant_id = ? AND unit BETWEEN ? AND ? AND (appointment_id IS NOT NULL OR hold_expires_at > ?) AND staff_id IN (${ph})`)
      .bind(tenantId, Math.floor(dayStart / unitMs), Math.ceil(dayEnd / unitMs), now, ...staffIds),
  ]);
  const map = new Map<string, DayContext>();
  for (const id of staffIds) map.set(id, { shift: null, blocks: [], occupied: new Map() });
  for (const s of shifts.results as Array<{ staff_id: string; start_minute: number; end_minute: number; break_start_minute: number | null; break_end_minute: number | null }>) {
    map.get(s.staff_id)!.shift = {
      start: dayStart + s.start_minute * MINUTE_MS,
      end: dayStart + s.end_minute * MINUTE_MS,
      breakStart: s.break_start_minute == null ? null : dayStart + s.break_start_minute * MINUTE_MS,
      breakEnd: s.break_end_minute == null ? null : dayStart + s.break_end_minute * MINUTE_MS,
    };
  }
  for (const l of [...leaves.results, ...busy.results] as Array<{ staff_id: string; start_at: number; end_at: number }>) map.get(l.staff_id)?.blocks.push([l.start_at, l.end_at]);
  for (const u of units.results as Array<{ staff_id: string; unit: number; appointment_id: string | null }>) map.get(u.staff_id)?.occupied.set(u.unit, u.appointment_id ? 'appt' : 'hold');
  return map;
}

/** Returns null if bookable, otherwise the reason. Advisory only — the UNIQUE constraint is the real guard. */
export function slotProblem(ctx: DayContext, startAt: number, occEnd: number, unitMinutes: number, opts: { ignoreHours?: boolean } = {}): 'closed' | 'blocked' | 'booked' | 'held' | null {
  if (!opts.ignoreHours) {
    if (!ctx.shift || startAt < ctx.shift.start || occEnd > ctx.shift.end) return 'closed';
    if (ctx.shift.breakStart != null && ctx.shift.breakEnd != null && overlaps(startAt, occEnd, ctx.shift.breakStart, ctx.shift.breakEnd)) return 'blocked';
  }
  if (ctx.blocks.some(([s, e]) => overlaps(startAt, occEnd, s, e))) return 'blocked';
  let held = false;
  for (const u of occupancyUnits(startAt, occEnd, unitMinutes)) {
    const o = ctx.occupied.get(u);
    if (o === 'appt') return 'booked';
    if (o === 'hold') held = true;
  }
  return held ? 'held' : null;
}

export async function eligibleStaff(db: D1Database, tenantId: string, serviceIds: string[], onlineOnly: boolean): Promise<Array<{ id: string; name: string }>> {
  const ph = serviceIds.map(() => '?').join(',');
  return (
    await db
      .prepare(
        `SELECT s.id, s.display_name AS name FROM staff s
          WHERE s.tenant_id = ? AND s.active = 1 ${onlineOnly ? 'AND s.bookable_online = 1' : ''}
            AND (SELECT COUNT(*) FROM staff_services ss WHERE ss.staff_id = s.id AND ss.service_id IN (${ph})) = ?
          ORDER BY s.sort_order, s.display_name`
      )
      .bind(tenantId, ...serviceIds, serviceIds.length)
      .all<{ id: string; name: string }>()
  ).results;
}

export async function computeAvailability(env: Env, tenantId: string, q: { date: string; serviceIds: string[]; staffId: string | 'any' }, settings: TenantSettings) {
  const services = await loadServices(env.DB, tenantId, q.serviceIds);
  if (services.some((s) => !s.bookable_online)) throw badRequest('One of these services must be booked by phone');
  const rules = await loadPriceRules(env.DB, tenantId, q.serviceIds);
  let staff = await eligibleStaff(env.DB, tenantId, q.serviceIds, true);
  if (q.staffId !== 'any') staff = staff.filter((s) => s.id === q.staffId);
  const now = nowMs();
  const earliest = now + settings.minLeadMinutes * MINUTE_MS;
  const dayStart = colomboToUtcMs(q.date, '00:00');
  if (dayStart > now + settings.maxAdvanceDays * 86_400_000) throw badRequest(`Bookings open ${settings.maxAdvanceDays} days ahead`);
  const ctxs = staff.length ? await loadDayContexts(env.DB, tenantId, staff.map((s) => s.id), q.date, settings.unitMinutes) : new Map();

  let open = Infinity;
  let close = -Infinity;
  for (const c of ctxs.values()) if (c.shift) {
    open = Math.min(open, c.shift.start);
    close = Math.max(close, c.shift.end);
  }
  const slots: Array<{ slotId: string; startTime: string; endTime: string; startIso: string; endIso: string; status: 'available' | 'unavailable' | 'held'; availableStylistIds: string[] }> = [];
  let displayDuration = 0;
  if (Number.isFinite(open)) {
    for (let t = open; t < close; t += settings.slotIntervalMinutes * MINUTE_MS) {
      const free: string[] = [];
      let anyHeld = false;
      let endForDisplay = t;
      for (const s of staff) {
        const items = planItems(services, rules, () => s.id, t);
        const last = items[items.length - 1];
        endForDisplay = Math.max(endForDisplay, last.endAt);
        displayDuration = Math.max(displayDuration, (last.endAt - t) / MINUTE_MS);
        const problem = t < earliest ? 'closed' : slotProblem(ctxs.get(s.id)!, t, last.occEnd, settings.unitMinutes);
        if (!problem) free.push(s.id);
        else if (problem === 'held') anyHeld = true;
      }
      const a = utcMsToColombo(t);
      const b = utcMsToColombo(endForDisplay);
      if (t < earliest) continue;
      slots.push({
        slotId: `${q.date}_${a.time}`,
        startTime: a.time,
        endTime: b.time,
        startIso: new Date(t).toISOString(),
        endIso: new Date(endForDisplay).toISOString(),
        status: free.length ? 'available' : anyHeld ? 'held' : 'unavailable',
        availableStylistIds: free,
      });
    }
  }
  const hoursLabel = Number.isFinite(open) ? `${utcMsToColombo(open).time} – ${utcMsToColombo(close).time}` : 'Closed on this day';
  return {
    date: q.date,
    slotIntervalMinutes: settings.slotIntervalMinutes,
    openingHoursLabel: hoursLabel,
    openingHoursConfiguredInErp: true,
    totalDurationMinutes: displayDuration || services.reduce((s, x) => s + x.base_duration_minutes, 0),
    consecutiveSlotsRequired: Math.max(1, Math.ceil((displayDuration || 60) / settings.slotIntervalMinutes)),
    slots,
    refreshedAt: new Date(now).toISOString(),
  };
}

// ── Holds (public online booking) ──────────────────────────────────────
export async function createHold(env: Env, tenantId: string, req: { serviceIds: string[]; stylistId: string; date: string; startTime: string; sessionKey: string }) {
  const settings = await loadSettings(env.DB, tenantId);
  const services = await loadServices(env.DB, tenantId, req.serviceIds);
  if (services.some((s) => !s.bookable_online)) throw badRequest('One of these services must be booked by phone');
  const rules = await loadPriceRules(env.DB, tenantId, req.serviceIds);
  const startAt = colomboToUtcMs(req.date, req.startTime);
  const now = nowMs();
  if (startAt < now + settings.minLeadMinutes * MINUTE_MS) throw conflict('This time has passed or is too soon. Please choose a later slot.', 'too_soon');

  let staff = await eligibleStaff(env.DB, tenantId, req.serviceIds, true);
  if (req.stylistId !== 'any') staff = staff.filter((s) => s.id === req.stylistId);
  if (!staff.length) throw conflict('No stylist offers this combination of services', 'no_staff');
  const ctxs = await loadDayContexts(env.DB, tenantId, staff.map((s) => s.id), req.date, settings.unitMinutes);
  const expiresAt = now + settings.holdTtlMinutes * MINUTE_MS;

  for (const s of staff) {
    const items = planItems(services, rules, () => s.id, startAt);
    const last = items[items.length - 1];
    const problem = slotProblem(ctxs.get(s.id)!, startAt, last.occEnd, settings.unitMinutes);
    if (problem === 'closed' || problem === 'blocked' || problem === 'booked') continue;
    const holdId = newId('hold');
    const stmts = [
      // A session holds at most one slot: release its previous active hold (and its units) atomically.
      env.DB.prepare(`DELETE FROM staff_slot_reservations WHERE hold_id IN (SELECT id FROM booking_holds WHERE tenant_id = ? AND session_key = ? AND status = 'active')`).bind(tenantId, req.sessionKey),
      env.DB.prepare(`UPDATE booking_holds SET status = 'released' WHERE tenant_id = ? AND session_key = ? AND status = 'active'`).bind(tenantId, req.sessionKey),
      env.DB.prepare('INSERT INTO booking_holds (id, tenant_id, session_key, staff_id, service_ids_json, start_at, end_at, expires_at, status, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)').bind(
        holdId, tenantId, req.sessionKey, s.id, JSON.stringify(req.serviceIds), startAt, last.occEnd, expiresAt, 'active', now
      ),
      ...unitRuns(items, settings.unitMinutes).flatMap((run) => reserveRunStatements(env.DB, tenantId, run, { holdId, holdExpiresAt: expiresAt }, now)),
    ];
    try {
      await env.DB.batch(stmts);
    } catch (err) {
      if (isUniqueViolation(err)) continue; // someone else got this stylist first — try the next one
      throw err;
    }
    const a = utcMsToColombo(startAt);
    return {
      holdId,
      resolvedStylistId: s.id,
      resolvedStylistName: s.name,
      date: a.date,
      startTime: a.time,
      endTime: utcMsToColombo(last.endAt).time,
      expiresAt: new Date(expiresAt).toISOString(),
      ttlSeconds: settings.holdTtlMinutes * 60,
    };
  }
  throw conflict('That time was just taken. Please choose another slot.', 'slot_taken');
}

export async function releaseHold(env: Env, tenantId: string, holdId: string, sessionKey: string) {
  await env.DB.batch([
    env.DB.prepare('DELETE FROM staff_slot_reservations WHERE tenant_id = ? AND hold_id = (SELECT id FROM booking_holds WHERE id = ? AND session_key = ? AND status = ?)').bind(tenantId, holdId, sessionKey, 'active'),
    env.DB.prepare("UPDATE booking_holds SET status = 'released' WHERE tenant_id = ? AND id = ? AND session_key = ? AND status = 'active'").bind(tenantId, holdId, sessionKey),
  ]);
}

// ── Customers ──────────────────────────────────────────────────────────
export async function upsertCustomer(db: D1Database, tenantId: string, c: { name: string; phone: string; email?: string | null }): Promise<string> {
  const existing = await db.prepare('SELECT id FROM customers WHERE tenant_id = ? AND phone = ? AND merged_into_id IS NULL AND deleted_at IS NULL').bind(tenantId, c.phone).first<{ id: string }>();
  if (existing) {
    if (c.email) await db.prepare('UPDATE customers SET email = COALESCE(email, ?), updated_at = ? WHERE id = ?').bind(c.email, nowMs(), existing.id).run();
    return existing.id;
  }
  const id = newId('cus');
  const now = nowMs();
  try {
    await db.batch([
      db.prepare('INSERT INTO customers (id, tenant_id, full_name, phone, email, created_at, updated_at) VALUES (?,?,?,?,?,?,?)').bind(id, tenantId, c.name.trim(), c.phone, c.email || null, now, now),
      db.prepare("INSERT INTO customer_consents (id, tenant_id, customer_id, channel, granted, source, recorded_at) VALUES (?,?,?,'sms_transactional',1,'booking',?)").bind(newId('cns'), tenantId, id, now),
      db.prepare("INSERT INTO customer_consents (id, tenant_id, customer_id, channel, granted, source, recorded_at) VALUES (?,?,?,'sms_reminders',1,'booking',?)").bind(newId('cns'), tenantId, id, now),
      db.prepare('INSERT OR IGNORE INTO loyalty_accounts (tenant_id, customer_id, balance, lifetime_earned, updated_at) VALUES (?,?,0,0,?)').bind(tenantId, id, now),
    ]);
    return id;
  } catch (err) {
    if (!isUniqueViolation(err)) throw err;
    const again = await db.prepare('SELECT id FROM customers WHERE tenant_id = ? AND phone = ? AND merged_into_id IS NULL AND deleted_at IS NULL').bind(tenantId, c.phone).first<{ id: string }>();
    if (!again) throw err;
    return again.id;
  }
}

async function hasConsent(db: D1Database, customerId: string, channel: string): Promise<boolean> {
  const r = await db.prepare('SELECT granted FROM customer_consents WHERE customer_id = ? AND channel = ? ORDER BY recorded_at DESC LIMIT 1').bind(customerId, channel).first<{ granted: number }>();
  return r ? r.granted === 1 : channel !== 'sms_marketing';
}

// ── Notification fan-out for booking events ────────────────────────────
async function bookingNotificationStatements(env: Env, tenantId: string, apptId: string, event: 'booking_confirmed' | 'booking_rescheduled' | 'booking_cancelled', extra: { manageLink?: string } = {}) {
  const db = env.DB;
  const a = await db
    .prepare(
      `SELECT a.id, a.reference, a.start_at, a.customer_id, c.full_name, c.phone, s.display_name AS staff
         FROM appointments a JOIN customers c ON c.id = a.customer_id JOIN staff s ON s.id = a.primary_staff_id WHERE a.id = ? AND a.tenant_id = ?`
    )
    .bind(apptId, tenantId)
    .first<{ id: string; reference: string; start_at: number; customer_id: string; full_name: string; phone: string; staff: string }>();
  if (!a) return [];
  const settings = await loadSettings(db, tenantId);
  const local = utcMsToColombo(a.start_at);
  const vars = { name: a.full_name.split(' ')[0], ref: a.reference, staff: a.staff, date: local.date, time: local.time, link: extra.manageLink ?? `${env.PUBLIC_SITE_URL}/booking/manage`, site: env.PUBLIC_SITE_URL };
  const stmts: D1PreparedStatement[] = [];
  const smsOn = settings.modules.sms && (await hasConsent(db, a.customer_id, 'sms_transactional'));
  if (smsOn) stmts.push(enqueue(db, tenantId, { channel: 'sms', event, dedupeKey: `${event}:${a.id}:${a.start_at}`, payload: { to: a.phone, appointmentId: a.id, vars } }));
  if (event !== 'booking_cancelled' && settings.modules.sms && (await hasConsent(db, a.customer_id, 'sms_reminders'))) {
    const now = nowMs();
    if (settings.reminder24h && a.start_at - 24 * 3_600_000 > now)
      stmts.push(enqueue(db, tenantId, { channel: 'sms', event: 'reminder_24h', dedupeKey: `r24:${a.id}:${a.start_at}`, at: a.start_at - 24 * 3_600_000, payload: { to: a.phone, appointmentId: a.id, startAt: a.start_at, vars } }));
    if (settings.reminder1h && a.start_at - 3_600_000 > now)
      stmts.push(enqueue(db, tenantId, { channel: 'sms', event: 'reminder_1h', dedupeKey: `r1:${a.id}:${a.start_at}`, at: a.start_at - 3_600_000, payload: { to: a.phone, appointmentId: a.id, startAt: a.start_at, vars } }));
  }
  stmts.push(enqueue(db, tenantId, { channel: 'google_calendar', event: event === 'booking_cancelled' ? 'calendar_delete' : 'calendar_upsert', dedupeKey: `gcal:${a.id}:${event}:${nowMs()}`, payload: { appointmentId: a.id } }));
  return stmts;
}

function referenceCode(startAt: number) {
  const d = utcMsToColombo(startAt).date.replace(/-/g, '').slice(2);
  const rand = [...crypto.getRandomValues(new Uint8Array(4))].map((b) => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[b % 32]).join('');
  return `FS-${d}-${rand}`;
}

function appointmentInsertStatements(db: D1Database, tenantId: string, a: { id: string; reference: string; customerId: string; channel: string; status: AppointmentStatus; items: PlannedItem[]; notes?: string | null; manageTokenHash: string | null; actorId: string | null; now: number }) {
  const first = a.items[0];
  const last = a.items[a.items.length - 1];
  const total = a.items.reduce((s, i) => s + i.priceCents, 0);
  return [
    db
      .prepare(
        `INSERT INTO appointments (id, tenant_id, reference, customer_id, channel, status, payment_status, start_at, end_at, primary_staff_id, quoted_total_cents, notes, manage_token_hash, created_by, created_at, updated_at)
         VALUES (?,?,?,?,?,?, 'unpaid', ?,?,?,?,?,?,?,?,?)`
      )
      .bind(a.id, tenantId, a.reference, a.customerId, a.channel, a.status, first.startAt, last.endAt, first.staffId, total, a.notes ?? null, a.manageTokenHash, a.actorId, a.now, a.now),
    ...a.items.map((it, idx) =>
      db
        .prepare('INSERT INTO appointment_items (id, tenant_id, appointment_id, service_id, staff_id, service_name_snapshot, price_cents_snapshot, price_rule_id, start_at, end_at, sort_order) VALUES (?,?,?,?,?,?,?,?,?,?,?)')
        .bind(newId('ait'), tenantId, a.id, it.serviceId, it.staffId, it.name, it.priceCents, it.ruleId, it.startAt, it.endAt, idx)
    ),
    db.prepare('INSERT INTO appointment_status_history (id, tenant_id, appointment_id, from_status, to_status, actor, at) VALUES (?,?,?,?,?,?,?)').bind(newId('ash'), tenantId, a.id, null, a.status, a.actorId ?? 'customer', a.now),
  ];
}

/** Confirms an online hold into an appointment in a single atomic batch. */
export async function confirmHold(env: Env, tenantId: string, input: { holdId: string; customerName: string; customerPhone: string; customerEmail?: string | null; notes?: string | null }) {
  const db = env.DB;
  const settings = await loadSettings(db, tenantId);
  const now = nowMs();
  const hold = await db
    .prepare("SELECT * FROM booking_holds WHERE id = ? AND tenant_id = ? AND status = 'active' AND expires_at > ?")
    .bind(input.holdId, tenantId, now)
    .first<{ id: string; staff_id: string; service_ids_json: string; start_at: number; end_at: number; expires_at: number }>();
  if (!hold) throw conflict('Your slot reservation has expired. Please choose the time again.', 'hold_expired');

  const serviceIds = JSON.parse(hold.service_ids_json) as string[];
  const services = await loadServices(db, tenantId, serviceIds);
  const rules = await loadPriceRules(db, tenantId, serviceIds);
  const items = planItems(services, rules, () => hold.staff_id, hold.start_at);
  const expectedUnits = unitRuns(items, settings.unitMinutes).reduce((s, r) => s + (r.to - r.from + 1), 0);
  const customerId = await upsertCustomer(db, tenantId, { name: input.customerName, phone: input.customerPhone, email: input.customerEmail });
  const apptId = newId('apt');
  const manageToken = randomToken(24);
  const reference = referenceCode(hold.start_at);

  try {
    await db.batch([
      guard(db, 'hold_invalid', "NOT EXISTS (SELECT 1 FROM booking_holds WHERE id = ? AND status = 'active' AND expires_at > ?)", hold.id, now),
      guard(db, 'units_lost', '(SELECT COUNT(*) FROM staff_slot_reservations WHERE hold_id = ?) <> ?', hold.id, expectedUnits),
      db.prepare("UPDATE booking_holds SET status = 'consumed', appointment_id = ? WHERE id = ?").bind(apptId, hold.id),
      ...appointmentInsertStatements(db, tenantId, { id: apptId, reference, customerId, channel: 'online', status: 'confirmed', items, notes: input.notes, manageTokenHash: await sha256Hex(manageToken), actorId: null, now }),
      db.prepare('UPDATE staff_slot_reservations SET appointment_id = ?, hold_id = NULL, hold_expires_at = NULL WHERE hold_id = ?').bind(apptId, hold.id),
    ]);
  } catch (err) {
    if (isCheckViolation(err)) throw conflict('Your slot reservation has expired. Please choose the time again.', 'hold_expired');
    throw err;
  }
  const notes = await bookingNotificationStatements(env, tenantId, apptId, 'booking_confirmed', { manageLink: `${env.PUBLIC_SITE_URL}/booking/manage?ref=${reference}&token=${manageToken}` });
  if (notes.length) await db.batch(notes);
  return { appointmentId: apptId, reference, manageToken, customerId, items };
}

/** Staff-created bookings (walk-in, phone, recurring) — same reservation guard, no hold. */
export async function bookDirect(
  env: Env,
  tenantId: string,
  actor: Actor,
  input: { customerId: string; items: Array<{ serviceId: string; staffId: string }>; startAt: number; channel: 'walk_in' | 'phone' | 'staff'; notes?: string | null; ignoreHours?: boolean; status?: AppointmentStatus }
) {
  const db = env.DB;
  const settings = await loadSettings(db, tenantId);
  const serviceIds = input.items.map((i) => i.serviceId);
  const services = await loadServices(db, tenantId, serviceIds);
  const rules = await loadPriceRules(db, tenantId, serviceIds);
  const items = planItems(services, rules, (idx) => input.items[idx].staffId, input.startAt);
  for (const it of items) {
    const ok = await db.prepare('SELECT 1 FROM staff_services WHERE staff_id = ? AND service_id = ?').bind(it.staffId, it.serviceId).first();
    if (!ok) throw badRequest(`${it.name} is not offered by the selected stylist`);
  }
  if (!input.ignoreHours) {
    const date = utcMsToColombo(input.startAt).date;
    const staffIds = [...new Set(items.map((i) => i.staffId))];
    const ctxs = await loadDayContexts(db, tenantId, staffIds, date, settings.unitMinutes);
    for (const it of items) {
      const p = slotProblem(ctxs.get(it.staffId)!, it.startAt, it.occEnd, settings.unitMinutes);
      if (p === 'closed') throw conflict('Outside this stylist’s working hours (owners/managers may override)', 'outside_hours');
      if (p === 'blocked') throw conflict('The stylist is on leave or on a break at that time', 'blocked');
    }
  }
  const now = nowMs();
  const apptId = newId('apt');
  const reference = referenceCode(input.startAt);
  const status = input.status ?? (input.channel === 'walk_in' ? 'checked_in' : 'confirmed');
  try {
    await db.batch([
      ...appointmentInsertStatements(db, tenantId, { id: apptId, reference, customerId: input.customerId, channel: input.channel, status, items, notes: input.notes, manageTokenHash: null, actorId: actor.id, now }),
      ...unitRuns(items, settings.unitMinutes).flatMap((run) => reserveRunStatements(db, tenantId, run, { appointmentId: apptId }, now)),
      auditStatement(db, tenantId, actor, 'appointment.create', 'appointment', apptId, undefined, { channel: input.channel, startAt: input.startAt, items: items.map((i) => i.serviceId) }),
    ]);
  } catch (err) {
    if (isUniqueViolation(err)) throw conflict('That stylist is already booked at this time', 'slot_taken');
    throw err;
  }
  const notes = await bookingNotificationStatements(env, tenantId, apptId, 'booking_confirmed');
  if (notes.length) await db.batch(notes);
  return { appointmentId: apptId, reference };
}

/** Atomic reschedule: if any new unit is taken the batch rolls back and the original booking is untouched. */
export async function reschedule(env: Env, tenantId: string, apptId: string, input: { startAt: number; staffId?: string; ignoreHours?: boolean; releaseHold?: { holdId: string; sessionKey: string } }, actor: Actor | null) {
  const db = env.DB;
  const settings = await loadSettings(db, tenantId);
  const appt = await db.prepare('SELECT id, status, version, start_at, primary_staff_id FROM appointments WHERE id = ? AND tenant_id = ?').bind(apptId, tenantId).first<{ id: string; status: AppointmentStatus; version: number; start_at: number; primary_staff_id: string }>();
  if (!appt) throw notFound('Appointment not found');
  if (!['pending', 'confirmed', 'checked_in'].includes(appt.status)) throw conflict('Only upcoming appointments can be rescheduled', 'invalid_status');
  const oldItems = (await db.prepare('SELECT id, service_id, staff_id FROM appointment_items WHERE appointment_id = ? ORDER BY sort_order').bind(apptId).all<{ id: string; service_id: string; staff_id: string }>()).results;
  const services = await loadServices(db, tenantId, oldItems.map((i) => i.service_id));
  const rules = await loadPriceRules(db, tenantId, oldItems.map((i) => i.service_id));
  const items = planItems(services, rules, (idx) => input.staffId ?? oldItems[idx].staff_id, input.startAt);
  if (input.staffId) {
    for (const it of items) {
      const ok = await db.prepare('SELECT 1 FROM staff_services WHERE staff_id = ? AND service_id = ?').bind(it.staffId, it.serviceId).first();
      if (!ok) throw badRequest(`${it.name} is not offered by the selected stylist`);
    }
  }
  if (!input.ignoreHours) {
    if (input.startAt < nowMs()) throw conflict('Cannot move an appointment into the past', 'too_soon');
    const ctxs = await loadDayContexts(db, tenantId, [...new Set(items.map((i) => i.staffId))], utcMsToColombo(input.startAt).date, settings.unitMinutes);
    for (const it of items) {
      const p = slotProblem(ctxs.get(it.staffId)!, it.startAt, it.occEnd, settings.unitMinutes);
      if (p === 'closed' || p === 'blocked') throw conflict('The new time is outside working hours or blocked', 'outside_hours');
    }
  }
  const now = nowMs();
  const stmts: D1PreparedStatement[] = [];
  if (input.releaseHold) {
    stmts.push(db.prepare("DELETE FROM staff_slot_reservations WHERE hold_id = (SELECT id FROM booking_holds WHERE id = ? AND session_key = ? AND status = 'active')").bind(input.releaseHold.holdId, input.releaseHold.sessionKey));
    stmts.push(db.prepare("UPDATE booking_holds SET status = 'released' WHERE id = ? AND session_key = ?").bind(input.releaseHold.holdId, input.releaseHold.sessionKey));
  }
  stmts.push(
    guard(db, 'stale_version', 'NOT EXISTS (SELECT 1 FROM appointments WHERE id = ? AND version = ?)', apptId, appt.version),
    db.prepare('DELETE FROM staff_slot_reservations WHERE appointment_id = ?').bind(apptId),
    ...unitRuns(items, settings.unitMinutes).flatMap((run) => reserveRunStatements(db, tenantId, run, { appointmentId: apptId }, now)),
    db.prepare('UPDATE appointments SET start_at = ?, end_at = ?, primary_staff_id = ?, version = version + 1, updated_at = ? WHERE id = ?').bind(items[0].startAt, items[items.length - 1].endAt, items[0].staffId, now, apptId),
    ...items.map((it, idx) => db.prepare('UPDATE appointment_items SET staff_id = ?, start_at = ?, end_at = ? WHERE id = ?').bind(it.staffId, it.startAt, it.endAt, oldItems[idx].id)),
    db.prepare('INSERT INTO appointment_status_history (id, tenant_id, appointment_id, from_status, to_status, actor, note, at) VALUES (?,?,?,?,?,?,?,?)').bind(newId('ash'), tenantId, apptId, appt.status, appt.status, actor?.id ?? 'customer', `rescheduled from ${new Date(appt.start_at).toISOString()}`, now),
    cancelQueuedForAppointment(db, tenantId, apptId, ['reminder_24h', 'reminder_1h']),
    auditStatement(db, tenantId, actor, 'appointment.reschedule', 'appointment', apptId, { startAt: appt.start_at, staffId: appt.primary_staff_id }, { startAt: input.startAt, staffId: items[0].staffId })
  );
  try {
    await db.batch(stmts);
  } catch (err) {
    if (isUniqueViolation(err)) throw conflict('The new time is no longer available — the original booking was kept', 'slot_taken');
    if (isCheckViolation(err)) throw conflict('This appointment was changed by someone else. Please refresh.', 'stale');
    throw err;
  }
  const notes = await bookingNotificationStatements(env, tenantId, apptId, 'booking_rescheduled');
  if (notes.length) await db.batch(notes);
  return { appointmentId: apptId, startAt: items[0].startAt, endAt: items[items.length - 1].endAt };
}

export async function changeStatus(env: Env, tenantId: string, apptId: string, to: AppointmentStatus, actor: Actor | null, note?: string) {
  const db = env.DB;
  const appt = await db.prepare('SELECT status, version FROM appointments WHERE id = ? AND tenant_id = ?').bind(apptId, tenantId).first<{ status: AppointmentStatus; version: number }>();
  if (!appt) throw notFound('Appointment not found');
  if (appt.status === to) return { status: to };
  if (!STATUS_TRANSITIONS[appt.status].includes(to)) throw conflict(`Cannot change status from ${appt.status} to ${to}`, 'invalid_transition');
  const now = nowMs();
  const releases = to === 'cancelled' || to === 'no_show';
  const stmts = [
    guard(db, 'stale_version', 'NOT EXISTS (SELECT 1 FROM appointments WHERE id = ? AND version = ? AND status = ?)', apptId, appt.version, appt.status),
    db.prepare('UPDATE appointments SET status = ?, cancel_reason = COALESCE(?, cancel_reason), version = version + 1, updated_at = ? WHERE id = ?').bind(to, to === 'cancelled' ? note ?? null : null, now, apptId),
    db.prepare('INSERT INTO appointment_status_history (id, tenant_id, appointment_id, from_status, to_status, actor, note, at) VALUES (?,?,?,?,?,?,?,?)').bind(newId('ash'), tenantId, apptId, appt.status, to, actor?.id ?? 'customer', note ?? null, now),
    auditStatement(db, tenantId, actor, `appointment.${to}`, 'appointment', apptId, { status: appt.status }, { status: to, note }),
  ];
  if (releases) {
    stmts.push(db.prepare('DELETE FROM staff_slot_reservations WHERE appointment_id = ?').bind(apptId));
    stmts.push(cancelQueuedForAppointment(db, tenantId, apptId, ['reminder_24h', 'reminder_1h']));
  }
  // Re-activating a no-show must re-reserve its time (fails with 409 if taken meanwhile).
  if (appt.status === 'no_show' && to === 'confirmed') {
    const settings = await loadSettings(db, tenantId);
    const items = (await db.prepare('SELECT staff_id AS staffId, start_at AS startAt, end_at AS occEnd FROM appointment_items WHERE appointment_id = ?').bind(apptId).all<{ staffId: string; startAt: number; occEnd: number }>()).results;
    stmts.push(...unitRuns(items, settings.unitMinutes).flatMap((run) => reserveRunStatements(db, tenantId, run, { appointmentId: apptId }, now)));
  }
  try {
    await db.batch(stmts);
  } catch (err) {
    if (isCheckViolation(err)) throw conflict('This appointment was changed by someone else. Please refresh.', 'stale');
    if (isUniqueViolation(err)) throw conflict('That time has been booked by someone else', 'slot_taken');
    throw err;
  }
  if (to === 'cancelled') {
    const notes = await bookingNotificationStatements(env, tenantId, apptId, 'booking_cancelled');
    if (notes.length) await db.batch(notes);
  } else if (to === 'no_show') {
    await env.DB.batch([enqueue(db, tenantId, { channel: 'google_calendar', event: 'calendar_delete', dedupeKey: `gcal:${apptId}:noshow:${now}`, payload: { appointmentId: apptId } })]);
  }
  return { status: to };
}

/** Releases expired holds (cron). Their units are also lazily reclaimed during new reservations. */
export async function releaseExpiredHolds(db: D1Database) {
  const now = nowMs();
  await db.batch([
    db.prepare('DELETE FROM staff_slot_reservations WHERE appointment_id IS NULL AND hold_expires_at <= ?').bind(now),
    db.prepare("UPDATE booking_holds SET status = 'released' WHERE status = 'active' AND expires_at <= ?").bind(now),
  ]);
}

// ── DTOs ────────────────────────────────────────────────────────────────
export async function publicBookingRecord(db: D1Database, tenantId: string, where: { id?: string; reference?: string }, manageToken = '') {
  const a = await db
    .prepare(
      `SELECT a.*, c.full_name, c.phone, c.email, s.display_name AS staff_name FROM appointments a
         JOIN customers c ON c.id = a.customer_id JOIN staff s ON s.id = a.primary_staff_id
        WHERE a.tenant_id = ? AND ${where.id ? 'a.id = ?' : 'a.reference = ?'}`
    )
    .bind(tenantId, where.id ?? where.reference)
    .first<Record<string, unknown>>();
  if (!a) return null;
  const items = (await db.prepare('SELECT service_id, service_name_snapshot, price_cents_snapshot, start_at, end_at FROM appointment_items WHERE appointment_id = ? ORDER BY sort_order').bind(a.id).all<{ service_id: string; service_name_snapshot: string; price_cents_snapshot: number; start_at: number; end_at: number }>()).results;
  const start = utcMsToColombo(Number(a.start_at));
  const end = utcMsToColombo(Number(a.end_at));
  const statusMap: Record<string, string> = { pending: 'pending_deposit', confirmed: 'confirmed', checked_in: 'confirmed', in_progress: 'confirmed', completed: 'completed', cancelled: 'cancelled', no_show: 'no_show' };
  return {
    id: String(a.id),
    reference: String(a.reference),
    status: statusMap[String(a.status)] ?? 'confirmed',
    erpStatus: String(a.status),
    date: start.date,
    startTime: start.time,
    endTime: end.time,
    stylistId: String(a.primary_staff_id),
    stylistName: String(a.staff_name),
    services: items.map((i) => ({ serviceId: i.service_id, name: i.service_name_snapshot, durationMinutes: Math.round((i.end_at - i.start_at) / MINUTE_MS), priceLkr: i.price_cents_snapshot / 100 })),
    totalDurationMinutes: Math.round((Number(a.end_at) - Number(a.start_at)) / MINUTE_MS),
    totalPriceLkr: Number(a.quoted_total_cents) / 100,
    totalPriceLabel: formatLkr(Number(a.quoted_total_cents)),
    depositStatus: 'not_required' as const,
    depositAmountLkr: 0,
    customerName: String(a.full_name),
    customerPhoneMasked: maskPhone(String(a.phone)),
    customerEmail: a.email ? String(a.email) : undefined,
    manageToken,
    smsConfirmationQueued: true,
    reminders: { before24h: true, before1h: true },
    createdAt: new Date(Number(a.created_at)).toISOString(),
    startAt: Number(a.start_at),
    endAt: Number(a.end_at),
  };
}

export async function verifyManageToken(db: D1Database, tenantId: string, ref: string, token: string | undefined) {
  if (!token) throw new HttpError(401, 'Your booking link is missing its security code', 'manage_token_required');
  const a = await db.prepare('SELECT id, manage_token_hash FROM appointments WHERE tenant_id = ? AND (reference = ? OR id = ?)').bind(tenantId, ref, ref).first<{ id: string; manage_token_hash: string | null }>();
  if (!a || !a.manage_token_hash || a.manage_token_hash !== (await sha256Hex(token))) throw new HttpError(403, 'This booking link is not valid', 'manage_token_invalid');
  return a.id;
}

export { ACTIVE_STATUSES, minutesToHhmm };
