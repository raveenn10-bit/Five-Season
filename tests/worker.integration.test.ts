/**
 * End-to-end API tests against the real Worker bundle and a real (local) D1/SQLite database via Miniflare.
 * Covers the critical workflows from the specification (tests 1–20).
 * @vitest-environment node
 */
import { beforeAll, afterAll, describe, it, expect } from 'vitest';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { build } from 'esbuild';
import { readFileSync, readdirSync } from 'node:fs';
import { colomboToday, addDays } from '../shared/domain/time';

let mf: Miniflare;
let db: D1Database;
let outboundCalls = 0;
const DAY = addDays(colomboToday(), 3);
const HOST = 'http://localhost';

type Res = { status: number; body: any; headers: Headers };
class Client {
  cookie = '';
  csrf = '';
  constructor(public host = HOST) {}
  async req(method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<Res> {
    const res = await mf.dispatchFetch(`${this.host}${path}`, {
      method,
      headers: { 'Content-Type': 'application/json', ...(this.cookie ? { Cookie: this.cookie } : {}), ...(this.csrf ? { 'X-CSRF-Token': this.csrf } : {}), ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const set = res.headers.get('set-cookie');
    if (set) this.cookie = set.split(';')[0];
    const text = await res.text();
    let parsed: unknown = text;
    try {
      parsed = JSON.parse(text);
    } catch {
      /* not json */
    }
    return { status: res.status, body: parsed, headers: res.headers as unknown as Headers };
  }
  get = (p: string) => this.req('GET', p);
  post = (p: string, b?: unknown, h?: Record<string, string>) => this.req('POST', p, b ?? {}, h);
  put = (p: string, b?: unknown) => this.req('PUT', p, b ?? {});
  async login(email: string, password: string) {
    const r = await this.post('/api/v1/auth/login', { email, password });
    expect(r.status).toBe(200);
    this.csrf = r.body.csrf;
  }
}

const owner = new Client();
const pub = new Client();
let staffB = '';
const STAFF_A = 'stf_sachindra';
let key = 0;
const idem = () => ({ 'Idempotency-Key': `test-key-${++key}-${Date.now()}` });

async function hold(serviceIds: string[], stylistId: string, startTime: string, sessionKey: string) {
  return pub.post('/api/v1/booking/holds', { serviceIds, stylistId, date: DAY, startTime, sessionKey });
}
async function book(serviceIds: string[], stylistId: string, startTime: string, name = 'Kasun Perera', phone = '0771234567') {
  const h = await hold(serviceIds, stylistId, startTime, `sess-${Math.random()}`);
  expect(h.status).toBe(201);
  const b = await pub.post('/api/v1/bookings', { holdId: h.body.holdId, serviceIds, stylistId, date: DAY, startTime, customerName: name, customerPhone: phone, acceptedPolicy: true }, idem());
  expect(b.status).toBe(201);
  return b.body;
}
const apptId = async (ref: string) => (await db.prepare('SELECT id FROM appointments WHERE reference = ?').bind(ref).first<{ id: string }>())!.id;
async function checkout(body: unknown, headers = idem()) {
  return owner.post('/api/v1/admin/pos/checkout', body, headers);
}

beforeAll(async () => {
  await build({ entryPoints: ['worker/src/index.ts'], bundle: true, format: 'esm', platform: 'neutral', target: 'es2022', outfile: '.tmp/worker.mjs', mainFields: ['module', 'main'], conditions: ['workerd', 'worker', 'browser'], logLevel: 'error' });
  mf = new Miniflare(convertV4MiniflareOptions({
    modules: true,
    scriptPath: '.tmp/worker.mjs',
    compatibilityDate: '2026-01-01',
    compatibilityFlags: ['nodejs_compat'],
    d1Databases: { DB: `test-${Date.now()}` },
    bindings: { ENVIRONMENT: 'development', DEFAULT_TENANT_ID: 'tnt_fiveseasons', PUBLIC_SITE_URL: 'http://localhost', SETUP_TOKEN: 'setup-secret', TEXTLK_API_TOKEN: 'invalid-test-token' },
    outboundService: () => {
      outboundCalls++;
      return new Response(JSON.stringify({ status: 'error', message: 'gateway down (test)' }), { status: 503 });
    },
  } as never));
  db = (await mf.getD1Database('DB')) as unknown as D1Database;
  for (const f of readdirSync('worker/migrations').sort()) {
    const sql = readFileSync(`worker/migrations/${f}`, 'utf8')
      .split('\n')
      .filter((l) => !l.trim().startsWith('--'))
      .join('\n');
    const stmts = sql.split(/;\s*\n/).map((s) => s.trim()).filter(Boolean);
    await db.batch(stmts.map((s) => db.prepare(s)));
  }
  const setup = await owner.post('/api/v1/auth/setup', { setupToken: 'setup-secret', email: 'owner@fiveseasons.lk', password: 'OwnerPass2026', displayName: 'Sachindra Sathsara' });
  expect(setup.status).toBe(201);
  await owner.login('owner@fiveseasons.lk', 'OwnerPass2026');
  const s = await owner.post('/api/v1/admin/staff', { displayName: 'Nadeesha Senior', serviceIds: ['svc_classic_haircut', 'svc_keratin', 'svc_pedicure', 'svc_hair_colour'], basicSalaryCents: 4_000_000 });
  expect(s.status).toBe(201);
  staffB = s.body.id;
}, 60_000);

afterAll(async () => {
  await mf?.dispose();
});

describe('booking engine', () => {
  it('1. two customers booking the same stylist & time concurrently: exactly one succeeds', async () => {
    const results = await Promise.all([hold(['svc_classic_haircut'], STAFF_A, '09:00', 'session-race-a'), hold(['svc_classic_haircut'], STAFF_A, '09:00', 'session-race-b')]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    // Staff-side race (walk-in + phone at the same moment) is guarded by the same constraint.
    const direct = await Promise.all(
      ['walk_in', 'phone'].map((channel) => owner.post('/api/v1/admin/appointments', { newCustomer: { name: `Race ${channel}`, phone: channel === 'phone' ? '0711111111' : '0722222222' }, items: [{ serviceId: 'svc_classic_haircut', staffId: STAFF_A }], date: DAY, startTime: '15:00', channel }))
    );
    expect(direct.map((r) => r.status).sort()).toEqual([201, 409]);
  });

  it('2. two different available stylists can be booked at the same time', async () => {
    const a = await hold(['svc_classic_haircut'], STAFF_A, '10:00', 'session-s2-a');
    const b = await hold(['svc_classic_haircut'], staffB, '10:00', 'session-s2-b');
    expect([a.status, b.status]).toEqual([201, 201]);
  });

  it('3. a two-hour appointment blocks every occupied time unit', async () => {
    const rec = await book(['svc_keratin'], staffB, '15:00', 'Long Colour', '0773333333');
    const n = await db.prepare('SELECT COUNT(*) AS n FROM staff_slot_reservations WHERE appointment_id = ?').bind(await apptId(rec.reference)).first<{ n: number }>();
    expect(n!.n).toBe(8);
    for (const t of ['15:00', '16:00']) expect((await hold(['svc_classic_haircut'], staffB, t, `session-s3-${t}`)).status).toBe(409);
    expect((await hold(['svc_classic_haircut'], staffB, '17:00', 'session-s3-free')).status).toBe(201);
  });

  it('4. expired holds release availability', async () => {
    const h = await hold(['svc_classic_haircut'], STAFF_A, '11:00', 'session-s4-first');
    expect(h.status).toBe(201);
    expect((await hold(['svc_classic_haircut'], STAFF_A, '11:00', 'session-s4-second')).status).toBe(409);
    await db.batch([db.prepare('UPDATE booking_holds SET expires_at = 1 WHERE id = ?').bind(h.body.holdId), db.prepare('UPDATE staff_slot_reservations SET hold_expires_at = 1 WHERE hold_id = ?').bind(h.body.holdId)]);
    expect((await hold(['svc_classic_haircut'], STAFF_A, '11:00', 'session-s4-second')).status).toBe(201);
    // Confirming the expired hold now fails safely.
    const late = await pub.post('/api/v1/bookings', { holdId: h.body.holdId, serviceIds: ['svc_classic_haircut'], stylistId: STAFF_A, date: DAY, startTime: '11:00', customerName: 'Late', customerPhone: '0774444444', acceptedPolicy: true });
    expect(late.status).toBe(409);
  });

  it('5. cancellation releases availability and schedules calendar sync', async () => {
    const rec = await book(['svc_classic_haircut'], STAFF_A, '16:00', 'Cancel Me', '0775555555');
    const cancel = await pub.post(`/api/v1/bookings/${rec.reference}/cancel`, { manageToken: rec.manageToken, reason: 'test' });
    expect(cancel.status).toBe(200);
    expect(cancel.body.status).toBe('cancelled');
    const id = await apptId(rec.reference);
    expect((await db.prepare('SELECT COUNT(*) AS n FROM staff_slot_reservations WHERE appointment_id = ?').bind(id).first<{ n: number }>())!.n).toBe(0);
    const gcal = await db.prepare("SELECT COUNT(*) AS n FROM notification_outbox WHERE channel = 'google_calendar' AND event = 'calendar_delete' AND json_extract(payload_json, '$.appointmentId') = ?").bind(id).first<{ n: number }>();
    expect(gcal!.n).toBe(1);
    expect((await hold(['svc_classic_haircut'], STAFF_A, '16:00', 'session-s5-rebook')).status).toBe(201);
  });

  it('6. rescheduling into an unavailable slot keeps the original booking', async () => {
    const a = await book(['svc_classic_haircut'], STAFF_A, '17:00', 'Resched A', '0776666666');
    await book(['svc_classic_haircut'], STAFF_A, '18:00', 'Resched B', '0777777777');
    const id = await apptId(a.reference);
    const before = await db.prepare('SELECT start_at, version FROM appointments WHERE id = ?').bind(id).first<{ start_at: number; version: number }>();
    const r = await owner.post(`/api/v1/admin/appointments/${id}/reschedule`, { date: DAY, startTime: '18:00' });
    expect(r.status).toBe(409);
    const after = await db.prepare('SELECT start_at, version FROM appointments WHERE id = ?').bind(id).first<{ start_at: number; version: number }>();
    expect(after).toEqual(before);
    expect((await db.prepare('SELECT COUNT(*) AS n FROM staff_slot_reservations WHERE appointment_id = ?').bind(id).first<{ n: number }>())!.n).toBe(3);
    const ok = await owner.post(`/api/v1/admin/appointments/${id}/reschedule`, { date: DAY, startTime: '19:00' });
    expect(ok.status).toBe(200);
  });

  it('7. staff-specific pricing is applied and snapshotted', async () => {
    const p = await owner.post('/api/v1/admin/catalog/prices', { kind: 'staff', serviceId: 'svc_classic_haircut', staffId: staffB, priceCents: 150_000, effectiveFrom: colomboToday() });
    expect(p.status).toBe(201);
    const q = await pub.get(`/api/v1/public/pricing?serviceIds=svc_classic_haircut&stylistId=${staffB}`);
    expect(q.body.items[0].priceLkr).toBe(1500);
    const qa = await pub.get(`/api/v1/public/pricing?serviceIds=svc_classic_haircut&stylistId=${STAFF_A}`);
    expect(qa.body.items[0].priceLkr).toBe(1500);
    const rec = await book(['svc_classic_haircut'], staffB, '18:00', 'Price Snap', '0778888888');
    expect(rec.totalPriceLkr).toBe(1500);
    // Editing the standard price later does not change the snapshot.
    await owner.req('PATCH', '/api/v1/admin/catalog/services/svc_classic_haircut', { basePriceCents: 120_000 });
    const snap = await db.prepare('SELECT price_cents_snapshot FROM appointment_items WHERE appointment_id = ?').bind(await apptId(rec.reference)).first<{ price_cents_snapshot: number }>();
    expect(snap!.price_cents_snapshot).toBe(150_000);
  });
});

describe('POS, commission, loyalty & accounting', () => {
  let customerId = '';
  const commissionFor = async (invoiceId: string) => (await db.prepare("SELECT COALESCE(SUM(amount_cents),0) AS t FROM commission_ledger WHERE invoice_id = ? AND kind = 'sale'").bind(invoiceId).first<{ t: number }>())!.t;

  beforeAll(async () => {
    const c = await owner.post('/api/v1/admin/customers', { name: 'Loyal Customer', phone: '0779999999' });
    customerId = c.body.id;
    // Reset the haircut price to Rs. 1,000 for the commission examples.
    await owner.req('PATCH', '/api/v1/admin/catalog/services/svc_classic_haircut', { basePriceCents: 100_000 });
    await owner.req('PATCH', '/api/v1/admin/catalog/services/svc_hair_colour', { basePriceCents: 500_000 });
  });

  const line = (itemId: string, staffId = STAFF_A) => ({ itemType: 'service', itemId, quantity: 1, staff: [{ staffId }] });

  it('8–10. Haircut 1,000 @50% = 500 · Pedicure 2,000 @30% = 600 · Hair Colour 5,000 @20% = 1,000', async () => {
    for (const [svc, amount, expected] of [['svc_classic_haircut', 100_000, 50_000], ['svc_pedicure', 200_000, 60_000], ['svc_hair_colour', 500_000, 100_000]] as const) {
      const r = await checkout({ customerId, lines: [line(svc)], payments: [{ method: 'cash', amountCents: amount }] });
      expect(r.status).toBe(201);
      expect(await commissionFor(r.body.invoiceId)).toBe(expected);
    }
  });

  it('11. discounts follow the configured commission policy (net after discount by default)', async () => {
    const r = await checkout({ customerId, lines: [line('svc_classic_haircut')], invoiceDiscountCents: 10_000, discountReason: 'Loyal client', payments: [{ method: 'cash', amountCents: 90_000 }] });
    expect(r.status).toBe(201);
    expect(await commissionFor(r.body.invoiceId)).toBe(45_000);
    await owner.put('/api/v1/admin/settings', { commissionBasis: 'original_price' });
    const r2 = await checkout({ customerId, lines: [line('svc_classic_haircut')], invoiceDiscountCents: 10_000, discountReason: 'Loyal client', payments: [{ method: 'cash', amountCents: 90_000 }] });
    expect(await commissionFor(r2.body.invoiceId)).toBe(50_000);
    await owner.put('/api/v1/admin/settings', { commissionBasis: 'net_after_discount' });
  });

  it('12. partial payments and refunds update financial records correctly', async () => {
    const r = await checkout({ customerId, lines: [line('svc_hair_colour')], payments: [{ method: 'cash', amountCents: 200_000 }] });
    const inv = r.body.invoiceId;
    let row = await db.prepare('SELECT payment_status, paid_cents, total_cents FROM invoices WHERE id = ?').bind(inv).first<{ payment_status: string; paid_cents: number; total_cents: number }>();
    expect(row).toMatchObject({ payment_status: 'partially_paid', paid_cents: 200_000, total_cents: 500_000 });
    expect((await db.prepare("SELECT state FROM commission_ledger WHERE invoice_id = ?").bind(inv).first<{ state: string }>())!.state).toBe('pending');
    const pay = await owner.post(`/api/v1/admin/invoices/${inv}/payments`, { method: 'card', amountCents: 300_000, reference: 'APPR-1234' }, idem());
    expect(pay.status).toBe(201);
    row = await db.prepare('SELECT payment_status, paid_cents, total_cents FROM invoices WHERE id = ?').bind(inv).first();
    expect(row!.payment_status).toBe('paid');
    expect((await db.prepare("SELECT state FROM commission_ledger WHERE invoice_id = ?").bind(inv).first<{ state: string }>())!.state).toBe('earned');
    const ref = await owner.post(`/api/v1/admin/invoices/${inv}/refunds`, { amountCents: 100_000, method: 'cash', reason: 'Colour touch-up refund' }, idem());
    expect(ref.status).toBe(201);
    const reversal = await db.prepare("SELECT SUM(amount_cents) AS t FROM commission_ledger WHERE invoice_id = ? AND kind = 'reversal'").bind(inv).first<{ t: number }>();
    expect(reversal!.t).toBe(-20_000); // 20% of the refunded Rs. 1,000
    expect((await db.prepare('SELECT refunded_cents FROM invoices WHERE id = ?').bind(inv).first<{ refunded_cents: number }>())!.refunded_cents).toBe(100_000);
  });

  it('13. duplicate checkout requests do not duplicate invoices, commissions or points', async () => {
    const h = idem();
    const body = { customerId, lines: [line('svc_classic_haircut')], payments: [{ method: 'cash', amountCents: 100_000 }] };
    const [a, b] = await Promise.all([checkout(body, h), checkout(body, h)]);
    expect(a.body.invoiceId).toBe(b.body.invoiceId);
    const n = await db.prepare('SELECT COUNT(*) AS n FROM invoices WHERE idempotency_key = ?').bind(h['Idempotency-Key']).first<{ n: number }>();
    expect(n!.n).toBe(1);
    expect((await db.prepare('SELECT COUNT(*) AS n FROM commission_ledger WHERE invoice_id = ?').bind(a.body.invoiceId).first<{ n: number }>())!.n).toBe(1);
    expect((await db.prepare("SELECT COUNT(*) AS n FROM loyalty_ledger WHERE invoice_id = ? AND kind = 'earn'").bind(a.body.invoiceId).first<{ n: number }>())!.n).toBe(1);
  });

  it('14. loyalty redemption cannot exceed the available balance', async () => {
    const bal = (await db.prepare('SELECT balance FROM loyalty_accounts WHERE customer_id = ?').bind(customerId).first<{ balance: number }>())!.balance;
    expect(bal).toBeGreaterThan(100);
    const r = await checkout({ customerId, lines: [line('svc_hair_colour')], redeemPoints: bal + 10, payments: [{ method: 'cash', amountCents: 500_000 }] });
    expect(r.status).toBe(400);
    const ok = await checkout({ customerId, lines: [line('svc_hair_colour')], redeemPoints: 100, payments: [{ method: 'cash', amountCents: 500_000 - 1_000 }] });
    expect(ok.status).toBe(201);
    const after = (await db.prepare('SELECT balance FROM loyalty_accounts WHERE customer_id = ?').bind(customerId).first<{ balance: number }>())!.balance;
    expect(after).toBe(bal - 100 + 499);
  });

  it('15. payroll payments do not duplicate commission expense', async () => {
    const ids = (await db.prepare("SELECT id FROM commission_ledger WHERE staff_id = ? AND state = 'earned'").bind(STAFF_A).all<{ id: string }>()).results.map((r) => r.id);
    expect((await owner.post('/api/v1/admin/commission/approve', { ids })).status).toBe(200);
    const expenseBefore = (await db.prepare("SELECT SUM(debit_cents) - SUM(credit_cents) AS t FROM journal_lines WHERE account_code = '5000'").first<{ t: number }>())!.t;
    const period = await owner.post('/api/v1/admin/payroll/periods', { period: DAY.slice(0, 7) });
    expect(period.status).toBe(201);
    expect((await owner.post(`/api/v1/admin/payroll/periods/${period.body.id}/approve`)).status).toBe(200);
    const item = await db.prepare('SELECT id, net_cents, commission_cents FROM payroll_items WHERE payroll_period_id = ? AND staff_id = ?').bind(period.body.id, STAFF_A).first<{ id: string; net_cents: number; commission_cents: number }>();
    expect(item!.commission_cents).toBeGreaterThan(0);
    const k = idem();
    const [p1, p2] = await Promise.all([owner.post(`/api/v1/admin/payroll/items/${item!.id}/pay`, { amountCents: item!.net_cents, method: 'bank_transfer' }, k), owner.post(`/api/v1/admin/payroll/items/${item!.id}/pay`, { amountCents: item!.net_cents, method: 'bank_transfer' }, k)]);
    expect([p1.status, p2.status].sort()).toEqual([200, 201]);
    expect((await db.prepare('SELECT COUNT(*) AS n FROM salary_payments WHERE payroll_item_id = ?').bind(item!.id).first<{ n: number }>())!.n).toBe(1);
    const expenseAfter = (await db.prepare("SELECT SUM(debit_cents) - SUM(credit_cents) AS t FROM journal_lines WHERE account_code = '5000'").first<{ t: number }>())!.t;
    expect(expenseAfter).toBe(expenseBefore);
    expect((await db.prepare("SELECT COUNT(*) AS n FROM commission_ledger WHERE payroll_item_id = ? AND state = 'paid'").bind(item!.id).first<{ n: number }>())!.n).toBe(ids.length);
  });

  it('19. all financial journal entries remain balanced', async () => {
    const unbalanced = await db.prepare('SELECT entry_id FROM journal_lines GROUP BY entry_id HAVING SUM(debit_cents) != SUM(credit_cents)').all();
    expect(unbalanced.results).toEqual([]);
    const tb = await owner.get('/api/v1/admin/accounting/trial-balance');
    expect(tb.body.totals.balanced).toBe(true);
    await expect(db.prepare('DELETE FROM journal_lines').run()).rejects.toThrow(/immutable/);
  });
});

describe('security, integrations & tenancy', () => {
  it('16. unauthorized staff cannot access owner financial reports', async () => {
    const u = await owner.post('/api/v1/admin/users', { email: 'stylist@fiveseasons.lk', displayName: 'Nadeesha', roles: ['stylist'], staffId: staffB, temporaryPassword: 'StylistPass2026' });
    expect(u.status).toBe(201);
    const stylist = new Client();
    await stylist.login('stylist@fiveseasons.lk', 'StylistPass2026');
    for (const p of ['/api/v1/admin/reports/dashboard', `/api/v1/admin/accounting/pnl`, '/api/v1/admin/invoices', '/api/v1/admin/customers', '/api/v1/admin/settings']) expect((await stylist.get(p)).status).toBe(403);
    const own = await stylist.get(`/api/v1/admin/appointments?from=${DAY}&to=${DAY}`);
    expect(own.status).toBe(200);
    expect(own.body.appointments.every((a: { staffId: string }) => a.staffId === staffB)).toBe(true);
    expect(own.body.appointments.every((a: { customer: { phone: string | null } }) => a.customer.phone === null)).toBe(true);
    // CSRF: a mutation without the token is rejected.
    stylist.csrf = '';
    expect((await stylist.post('/api/v1/admin/me/attendance', { action: 'check_in' })).status).toBe(403);
    expect((await new Client().get('/api/v1/admin/reports/dashboard')).status).toBe(401);
  });

  it('17. SMS provider failure does not cancel a valid appointment', async () => {
    await owner.put('/api/v1/admin/settings', { smsTestMode: false });
    const rec = await book(['svc_classic_haircut'], STAFF_A, '12:00', 'Sms Fail', '0701234567');
    const r = await mf.dispatchFetch(`${HOST}/api/v1/health`);
    expect(r.status).toBe(200);
    // Run the outbox processor via the cron handler.
    const worker = await mf.getWorker();
    await worker.scheduled({ cron: '*/5 * * * *', scheduledTime: new Date() });
    expect(outboundCalls).toBeGreaterThan(0);
    const appt = await db.prepare('SELECT status FROM appointments WHERE reference = ?').bind(rec.reference).first<{ status: string }>();
    expect(appt!.status).toBe('confirmed');
    const failed = await db.prepare("SELECT status, last_error FROM notification_outbox WHERE event = 'booking_confirmed' AND json_extract(payload_json, '$.appointmentId') = ?").bind(await apptId(rec.reference)).first<{ status: string; last_error: string }>();
    expect(failed!.status).toBe('queued'); // will retry with backoff
    expect(failed!.last_error).toMatch(/Text\.lk/);
    expect((await db.prepare("SELECT COUNT(*) AS n FROM sms_logs WHERE status = 'delivered'").first<{ n: number }>())!.n).toBe(0);
    await owner.put('/api/v1/admin/settings', { smsTestMode: true });
  });

  it('18. Google Calendar disconnection does not break salon booking', async () => {
    await db.prepare("INSERT INTO calendar_connections (id, tenant_id, staff_id, google_calendar_id, status, created_at) VALUES ('cal_x', 'tnt_fiveseasons', NULL, 'primary', 'error', 1)").run();
    const rec = await book(['svc_classic_haircut'], STAFF_A, '13:00', 'Gcal Down', '0702345678');
    expect(rec.status).toBe('confirmed');
    const worker = await mf.getWorker();
    await worker.scheduled({ cron: '*/5 * * * *', scheduledTime: new Date() });
    const job = await db.prepare("SELECT status FROM notification_outbox WHERE channel = 'google_calendar' AND json_extract(payload_json, '$.appointmentId') = ?").bind(await apptId(rec.reference)).first<{ status: string }>();
    expect(['skipped', 'sent']).toContain(job!.status);
    expect((await db.prepare('SELECT status FROM appointments WHERE reference = ?').bind(rec.reference).first<{ status: string }>())!.status).toBe('confirmed');
  });

  it('20. tenant A cannot access tenant B data', async () => {
    await db.batch([
      db.prepare("INSERT INTO tenants (id, slug, name, status, custom_domain, created_at) VALUES ('tnt_b', 'other-salon', 'Other Salon', 'active', 'other-salon.example', 1)"),
      db.prepare("INSERT INTO customers (id, tenant_id, full_name, phone, created_at, updated_at) VALUES ('cus_b1', 'tnt_b', 'Tenant B Secret', '94770000001', 1, 1)"),
    ]);
    const search = await owner.get('/api/v1/admin/customers?q=Secret');
    expect(search.body.customers).toEqual([]);
    expect((await owner.get('/api/v1/admin/customers/cus_b1')).status).toBe(404);
    // Tenant A's session is not valid on tenant B's domain.
    const crossHost = new Client('http://other-salon.example');
    crossHost.cookie = owner.cookie;
    crossHost.csrf = owner.csrf;
    expect((await crossHost.get('/api/v1/admin/customers')).status).toBe(401);
    expect((await crossHost.get('/api/v1/public/services')).body.services).toEqual([]);
  });

  it('public endpoints never expose commission or salary fields', async () => {
    const s = await pub.get('/api/v1/public/stylists');
    expect(JSON.stringify(s.body)).not.toMatch(/salary|commission/i);
  });

  it('customer OTP login → own bookings only', async () => {
    const c = new Client();
    const otp = await c.post('/api/v1/customer/auth/request-otp', { phone: '0776666666' });
    expect(otp.status).toBe(200);
    const v = await c.post('/api/v1/customer/auth/verify-otp', { challengeId: otp.body.challengeId, code: otp.body.devCode });
    expect(v.status).toBe(200);
    c.csrf = v.body.csrf;
    const mine = await c.get('/api/v1/customer/bookings');
    expect(mine.status).toBe(200);
    expect(mine.body.bookings.length).toBeGreaterThan(0);
    expect(mine.body.bookings.every((b: { customerName: string }) => b.customerName === 'Resched A')).toBe(true);
    const wrong = await new Client().post('/api/v1/customer/auth/verify-otp', { challengeId: otp.body.challengeId, code: '000000' });
    expect(wrong.status).toBe(400);
  });
});
