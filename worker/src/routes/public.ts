import { Hono, type Context } from 'hono';
import { z } from 'zod';
import type { AppEnv } from '../env';
import { badRequest, notFound, query, HttpError } from '../lib/http';
import { loadSettings, normalizePhone, newId, nowMs } from '../lib/db';
import { rateLimit, verifyTurnstile, currentCustomer } from '../lib/auth';
import { withIdempotency } from '../lib/idempotency';
import { resolvePrice } from '../../../shared/domain/pricing';
import { pointsEarned } from '../../../shared/domain/loyalty';
import { colomboToUtcMs, colomboToday } from '../../../shared/domain/time';
import { formatLkr } from '../../../shared/domain/money';
import {
  computeAvailability,
  confirmHold,
  createHold,
  releaseHold,
  loadPriceRules,
  loadServices,
  eligibleStaff,
  publicBookingRecord,
  verifyManageToken,
  reschedule,
  changeStatus,
  upsertCustomer,
} from '../services/booking';
import { buildIcs } from '../services/gcal';

export const publicRoutes = new Hono<AppEnv>();

const dateRe = /^\d{4}-\d{2}-\d{2}$/;
const timeRe = /^\d{2}:\d{2}$/;
const idList = z.string().transform((s) => s.split(',').map((x) => x.trim()).filter(Boolean)).pipe(z.array(z.string().min(1)).min(1).max(8));

const cacheable = (seconds: number) => ({ 'Cache-Control': `public, max-age=${seconds}, s-maxage=${seconds}` });

publicRoutes.get('/public/content', async (c) => {
  const t = c.get('tenantId');
  const rows = (await c.env.DB.prepare('SELECT key, value_json FROM website_content WHERE tenant_id = ?').bind(t).all<{ key: string; value_json: string }>()).results;
  const content: Record<string, unknown> = {};
  for (const r of rows) content[r.key] = JSON.parse(r.value_json);
  const settings = await loadSettings(c.env.DB, t);
  const base = (content.public ?? {}) as Record<string, unknown>;
  return c.json(
    {
      ...base,
      ...(content.overrides as object | undefined),
      defaultSlotIntervalMinutes: settings.slotIntervalMinutes,
      holdDurationMinutes: settings.holdTtlMinutes,
      openingHoursConfiguredInErp: true,
      remindersConfigurableByOwner: { hours24Enabled: settings.reminder24h, hour1Enabled: settings.reminder1h },
      turnstileSiteKey: (content.turnstileSiteKey as string | undefined) ?? null,
    },
    200,
    cacheable(60)
  );
});

publicRoutes.get('/public/services', async (c) => {
  const t = c.get('tenantId');
  const rows = (
    await c.env.DB.prepare(
      `SELECT s.*, sc.slug AS category_slug FROM services s JOIN service_categories sc ON sc.id = s.category_id
        WHERE s.tenant_id = ? AND s.active = 1 ORDER BY s.featured DESC, s.sort_order, s.name_en`
    )
      .bind(t)
      .all<Record<string, unknown>>()
  ).results;
  const rules = rows.length ? await loadPriceRules(c.env.DB, t, rows.map((r) => String(r.id))) : [];
  const now = nowMs();
  const services = rows.map((r) => {
    const p = resolvePrice(rules, { serviceId: String(r.id), staffId: null, at: now, basePriceCents: Number(r.base_price_cents), baseDurationMinutes: Number(r.base_duration_minutes) });
    const staffPrices = rules.filter((x) => x.serviceId === r.id && x.kind === 'staff' && x.effectiveFrom <= now && (x.effectiveTo == null || now < x.effectiveTo)).map((x) => x.priceCents);
    const min = Math.min(p.priceCents, ...staffPrices);
    return {
      id: String(r.id),
      slug: String(r.slug),
      category: String(r.category_slug),
      name: { en: String(r.name_en), si: String(r.name_si) },
      shortDescription: { en: String(r.short_desc_en), si: String(r.short_desc_si) },
      description: { en: String(r.desc_en), si: String(r.desc_si) },
      ritualSteps: JSON.parse(String(r.ritual_steps_json || '[]')),
      baseDurationMinutes: p.durationMinutes,
      bufferMinutes: Number(r.buffer_minutes),
      basePriceLkr: p.priceCents / 100,
      priceLabel: String(r.price_label || '') || `${staffPrices.length ? 'From ' : ''}${formatLkr(min)}`,
      isDemoPricing: false,
      featured: Boolean(r.featured),
      imageUrl: String(r.image_url),
      imageIsConceptual: true,
      depositRequired: Number(r.deposit_cents) > 0,
      depositAmountLkr: Number(r.deposit_cents) / 100,
      active: true,
      bookableOnline: Boolean(r.bookable_online),
    };
  });
  return c.json({ services }, 200, cacheable(60));
});

publicRoutes.get('/public/stylists', async (c) => {
  const t = c.get('tenantId');
  const rows = (
    await c.env.DB.prepare(
      `SELECT s.id, s.slug, s.display_name, s.role_title_en, s.role_title_si, s.bio_en, s.bio_si, s.specialties_json, s.avatar_url, s.is_founder,
              (SELECT group_concat(service_id) FROM staff_services WHERE staff_id = s.id) AS service_ids
         FROM staff s WHERE s.tenant_id = ? AND s.active = 1 AND s.bookable_online = 1 ORDER BY s.sort_order, s.display_name`
    )
      .bind(t)
      .all<Record<string, string | number | null>>()
  ).results;
  return c.json(
    {
      stylists: rows.map((r) => ({
        id: String(r.id),
        slug: String(r.slug),
        name: String(r.display_name),
        role: { en: String(r.role_title_en), si: String(r.role_title_si) },
        bio: { en: String(r.bio_en), si: String(r.bio_si) },
        specialties: JSON.parse(String(r.specialties_json || '[]')),
        serviceIds: String(r.service_ids ?? '').split(',').filter(Boolean),
        avatarUrl: String(r.avatar_url),
        imageIsConceptual: !r.is_founder,
        isVerifiedFounder: Boolean(r.is_founder),
        isDemoProfile: false,
        active: true,
      })),
    },
    200,
    cacheable(60)
  );
});

publicRoutes.get('/public/pricing', async (c) => {
  const t = c.get('tenantId');
  const q = query(c, z.object({ serviceIds: idList, stylistId: z.string().default('any') }));
  const settings = await loadSettings(c.env.DB, t);
  const services = await loadServices(c.env.DB, t, q.serviceIds);
  const rules = await loadPriceRules(c.env.DB, t, q.serviceIds);
  const staffId = q.stylistId === 'any' ? null : q.stylistId;
  const staffName = staffId ? (await c.env.DB.prepare('SELECT display_name FROM staff WHERE id = ? AND tenant_id = ?').bind(staffId, t).first<{ display_name: string }>())?.display_name ?? '' : 'Any available stylist';
  const now = nowMs();
  const items = services.map((s) => {
    const p = resolvePrice(rules, { serviceId: s.id, staffId, at: now, basePriceCents: s.base_price_cents, baseDurationMinutes: s.base_duration_minutes });
    return { serviceId: s.id, serviceName: s.name_en, stylistId: q.stylistId, stylistName: staffName, durationMinutes: p.durationMinutes, priceLkr: p.priceCents / 100, isDemoPricing: false };
  });
  const subtotalCents = items.reduce((s, i) => s + Math.round(i.priceLkr * 100), 0);
  return c.json({
    currency: 'LKR',
    items,
    totalDurationMinutes: items.reduce((s, i) => s + i.durationMinutes, 0),
    subtotalLkr: subtotalCents / 100,
    depositRequired: false,
    depositAmountLkr: 0,
    loyaltyPointsEarnedEstimate: pointsEarned(subtotalCents, settings.loyalty),
    isDemoPricing: false,
    priceNote: q.stylistId === 'any' ? 'Final price depends on the stylist assigned; confirmed on your booking.' : undefined,
  });
});

publicRoutes.get('/public/availability', async (c) => {
  const t = c.get('tenantId');
  const q = query(c, z.object({ date: z.string().regex(dateRe), serviceIds: idList, stylistId: z.string().default('any') }));
  if (q.date < colomboToday()) throw badRequest('Please choose today or a future date');
  const settings = await loadSettings(c.env.DB, t);
  const out = await computeAvailability(c.env, t, { date: q.date, serviceIds: q.serviceIds, staffId: q.stylistId }, settings);
  return c.json(out, 200, { 'Cache-Control': 'no-store' });
});

const holdSchema = z.object({
  serviceIds: z.array(z.string().min(1)).min(1).max(8),
  stylistId: z.string().min(1),
  date: z.string().regex(dateRe),
  startTime: z.string().regex(timeRe),
  sessionKey: z.string().min(8).max(100),
  turnstileToken: z.string().optional(),
});

publicRoutes.post('/booking/holds', async (c) => {
  await rateLimit(c, 'hold', 30, 10 * 60_000);
  const raw = await c.req.text();
  const parsed = holdSchema.safeParse(JSON.parse(raw || '{}'));
  if (!parsed.success) throw new HttpError(422, 'Invalid booking request', 'validation_failed', parsed.error.issues);
  return withIdempotency(c, raw, async () => ({ status: 201, body: await createHold(c.env, c.get('tenantId'), parsed.data) }));
});

publicRoutes.delete('/booking/holds/:id', async (c) => {
  const sessionKey = c.req.query('sessionKey') ?? '';
  await releaseHold(c.env, c.get('tenantId'), c.req.param('id'), sessionKey);
  return c.json({ released: true });
});

const createBookingSchema = z.object({
  holdId: z.string().min(4),
  serviceIds: z.array(z.string()).min(1),
  stylistId: z.string().min(1),
  date: z.string().regex(dateRe),
  startTime: z.string().regex(timeRe),
  customerName: z.string().trim().min(2).max(120),
  customerPhone: z.string().trim().min(9).max(16),
  customerEmail: z.string().trim().email().optional().or(z.literal('')),
  notes: z.string().max(400).optional(),
  acceptedPolicy: z.literal(true),
  depositOption: z.enum(['pay_at_salon', 'deposit_now']).default('pay_at_salon'),
  marketingConsent: z.boolean().optional(),
  turnstileToken: z.string().optional(),
});

publicRoutes.post('/bookings', async (c) => {
  await rateLimit(c, 'booking', 10, 10 * 60_000);
  const raw = await c.req.text();
  const parsed = createBookingSchema.safeParse(JSON.parse(raw || '{}'));
  if (!parsed.success) throw new HttpError(422, 'Please check your details', 'validation_failed', parsed.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })));
  const b = parsed.data;
  const phone = normalizePhone(b.customerPhone);
  if (!phone) throw new HttpError(422, 'Enter a valid Sri Lankan mobile number (e.g. 075 833 7924)', 'validation_failed', [{ path: 'customerPhone', message: 'Invalid mobile number' }]);
  await verifyTurnstile(c, b.turnstileToken);
  const t = c.get('tenantId');
  return withIdempotency(c, raw, async () => {
    const out = await confirmHold(c.env, t, { holdId: b.holdId, customerName: b.customerName, customerPhone: phone, customerEmail: b.customerEmail || null, notes: b.notes ?? null });
    if (b.marketingConsent !== undefined) {
      await c.env.DB.prepare("INSERT INTO customer_consents (id, tenant_id, customer_id, channel, granted, source, recorded_at) VALUES (?,?,?,'sms_marketing',?, 'online_booking', ?)").bind(newId('cns'), t, out.customerId, b.marketingConsent ? 1 : 0, nowMs()).run();
    }
    const record = await publicBookingRecord(c.env.DB, t, { id: out.appointmentId }, out.manageToken);
    c.executionCtx?.waitUntil?.(import('../services/notify').then((m) => m.processOutbox(c.env, 5)));
    return { status: 201, body: record };
  });
});

async function authorizeBookingAccess(c: Context<AppEnv>, ref: string, token?: string) {
  const t = c.get('tenantId');
  const cust = await currentCustomer(c);
  if (cust) {
    const own = await c.env.DB.prepare('SELECT id FROM appointments WHERE tenant_id = ? AND (reference = ? OR id = ?) AND customer_id = ?').bind(t, ref, ref, cust.id).first<{ id: string }>();
    if (own) return own.id;
  }
  return verifyManageToken(c.env.DB, t, ref, token);
}

publicRoutes.get('/bookings/:ref', async (c) => {
  await rateLimit(c, 'lookup', 60, 10 * 60_000);
  const id = await authorizeBookingAccess(c, c.req.param('ref'), c.req.query('token'));
  const rec = await publicBookingRecord(c.env.DB, c.get('tenantId'), { id }, c.req.query('token') ?? '');
  if (!rec) throw notFound('Booking not found');
  return c.json(rec, 200, { 'Cache-Control': 'no-store' });
});

publicRoutes.get('/bookings/:ref/ics', async (c) => {
  const id = await authorizeBookingAccess(c, c.req.param('ref'), c.req.query('token'));
  const rec = await publicBookingRecord(c.env.DB, c.get('tenantId'), { id });
  if (!rec) throw notFound();
  const ics = buildIcs({ reference: rec.reference, startAt: rec.startAt, endAt: rec.endAt, summary: `Five Seasons – ${rec.services.map((s) => s.name).join(', ')}`, location: 'Five Seasons Salon, Kuruduwatta, Akmeemana, Galle 80000' });
  return new Response(ics, { headers: { 'Content-Type': 'text/calendar; charset=utf-8', 'Content-Disposition': `attachment; filename="${rec.reference}.ics"` } });
});

publicRoutes.post('/bookings/:ref/reschedule', async (c) => {
  const b = z.object({ manageToken: z.string().optional(), holdId: z.string().optional(), newDate: z.string().regex(dateRe), newStartTime: z.string().regex(timeRe), newStylistId: z.string().optional(), sessionKey: z.string().optional() }).parse(await c.req.json());
  const t = c.get('tenantId');
  const id = await authorizeBookingAccess(c, c.req.param('ref'), b.manageToken);
  const settings = await loadSettings(c.env.DB, t);
  const current = await c.env.DB.prepare('SELECT start_at FROM appointments WHERE id = ?').bind(id).first<{ start_at: number }>();
  if (current && current.start_at - nowMs() < settings.cancellationCutoffHours * 3_600_000) throw new HttpError(409, `Changes are possible up to ${settings.cancellationCutoffHours} hours before your appointment. Please call us.`, 'cutoff');
  await reschedule(c.env, t, id, { startAt: colomboToUtcMs(b.newDate, b.newStartTime), staffId: b.newStylistId && b.newStylistId !== 'any' ? b.newStylistId : undefined, releaseHold: b.holdId && b.sessionKey ? { holdId: b.holdId, sessionKey: b.sessionKey } : undefined }, null);
  return c.json(await publicBookingRecord(c.env.DB, t, { id }, b.manageToken ?? ''));
});

publicRoutes.post('/bookings/:ref/cancel', async (c) => {
  const b = z.object({ manageToken: z.string().optional(), reason: z.string().max(300).optional() }).parse(await c.req.json());
  const t = c.get('tenantId');
  const id = await authorizeBookingAccess(c, c.req.param('ref'), b.manageToken);
  const settings = await loadSettings(c.env.DB, t);
  const current = await c.env.DB.prepare('SELECT start_at FROM appointments WHERE id = ?').bind(id).first<{ start_at: number }>();
  if (current && current.start_at - nowMs() < settings.cancellationCutoffHours * 3_600_000) throw new HttpError(409, `Online cancellation closes ${settings.cancellationCutoffHours} hours before. Please call 075 833 7924.`, 'cutoff');
  await changeStatus(c.env, t, id, 'cancelled', null, b.reason ?? 'Cancelled by customer online');
  return c.json(await publicBookingRecord(c.env.DB, t, { id }, b.manageToken ?? ''));
});

publicRoutes.post('/public/waitlist', async (c) => {
  await rateLimit(c, 'waitlist', 5, 60 * 60_000);
  const b = z.object({ name: z.string().min(2).max(120), phone: z.string(), serviceId: z.string().optional(), stylistId: z.string().optional(), preferredDate: z.string().regex(dateRe), notes: z.string().max(300).optional() }).parse(await c.req.json());
  const phone = normalizePhone(b.phone);
  if (!phone) throw badRequest('Enter a valid Sri Lankan mobile number');
  const t = c.get('tenantId');
  const customerId = await upsertCustomer(c.env.DB, t, { name: b.name, phone });
  await c.env.DB.prepare('INSERT INTO waitlist (id, tenant_id, customer_id, service_id, staff_id, preferred_date, notes, created_at) VALUES (?,?,?,?,?,?,?,?)').bind(newId('wl'), t, customerId, b.serviceId ?? null, b.stylistId && b.stylistId !== 'any' ? b.stylistId : null, b.preferredDate, b.notes ?? null, nowMs()).run();
  return c.json({ ok: true }, 201);
});

export { eligibleStaff };
