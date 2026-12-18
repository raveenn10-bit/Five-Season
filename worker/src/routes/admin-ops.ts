import { Hono } from 'hono';
import { z } from 'zod';
import type { AppEnv } from '../env';
import { body, badRequest, notFound, forbidden, paginate, conflict, isUniqueViolation } from '../lib/http';
import { auditStatement, loadSettings, normalizePhone, nowMs } from '../lib/db';
import { actorOf, requirePerm } from '../lib/auth';
import { colomboToUtcMs, utcMsToColombo, MINUTE_MS } from '../../../shared/domain/time';
import { bookDirect, changeStatus, reschedule, upsertCustomer, type AppointmentStatus, loadDayContexts, eligibleStaff } from '../services/booking';
import { loyaltySummary } from '../services/pos';

export const ops = new Hono<AppEnv>();
const dateRe = /^\d{4}-\d{2}-\d{2}$/;

// ── Appointments & calendar ────────────────────────────────────────────
ops.get('/appointments', requirePerm('appointments.view_all', 'appointments.view_own'), async (c) => {
  const a = actorOf(c);
  const from = c.req.query('from') ?? utcMsToColombo(nowMs()).date;
  const to = c.req.query('to') ?? from;
  if (!dateRe.test(from) || !dateRe.test(to)) throw badRequest('from/to must be YYYY-MM-DD');
  const startMs = colomboToUtcMs(from, '00:00');
  const endMs = colomboToUtcMs(to, '00:00') + 86_400_000;
  if (endMs - startMs > 62 * 86_400_000) throw badRequest('Range too large (max 62 days)');
  const ownOnly = !a.permissions.has('appointments.view_all');
  if (ownOnly && !a.staffId) return c.json({ appointments: [] });
  const staffFilter = ownOnly ? a.staffId : c.req.query('staffId') ?? null;
  const canSeePhone = a.permissions.has('customers.view');
  const rows = (
    await c.env.DB.prepare(
      `SELECT a.id, a.reference, a.status, a.payment_status, a.channel, a.start_at, a.end_at, a.primary_staff_id, a.quoted_total_cents, a.notes, a.invoice_id, a.version,
              c.id AS customer_id, c.full_name, c.phone, s.display_name AS staff_name, s.calendar_color
         FROM appointments a JOIN customers c ON c.id = a.customer_id JOIN staff s ON s.id = a.primary_staff_id
        WHERE a.tenant_id = ? AND a.start_at < ? AND a.end_at > ? ${staffFilter ? 'AND (a.primary_staff_id = ? OR EXISTS (SELECT 1 FROM appointment_items i WHERE i.appointment_id = a.id AND i.staff_id = ?))' : ''}
        ORDER BY a.start_at LIMIT 1000`
    )
      .bind(c.get('tenantId'), endMs, startMs, ...(staffFilter ? [staffFilter, staffFilter] : []))
      .all<Record<string, string | number | null>>()
  ).results;
  const ids = rows.map((r) => r.id as string);
  const items = ids.length
    ? (await c.env.DB.prepare(`SELECT appointment_id, service_id, staff_id, service_name_snapshot, price_cents_snapshot, start_at, end_at FROM appointment_items WHERE appointment_id IN (${ids.map(() => '?').join(',')}) ORDER BY sort_order`).bind(...ids).all<Record<string, string | number>>()).results
    : [];
  return c.json({
    appointments: rows.map((r) => ({
      id: r.id,
      reference: r.reference,
      status: r.status,
      paymentStatus: r.payment_status,
      channel: r.channel,
      startAt: r.start_at,
      endAt: r.end_at,
      staffId: r.primary_staff_id,
      staffName: r.staff_name,
      color: r.calendar_color,
      totalCents: r.quoted_total_cents,
      notes: r.notes,
      invoiceId: r.invoice_id,
      version: r.version,
      customer: { id: r.customer_id, name: r.full_name, phone: canSeePhone ? `0${String(r.phone).slice(2)}` : null },
      items: items.filter((i) => i.appointment_id === r.id).map((i) => ({ serviceId: i.service_id, staffId: i.staff_id, name: i.service_name_snapshot, priceCents: i.price_cents_snapshot, startAt: i.start_at, endAt: i.end_at })),
    })),
  });
});

ops.get('/appointments/:id', requirePerm('appointments.view_all', 'pos.checkout'), async (c) => {
  const t = c.get('tenantId');
  const a = await c.env.DB.prepare(
    `SELECT a.id, a.reference, a.status, a.payment_status, a.start_at, a.end_at, a.primary_staff_id, a.quoted_total_cents, a.invoice_id, c.id AS customer_id, c.full_name, c.phone, s.display_name AS staff_name
       FROM appointments a JOIN customers c ON c.id = a.customer_id JOIN staff s ON s.id = a.primary_staff_id WHERE a.id = ? AND a.tenant_id = ?`
  ).bind(c.req.param('id'), t).first<Record<string, string | number | null>>();
  if (!a) throw notFound('Appointment not found');
  const items = (await c.env.DB.prepare('SELECT service_id, staff_id, service_name_snapshot, price_cents_snapshot FROM appointment_items WHERE appointment_id = ? ORDER BY sort_order').bind(a.id).all<Record<string, string | number>>()).results;
  return c.json({ appointment: { ...a, phone: `0${String(a.phone).slice(2)}`, items } });
});

ops.get('/appointments/:id/history', requirePerm('appointments.view_all'), async (c) => {
  const rows = (await c.env.DB.prepare('SELECT h.from_status, h.to_status, h.note, h.at, u.display_name AS actor FROM appointment_status_history h LEFT JOIN users u ON u.id = h.actor WHERE h.appointment_id = ? AND h.tenant_id = ? ORDER BY h.at').bind(c.req.param('id'), c.get('tenantId')).all()).results;
  return c.json({ history: rows });
});

const createApptSchema = z.object({
  customerId: z.string().optional(),
  newCustomer: z.object({ name: z.string().min(2).max(120), phone: z.string() }).optional(),
  items: z.array(z.object({ serviceId: z.string(), staffId: z.string() })).min(1).max(8),
  date: z.string().regex(dateRe),
  startTime: z.string().regex(/^\d{2}:\d{2}$/),
  channel: z.enum(['walk_in', 'phone', 'staff']),
  notes: z.string().max(500).optional(),
  overrideHours: z.boolean().optional(),
  recurrence: z.object({ everyDays: z.number().int().min(1).max(60), count: z.number().int().min(2).max(12) }).optional(),
});

ops.post('/appointments', requirePerm('appointments.manage'), async (c) => {
  const a = actorOf(c);
  const t = c.get('tenantId');
  const b = await body(c, createApptSchema);
  if (b.overrideHours && !a.roles.some((r) => r === 'owner' || r === 'manager')) throw forbidden('Only owners/managers can book outside working hours');
  let customerId = b.customerId;
  if (!customerId) {
    if (!b.newCustomer) throw badRequest('Choose or add a customer');
    const phone = normalizePhone(b.newCustomer.phone);
    if (!phone) throw badRequest('Enter a valid Sri Lankan mobile number');
    customerId = await upsertCustomer(c.env.DB, t, { name: b.newCustomer.name, phone });
  }
  const base = colomboToUtcMs(b.date, b.startTime);
  const occurrences = b.recurrence ? b.recurrence.count : 1;
  const created: Array<{ appointmentId: string; reference: string; startAt: number }> = [];
  const failed: Array<{ startAt: number; error: string }> = [];
  for (let i = 0; i < occurrences; i++) {
    const startAt = base + i * (b.recurrence?.everyDays ?? 0) * 86_400_000;
    try {
      const r = await bookDirect(c.env, t, a, { customerId, items: b.items, startAt, channel: b.channel, notes: b.notes, ignoreHours: b.overrideHours });
      created.push({ ...r, startAt });
    } catch (err) {
      if (occurrences === 1) throw err;
      failed.push({ startAt, error: err instanceof Error ? err.message : 'failed' });
    }
  }
  return c.json({ created, failed }, 201);
});

ops.post('/appointments/:id/reschedule', requirePerm('appointments.manage'), async (c) => {
  const a = actorOf(c);
  const b = await body(c, z.object({ date: z.string().regex(dateRe), startTime: z.string().regex(/^\d{2}:\d{2}$/), staffId: z.string().optional(), overrideHours: z.boolean().optional() }));
  if (b.overrideHours && !a.roles.some((r) => r === 'owner' || r === 'manager')) throw forbidden('Only owners/managers can book outside working hours');
  const out = await reschedule(c.env, c.get('tenantId'), c.req.param('id'), { startAt: colomboToUtcMs(b.date, b.startTime), staffId: b.staffId, ignoreHours: b.overrideHours }, a);
  return c.json(out);
});

ops.post('/appointments/:id/status', requirePerm('appointments.manage', 'appointments.progress_own'), async (c) => {
  const a = actorOf(c);
  const b = await body(c, z.object({ status: z.enum(['pending', 'confirmed', 'checked_in', 'in_progress', 'completed', 'cancelled', 'no_show']), note: z.string().max(300).optional() }));
  if (!a.permissions.has('appointments.manage')) {
    // Stylists may only start/complete their own appointments.
    if (!['in_progress', 'checked_in'].includes(b.status)) throw forbidden('Stylists can start services; reception completes checkout');
    const own = await c.env.DB.prepare('SELECT 1 FROM appointments WHERE id = ? AND tenant_id = ? AND primary_staff_id = ?').bind(c.req.param('id'), c.get('tenantId'), a.staffId).first();
    if (!own) throw forbidden();
  }
  if (b.status === 'completed') throw badRequest('Complete an appointment through POS checkout so it is billed');
  return c.json(await changeStatus(c.env, c.get('tenantId'), c.req.param('id'), b.status as AppointmentStatus, a, b.note));
});

ops.patch('/appointments/:id', requirePerm('appointments.manage'), async (c) => {
  const b = await body(c, z.object({ notes: z.string().max(500) }));
  const a = actorOf(c);
  await c.env.DB.batch([
    c.env.DB.prepare('UPDATE appointments SET notes = ?, updated_at = ? WHERE id = ? AND tenant_id = ?').bind(b.notes, nowMs(), c.req.param('id'), a.tenantId),
    auditStatement(c.env.DB, a.tenantId, a, 'appointment.notes', 'appointment', c.req.param('id'), undefined, b),
  ]);
  return c.json({ ok: true });
});

/** Staff timeline: working hours, breaks, leave and busy blocks for the calendar grid. */
ops.get('/schedule', requirePerm('appointments.view_all', 'appointments.view_own'), async (c) => {
  const date = c.req.query('date') ?? utcMsToColombo(nowMs()).date;
  if (!dateRe.test(date)) throw badRequest('Invalid date');
  const t = c.get('tenantId');
  const a = actorOf(c);
  const settings = await loadSettings(c.env.DB, t);
  let staff = (await c.env.DB.prepare('SELECT id, display_name, calendar_color FROM staff WHERE tenant_id = ? AND active = 1 ORDER BY sort_order, display_name').bind(t).all<{ id: string; display_name: string; calendar_color: string }>()).results;
  if (!a.permissions.has('appointments.view_all')) staff = staff.filter((s) => s.id === a.staffId);
  const ctx = staff.length ? await loadDayContexts(c.env.DB, t, staff.map((s) => s.id), date, settings.unitMinutes) : new Map();
  return c.json({
    date,
    slotIntervalMinutes: settings.slotIntervalMinutes,
    staff: staff.map((s) => {
      const d = ctx.get(s.id);
      return { id: s.id, name: s.display_name, color: s.calendar_color, shift: d?.shift ?? null, blocks: d?.blocks ?? [] };
    }),
  });
});

ops.get('/availability/now', requirePerm('dashboard.view'), async (c) => {
  const t = c.get('tenantId');
  const now = nowMs();
  const date = utcMsToColombo(now).date;
  const settings = await loadSettings(c.env.DB, t);
  const staff = (await c.env.DB.prepare('SELECT id, display_name FROM staff WHERE tenant_id = ? AND active = 1').bind(t).all<{ id: string; display_name: string }>()).results;
  const ctx = staff.length ? await loadDayContexts(c.env.DB, t, staff.map((s) => s.id), date, settings.unitMinutes) : new Map();
  const unit = Math.floor(now / (settings.unitMinutes * MINUTE_MS));
  return c.json({
    staff: staff.map((s) => {
      const d = ctx.get(s.id)!;
      const onShift = !!d.shift && now >= d.shift.start && now < d.shift.end && !(d.shift.breakStart && now >= d.shift.breakStart && now < (d.shift.breakEnd ?? 0));
      const blocked = d.blocks.some(([x, y]: [number, number]) => now >= x && now < y);
      const busy = d.occupied.get(unit) === 'appt';
      return { id: s.id, name: s.display_name, state: !onShift || blocked ? 'off' : busy ? 'busy' : 'available' };
    }),
  });
});

// ── Waitlist ───────────────────────────────────────────────────────────
ops.get('/waitlist', requirePerm('appointments.manage'), async (c) => {
  const rows = (await c.env.DB.prepare("SELECT w.*, c.full_name, c.phone, s.name_en AS service_name FROM waitlist w JOIN customers c ON c.id = w.customer_id LEFT JOIN services s ON s.id = w.service_id WHERE w.tenant_id = ? AND w.status IN ('waiting','offered') ORDER BY w.preferred_date, w.created_at").bind(c.get('tenantId')).all()).results;
  return c.json({ waitlist: rows });
});
ops.post('/waitlist/:id/status', requirePerm('appointments.manage'), async (c) => {
  const b = await body(c, z.object({ status: z.enum(['waiting', 'offered', 'booked', 'closed']) }));
  await c.env.DB.prepare('UPDATE waitlist SET status = ? WHERE id = ? AND tenant_id = ?').bind(b.status, c.req.param('id'), c.get('tenantId')).run();
  return c.json({ ok: true });
});

// ── Customers (CRM) ────────────────────────────────────────────────────
ops.get('/customers', requirePerm('customers.view'), async (c) => {
  const { limit, offset } = paginate(c);
  const q = (c.req.query('q') ?? '').trim();
  const t = c.get('tenantId');
  const phone = normalizePhone(q);
  const where = q ? (phone ? 'AND c.phone = ?' : 'AND (c.full_name LIKE ? OR c.phone LIKE ?)') : '';
  const binds = q ? (phone ? [phone] : [`%${q}%`, `%${q.replace(/^0/, '')}%`]) : [];
  const rows = (
    await c.env.DB.prepare(
      `SELECT c.id, c.full_name, c.phone, c.email, c.created_at, la.balance AS points,
              (SELECT COUNT(*) FROM appointments a WHERE a.customer_id = c.id AND a.status = 'completed') AS visits,
              (SELECT MAX(start_at) FROM appointments a WHERE a.customer_id = c.id AND a.status = 'completed') AS last_visit,
              (SELECT COALESCE(SUM(total_cents - paid_cents), 0) FROM invoices i WHERE i.customer_id = c.id AND i.status = 'issued') AS outstanding
         FROM customers c LEFT JOIN loyalty_accounts la ON la.customer_id = c.id
        WHERE c.tenant_id = ? AND c.merged_into_id IS NULL AND c.deleted_at IS NULL ${where}
        ORDER BY c.updated_at DESC LIMIT ? OFFSET ?`
    )
      .bind(t, ...binds, limit + 1, offset)
      .all<Record<string, unknown>>()
  ).results;
  return c.json({ customers: rows.slice(0, limit).map((r) => ({ ...r, phone: `0${String(r.phone).slice(2)}` })), hasMore: rows.length > limit, limit, offset });
});

ops.get('/customers/:id', requirePerm('customers.view'), async (c) => {
  const t = c.get('tenantId');
  const id = c.req.param('id');
  const db = c.env.DB;
  const cust = await db.prepare('SELECT c.*, s.display_name AS preferred_staff FROM customers c LEFT JOIN staff s ON s.id = c.preferred_staff_id WHERE c.id = ? AND c.tenant_id = ?').bind(id, t).first<Record<string, unknown>>();
  if (!cust) throw notFound('Customer not found');
  const [appts, invoices, consents] = await db.batch([
    db.prepare("SELECT a.id, a.reference, a.status, a.start_at, a.quoted_total_cents, s.display_name AS staff, (SELECT group_concat(service_name_snapshot, ', ') FROM appointment_items WHERE appointment_id = a.id) AS services FROM appointments a JOIN staff s ON s.id = a.primary_staff_id WHERE a.customer_id = ? ORDER BY a.start_at DESC LIMIT 100").bind(id),
    db.prepare('SELECT id, invoice_number, issued_at, total_cents, paid_cents, payment_status, status FROM invoices WHERE customer_id = ? ORDER BY issued_at DESC LIMIT 100').bind(id),
    db.prepare('SELECT channel, granted, source, recorded_at FROM customer_consents WHERE customer_id = ? ORDER BY recorded_at DESC').bind(id),
  ]);
  return c.json({ customer: { ...cust, phone: `0${String(cust.phone).slice(2)}` }, appointments: appts.results, invoices: invoices.results, consents: consents.results, loyalty: await loyaltySummary(db, t, id) });
});

ops.post('/customers', requirePerm('customers.manage'), async (c) => {
  const b = await body(c, z.object({ name: z.string().min(2).max(120), phone: z.string(), email: z.string().email().optional().or(z.literal('')) }));
  const phone = normalizePhone(b.phone);
  if (!phone) throw badRequest('Enter a valid Sri Lankan mobile number');
  const id = await upsertCustomer(c.env.DB, c.get('tenantId'), { name: b.name, phone, email: b.email || null });
  return c.json({ id }, 201);
});

ops.patch('/customers/:id', requirePerm('customers.manage'), async (c) => {
  const a = actorOf(c);
  const b = await body(c, z.object({ fullName: z.string().min(2).max(120).optional(), phone: z.string().optional(), email: z.string().email().or(z.literal('')).optional(), birthday: z.string().regex(/^\d{2}-\d{2}$/).or(z.literal('')).optional(), notes: z.string().max(2000).optional(), preferredStaffId: z.string().nullable().optional() }));
  const before = await c.env.DB.prepare('SELECT full_name, phone, email, birthday, notes, preferred_staff_id FROM customers WHERE id = ? AND tenant_id = ?').bind(c.req.param('id'), a.tenantId).first();
  if (!before) throw notFound();
  let phone: string | null = null;
  if (b.phone) {
    phone = normalizePhone(b.phone);
    if (!phone) throw badRequest('Invalid mobile number');
  }
  try {
    await c.env.DB.batch([
      c.env.DB.prepare('UPDATE customers SET full_name = COALESCE(?, full_name), phone = COALESCE(?, phone), email = CASE WHEN ? IS NULL THEN email ELSE NULLIF(?, \'\') END, birthday = CASE WHEN ? IS NULL THEN birthday ELSE NULLIF(?, \'\') END, notes = COALESCE(?, notes), preferred_staff_id = CASE WHEN ? = 1 THEN ? ELSE preferred_staff_id END, updated_at = ? WHERE id = ?')
        .bind(b.fullName ?? null, phone, b.email ?? null, b.email ?? null, b.birthday ?? null, b.birthday ?? null, b.notes ?? null, b.preferredStaffId !== undefined ? 1 : 0, b.preferredStaffId ?? null, nowMs(), c.req.param('id')),
      auditStatement(c.env.DB, a.tenantId, a, 'customer.update', 'customer', c.req.param('id'), before, b),
    ]);
  } catch (err) {
    if (isUniqueViolation(err)) throw conflict('Another customer already uses this mobile number — merge them instead', 'duplicate_phone');
    throw err;
  }
  return c.json({ ok: true });
});

/** Merge duplicate customers: re-point history to the survivor; nothing is deleted. */
ops.post('/customers/:id/merge', requirePerm('customers.merge'), async (c) => {
  const a = actorOf(c);
  const t = a.tenantId;
  const survivor = c.req.param('id');
  const b = await body(c, z.object({ duplicateId: z.string() }));
  if (b.duplicateId === survivor) throw badRequest('Choose two different customers');
  const db = c.env.DB;
  const both = (await db.prepare('SELECT id FROM customers WHERE tenant_id = ? AND id IN (?, ?) AND merged_into_id IS NULL').bind(t, survivor, b.duplicateId).all()).results;
  if (both.length !== 2) throw notFound('Customer not found or already merged');
  const dupAcc = await db.prepare('SELECT balance, lifetime_earned FROM loyalty_accounts WHERE tenant_id = ? AND customer_id = ?').bind(t, b.duplicateId).first<{ balance: number; lifetime_earned: number }>();
  const now = nowMs();
  await db.batch([
    db.prepare('UPDATE appointments SET customer_id = ? WHERE tenant_id = ? AND customer_id = ?').bind(survivor, t, b.duplicateId),
    db.prepare('UPDATE invoices SET customer_id = ? WHERE tenant_id = ? AND customer_id = ?').bind(survivor, t, b.duplicateId),
    db.prepare('UPDATE waitlist SET customer_id = ? WHERE tenant_id = ? AND customer_id = ?').bind(survivor, t, b.duplicateId),
    db.prepare('UPDATE loyalty_ledger SET customer_id = ? WHERE tenant_id = ? AND customer_id = ?').bind(survivor, t, b.duplicateId),
    db.prepare('INSERT OR IGNORE INTO loyalty_accounts (tenant_id, customer_id, balance, lifetime_earned, updated_at) VALUES (?,?,0,0,?)').bind(t, survivor, now),
    db.prepare('UPDATE loyalty_accounts SET balance = balance + ?, lifetime_earned = lifetime_earned + ?, updated_at = ? WHERE tenant_id = ? AND customer_id = ?').bind(dupAcc?.balance ?? 0, dupAcc?.lifetime_earned ?? 0, now, t, survivor),
    db.prepare('UPDATE loyalty_accounts SET balance = 0, lifetime_earned = 0 WHERE tenant_id = ? AND customer_id = ?').bind(t, b.duplicateId),
    db.prepare('UPDATE customers SET merged_into_id = ?, updated_at = ? WHERE id = ?').bind(survivor, now, b.duplicateId),
    auditStatement(db, t, a, 'customer.merge', 'customer', survivor, { duplicateId: b.duplicateId }, { survivor }),
  ]);
  return c.json({ ok: true });
});

/** Anonymise a customer (retention / deletion request). Financial totals are kept, personal data removed. */
ops.post('/customers/:id/anonymise', requirePerm('settings.manage'), async (c) => {
  const a = actorOf(c);
  const id = c.req.param('id');
  await c.env.DB.batch([
    c.env.DB.prepare("UPDATE customers SET full_name = 'Deleted customer', phone = 'deleted-' || id, email = NULL, birthday = NULL, notes = NULL, deleted_at = ?, updated_at = ? WHERE id = ? AND tenant_id = ?").bind(nowMs(), nowMs(), id, a.tenantId),
    c.env.DB.prepare('UPDATE sessions SET revoked_at = ? WHERE subject_id = ?').bind(nowMs(), id),
    auditStatement(c.env.DB, a.tenantId, a, 'customer.anonymise', 'customer', id, undefined, undefined),
  ]);
  return c.json({ ok: true });
});

ops.get('/staff/eligible', requirePerm('appointments.manage', 'pos.checkout'), async (c) => {
  const ids = (c.req.query('serviceIds') ?? '').split(',').filter(Boolean);
  if (!ids.length) throw badRequest('serviceIds required');
  return c.json({ staff: await eligibleStaff(c.env.DB, c.get('tenantId'), ids, false) });
});
