import { Hono } from 'hono';
import { z } from 'zod';
import type { AppEnv } from '../env';
import { body, badRequest, HttpError, unauthorized } from '../lib/http';
import { auditStatement, maskPhone, newId, normalizePhone, nowMs, sha256Hex, loadSettings } from '../lib/db';
import { endSession, hashPassword, rateLimit, requireCustomer, requireUser, startSession, validatePasswordStrength, verifyPassword, actorOf, currentUser } from '../lib/auth';
import { enqueue, processOutbox } from '../services/notify';
import { loyaltySummary } from '../services/pos';
import { publicBookingRecord } from '../services/booking';
import { PERMISSIONS, ROLE_PERMISSIONS, type Role } from '../../../shared/domain/permissions';

export const accountRoutes = new Hono<AppEnv>();

// ── Staff authentication ───────────────────────────────────────────────
accountRoutes.post('/auth/setup', async (c) => {
  await rateLimit(c, 'setup', 5, 60 * 60_000);
  const b = await body(c, z.object({ setupToken: z.string(), email: z.string().email(), password: z.string(), displayName: z.string().min(2).max(80) }));
  if (!c.env.SETUP_TOKEN || b.setupToken !== c.env.SETUP_TOKEN) throw new HttpError(403, 'Invalid setup token', 'forbidden');
  const t = c.get('tenantId');
  const exists = await c.env.DB.prepare('SELECT COUNT(*) AS n FROM users WHERE tenant_id = ?').bind(t).first<{ n: number }>();
  if ((exists?.n ?? 0) > 0) throw new HttpError(409, 'Setup has already been completed', 'already_setup');
  const weak = validatePasswordStrength(b.password);
  if (weak) throw badRequest(weak);
  const id = newId('usr');
  await c.env.DB.batch([
    c.env.DB.prepare('INSERT INTO users (id, tenant_id, email, display_name, password_hash, created_at) VALUES (?,?,?,?,?,?)').bind(id, t, b.email.toLowerCase(), b.displayName, await hashPassword(b.password), nowMs()),
    c.env.DB.prepare("INSERT INTO user_roles (user_id, role_id) VALUES (?, 'owner')").bind(id),
    c.env.DB.prepare("UPDATE staff SET user_id = ? WHERE tenant_id = ? AND is_founder = 1 AND user_id IS NULL").bind(id, t),
    auditStatement(c.env.DB, t, null, 'user.setup_owner', 'user', id, undefined, { email: b.email }),
  ]);
  return c.json({ ok: true }, 201);
});

accountRoutes.post('/auth/login', async (c) => {
  await rateLimit(c, 'login', 10, 15 * 60_000);
  const b = await body(c, z.object({ email: z.string().trim().min(2).max(200), password: z.string().min(1).max(200) }));
  const t = c.get('tenantId');
  const u = await c.env.DB.prepare('SELECT id, password_hash, active, failed_logins, locked_until FROM users WHERE tenant_id = ? AND (email = ?1 OR username = ?1)'.replace('?1', '?2').replace('?1', '?2')).bind(t, b.email.toLowerCase()).first<{ id: string; password_hash: string; active: number; failed_logins: number; locked_until: number | null }>();
  if (u?.locked_until && u.locked_until > nowMs()) throw new HttpError(429, 'Account temporarily locked after failed attempts. Try again in 15 minutes.', 'locked');
  const ok = u ? await verifyPassword(b.password, u.password_hash) : await verifyPassword(b.password, 'pbkdf2$100000$AAAAAAAAAAAAAAAAAAAAAA==$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=');
  if (!u || !ok || !u.active) {
    if (u) {
      const fails = u.failed_logins + 1;
      await c.env.DB.prepare('UPDATE users SET failed_logins = ?, locked_until = ? WHERE id = ?').bind(fails >= 5 ? 0 : fails, fails >= 5 ? nowMs() + 15 * 60_000 : null, u.id).run();
    }
    throw new HttpError(401, 'Incorrect username or password', 'invalid_credentials');
  }
  await c.env.DB.prepare('UPDATE users SET failed_logins = 0, locked_until = NULL WHERE id = ?').bind(u.id).run();
  const { csrf } = await startSession(c, 'user', u.id, t);
  await c.env.DB.batch([auditStatement(c.env.DB, t, null, 'user.login', 'user', u.id, undefined, undefined, c.req.header('CF-Connecting-IP'))]);
  return c.json({ ok: true, csrf });
});

accountRoutes.post('/auth/logout', async (c) => {
  await endSession(c, 'user');
  return c.json({ ok: true });
});

accountRoutes.get('/auth/me', async (c) => {
  const a = await currentUser(c);
  if (!a) throw unauthorized();
  const settings = await loadSettings(c.env.DB, c.get('tenantId'));
  return c.json({ id: a.id, name: a.label, roles: a.roles, permissions: [...a.permissions], staffId: a.staffId, csrf: a.csrf, modules: settings.modules }, 200, { 'Cache-Control': 'no-store' });
});

accountRoutes.post('/auth/change-password', requireUser, async (c) => {
  const a = actorOf(c);
  const b = await body(c, z.object({ currentPassword: z.string(), newPassword: z.string() }));
  const u = await c.env.DB.prepare('SELECT password_hash FROM users WHERE id = ?').bind(a.id).first<{ password_hash: string }>();
  if (!u || !(await verifyPassword(b.currentPassword, u.password_hash))) throw badRequest('Current password is incorrect');
  const weak = validatePasswordStrength(b.newPassword);
  if (weak) throw badRequest(weak);
  await c.env.DB.batch([
    c.env.DB.prepare('UPDATE users SET password_hash = ? WHERE id = ?').bind(await hashPassword(b.newPassword), a.id),
    c.env.DB.prepare('UPDATE sessions SET revoked_at = ? WHERE subject_id = ? AND id != ? AND revoked_at IS NULL').bind(nowMs(), a.id, a.sessionId),
    auditStatement(c.env.DB, a.tenantId, a, 'user.change_password', 'user', a.id, undefined, undefined),
  ]);
  return c.json({ ok: true });
});

accountRoutes.get('/auth/roles', requireUser, (c) => c.json({ roles: ROLE_PERMISSIONS, permissions: PERMISSIONS }));

// ── Customer OTP authentication ────────────────────────────────────────
accountRoutes.post('/customer/auth/request-otp', async (c) => {
  await rateLimit(c, 'otp', 5, 15 * 60_000);
  const b = await body(c, z.object({ phone: z.string() }));
  const phone = normalizePhone(b.phone);
  if (!phone) throw badRequest('Enter a valid Sri Lankan mobile number');
  const t = c.get('tenantId');
  const recent = await c.env.DB.prepare('SELECT COUNT(*) AS n FROM otp_challenges WHERE tenant_id = ? AND phone = ? AND created_at > ?').bind(t, phone, nowMs() - 60 * 60_000).first<{ n: number }>();
  if ((recent?.n ?? 0) >= 5) throw new HttpError(429, 'Too many codes requested. Please try again later.', 'rate_limited');
  const code = String(crypto.getRandomValues(new Uint32Array(1))[0] % 1_000_000).padStart(6, '0');
  const id = newId('otp');
  const obx = enqueue(c.env.DB, t, { channel: 'sms', event: 'otp', dedupeKey: `otp:${id}`, payload: { to: phone, vars: { code } } });
  await c.env.DB.batch([
    c.env.DB.prepare('INSERT INTO otp_challenges (id, tenant_id, phone, code_hash, expires_at, created_at) VALUES (?,?,?,?,?,?)').bind(id, t, phone, await sha256Hex(`${id}:${code}`), nowMs() + 5 * 60_000, nowMs()),
    obx,
  ]);
  const queued = await c.env.DB.prepare('SELECT id FROM notification_outbox WHERE dedupe_key = ?').bind(`otp:${id}`).first<{ id: string }>();
  if (queued) await processOutbox(c.env, 1, [queued.id]);
  return c.json({ challengeId: id, sentTo: maskPhone(phone), ...(c.env.ENVIRONMENT === 'development' ? { devCode: code } : {}) });
});

accountRoutes.post('/customer/auth/verify-otp', async (c) => {
  await rateLimit(c, 'otp-verify', 15, 15 * 60_000);
  const b = await body(c, z.object({ challengeId: z.string(), code: z.string().regex(/^\d{6}$/) }));
  const t = c.get('tenantId');
  const ch = await c.env.DB.prepare('SELECT * FROM otp_challenges WHERE id = ? AND tenant_id = ?').bind(b.challengeId, t).first<{ id: string; phone: string; code_hash: string; attempts: number; expires_at: number; consumed_at: number | null }>();
  if (!ch || ch.consumed_at || ch.expires_at < nowMs() || ch.attempts >= 5) throw badRequest('This code has expired. Please request a new one.');
  if ((await sha256Hex(`${ch.id}:${b.code}`)) !== ch.code_hash) {
    await c.env.DB.prepare('UPDATE otp_challenges SET attempts = attempts + 1 WHERE id = ?').bind(ch.id).run();
    throw badRequest('Incorrect code');
  }
  await c.env.DB.prepare('UPDATE otp_challenges SET consumed_at = ? WHERE id = ?').bind(nowMs(), ch.id).run();
  const cust = await c.env.DB.prepare('SELECT id FROM customers WHERE tenant_id = ? AND phone = ? AND merged_into_id IS NULL AND deleted_at IS NULL').bind(t, ch.phone).first<{ id: string }>();
  if (!cust) throw new HttpError(404, 'No bookings found for this number yet. Book your first visit to create your profile.', 'no_customer');
  const { csrf } = await startSession(c, 'customer', cust.id, t);
  return c.json({ ok: true, csrf });
});

accountRoutes.post('/customer/auth/logout', async (c) => {
  await endSession(c, 'customer');
  return c.json({ ok: true });
});

const customer = new Hono<AppEnv>();
customer.use('*', requireCustomer);

async function profileOf(db: D1Database, id: string) {
  const r = await db.prepare('SELECT id, full_name, phone, email, preferred_language FROM customers WHERE id = ?').bind(id).first<{ id: string; full_name: string; phone: string; email: string | null; preferred_language: string }>();
  const consents = (await db.prepare('SELECT channel, granted FROM customer_consents WHERE customer_id = ? ORDER BY recorded_at').bind(id).all<{ channel: string; granted: number }>()).results;
  const c = new Map(consents.map((x) => [x.channel, x.granted === 1]));
  return {
    id: r!.id,
    fullName: r!.full_name,
    phone: `0${r!.phone.slice(2)}`,
    email: r!.email ?? '',
    preferredLanguage: r!.preferred_language as 'en' | 'si',
    notifications: { sms24hReminder: c.get('sms_reminders') ?? true, sms1hReminder: c.get('sms_reminders') ?? true, whatsappUpdates: false, promotionalOffers: c.get('sms_marketing') ?? false },
  };
}

customer.get('/me', async (c) => {
  const a = actorOf(c);
  return c.json({ profile: await profileOf(c.env.DB, a.id), csrf: a.csrf }, 200, { 'Cache-Control': 'no-store' });
});
customer.get('/profile', async (c) => c.json(await profileOf(c.env.DB, actorOf(c).id)));
customer.patch('/profile', async (c) => {
  const a = actorOf(c);
  const b = await body(c, z.object({ fullName: z.string().min(2).max(120).optional(), email: z.string().email().or(z.literal('')).optional(), preferredLanguage: z.enum(['en', 'si']).optional(), notifications: z.object({ sms24hReminder: z.boolean().optional(), sms1hReminder: z.boolean().optional(), promotionalOffers: z.boolean().optional() }).partial().optional() }));
  const now = nowMs();
  const stmts = [c.env.DB.prepare('UPDATE customers SET full_name = COALESCE(?, full_name), email = COALESCE(?, email), preferred_language = COALESCE(?, preferred_language), updated_at = ? WHERE id = ?').bind(b.fullName ?? null, b.email === undefined ? null : b.email || null, b.preferredLanguage ?? null, now, a.id)];
  const n = b.notifications;
  if (n?.sms24hReminder !== undefined || n?.sms1hReminder !== undefined) stmts.push(c.env.DB.prepare("INSERT INTO customer_consents (id, tenant_id, customer_id, channel, granted, source, recorded_at) VALUES (?,?,?,'sms_reminders',?,'customer_portal',?)").bind(newId('cns'), a.tenantId, a.id, n.sms24hReminder ?? n.sms1hReminder ? 1 : 0, now));
  if (n?.promotionalOffers !== undefined) stmts.push(c.env.DB.prepare("INSERT INTO customer_consents (id, tenant_id, customer_id, channel, granted, source, recorded_at) VALUES (?,?,?,'sms_marketing',?,'customer_portal',?)").bind(newId('cns'), a.tenantId, a.id, n.promotionalOffers ? 1 : 0, now));
  await c.env.DB.batch(stmts);
  return c.json(await profileOf(c.env.DB, a.id));
});
customer.get('/bookings', async (c) => {
  const a = actorOf(c);
  const ids = (await c.env.DB.prepare('SELECT id FROM appointments WHERE tenant_id = ? AND customer_id = ? ORDER BY start_at DESC LIMIT 50').bind(a.tenantId, a.id).all<{ id: string }>()).results;
  const bookings = [];
  for (const r of ids) bookings.push(await publicBookingRecord(c.env.DB, a.tenantId, { id: r.id }));
  return c.json({ bookings });
});
customer.get('/loyalty', async (c) => {
  const a = actorOf(c);
  return c.json(await loyaltySummary(c.env.DB, a.tenantId, a.id));
});
customer.get('/invoices', async (c) => {
  const a = actorOf(c);
  const rows = (
    await c.env.DB.prepare(
      `SELECT i.id, i.invoice_number, i.issued_at, i.total_cents, i.payment_status, a.reference,
              (SELECT group_concat(name_snapshot, ', ') FROM invoice_items WHERE invoice_id = i.id) AS items,
              (SELECT group_concat(DISTINCT method) FROM payments WHERE invoice_id = i.id) AS methods
         FROM invoices i LEFT JOIN appointments a ON a.id = i.appointment_id WHERE i.tenant_id = ? AND i.customer_id = ? AND i.status = 'issued' ORDER BY i.issued_at DESC LIMIT 50`
    )
      .bind(a.tenantId, a.id)
      .all<{ id: string; invoice_number: string; issued_at: number; total_cents: number; payment_status: string; reference: string | null; items: string; methods: string | null }>()
  ).results;
  return c.json({
    invoices: rows.map((r) => ({ id: r.id, invoiceNumber: r.invoice_number, bookingReference: r.reference ?? '—', issuedAt: new Date(r.issued_at).toISOString(), itemsSummary: r.items, totalLkr: r.total_cents / 100, paymentMethod: r.methods ?? '—', paymentStatus: r.payment_status === 'paid' ? 'paid' : r.payment_status === 'partially_paid' ? 'partially_paid' : 'pending', isDemoData: false })),
  });
});
customer.get('/export', async (c) => {
  const a = actorOf(c);
  const db = c.env.DB;
  const [profile, appts, invoices, loyalty, consents] = await db.batch([
    db.prepare('SELECT id, full_name, phone, email, birthday, preferred_language, created_at FROM customers WHERE id = ?').bind(a.id),
    db.prepare('SELECT reference, status, start_at, end_at FROM appointments WHERE customer_id = ?').bind(a.id),
    db.prepare('SELECT invoice_number, total_cents, paid_cents, issued_at FROM invoices WHERE customer_id = ?').bind(a.id),
    db.prepare('SELECT kind, points, created_at FROM loyalty_ledger WHERE customer_id = ?').bind(a.id),
    db.prepare('SELECT channel, granted, recorded_at FROM customer_consents WHERE customer_id = ?').bind(a.id),
  ]);
  return new Response(JSON.stringify({ exportedAt: new Date().toISOString(), profile: profile.results[0], appointments: appts.results, invoices: invoices.results, loyalty: loyalty.results, consents: consents.results }, null, 2), {
    headers: { 'Content-Type': 'application/json', 'Content-Disposition': 'attachment; filename="five-seasons-my-data.json"' },
  });
});
customer.post('/delete-request', async (c) => {
  const a = actorOf(c);
  await c.env.DB.batch([auditStatement(c.env.DB, a.tenantId, a, 'customer.deletion_requested', 'customer', a.id, undefined, { requestedAt: nowMs() })]);
  return c.json({ ok: true, message: 'Your request was received. The salon will confirm deletion; financial records required by law are retained in anonymised form.' });
});

accountRoutes.route('/customer', customer);
export type { Role };
