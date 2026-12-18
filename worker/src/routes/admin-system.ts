import { Hono } from 'hono';
import { z } from 'zod';
import type { AppEnv } from '../env';
import { body, badRequest, notFound, conflict, forbidden, paginate, isUniqueViolation } from '../lib/http';
import { auditStatement, DEFAULT_SETTINGS, journalStatements, loadSettings, newId, nowMs, randomToken } from '../lib/db';
import { actorOf, hashPassword, requirePerm, validatePasswordStrength } from '../lib/auth';
import { DEFAULT_TEMPLATES, SMS_EVENTS, renderTemplate, smsSegments, enqueue, processOutbox } from '../services/notify';
import { authUrl, calendarConfigured, encryptToken, exchangeCode } from '../services/gcal';
import { colomboToUtcMs, utcMsToColombo } from '../../../shared/domain/time';
import { dr, cr } from '../../../shared/domain/accounting';
import type { Role } from '../../../shared/domain/permissions';

export const system = new Hono<AppEnv>();
const dateRe = /^\d{4}-\d{2}-\d{2}$/;
const slug = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || newId('x');

// ── Catalog ────────────────────────────────────────────────────────────
system.get('/catalog', requirePerm('pos.checkout', 'appointments.manage', 'catalog.manage'), async (c) => {
  const t = c.get('tenantId');
  const db = c.env.DB;
  const [cats, services, prices, staffServices, products] = await db.batch([
    db.prepare('SELECT * FROM service_categories WHERE tenant_id = ? ORDER BY sort_order, name_en').bind(t),
    db.prepare('SELECT * FROM services WHERE tenant_id = ? ORDER BY sort_order, name_en').bind(t),
    db.prepare('SELECT p.*, s.display_name AS staff_name FROM staff_service_prices p LEFT JOIN staff s ON s.id = p.staff_id WHERE p.tenant_id = ? ORDER BY p.effective_from DESC').bind(t),
    db.prepare('SELECT staff_id, service_id FROM staff_services WHERE tenant_id = ?').bind(t),
    db.prepare('SELECT id, sku, name, kind, price_cents, stock_qty, active FROM products WHERE tenant_id = ? ORDER BY name').bind(t),
  ]);
  return c.json({ categories: cats.results, services: services.results, prices: prices.results, staffServices: staffServices.results, products: products.results });
});

const serviceSchema = z.object({
  categoryId: z.string(),
  nameEn: z.string().min(2).max(100),
  nameSi: z.string().min(1).max(100),
  shortDescEn: z.string().max(300).default(''),
  shortDescSi: z.string().max(300).default(''),
  descEn: z.string().max(3000).default(''),
  descSi: z.string().max(3000).default(''),
  durationMinutes: z.number().int().min(10).max(480),
  bufferMinutes: z.number().int().min(0).max(120).default(0),
  basePriceCents: z.number().int().min(0),
  imageUrl: z.string().max(500).default(''),
  featured: z.boolean().default(false),
  bookableOnline: z.boolean().default(true),
  active: z.boolean().default(true),
  sortOrder: z.number().int().default(0),
});

system.post('/catalog/services', requirePerm('catalog.manage'), async (c) => {
  const a = actorOf(c);
  const b = await body(c, serviceSchema);
  const id = newId('svc');
  const now = nowMs();
  try {
    await c.env.DB.batch([
      c.env.DB.prepare('INSERT INTO services (id, tenant_id, category_id, slug, name_en, name_si, short_desc_en, short_desc_si, desc_en, desc_si, base_duration_minutes, buffer_minutes, base_price_cents, image_url, featured, bookable_online, active, sort_order) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').bind(id, a.tenantId, b.categoryId, slug(b.nameEn), b.nameEn, b.nameSi, b.shortDescEn, b.shortDescSi, b.descEn, b.descSi, b.durationMinutes, b.bufferMinutes, b.basePriceCents, b.imageUrl, b.featured ? 1 : 0, b.bookableOnline ? 1 : 0, b.active ? 1 : 0, b.sortOrder),
      c.env.DB.prepare("INSERT INTO staff_service_prices (id, tenant_id, kind, service_id, price_cents, duration_minutes, effective_from, label, created_by, created_at) VALUES (?,?,'standard',?,?,?,?,?,?,?)").bind(newId('prc'), a.tenantId, id, b.basePriceCents, b.durationMinutes, now, 'Initial price', a.id, now),
      auditStatement(c.env.DB, a.tenantId, a, 'service.create', 'service', id, undefined, b),
    ]);
  } catch (err) {
    if (isUniqueViolation(err)) throw conflict('A service with this name already exists');
    throw err;
  }
  return c.json({ id }, 201);
});

system.patch('/catalog/services/:id', requirePerm('catalog.manage'), async (c) => {
  const a = actorOf(c);
  const b = await body(c, serviceSchema.partial());
  const before = await c.env.DB.prepare('SELECT * FROM services WHERE id = ? AND tenant_id = ?').bind(c.req.param('id'), a.tenantId).first<Record<string, unknown>>();
  if (!before) throw notFound();
  if (b.basePriceCents !== undefined && b.basePriceCents !== before.base_price_cents && !a.permissions.has('pricing.manage')) throw forbidden('Only the owner/manager can change prices');
  const map: Record<string, string> = { categoryId: 'category_id', nameEn: 'name_en', nameSi: 'name_si', shortDescEn: 'short_desc_en', shortDescSi: 'short_desc_si', descEn: 'desc_en', descSi: 'desc_si', durationMinutes: 'base_duration_minutes', bufferMinutes: 'buffer_minutes', imageUrl: 'image_url', featured: 'featured', bookableOnline: 'bookable_online', active: 'active', sortOrder: 'sort_order' };
  const sets: string[] = [];
  const vals: unknown[] = [];
  for (const [k, col] of Object.entries(map)) {
    const v = (b as Record<string, unknown>)[k];
    if (v !== undefined) {
      sets.push(`${col} = ?`);
      vals.push(typeof v === 'boolean' ? (v ? 1 : 0) : v);
    }
  }
  const stmts: D1PreparedStatement[] = [];
  if (sets.length) stmts.push(c.env.DB.prepare(`UPDATE services SET ${sets.join(', ')} WHERE id = ? AND tenant_id = ?`).bind(...vals, c.req.param('id'), a.tenantId));
  if (b.basePriceCents !== undefined && b.basePriceCents !== before.base_price_cents) {
    // Price change = new standard price version effective now; history (and past invoices) unchanged.
    const now = nowMs();
    stmts.push(
      c.env.DB.prepare("UPDATE staff_service_prices SET effective_to = ? WHERE tenant_id = ? AND service_id = ? AND kind = 'standard' AND effective_to IS NULL").bind(now, a.tenantId, c.req.param('id')),
      c.env.DB.prepare("INSERT INTO staff_service_prices (id, tenant_id, kind, service_id, price_cents, duration_minutes, effective_from, label, created_by, created_at) VALUES (?,?,'standard',?,?,?,?,?,?,?)").bind(newId('prc'), a.tenantId, c.req.param('id'), b.basePriceCents, b.durationMinutes ?? before.base_duration_minutes, now, 'Price update', a.id, now),
      c.env.DB.prepare('UPDATE services SET base_price_cents = ? WHERE id = ?').bind(b.basePriceCents, c.req.param('id'))
    );
  }
  stmts.push(auditStatement(c.env.DB, a.tenantId, a, 'service.update', 'service', c.req.param('id'), before, b));
  await c.env.DB.batch(stmts);
  return c.json({ ok: true });
});

system.post('/catalog/categories', requirePerm('catalog.manage'), async (c) => {
  const a = actorOf(c);
  const b = await body(c, z.object({ nameEn: z.string().min(2).max(60), nameSi: z.string().min(1).max(60) }));
  const id = newId('cat');
  await c.env.DB.prepare('INSERT INTO service_categories (id, tenant_id, slug, name_en, name_si) VALUES (?,?,?,?,?)').bind(id, a.tenantId, slug(b.nameEn), b.nameEn, b.nameSi).run();
  return c.json({ id }, 201);
});

system.post('/catalog/prices', requirePerm('pricing.manage'), async (c) => {
  const a = actorOf(c);
  const b = await body(c, z.object({ kind: z.enum(['staff', 'promotion']), serviceId: z.string(), staffId: z.string().nullable().optional(), priceCents: z.number().int().min(0), durationMinutes: z.number().int().min(10).max(480).nullable().optional(), effectiveFrom: z.string().regex(dateRe), effectiveTo: z.string().regex(dateRe).nullable().optional(), label: z.string().max(80).optional() }));
  if (b.kind === 'staff' && !b.staffId) throw badRequest('Choose a stylist');
  const from = colomboToUtcMs(b.effectiveFrom, '00:00');
  const to = b.effectiveTo ? colomboToUtcMs(b.effectiveTo, '00:00') + 86_400_000 : null;
  if (to && to <= from) throw badRequest('End date must be after start date');
  const id = newId('prc');
  const stmts = [];
  if (b.kind === 'staff') stmts.push(c.env.DB.prepare("UPDATE staff_service_prices SET effective_to = ? WHERE tenant_id = ? AND kind = 'staff' AND service_id = ? AND staff_id = ? AND effective_to IS NULL AND effective_from < ?").bind(from, a.tenantId, b.serviceId, b.staffId, from));
  stmts.push(
    c.env.DB.prepare('INSERT INTO staff_service_prices (id, tenant_id, kind, service_id, staff_id, price_cents, duration_minutes, effective_from, effective_to, label, created_by, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)').bind(id, a.tenantId, b.kind, b.serviceId, b.staffId ?? null, b.priceCents, b.durationMinutes ?? null, from, to, b.label ?? null, a.id, nowMs()),
    auditStatement(c.env.DB, a.tenantId, a, 'price.create', 'price', id, undefined, b)
  );
  await c.env.DB.batch(stmts);
  return c.json({ id }, 201);
});

system.post('/catalog/prices/:id/end', requirePerm('pricing.manage'), async (c) => {
  const a = actorOf(c);
  await c.env.DB.batch([
    c.env.DB.prepare("UPDATE staff_service_prices SET effective_to = ? WHERE id = ? AND tenant_id = ? AND kind != 'standard' AND (effective_to IS NULL OR effective_to > ?)").bind(nowMs(), c.req.param('id'), a.tenantId, nowMs()),
    auditStatement(c.env.DB, a.tenantId, a, 'price.end', 'price', c.req.param('id'), undefined, undefined),
  ]);
  return c.json({ ok: true });
});

// ── Staff, shifts, leave, users ────────────────────────────────────────
system.get('/staff', requirePerm('staff.manage', 'appointments.view_all', 'pos.checkout', 'payroll.manage'), async (c) => {
  const a = actorOf(c);
  const db = c.env.DB;
  const rows = (await db.prepare(`SELECT s.*, u.email, (SELECT group_concat(role_id) FROM user_roles WHERE user_id = s.user_id) AS roles, (SELECT group_concat(service_id) FROM staff_services WHERE staff_id = s.id) AS service_ids FROM staff s LEFT JOIN users u ON u.id = s.user_id WHERE s.tenant_id = ? ORDER BY s.active DESC, s.sort_order, s.display_name`).bind(a.tenantId).all<Record<string, unknown>>()).results;
  const shifts = (await db.prepare('SELECT * FROM staff_shifts WHERE tenant_id = ?').bind(a.tenantId).all<Record<string, unknown>>()).results;
  const canSeePay = a.permissions.has('payroll.manage') || a.permissions.has('staff.manage');
  return c.json({
    staff: rows.map((s) => ({ ...s, basic_salary_cents: canSeePay ? s.basic_salary_cents : undefined, serviceIds: String(s.service_ids ?? '').split(',').filter(Boolean), shifts: shifts.filter((x) => x.staff_id === s.id) })),
  });
});

const staffSchema = z.object({
  displayName: z.string().min(2).max(80),
  roleTitleEn: z.string().max(60).default('Stylist'),
  roleTitleSi: z.string().max(60).default('මෝස්තරකරු'),
  bioEn: z.string().max(1500).default(''),
  bioSi: z.string().max(1500).default(''),
  specialties: z.array(z.string().max(40)).max(10).default([]),
  avatarUrl: z.string().max(500).default(''),
  phone: z.string().max(20).optional(),
  basicSalaryCents: z.number().int().min(0).default(0),
  bookableOnline: z.boolean().default(true),
  calendarColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).default('#D0B386'),
  active: z.boolean().default(true),
  serviceIds: z.array(z.string()).default([]),
  sortOrder: z.number().int().default(0),
});

function staffServiceStmts(db: D1Database, tenantId: string, staffId: string, serviceIds: string[]) {
  return [db.prepare('DELETE FROM staff_services WHERE staff_id = ?').bind(staffId), ...serviceIds.map((sid) => db.prepare('INSERT INTO staff_services (tenant_id, staff_id, service_id) VALUES (?,?,?)').bind(tenantId, staffId, sid))];
}

system.post('/staff', requirePerm('staff.manage'), async (c) => {
  const a = actorOf(c);
  const b = await body(c, staffSchema);
  const id = newId('stf');
  const db = c.env.DB;
  const defaultShifts = [1, 2, 3, 4, 5, 6, 0].map((wd) => db.prepare('INSERT INTO staff_shifts (id, tenant_id, staff_id, weekday, start_minute, end_minute, break_start_minute, break_end_minute) VALUES (?,?,?,?,?,?,?,?)').bind(newId('sft'), a.tenantId, id, wd, 9 * 60, 20 * 60, 13 * 60, 14 * 60));
  try {
    await db.batch([
      db.prepare('INSERT INTO staff (id, tenant_id, slug, display_name, role_title_en, role_title_si, bio_en, bio_si, specialties_json, avatar_url, phone, basic_salary_cents, bookable_online, calendar_color, active, sort_order, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').bind(id, a.tenantId, slug(b.displayName), b.displayName, b.roleTitleEn, b.roleTitleSi, b.bioEn, b.bioSi, JSON.stringify(b.specialties), b.avatarUrl, b.phone ?? null, a.permissions.has('payroll.manage') ? b.basicSalaryCents : 0, b.bookableOnline ? 1 : 0, b.calendarColor, b.active ? 1 : 0, b.sortOrder, nowMs()),
      ...staffServiceStmts(db, a.tenantId, id, b.serviceIds),
      ...defaultShifts,
      auditStatement(db, a.tenantId, a, 'staff.create', 'staff', id, undefined, { ...b, basicSalaryCents: undefined }),
    ]);
  } catch (err) {
    if (isUniqueViolation(err)) throw conflict('A staff member with this name already exists');
    throw err;
  }
  return c.json({ id }, 201);
});

system.patch('/staff/:id', requirePerm('staff.manage'), async (c) => {
  const a = actorOf(c);
  const b = await body(c, staffSchema.partial());
  const db = c.env.DB;
  const before = await db.prepare('SELECT * FROM staff WHERE id = ? AND tenant_id = ?').bind(c.req.param('id'), a.tenantId).first<Record<string, unknown>>();
  if (!before) throw notFound();
  if (b.basicSalaryCents !== undefined && b.basicSalaryCents !== before.basic_salary_cents && !a.permissions.has('payroll.approve')) throw forbidden('Only the owner can change salaries');
  const map: Record<string, string> = { displayName: 'display_name', roleTitleEn: 'role_title_en', roleTitleSi: 'role_title_si', bioEn: 'bio_en', bioSi: 'bio_si', avatarUrl: 'avatar_url', phone: 'phone', basicSalaryCents: 'basic_salary_cents', bookableOnline: 'bookable_online', calendarColor: 'calendar_color', active: 'active', sortOrder: 'sort_order' };
  const sets: string[] = [];
  const vals: unknown[] = [];
  for (const [k, col] of Object.entries(map)) {
    const v = (b as Record<string, unknown>)[k];
    if (v !== undefined) {
      sets.push(`${col} = ?`);
      vals.push(typeof v === 'boolean' ? (v ? 1 : 0) : v);
    }
  }
  if (b.specialties) {
    sets.push('specialties_json = ?');
    vals.push(JSON.stringify(b.specialties));
  }
  const stmts: D1PreparedStatement[] = [];
  if (sets.length) stmts.push(db.prepare(`UPDATE staff SET ${sets.join(', ')} WHERE id = ? AND tenant_id = ?`).bind(...vals, c.req.param('id'), a.tenantId));
  if (b.serviceIds) stmts.push(...staffServiceStmts(db, a.tenantId, c.req.param('id'), b.serviceIds as string[]));
  stmts.push(auditStatement(db, a.tenantId, a, 'staff.update', 'staff', c.req.param('id'), { ...before, basic_salary_cents: undefined }, { ...b, basicSalaryCents: b.basicSalaryCents !== undefined ? 'changed' : undefined }));
  await db.batch(stmts);
  return c.json({ ok: true });
});

system.put('/staff/:id/shifts', requirePerm('staff.manage'), async (c) => {
  const a = actorOf(c);
  const b = await body(c, z.object({ shifts: z.array(z.object({ weekday: z.number().int().min(0).max(6), startMinute: z.number().int().min(0).max(1440), endMinute: z.number().int().min(0).max(1440), breakStartMinute: z.number().int().nullable().optional(), breakEndMinute: z.number().int().nullable().optional() })).max(7) }));
  for (const s of b.shifts) if (s.endMinute <= s.startMinute) throw badRequest('Shift end must be after start');
  const db = c.env.DB;
  const id = c.req.param('id');
  await db.batch([
    db.prepare('DELETE FROM staff_shifts WHERE staff_id = ? AND tenant_id = ?').bind(id, a.tenantId),
    ...b.shifts.map((s) => db.prepare('INSERT INTO staff_shifts (id, tenant_id, staff_id, weekday, start_minute, end_minute, break_start_minute, break_end_minute) VALUES (?,?,?,?,?,?,?,?)').bind(newId('sft'), a.tenantId, id, s.weekday, s.startMinute, s.endMinute, s.breakStartMinute ?? null, s.breakEndMinute ?? null)),
    auditStatement(db, a.tenantId, a, 'staff.shifts', 'staff', id, undefined, b),
  ]);
  return c.json({ ok: true });
});

system.get('/leaves', requirePerm('staff.manage', 'self.attendance'), async (c) => {
  const a = actorOf(c);
  const own = !a.permissions.has('staff.manage');
  const rows = (await c.env.DB.prepare(`SELECT l.*, s.display_name AS staff_name FROM staff_leaves l JOIN staff s ON s.id = l.staff_id WHERE l.tenant_id = ? AND l.end_at > ? ${own ? 'AND l.staff_id = ?' : ''} ORDER BY l.start_at`).bind(a.tenantId, nowMs() - 30 * 86_400_000, ...(own ? [a.staffId] : [])).all()).results;
  return c.json({ leaves: rows });
});

system.post('/leaves', requirePerm('staff.manage', 'self.attendance'), async (c) => {
  const a = actorOf(c);
  const b = await body(c, z.object({ staffId: z.string().optional(), startDate: z.string().regex(dateRe), startTime: z.string().regex(/^\d{2}:\d{2}$/).default('00:00'), endDate: z.string().regex(dateRe), endTime: z.string().regex(/^\d{2}:\d{2}$/).default('23:59'), kind: z.enum(['leave', 'holiday', 'break']).default('leave'), reason: z.string().max(200).optional() }));
  const manager = a.permissions.has('staff.manage');
  const staffId = manager ? b.staffId : a.staffId;
  if (!staffId) throw badRequest('Choose a staff member');
  const start = colomboToUtcMs(b.startDate, b.startTime);
  const end = colomboToUtcMs(b.endDate, b.endTime);
  if (end <= start) throw badRequest('End must be after start');
  const id = newId('lv');
  await c.env.DB.batch([
    c.env.DB.prepare('INSERT INTO staff_leaves (id, tenant_id, staff_id, start_at, end_at, kind, reason, status, created_at) VALUES (?,?,?,?,?,?,?,?,?)').bind(id, a.tenantId, staffId, start, end, b.kind, b.reason ?? null, manager ? 'approved' : 'requested', nowMs()),
    auditStatement(c.env.DB, a.tenantId, a, 'leave.create', 'leave', id, undefined, b),
  ]);
  const clash = await c.env.DB.prepare("SELECT COUNT(*) AS n FROM appointments WHERE tenant_id = ? AND primary_staff_id = ? AND status IN ('pending','confirmed','checked_in') AND start_at < ? AND end_at > ?").bind(a.tenantId, staffId, end, start).first<{ n: number }>();
  return c.json({ id, conflictingAppointments: clash?.n ?? 0 }, 201);
});

system.post('/leaves/:id/decision', requirePerm('staff.manage'), async (c) => {
  const a = actorOf(c);
  const b = await body(c, z.object({ status: z.enum(['approved', 'rejected']) }));
  await c.env.DB.batch([c.env.DB.prepare('UPDATE staff_leaves SET status = ? WHERE id = ? AND tenant_id = ?').bind(b.status, c.req.param('id'), a.tenantId), auditStatement(c.env.DB, a.tenantId, a, `leave.${b.status}`, 'leave', c.req.param('id'), undefined, undefined)]);
  return c.json({ ok: true });
});

system.post('/users', requirePerm('users.manage'), async (c) => {
  const a = actorOf(c);
  const b = await body(c, z.object({ email: z.string().email(), displayName: z.string().min(2).max(80), roles: z.array(z.enum(['owner', 'manager', 'receptionist', 'cashier', 'stylist', 'accountant'])).min(1), staffId: z.string().nullable().optional(), temporaryPassword: z.string().optional() }));
  const pw = b.temporaryPassword ?? `${randomToken(9)}9a`;
  const weak = validatePasswordStrength(pw);
  if (weak) throw badRequest(weak);
  const id = newId('usr');
  const db = c.env.DB;
  try {
    await db.batch([
      db.prepare('INSERT INTO users (id, tenant_id, email, display_name, password_hash, created_at) VALUES (?,?,?,?,?,?)').bind(id, a.tenantId, b.email.toLowerCase(), b.displayName, await hashPassword(pw), nowMs()),
      ...b.roles.map((r) => db.prepare('INSERT INTO user_roles (user_id, role_id) VALUES (?,?)').bind(id, r)),
      ...(b.staffId ? [db.prepare('UPDATE staff SET user_id = ? WHERE id = ? AND tenant_id = ?').bind(id, b.staffId, a.tenantId)] : []),
      auditStatement(db, a.tenantId, a, 'user.create', 'user', id, undefined, { email: b.email, roles: b.roles }),
    ]);
  } catch (err) {
    if (isUniqueViolation(err)) throw conflict('A user with this email already exists');
    throw err;
  }
  return c.json({ id, temporaryPassword: pw }, 201);
});

system.get('/users', requirePerm('users.manage'), async (c) => {
  const rows = (await c.env.DB.prepare('SELECT u.id, u.email, u.display_name, u.active, u.created_at, (SELECT group_concat(role_id) FROM user_roles WHERE user_id = u.id) AS roles, (SELECT display_name FROM staff WHERE user_id = u.id) AS staff_name FROM users u WHERE u.tenant_id = ? ORDER BY u.display_name').bind(c.get('tenantId')).all()).results;
  return c.json({ users: rows });
});

system.patch('/users/:id', requirePerm('users.manage'), async (c) => {
  const a = actorOf(c);
  const b = await body(c, z.object({ active: z.boolean().optional(), roles: z.array(z.enum(['owner', 'manager', 'receptionist', 'cashier', 'stylist', 'accountant'])).min(1).optional() }));
  if (c.req.param('id') === a.id && (b.active === false || (b.roles && !b.roles.includes('owner')))) throw badRequest('You cannot remove your own owner access');
  const db = c.env.DB;
  const stmts: D1PreparedStatement[] = [];
  if (b.active !== undefined) {
    stmts.push(db.prepare('UPDATE users SET active = ? WHERE id = ? AND tenant_id = ?').bind(b.active ? 1 : 0, c.req.param('id'), a.tenantId));
    if (!b.active) stmts.push(db.prepare('UPDATE sessions SET revoked_at = ? WHERE subject_id = ? AND revoked_at IS NULL').bind(nowMs(), c.req.param('id')));
  }
  if (b.roles) stmts.push(db.prepare('DELETE FROM user_roles WHERE user_id = ?').bind(c.req.param('id')), ...b.roles.map((r: Role) => db.prepare('INSERT INTO user_roles (user_id, role_id) VALUES (?,?)').bind(c.req.param('id'), r)));
  stmts.push(auditStatement(db, a.tenantId, a, 'user.update', 'user', c.req.param('id'), undefined, b));
  await db.batch(stmts);
  return c.json({ ok: true });
});

// ── SMS ────────────────────────────────────────────────────────────────
system.get('/sms/templates', requirePerm('sms.manage'), async (c) => {
  const rows = (await c.env.DB.prepare('SELECT event, body, enabled FROM sms_templates WHERE tenant_id = ?').bind(c.get('tenantId')).all<{ event: string; body: string; enabled: number }>()).results;
  const settings = await loadSettings(c.env.DB, c.get('tenantId'));
  return c.json({
    providerConfigured: Boolean(c.env.TEXTLK_API_TOKEN),
    senderId: c.env.TEXTLK_SENDER_ID || 'FIVESEASONS',
    testMode: settings.smsTestMode,
    templates: SMS_EVENTS.map((e) => {
      const r = rows.find((x) => x.event === e);
      return { event: e, body: r?.body ?? DEFAULT_TEMPLATES[e], enabled: r ? r.enabled === 1 : true, segments: smsSegments(r?.body ?? DEFAULT_TEMPLATES[e]) };
    }),
  });
});

system.put('/sms/templates/:event', requirePerm('sms.manage'), async (c) => {
  const a = actorOf(c);
  const ev = c.req.param('event');
  if (!SMS_EVENTS.includes(ev as (typeof SMS_EVENTS)[number])) throw badRequest('Unknown event');
  const b = await body(c, z.object({ body: z.string().min(5).max(640), enabled: z.boolean() }));
  if (ev === 'otp' && !b.body.includes('{code}')) throw badRequest('The OTP template must contain {code}');
  await c.env.DB.batch([
    c.env.DB.prepare('INSERT INTO sms_templates (tenant_id, event, body, enabled, updated_at) VALUES (?,?,?,?,?) ON CONFLICT(tenant_id, event) DO UPDATE SET body = excluded.body, enabled = excluded.enabled, updated_at = excluded.updated_at').bind(a.tenantId, ev, b.body, b.enabled ? 1 : 0, nowMs()),
    auditStatement(c.env.DB, a.tenantId, a, 'sms.template', 'sms_template', ev, undefined, b),
  ]);
  return c.json({ ok: true, preview: renderTemplate(b.body, { name: 'Kasun', ref: 'FS-261218-AB12', staff: 'Sachindra', date: '2026-12-20', time: '10:00', code: '123456', bill: 'Rs. 5,000', discount: 'Rs. 500', total: 'Rs. 4,500', paid: 'Rs. 5,000', change: 'Rs. 500', outstanding: 'Rs. 0', points: 450, balance: 950, value: 'Rs. 95', link: 'https://…', site: 'https://…' }) });
});

system.get('/sms/logs', requirePerm('sms.manage'), async (c) => {
  const { limit, offset } = paginate(c);
  const rows = (await c.env.DB.prepare('SELECT id, recipient, event, message, segments, status, provider_uid, provider_response, created_at FROM sms_logs WHERE tenant_id = ? ORDER BY created_at DESC LIMIT ? OFFSET ?').bind(c.get('tenantId'), limit, offset).all()).results;
  const outbox = (await c.env.DB.prepare("SELECT id, channel, event, status, attempts, last_error, next_attempt_at, created_at FROM notification_outbox WHERE tenant_id = ? AND status IN ('queued','failed','processing') ORDER BY next_attempt_at LIMIT 100").bind(c.get('tenantId')).all()).results;
  return c.json({ logs: rows, outbox });
});

system.post('/sms/test', requirePerm('sms.manage'), async (c) => {
  const a = actorOf(c);
  const b = await body(c, z.object({ phone: z.string(), message: z.string().min(2).max(300) }));
  const { normalizePhone } = await import('../lib/db');
  const to = normalizePhone(b.phone);
  if (!to) throw badRequest('Invalid mobile number');
  const key = `test:${newId('t')}`;
  await c.env.DB.batch([enqueue(c.env.DB, a.tenantId, { channel: 'sms', event: 'promotion', dedupeKey: key, payload: { to, vars: { message: b.message } } })]);
  const row = await c.env.DB.prepare('SELECT id FROM notification_outbox WHERE dedupe_key = ?').bind(key).first<{ id: string }>();
  const out = await processOutbox(c.env, 1, row ? [row.id] : []);
  return c.json(out);
});

system.post('/outbox/:id/retry', requirePerm('sms.manage', 'calendar.manage'), async (c) => {
  await c.env.DB.prepare("UPDATE notification_outbox SET status = 'queued', next_attempt_at = ?, attempts = 0 WHERE id = ? AND tenant_id = ? AND status = 'failed'").bind(nowMs(), c.req.param('id'), c.get('tenantId')).run();
  return c.json(await processOutbox(c.env, 1, [c.req.param('id')]));
});

// ── Google Calendar ────────────────────────────────────────────────────
system.get('/calendar/connections', requirePerm('calendar.manage'), async (c) => {
  const rows = (await c.env.DB.prepare('SELECT c.id, c.staff_id, s.display_name AS staff_name, c.google_calendar_id, c.account_email, c.status, c.import_busy, c.last_error, c.last_sync_at, c.created_at FROM calendar_connections c LEFT JOIN staff s ON s.id = c.staff_id WHERE c.tenant_id = ? ORDER BY c.created_at').bind(c.get('tenantId')).all()).results;
  return c.json({ configured: calendarConfigured(c.env), connections: rows });
});

system.post('/calendar/connect', requirePerm('calendar.manage'), async (c) => {
  const a = actorOf(c);
  if (!calendarConfigured(c.env)) throw conflict('Google Calendar is not configured yet (GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET / TOKEN_ENC_KEY secrets). See docs/GOOGLE_CALENDAR_SETUP.md', 'not_configured');
  const b = await body(c, z.object({ staffId: z.string().nullable().optional() }));
  const state = randomToken(24);
  await c.env.DB.prepare('INSERT INTO oauth_states (state, tenant_id, staff_id, user_id, expires_at) VALUES (?,?,?,?,?)').bind(state, a.tenantId, b.staffId ?? null, a.id, nowMs() + 10 * 60_000).run();
  const redirect = `${new URL(c.req.url).origin}/api/v1/oauth/google/callback`;
  return c.json({ url: authUrl(c.env, state, redirect) });
});

system.post('/calendar/connections/:id', requirePerm('calendar.manage'), async (c) => {
  const a = actorOf(c);
  const b = await body(c, z.object({ importBusy: z.boolean().optional(), disconnect: z.boolean().optional() }));
  const stmts = [];
  if (b.importBusy !== undefined) stmts.push(c.env.DB.prepare('UPDATE calendar_connections SET import_busy = ? WHERE id = ? AND tenant_id = ?').bind(b.importBusy ? 1 : 0, c.req.param('id'), a.tenantId));
  if (b.disconnect) stmts.push(c.env.DB.prepare("UPDATE calendar_connections SET status = 'disconnected', access_token_enc = NULL, refresh_token_enc = NULL WHERE id = ? AND tenant_id = ?").bind(c.req.param('id'), a.tenantId), c.env.DB.prepare('DELETE FROM external_busy_blocks WHERE connection_id = ?').bind(c.req.param('id')));
  stmts.push(auditStatement(c.env.DB, a.tenantId, a, 'calendar.update', 'calendar_connection', c.req.param('id'), undefined, b));
  await c.env.DB.batch(stmts);
  return c.json({ ok: true });
});

export const oauthCallback = new Hono<AppEnv>();
oauthCallback.get('/oauth/google/callback', async (c) => {
  const state = c.req.query('state') ?? '';
  const code = c.req.query('code');
  const st = await c.env.DB.prepare('SELECT * FROM oauth_states WHERE state = ? AND expires_at > ?').bind(state, nowMs()).first<{ tenant_id: string; staff_id: string | null; user_id: string }>();
  await c.env.DB.prepare('DELETE FROM oauth_states WHERE state = ?').bind(state).run();
  if (!st || !code || !calendarConfigured(c.env)) return c.redirect('/admin/settings?calendar=error');
  try {
    const redirect = `${new URL(c.req.url).origin}/api/v1/oauth/google/callback`;
    const tok = await exchangeCode(c.env, code, redirect);
    await c.env.DB.batch([
      c.env.DB.prepare("INSERT INTO calendar_connections (id, tenant_id, staff_id, google_calendar_id, account_email, access_token_enc, refresh_token_enc, token_expires_at, status, created_at) VALUES (?,?,?, 'primary', ?, ?, ?, ?, 'connected', ?)").bind(newId('cal'), st.tenant_id, st.staff_id, tok.email, await encryptToken(c.env, tok.access_token), tok.refresh_token ? await encryptToken(c.env, tok.refresh_token) : null, nowMs() + tok.expires_in * 1000, nowMs()),
      auditStatement(c.env.DB, st.tenant_id, null, 'calendar.connect', 'calendar_connection', null, undefined, { staffId: st.staff_id, email: tok.email }),
    ]);
    return c.redirect('/admin/settings?calendar=connected');
  } catch {
    return c.redirect('/admin/settings?calendar=error');
  }
});

// ── Website CMS & media ────────────────────────────────────────────────
system.get('/cms', requirePerm('cms.manage'), async (c) => {
  const rows = (await c.env.DB.prepare('SELECT key, value_json, updated_at FROM website_content WHERE tenant_id = ?').bind(c.get('tenantId')).all<{ key: string; value_json: string; updated_at: number }>()).results;
  return c.json({ content: Object.fromEntries(rows.map((r) => [r.key, JSON.parse(r.value_json)])) });
});

const httpsUrl = z.string().max(500).refine((u) => u === '' || u.startsWith('/') || /^https:\/\//.test(u), 'Must be an https:// link or a site path');
const cmsPublicSchema = z
  .object({
    tagline: z.object({ en: z.string().max(200), si: z.string().max(200) }).optional(),
    heroHeadline: z.object({ en: z.string().max(120), si: z.string().max(120) }).optional(),
    heroImages: z.array(httpsUrl).max(6).optional(),
    logoUrl: httpsUrl.optional(),
    openingHoursNote: z.string().max(200).optional(),
    bookingPolicy: z.string().max(4000).optional(),
    social: z.object({ facebook: httpsUrl.optional(), instagram: httpsUrl.optional(), tiktok: httpsUrl.optional(), whatsapp: z.string().max(20).optional() }).partial().optional(),
    verifiedContact: z.object({ addressLine: z.string().max(200), servingArea: z.string().max(100), phoneDisplay: z.string().max(30), whatsappE164: z.string().max(20), email: z.string().max(120), messengerHandle: z.string().max(100), googleMapsQuery: z.string().max(200) }).partial().optional(),
    seo: z.object({ title: z.string().max(70), description: z.string().max(160) }).partial().optional(),
    offers: z.array(z.record(z.unknown())).max(20).optional(),
    faqs: z.array(z.object({ id: z.string(), question: z.object({ en: z.string().max(300), si: z.string().max(300) }), answer: z.object({ en: z.string().max(2000), si: z.string().max(2000) }) })).max(40).optional(),
    gallery: z.array(z.object({ id: z.string(), title: z.string().max(100), category: z.string().max(30), imageUrl: httpsUrl, isConceptual: z.boolean(), caption: z.string().max(300) })).max(60).optional(),
  })
  .strict();

system.put('/cms/public', requirePerm('cms.manage'), async (c) => {
  const a = actorOf(c);
  const patch = await body(c, cmsPublicSchema);
  const cur = await c.env.DB.prepare("SELECT value_json FROM website_content WHERE tenant_id = ? AND key = 'public'").bind(a.tenantId).first<{ value_json: string }>();
  const before = cur ? JSON.parse(cur.value_json) : {};
  const next = { ...before, ...patch, verifiedContact: { ...(before.verifiedContact ?? {}), ...(patch.verifiedContact ?? {}) } };
  await c.env.DB.batch([
    c.env.DB.prepare("INSERT INTO website_content (tenant_id, key, value_json, updated_at, updated_by) VALUES (?, 'public', ?, ?, ?) ON CONFLICT(tenant_id, key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at, updated_by = excluded.updated_by").bind(a.tenantId, JSON.stringify(next), nowMs(), a.id),
    auditStatement(c.env.DB, a.tenantId, a, 'cms.update', 'website_content', 'public', undefined, Object.keys(patch)),
  ]);
  return c.json({ ok: true });
});

const ALLOWED_IMAGE = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/avif']);
system.post('/media', requirePerm('cms.manage', 'expenses.manage'), async (c) => {
  const a = actorOf(c);
  if (!c.env.MEDIA_BUCKET) throw conflict('Media storage (R2) is not configured', 'not_configured');
  const form = await c.req.formData();
  const file = form.get('file');
  const visibility = form.get('visibility') === 'private' ? 'private' : 'public';
  if (!(file instanceof File)) throw badRequest('Attach a file');
  if (file.size > 5 * 1024 * 1024) throw badRequest('Maximum file size is 5 MB');
  const isPdf = file.type === 'application/pdf';
  if (!ALLOWED_IMAGE.has(file.type) && !(isPdf && visibility === 'private')) throw badRequest('Only JPG, PNG, WebP or AVIF images (PDF receipts as private)');
  const buf = new Uint8Array(await file.arrayBuffer());
  const magicOk = isPdf ? buf[0] === 0x25 && buf[1] === 0x50 : (buf[0] === 0xff && buf[1] === 0xd8) || (buf[0] === 0x89 && buf[1] === 0x50) || (buf[8] === 0x57 && buf[9] === 0x45) || (buf[4] === 0x66 && buf[5] === 0x74);
  if (!magicOk) throw badRequest('File content does not match its type');
  const id = newId('med');
  const ext = file.type.split('/')[1];
  const key = `${a.tenantId}/${visibility}/${id}.${ext}`;
  await c.env.MEDIA_BUCKET.put(key, buf, { httpMetadata: { contentType: file.type, cacheControl: visibility === 'public' ? 'public, max-age=31536000, immutable' : 'private, no-store' } });
  await c.env.DB.prepare('INSERT INTO media_assets (id, tenant_id, r2_key, content_type, size_bytes, visibility, label, uploaded_by, created_at) VALUES (?,?,?,?,?,?,?,?,?)').bind(id, a.tenantId, key, file.type, file.size, visibility, String(form.get('label') ?? '').slice(0, 100), a.id, nowMs()).run();
  return c.json({ id, url: visibility === 'public' ? `/media/${id}` : `/api/v1/admin/media/${id}` }, 201);
});

system.get('/media', requirePerm('cms.manage'), async (c) => {
  const rows = (await c.env.DB.prepare("SELECT id, content_type, size_bytes, visibility, label, created_at FROM media_assets WHERE tenant_id = ? ORDER BY created_at DESC LIMIT 200").bind(c.get('tenantId')).all<{ id: string; visibility: string }>()).results;
  return c.json({ media: rows.map((m) => ({ ...m, url: m.visibility === 'public' ? `/media/${m.id}` : `/api/v1/admin/media/${m.id}` })) });
});

system.get('/media/:id', requirePerm('cms.manage', 'expenses.manage', 'accounting.view'), async (c) => {
  if (!c.env.MEDIA_BUCKET) throw notFound();
  const m = await c.env.DB.prepare('SELECT r2_key, content_type FROM media_assets WHERE id = ? AND tenant_id = ?').bind(c.req.param('id'), c.get('tenantId')).first<{ r2_key: string; content_type: string }>();
  if (!m) throw notFound();
  const obj = await c.env.MEDIA_BUCKET.get(m.r2_key);
  if (!obj) throw notFound();
  return new Response(obj.body, { headers: { 'Content-Type': m.content_type, 'Cache-Control': 'private, no-store' } });
});

// ── Settings ───────────────────────────────────────────────────────────
system.get('/settings', requirePerm('settings.manage', 'commission.manage'), async (c) => c.json({ settings: await loadSettings(c.env.DB, c.get('tenantId')), defaults: DEFAULT_SETTINGS }));

const settingsSchema = z
  .object({
    slotIntervalMinutes: z.number().int().refine((v) => [15, 20, 30, 45, 60, 90, 120].includes(v)),
    unitMinutes: z.number().int().refine((v) => [5, 10, 15, 30].includes(v)),
    holdTtlMinutes: z.number().int().min(2).max(30),
    minLeadMinutes: z.number().int().min(0).max(1440),
    maxAdvanceDays: z.number().int().min(1).max(365),
    commissionBasis: z.enum(['original_price', 'net_after_discount', 'collected']),
    taxBps: z.number().int().min(0).max(5000),
    loyalty: z.object({ earnRupeesPerPoint: z.number().positive().max(10_000), pointsPerRupee: z.number().positive().max(1000), minRedeemPoints: z.number().int().min(0), maxRedeemBps: z.number().int().min(0).max(10_000), expiryDays: z.number().int().min(1).max(3650).nullable() }),
    statutory: z.array(z.object({ code: z.string(), label: z.string(), bps: z.number().int().min(0).max(5000), enabled: z.boolean(), verified: z.boolean() })),
    reminder24h: z.boolean(),
    reminder1h: z.boolean(),
    smsTestMode: z.boolean(),
    modules: z.object({ inventory: z.boolean(), loyalty: z.boolean(), sms: z.boolean(), googleCalendar: z.boolean() }),
    manualDiscountMaxBps: z.number().int().min(0).max(10_000),
    cancellationCutoffHours: z.number().int().min(0).max(72),
  })
  .partial();

system.put('/settings', requirePerm('settings.manage'), async (c) => {
  const a = actorOf(c);
  const b = await body(c, settingsSchema);
  if (b.unitMinutes !== undefined) {
    const live = await c.env.DB.prepare('SELECT COUNT(*) AS n FROM staff_slot_reservations WHERE tenant_id = ?').bind(a.tenantId).first<{ n: number }>();
    if ((live?.n ?? 0) > 0 && b.unitMinutes !== (await loadSettings(c.env.DB, a.tenantId)).unitMinutes) throw conflict('The reservation unit cannot change while bookings exist (it would weaken the double-booking guard)', 'unit_locked');
  }
  if (b.statutory?.some((s) => s.enabled && !s.verified)) throw badRequest('Mark statutory deductions as verified (checked against current Sri Lankan rules) before enabling them');
  const before = await loadSettings(c.env.DB, a.tenantId);
  const now = nowMs();
  await c.env.DB.batch([
    ...Object.entries(b).map(([k, v]) => c.env.DB.prepare('INSERT INTO settings (tenant_id, key, value_json, updated_at, updated_by) VALUES (?,?,?,?,?) ON CONFLICT(tenant_id, key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at, updated_by = excluded.updated_by').bind(a.tenantId, k, JSON.stringify(v), now, a.id)),
    auditStatement(c.env.DB, a.tenantId, a, 'settings.update', 'settings', null, Object.fromEntries(Object.keys(b).map((k) => [k, (before as unknown as Record<string, unknown>)[k]])), b),
  ]);
  return c.json({ settings: await loadSettings(c.env.DB, a.tenantId) });
});

system.get('/audit', requirePerm('audit.view'), async (c) => {
  const { limit, offset } = paginate(c, 200);
  const entity = c.req.query('entityType');
  const rows = (await c.env.DB.prepare(`SELECT id, actor_label, action, entity_type, entity_id, before_json, after_json, ip, at FROM audit_logs WHERE tenant_id = ? ${entity ? 'AND entity_type = ?' : ''} ORDER BY at DESC LIMIT ? OFFSET ?`).bind(c.get('tenantId'), ...(entity ? [entity] : []), limit + 1, offset).all()).results;
  return c.json({ logs: rows.slice(0, limit), hasMore: rows.length > limit });
});

system.get('/system/health', requirePerm('settings.manage'), async (c) => {
  const jobs = (await c.env.DB.prepare('SELECT * FROM scheduled_jobs').all()).results;
  const outbox = (await c.env.DB.prepare('SELECT channel, status, COUNT(*) AS n FROM notification_outbox WHERE tenant_id = ? GROUP BY channel, status').bind(c.get('tenantId')).all()).results;
  return c.json({ environment: c.env.ENVIRONMENT, jobs, outbox, integrations: { sms: Boolean(c.env.TEXTLK_API_TOKEN), googleCalendar: calendarConfigured(c.env), turnstile: Boolean(c.env.TURNSTILE_SECRET), r2: Boolean(c.env.MEDIA_BUCKET) } });
});

// ── Inventory (optional module) ────────────────────────────────────────
const inventoryOn = async (c: { env: AppEnv['Bindings']; get: (k: 'tenantId') => string }) => {
  const s = await loadSettings(c.env.DB, c.get('tenantId'));
  if (!s.modules.inventory) throw conflict('Inventory module is disabled (Settings → Modules)', 'module_disabled');
};

system.get('/inventory/products', requirePerm('inventory.manage', 'pos.checkout'), async (c) => {
  const rows = (await c.env.DB.prepare('SELECT p.*, s.name AS supplier_name FROM products p LEFT JOIN suppliers s ON s.id = p.supplier_id WHERE p.tenant_id = ? ORDER BY p.name').bind(c.get('tenantId')).all()).results;
  return c.json({ products: rows });
});

system.post('/inventory/products', requirePerm('inventory.manage'), async (c) => {
  await inventoryOn(c);
  const a = actorOf(c);
  const b = await body(c, z.object({ sku: z.string().min(1).max(40), name: z.string().min(2).max(120), kind: z.enum(['retail', 'consumable']), priceCents: z.number().int().min(0), costCents: z.number().int().min(0), reorderLevel: z.number().int().min(0).default(0), supplierId: z.string().nullable().optional(), expiryDate: z.string().regex(dateRe).nullable().optional() }));
  const id = newId('prd');
  try {
    await c.env.DB.batch([c.env.DB.prepare('INSERT INTO products (id, tenant_id, sku, name, kind, price_cents, cost_cents, reorder_level, supplier_id, expiry_date) VALUES (?,?,?,?,?,?,?,?,?,?)').bind(id, a.tenantId, b.sku, b.name, b.kind, b.priceCents, b.costCents, b.reorderLevel, b.supplierId ?? null, b.expiryDate ?? null), auditStatement(c.env.DB, a.tenantId, a, 'product.create', 'product', id, undefined, b)]);
  } catch (err) {
    if (isUniqueViolation(err)) throw conflict('SKU already exists');
    throw err;
  }
  return c.json({ id }, 201);
});

system.post('/inventory/movements', requirePerm('inventory.manage'), async (c) => {
  await inventoryOn(c);
  const a = actorOf(c);
  const b = await body(c, z.object({ productId: z.string(), qtyDelta: z.number().int().refine((v) => v !== 0), reason: z.enum(['purchase', 'adjustment', 'consumption', 'return']), unitCostCents: z.number().int().min(0).optional(), paidFrom: z.enum(['cash', 'card', 'bank_transfer']).optional(), note: z.string().max(200).optional() }));
  const p = await c.env.DB.prepare('SELECT stock_qty, cost_cents, name FROM products WHERE id = ? AND tenant_id = ?').bind(b.productId, a.tenantId).first<{ stock_qty: number; cost_cents: number; name: string }>();
  if (!p) throw notFound();
  if (p.stock_qty + b.qtyDelta < 0) throw conflict('Stock cannot go below zero');
  const id = newId('mov');
  const now = nowMs();
  const cost = b.unitCostCents ?? p.cost_cents;
  const value = Math.abs(b.qtyDelta) * cost;
  const stmts = [
    c.env.DB.prepare('UPDATE products SET stock_qty = stock_qty + ?, cost_cents = CASE WHEN ? > 0 AND ? = \'purchase\' THEN ? ELSE cost_cents END WHERE id = ?').bind(b.qtyDelta, b.qtyDelta, b.reason, cost, b.productId),
    c.env.DB.prepare('INSERT INTO inventory_movements (id, tenant_id, product_id, qty_delta, reason, unit_cost_cents, note, created_by, created_at) VALUES (?,?,?,?,?,?,?,?,?)').bind(id, a.tenantId, b.productId, b.qtyDelta, b.reason, cost, b.note ?? null, a.id, now),
  ];
  if (value > 0) {
    const lines =
      b.reason === 'purchase'
        ? [dr('INVENTORY', value), cr(b.paidFrom === 'cash' ? 'CASH' : b.paidFrom === 'card' ? 'CARD_CLEARING' : b.paidFrom === 'bank_transfer' ? 'BANK' : 'SUPPLIER_PAYABLE', value)]
        : b.qtyDelta < 0
          ? [dr(b.reason === 'consumption' ? 'SALON_PRODUCTS' : 'OTHER_EXPENSE', value), cr('INVENTORY', value)]
          : [dr('INVENTORY', value), cr('OTHER_EXPENSE', value)];
    stmts.push(...journalStatements(c.env.DB, a.tenantId, { sourceType: 'inventory', sourceId: id, memo: `${b.reason}: ${p.name}`, at: now, actorId: a.id, lines }));
  }
  stmts.push(auditStatement(c.env.DB, a.tenantId, a, 'inventory.move', 'product', b.productId, { stock: p.stock_qty }, b));
  await c.env.DB.batch(stmts);
  return c.json({ id }, 201);
});

system.get('/inventory/suppliers', requirePerm('inventory.manage'), async (c) => c.json({ suppliers: (await c.env.DB.prepare('SELECT * FROM suppliers WHERE tenant_id = ? ORDER BY name').bind(c.get('tenantId')).all()).results }));
system.post('/inventory/suppliers', requirePerm('inventory.manage'), async (c) => {
  const a = actorOf(c);
  const b = await body(c, z.object({ name: z.string().min(2).max(120), phone: z.string().max(20).optional(), email: z.string().max(120).optional(), notes: z.string().max(300).optional() }));
  const id = newId('sup');
  await c.env.DB.prepare('INSERT INTO suppliers (id, tenant_id, name, phone, email, notes) VALUES (?,?,?,?,?,?)').bind(id, a.tenantId, b.name, b.phone ?? null, b.email ?? null, b.notes ?? null).run();
  return c.json({ id }, 201);
});

// ── Staff self-service (mobile portal) ─────────────────────────────────
system.get('/me/summary', requirePerm('self.attendance', 'self.earnings'), async (c) => {
  const a = actorOf(c);
  if (!a.staffId) return c.json({ staff: null });
  const db = c.env.DB;
  const today = utcMsToColombo(nowMs()).date;
  const monthStart = colomboToUtcMs(`${today.slice(0, 8)}01`, '00:00');
  const dayStart = colomboToUtcMs(today, '00:00');
  const [att, comm, todayComm, slips] = await db.batch([
    db.prepare('SELECT check_in_at, check_out_at FROM staff_attendance WHERE staff_id = ? AND work_date = ?').bind(a.staffId, today),
    db.prepare("SELECT state, SUM(amount_cents) AS t FROM commission_ledger WHERE staff_id = ? AND created_at >= ? GROUP BY state").bind(a.staffId, monthStart),
    db.prepare("SELECT COALESCE(SUM(amount_cents),0) AS t FROM commission_ledger WHERE staff_id = ? AND created_at >= ? AND state != 'pending'").bind(a.staffId, dayStart),
    db.prepare("SELECT pi.id, p.period, pi.net_cents, pi.paid_cents FROM payroll_items pi JOIN payroll_periods p ON p.id = pi.payroll_period_id WHERE pi.staff_id = ? AND p.status != 'draft' ORDER BY p.period DESC LIMIT 12").bind(a.staffId),
  ]);
  return c.json({ staffId: a.staffId, attendance: att.results[0] ?? null, monthCommission: comm.results, todayCommissionCents: (todayComm.results[0] as { t: number }).t, payslips: slips.results });
});

system.post('/me/attendance', requirePerm('self.attendance'), async (c) => {
  const a = actorOf(c);
  if (!a.staffId) throw badRequest('Your login is not linked to a staff profile');
  const b = await body(c, z.object({ action: z.enum(['check_in', 'check_out']) }));
  const today = utcMsToColombo(nowMs()).date;
  if (b.action === 'check_in') {
    try {
      await c.env.DB.prepare('INSERT INTO staff_attendance (id, tenant_id, staff_id, work_date, check_in_at) VALUES (?,?,?,?,?)').bind(newId('att'), a.tenantId, a.staffId, today, nowMs()).run();
    } catch (err) {
      if (isUniqueViolation(err)) throw conflict('Already checked in today');
      throw err;
    }
  } else {
    const r = await c.env.DB.prepare('UPDATE staff_attendance SET check_out_at = ? WHERE staff_id = ? AND work_date = ? AND check_out_at IS NULL').bind(nowMs(), a.staffId, today).run();
    if (!r.meta.changes) throw conflict('Check in first (or already checked out)');
  }
  return c.json({ ok: true });
});

system.get('/attendance', requirePerm('staff.manage', 'payroll.manage'), async (c) => {
  const from = c.req.query('from') ?? utcMsToColombo(nowMs()).date;
  const to = c.req.query('to') ?? from;
  const rows = (await c.env.DB.prepare('SELECT a.*, s.display_name AS staff_name FROM staff_attendance a JOIN staff s ON s.id = a.staff_id WHERE a.tenant_id = ? AND a.work_date BETWEEN ? AND ? ORDER BY a.work_date DESC, s.display_name').bind(c.get('tenantId'), from, to).all()).results;
  return c.json({ attendance: rows });
});
