import { Hono } from 'hono';
import { z } from 'zod';
import type { AppEnv } from '../env';
import { body, badRequest, notFound, conflict, forbidden, paginate, isCheckViolation, isUniqueViolation } from '../lib/http';
import { auditStatement, journalStatements, loadSettings, newId, nowMs, normalizePhone, sha256Hex } from '../lib/db';
import { actorOf, requirePerm } from '../lib/auth';
import { addPayment, checkout, refund, loyaltySummary } from '../services/pos';
import { ACCOUNTS, expenseJournal, payrollJournal, salaryPaymentJournal, salaryAdvanceJournal, commissionAccrualJournal, commissionReversalJournal, dr, cr, EXPENSE_CATEGORY_ACCOUNT } from '../../../shared/domain/accounting';
import { computePayroll } from '../../../shared/domain/payroll';
import { redemptionValueCents } from '../../../shared/domain/loyalty';
import { colomboToUtcMs, utcMsToColombo, addDays } from '../../../shared/domain/time';

export const finance = new Hono<AppEnv>();
const dateRe = /^\d{4}-\d{2}-\d{2}$/;
const method = z.enum(['cash', 'card', 'bank_transfer']);

function range(c: { req: { query: (k: string) => string | undefined } }) {
  const today = utcMsToColombo(nowMs()).date;
  const from = c.req.query('from') ?? today;
  const to = c.req.query('to') ?? from;
  if (!dateRe.test(from) || !dateRe.test(to) || to < from) throw badRequest('Invalid date range');
  return { from, to, startMs: colomboToUtcMs(from, '00:00'), endMs: colomboToUtcMs(to, '00:00') + 86_400_000 };
}

// ── POS ────────────────────────────────────────────────────────────────
const checkoutSchema = z.object({
  appointmentId: z.string().nullable().optional(),
  customerId: z.string().nullable().optional(),
  lines: z
    .array(
      z.object({
        itemType: z.enum(['service', 'product']),
        itemId: z.string(),
        quantity: z.number().int().min(1).max(100),
        unitPriceCents: z.number().int().min(0).nullable().optional(),
        lineDiscountCents: z.number().int().min(0).optional(),
        staff: z.array(z.object({ staffId: z.string(), weight: z.number().positive().max(100).optional() })).max(4),
      })
    )
    .min(1)
    .max(30),
  invoiceDiscountCents: z.number().int().min(0).optional(),
  discountReason: z.string().max(200).nullable().optional(),
  redeemPoints: z.number().int().min(0).optional(),
  payments: z.array(z.object({ method, amountCents: z.number().int().min(0), reference: z.string().max(60).nullable().optional() })).max(4),
});

finance.post('/pos/checkout', requirePerm('pos.checkout'), async (c) => {
  const b = await body(c, checkoutSchema);
  if (b.payments.some((p) => p.reference && /\d{12,}/.test(p.reference.replace(/\s/g, '')))) throw badRequest('Never enter card numbers — use the slip/approval reference only');
  const out = await checkout(c.env, c.get('tenantId'), actorOf(c), b, c.req.header('Idempotency-Key') ?? '');
  return c.json({ invoiceId: out.invoiceId, replay: out.replay }, out.replay ? 200 : 201);
});

finance.post('/pos/quote', requirePerm('pos.checkout'), async (c) => {
  // Dry-run pricing for the POS screen: same server pricing, nothing persisted.
  const b = await body(c, checkoutSchema);
  const { computeCheckout } = await import('../../../shared/domain/checkout');
  const { loadPriceRules } = await import('../services/booking');
  const { resolvePrice } = await import('../../../shared/domain/pricing');
  const t = c.get('tenantId');
  const settings = await loadSettings(c.env.DB, t);
  const ids = b.lines.filter((l) => l.itemType === 'service').map((l) => l.itemId);
  const rules = ids.length ? await loadPriceRules(c.env.DB, t, ids) : [];
  const svc = ids.length ? (await c.env.DB.prepare(`SELECT id, name_en, base_price_cents, base_duration_minutes FROM services WHERE tenant_id = ? AND id IN (${ids.map(() => '?').join(',')})`).bind(t, ...ids).all<{ id: string; name_en: string; base_price_cents: number; base_duration_minutes: number }>()).results : [];
  const pids = b.lines.filter((l) => l.itemType === 'product').map((l) => l.itemId);
  const prods = pids.length ? (await c.env.DB.prepare(`SELECT id, name, price_cents FROM products WHERE tenant_id = ? AND id IN (${pids.map(() => '?').join(',')})`).bind(t, ...pids).all<{ id: string; name: string; price_cents: number }>()).results : [];
  const appt = b.appointmentId ? (await c.env.DB.prepare('SELECT service_id, price_cents_snapshot FROM appointment_items WHERE appointment_id = ?').bind(b.appointmentId).all<{ service_id: string; price_cents_snapshot: number }>()).results : [];
  let balance = 0;
  const custId = b.customerId ?? (b.appointmentId ? (await c.env.DB.prepare('SELECT customer_id FROM appointments WHERE id = ?').bind(b.appointmentId).first<{ customer_id: string }>())?.customer_id : null);
  if (custId) balance = (await c.env.DB.prepare('SELECT balance FROM loyalty_accounts WHERE tenant_id = ? AND customer_id = ?').bind(t, custId).first<{ balance: number }>())?.balance ?? 0;
  try {
    const result = computeCheckout({
      lines: b.lines.map((l) => {
        const s = svc.find((x) => x.id === l.itemId);
        const p = prods.find((x) => x.id === l.itemId);
        const snap = appt.find((x) => x.service_id === l.itemId)?.price_cents_snapshot;
        const unit = l.unitPriceCents ?? (s ? snap ?? resolvePrice(rules, { serviceId: s.id, staffId: l.staff[0]?.staffId ?? null, at: nowMs(), basePriceCents: s.base_price_cents, baseDurationMinutes: s.base_duration_minutes }).priceCents : p?.price_cents ?? 0);
        return { itemType: l.itemType, itemId: l.itemId, name: s?.name_en ?? p?.name ?? '?', unitPriceCents: unit, quantity: l.quantity, lineDiscountCents: l.lineDiscountCents, staff: [] };
      }),
      invoiceDiscountCents: b.invoiceDiscountCents,
      taxBps: settings.taxBps,
      redeemPoints: b.redeemPoints,
      loyaltyBalance: balance,
      payments: b.payments,
      commissionBasis: settings.commissionBasis,
      loyalty: settings.loyalty,
    });
    return c.json({ ...result, loyaltyBalance: balance, maxRedeemBps: settings.loyalty.maxRedeemBps, minRedeemPoints: settings.loyalty.minRedeemPoints, pointsPerRupee: settings.loyalty.pointsPerRupee });
  } catch (err) {
    throw badRequest(err instanceof Error ? err.message : 'Invalid cart');
  }
});

// ── Invoices ───────────────────────────────────────────────────────────
finance.get('/invoices', requirePerm('pos.checkout', 'finance.view'), async (c) => {
  const { limit, offset } = paginate(c);
  const r = range(c);
  const status = c.req.query('paymentStatus');
  const rows = (
    await c.env.DB.prepare(
      `SELECT i.id, i.invoice_number, i.issued_at, i.total_cents, i.paid_cents, i.refunded_cents, i.payment_status, i.status, c.full_name AS customer
         FROM invoices i LEFT JOIN customers c ON c.id = i.customer_id
        WHERE i.tenant_id = ? AND i.issued_at >= ? AND i.issued_at < ? ${status ? 'AND i.payment_status = ?' : ''}
        ORDER BY i.issued_at DESC LIMIT ? OFFSET ?`
    )
      .bind(c.get('tenantId'), r.startMs, r.endMs, ...(status ? [status] : []), limit + 1, offset)
      .all()
  ).results;
  return c.json({ invoices: rows.slice(0, limit), hasMore: rows.length > limit });
});

finance.get('/invoices/:id', requirePerm('pos.checkout', 'finance.view'), async (c) => {
  const t = c.get('tenantId');
  const db = c.env.DB;
  const inv = await db.prepare('SELECT i.*, c.full_name AS customer_name, c.phone AS customer_phone, u.display_name AS cashier FROM invoices i LEFT JOIN customers c ON c.id = i.customer_id LEFT JOIN users u ON u.id = i.created_by WHERE i.id = ? AND i.tenant_id = ?').bind(c.req.param('id'), t).first<Record<string, unknown>>();
  if (!inv) throw notFound('Invoice not found');
  const [items, payments, refunds] = await db.batch([
    db.prepare('SELECT * FROM invoice_items WHERE invoice_id = ?').bind(inv.id),
    db.prepare("SELECT method, amount_cents, tendered_cents, change_cents, reference, received_at FROM payments WHERE invoice_id = ? ORDER BY received_at").bind(inv.id),
    db.prepare('SELECT amount_cents, method, reason, refunded_at FROM refunds WHERE invoice_id = ? ORDER BY refunded_at').bind(inv.id),
  ]);
  const staffNames = (await db.prepare('SELECT id, display_name FROM staff WHERE tenant_id = ?').bind(t).all<{ id: string; display_name: string }>()).results;
  const earned = await db.prepare("SELECT COALESCE(SUM(points),0) AS p FROM loyalty_ledger WHERE invoice_id = ? AND kind = 'earn'").bind(inv.id).first<{ p: number }>();
  const settingsRow = await db.prepare("SELECT value_json FROM website_content WHERE tenant_id = ? AND key = 'public'").bind(t).first<{ value_json: string }>();
  const contact = settingsRow ? (JSON.parse(settingsRow.value_json).verifiedContact ?? {}) : {};
  return c.json({
    invoice: { ...inv, customer_phone: inv.customer_phone ? `0${String(inv.customer_phone).slice(2)}` : null },
    items: (items.results as Array<Record<string, unknown>>).map((i) => ({ ...i, staff: (JSON.parse(String(i.staff_json)) as Array<{ staffId: string }>).map((s) => staffNames.find((n) => n.id === s.staffId)?.display_name ?? '') })),
    payments: payments.results,
    refunds: refunds.results,
    pointsEarned: earned?.p ?? 0,
    salon: { name: 'Five Seasons Salon', address: contact.addressLine ?? 'Kuruduwatta, Akmeemana, Galle 80000', phone: contact.phoneDisplay ?? '075 833 7924' },
  });
});

finance.post('/invoices/:id/payments', requirePerm('pos.checkout'), async (c) => {
  const b = await body(c, z.object({ method, amountCents: z.number().int().positive(), reference: z.string().max(60).nullable().optional() }));
  const key = c.req.header('Idempotency-Key');
  if (!key) throw badRequest('Idempotency-Key header is required');
  return c.json(await addPayment(c.env, c.get('tenantId'), actorOf(c), c.req.param('id'), b, key), 201);
});

finance.post('/invoices/:id/refunds', requirePerm('payments.refund'), async (c) => {
  const b = await body(c, z.object({ amountCents: z.number().int().positive(), method, reason: z.string().min(3).max(300) }));
  const key = c.req.header('Idempotency-Key');
  if (!key) throw badRequest('Idempotency-Key header is required');
  return c.json(await refund(c.env, c.get('tenantId'), actorOf(c), c.req.param('id'), b, key), 201);
});

finance.post('/invoices/:id/void', requirePerm('payments.void'), async (c) => {
  const a = actorOf(c);
  const b = await body(c, z.object({ reason: z.string().min(3).max(300) }));
  const db = c.env.DB;
  const inv = await db.prepare('SELECT * FROM invoices WHERE id = ? AND tenant_id = ?').bind(c.req.param('id'), a.tenantId).first<Record<string, number | string | null>>();
  if (!inv) throw notFound();
  if (inv.status === 'void') return c.json({ ok: true });
  if (Number(inv.paid_cents) > 0) throw conflict('Invoices with payments cannot be voided — refund them instead', 'has_payments');
  const items = (await db.prepare('SELECT item_type, gross_cents FROM invoice_items WHERE invoice_id = ?').bind(inv.id).all<{ item_type: string; gross_cents: number }>()).results;
  const productGross = items.filter((i) => i.item_type === 'product').reduce((s, i) => s + i.gross_cents, 0);
  const serviceGross = items.filter((i) => i.item_type === 'service').reduce((s, i) => s + i.gross_cents, 0);
  const earnedComm = await db.prepare("SELECT COALESCE(SUM(amount_cents),0) AS t FROM commission_ledger WHERE invoice_id = ? AND state IN ('earned','approved')").bind(inv.id).first<{ t: number }>();
  const now = nowMs();
  const stmts = [
    db.prepare("UPDATE invoices SET status = 'void', void_reason = ? WHERE id = ?").bind(b.reason, inv.id),
    db.prepare("UPDATE commission_ledger SET state = 'reversed', note = 'Invoice voided', updated_at = ? WHERE invoice_id = ? AND state IN ('pending','earned')").bind(now, inv.id),
    ...journalStatements(db, a.tenantId, {
      sourceType: 'invoice_void',
      sourceId: String(inv.id),
      memo: b.reason,
      at: now,
      actorId: a.id,
      lines: [dr('SERVICE_REVENUE', serviceGross), dr('PRODUCT_REVENUE', productGross), dr('TAX_PAYABLE', Number(inv.tax_cents)), cr('SALES_DISCOUNTS', Number(inv.discount_cents)), cr('RECEIVABLES', Number(inv.total_cents))],
    }),
    auditStatement(db, a.tenantId, a, 'invoice.void', 'invoice', String(inv.id), { status: 'issued' }, { status: 'void', reason: b.reason }),
  ];
  if ((earnedComm?.t ?? 0) > 0) stmts.push(...journalStatements(db, a.tenantId, { sourceType: 'commission_reversal', sourceId: `void:${inv.id}`, memo: 'Void', at: now, actorId: a.id, lines: commissionReversalJournal(earnedComm!.t) }));
  if (inv.appointment_id) stmts.push(db.prepare("UPDATE appointments SET invoice_id = NULL, status = 'checked_in', payment_status = 'unpaid' WHERE id = ?").bind(inv.appointment_id));
  await db.batch(stmts);
  return c.json({ ok: true });
});

// ── Commission ─────────────────────────────────────────────────────────
finance.get('/commission/rules', requirePerm('commission.manage', 'commission.approve'), async (c) => {
  const rows = (await c.env.DB.prepare(`SELECT r.*, s.display_name AS staff_name, COALESCE(sv.name_en, p.name) AS item_name, sc.name_en AS category_name FROM commission_rules r LEFT JOIN staff s ON s.id = r.staff_id LEFT JOIN services sv ON sv.id = r.item_id LEFT JOIN products p ON p.id = r.item_id LEFT JOIN service_categories sc ON sc.id = r.category_id WHERE r.tenant_id = ? ORDER BY r.effective_to IS NOT NULL, r.created_at DESC`).bind(c.get('tenantId')).all()).results;
  return c.json({ rules: rows });
});

finance.post('/commission/rules', requirePerm('commission.manage'), async (c) => {
  const a = actorOf(c);
  const b = await body(c, z.object({ itemType: z.enum(['service', 'product']), itemId: z.string().nullable().optional(), staffId: z.string().nullable().optional(), categoryId: z.string().nullable().optional(), calcType: z.enum(['percent', 'fixed']), valueBps: z.number().int().min(0).max(10_000).nullable().optional(), fixedCents: z.number().int().min(0).nullable().optional(), effectiveFrom: z.string().regex(dateRe).optional(), label: z.string().max(80).optional() }));
  if (b.calcType === 'percent' && b.valueBps == null) throw badRequest('Enter a percentage');
  if (b.calcType === 'fixed' && b.fixedCents == null) throw badRequest('Enter a fixed amount');
  const eff = b.effectiveFrom ? colomboToUtcMs(b.effectiveFrom, '00:00') : nowMs();
  const id = newId('crl');
  const db = c.env.DB;
  // New rule versions end the previous rule for the same scope; history is never rewritten.
  await db.batch([
    db.prepare('UPDATE commission_rules SET effective_to = ? WHERE tenant_id = ? AND item_type = ? AND COALESCE(item_id, \'\') = ? AND COALESCE(staff_id, \'\') = ? AND COALESCE(category_id, \'\') = ? AND effective_to IS NULL AND effective_from < ?').bind(eff, a.tenantId, b.itemType, b.itemId ?? '', b.staffId ?? '', b.categoryId ?? '', eff),
    db.prepare('INSERT INTO commission_rules (id, tenant_id, item_type, item_id, staff_id, category_id, calc_type, value_bps, fixed_cents, effective_from, label, created_by, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)').bind(id, a.tenantId, b.itemType, b.itemId ?? null, b.staffId ?? null, b.categoryId ?? null, b.calcType, b.valueBps ?? null, b.fixedCents ?? null, eff, b.label ?? null, a.id, nowMs()),
    auditStatement(db, a.tenantId, a, 'commission_rule.create', 'commission_rule', id, undefined, b),
  ]);
  return c.json({ id }, 201);
});

finance.post('/commission/rules/:id/end', requirePerm('commission.manage'), async (c) => {
  const a = actorOf(c);
  await c.env.DB.batch([
    c.env.DB.prepare('UPDATE commission_rules SET effective_to = ? WHERE id = ? AND tenant_id = ? AND effective_to IS NULL').bind(nowMs(), c.req.param('id'), a.tenantId),
    auditStatement(c.env.DB, a.tenantId, a, 'commission_rule.end', 'commission_rule', c.req.param('id'), undefined, undefined),
  ]);
  return c.json({ ok: true });
});

finance.get('/commission/ledger', requirePerm('commission.approve', 'commission.manage', 'self.earnings'), async (c) => {
  const a = actorOf(c);
  const r = range(c);
  const self = !a.permissions.has('commission.approve') && !a.permissions.has('commission.manage');
  const staffId = self ? a.staffId : c.req.query('staffId') ?? null;
  if (self && !staffId) return c.json({ ledger: [], totals: {} });
  const state = c.req.query('state');
  const rows = (
    await c.env.DB.prepare(
      `SELECT l.id, l.staff_id, s.display_name AS staff_name, l.invoice_id, i.invoice_number, l.basis, l.base_cents, l.amount_cents, l.state, l.kind, l.note, l.created_at, ii.name_snapshot AS item
         FROM commission_ledger l JOIN staff s ON s.id = l.staff_id LEFT JOIN invoices i ON i.id = l.invoice_id LEFT JOIN invoice_items ii ON ii.id = l.invoice_item_id
        WHERE l.tenant_id = ? AND l.created_at >= ? AND l.created_at < ? ${staffId ? 'AND l.staff_id = ?' : ''} ${state ? 'AND l.state = ?' : ''}
        ORDER BY l.created_at DESC LIMIT 500`
    )
      .bind(a.tenantId, r.startMs, r.endMs, ...(staffId ? [staffId] : []), ...(state ? [state] : []))
      .all<{ state: string; amount_cents: number }>()
  ).results;
  const totals: Record<string, number> = {};
  for (const x of rows) totals[x.state] = (totals[x.state] ?? 0) + x.amount_cents;
  return c.json({ ledger: rows, totals });
});

finance.post('/commission/approve', requirePerm('commission.approve'), async (c) => {
  const a = actorOf(c);
  const b = await body(c, z.object({ ids: z.array(z.string()).min(1).max(500) }));
  const ph = b.ids.map(() => '?').join(',');
  const res = await c.env.DB.batch([
    c.env.DB.prepare(`UPDATE commission_ledger SET state = 'approved', approved_by = ?, updated_at = ? WHERE tenant_id = ? AND state = 'earned' AND id IN (${ph})`).bind(a.id, nowMs(), a.tenantId, ...b.ids),
    auditStatement(c.env.DB, a.tenantId, a, 'commission.approve', 'commission', null, undefined, { ids: b.ids }),
  ]);
  return c.json({ approved: res[0].meta.changes });
});

finance.post('/commission/adjustments', requirePerm('commission.manage'), async (c) => {
  const a = actorOf(c);
  const b = await body(c, z.object({ staffId: z.string(), amountCents: z.number().int().refine((v) => v !== 0), note: z.string().min(3).max(300) }));
  const id = newId('com');
  const now = nowMs();
  const db = c.env.DB;
  await db.batch([
    db.prepare("INSERT INTO commission_ledger (id, tenant_id, staff_id, basis, base_cents, amount_cents, state, kind, note, created_at, updated_at) VALUES (?,?,?, 'adjustment', 0, ?, 'earned', 'adjustment', ?, ?, ?)").bind(id, a.tenantId, b.staffId, b.amountCents, b.note, now, now),
    ...journalStatements(db, a.tenantId, { sourceType: 'commission_adjustment', sourceId: id, memo: b.note, at: now, actorId: a.id, lines: b.amountCents > 0 ? commissionAccrualJournal(b.amountCents) : commissionReversalJournal(-b.amountCents) }),
    auditStatement(db, a.tenantId, a, 'commission.adjust', 'commission', id, undefined, b),
  ]);
  return c.json({ id }, 201);
});

// ── Payroll ────────────────────────────────────────────────────────────
finance.get('/payroll/periods', requirePerm('payroll.manage', 'payroll.approve'), async (c) => {
  const rows = (await c.env.DB.prepare('SELECT p.*, (SELECT COALESCE(SUM(net_cents),0) FROM payroll_items WHERE payroll_period_id = p.id) AS net_total, (SELECT COALESCE(SUM(paid_cents),0) FROM payroll_items WHERE payroll_period_id = p.id) AS paid_total FROM payroll_periods p WHERE p.tenant_id = ? ORDER BY p.period DESC').bind(c.get('tenantId')).all()).results;
  return c.json({ periods: rows });
});

async function computeDraftItems(db: D1Database, tenantId: string, periodId: string) {
  const settings = await loadSettings(db, tenantId);
  const staff = (await db.prepare('SELECT id, basic_salary_cents FROM staff WHERE tenant_id = ? AND active = 1').bind(tenantId).all<{ id: string; basic_salary_cents: number }>()).results;
  const stmts: D1PreparedStatement[] = [];
  for (const s of staff) {
    const comm = await db.prepare("SELECT COALESCE(SUM(amount_cents),0) AS t FROM commission_ledger WHERE tenant_id = ? AND staff_id = ? AND state = 'approved' AND payroll_item_id IS NULL").bind(tenantId, s.id).first<{ t: number }>();
    const adv = await db.prepare('SELECT COALESCE(SUM(amount_cents),0) AS t FROM salary_advances WHERE tenant_id = ? AND staff_id = ? AND recovered_in_payroll_item_id IS NULL').bind(tenantId, s.id).first<{ t: number }>();
    const existing = await db.prepare('SELECT bonus_cents, overtime_cents, deduction_cents FROM payroll_items WHERE payroll_period_id = ? AND staff_id = ?').bind(periodId, s.id).first<{ bonus_cents: number; overtime_cents: number; deduction_cents: number }>();
    const commission = Math.max(0, comm?.t ?? 0);
    const advances = adv?.t ?? 0;
    let p;
    try {
      p = computePayroll({ basicCents: s.basic_salary_cents, approvedCommissionCents: commission, bonusCents: existing?.bonus_cents ?? 0, overtimeCents: existing?.overtime_cents ?? 0, authorizedDeductionCents: existing?.deduction_cents ?? 0, advancesCents: advances, statutory: settings.statutory });
    } catch {
      p = { grossCents: 0, statutoryCents: 0, statutoryBreakdown: [], netPayableCents: 0 };
    }
    stmts.push(
      db
        .prepare(
          `INSERT INTO payroll_items (id, tenant_id, payroll_period_id, staff_id, basic_cents, commission_cents, bonus_cents, overtime_cents, deduction_cents, advance_cents, statutory_cents, statutory_json, net_cents)
           VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)
           ON CONFLICT(payroll_period_id, staff_id) DO UPDATE SET basic_cents = excluded.basic_cents, commission_cents = excluded.commission_cents, advance_cents = excluded.advance_cents, statutory_cents = excluded.statutory_cents, statutory_json = excluded.statutory_json, net_cents = excluded.net_cents`
        )
        .bind(newId('pri'), tenantId, periodId, s.id, s.basic_salary_cents, commission, existing?.bonus_cents ?? 0, existing?.overtime_cents ?? 0, existing?.deduction_cents ?? 0, advances, p.statutoryCents, JSON.stringify(p.statutoryBreakdown), p.netPayableCents)
    );
  }
  return stmts;
}

finance.post('/payroll/periods', requirePerm('payroll.manage'), async (c) => {
  const a = actorOf(c);
  const b = await body(c, z.object({ period: z.string().regex(/^\d{4}-\d{2}$/) }));
  const db = c.env.DB;
  let p = await db.prepare('SELECT id, status FROM payroll_periods WHERE tenant_id = ? AND period = ?').bind(a.tenantId, b.period).first<{ id: string; status: string }>();
  if (p && p.status !== 'draft') throw conflict('This payroll period is finalised — use adjustments', 'locked');
  if (!p) {
    p = { id: newId('prp'), status: 'draft' };
    await db.prepare("INSERT INTO payroll_periods (id, tenant_id, period, status, created_at) VALUES (?,?,?, 'draft', ?)").bind(p.id, a.tenantId, b.period, nowMs()).run();
  }
  const stmts = await computeDraftItems(db, a.tenantId, p.id);
  if (stmts.length) await db.batch(stmts);
  return c.json({ id: p.id }, 201);
});

finance.get('/payroll/periods/:id', requirePerm('payroll.manage', 'payroll.approve'), async (c) => {
  const db = c.env.DB;
  const p = await db.prepare('SELECT * FROM payroll_periods WHERE id = ? AND tenant_id = ?').bind(c.req.param('id'), c.get('tenantId')).first();
  if (!p) throw notFound();
  const items = (await db.prepare('SELECT pi.*, s.display_name AS staff_name FROM payroll_items pi JOIN staff s ON s.id = pi.staff_id WHERE pi.payroll_period_id = ? ORDER BY s.sort_order, s.display_name').bind(c.req.param('id')).all()).results;
  return c.json({ period: p, items });
});

finance.patch('/payroll/items/:id', requirePerm('payroll.manage'), async (c) => {
  const a = actorOf(c);
  const b = await body(c, z.object({ bonusCents: z.number().int().min(0), overtimeCents: z.number().int().min(0), deductionCents: z.number().int().min(0) }));
  const db = c.env.DB;
  const item = await db.prepare("SELECT pi.payroll_period_id FROM payroll_items pi JOIN payroll_periods p ON p.id = pi.payroll_period_id WHERE pi.id = ? AND pi.tenant_id = ? AND p.status = 'draft'").bind(c.req.param('id'), a.tenantId).first<{ payroll_period_id: string }>();
  if (!item) throw conflict('Only draft payroll can be edited', 'locked');
  await db.batch([db.prepare('UPDATE payroll_items SET bonus_cents = ?, overtime_cents = ?, deduction_cents = ? WHERE id = ?').bind(b.bonusCents, b.overtimeCents, b.deductionCents, c.req.param('id')), auditStatement(db, a.tenantId, a, 'payroll.item_update', 'payroll_item', c.req.param('id'), undefined, b)]);
  const stmts = await computeDraftItems(db, a.tenantId, item.payroll_period_id);
  await db.batch(stmts);
  return c.json({ ok: true });
});

finance.post('/payroll/periods/:id/approve', requirePerm('payroll.approve'), async (c) => {
  const a = actorOf(c);
  const db = c.env.DB;
  const p = await db.prepare("SELECT id, period FROM payroll_periods WHERE id = ? AND tenant_id = ? AND status = 'draft'").bind(c.req.param('id'), a.tenantId).first<{ id: string; period: string }>();
  if (!p) throw conflict('Payroll is not in draft', 'locked');
  await db.batch(await computeDraftItems(db, a.tenantId, p.id));
  const items = (await db.prepare('SELECT * FROM payroll_items WHERE payroll_period_id = ?').bind(p.id).all<Record<string, number | string>>()).results;
  const now = nowMs();
  const stmts: D1PreparedStatement[] = [db.prepare("UPDATE payroll_periods SET status = 'approved', approved_by = ?, approved_at = ? WHERE id = ? AND status = 'draft'").bind(a.id, now, p.id)];
  for (const it of items) {
    stmts.push(
      db.prepare("UPDATE commission_ledger SET payroll_item_id = ?, updated_at = ? WHERE tenant_id = ? AND staff_id = ? AND state = 'approved' AND payroll_item_id IS NULL").bind(it.id, now, a.tenantId, it.staff_id),
      db.prepare('UPDATE salary_advances SET recovered_in_payroll_item_id = ? WHERE tenant_id = ? AND staff_id = ? AND recovered_in_payroll_item_id IS NULL').bind(it.id, a.tenantId, it.staff_id)
    );
    const gross = Number(it.basic_cents) + Number(it.bonus_cents) + Number(it.overtime_cents) + Number(it.commission_cents);
    if (gross > 0) stmts.push(...journalStatements(db, a.tenantId, { sourceType: 'payroll', sourceId: String(it.id), memo: `Payroll ${p.period}`, at: now, actorId: a.id, lines: payrollJournal({ basic: Number(it.basic_cents), bonus: Number(it.bonus_cents), overtime: Number(it.overtime_cents), commission: Number(it.commission_cents), statutory: Number(it.statutory_cents), otherDeductions: Number(it.deduction_cents), advances: Number(it.advance_cents) }) }));
  }
  stmts.push(auditStatement(db, a.tenantId, a, 'payroll.approve', 'payroll_period', p.id, undefined, { period: p.period }));
  await db.batch(stmts);
  return c.json({ ok: true });
});

finance.post('/payroll/items/:id/pay', requirePerm('payroll.approve'), async (c) => {
  const a = actorOf(c);
  const b = await body(c, z.object({ amountCents: z.number().int().positive(), method }));
  const key = c.req.header('Idempotency-Key');
  if (!key) throw badRequest('Idempotency-Key header is required');
  const db = c.env.DB;
  const it = await db.prepare("SELECT pi.*, p.status FROM payroll_items pi JOIN payroll_periods p ON p.id = pi.payroll_period_id WHERE pi.id = ? AND pi.tenant_id = ?").bind(c.req.param('id'), a.tenantId).first<Record<string, number | string>>();
  if (!it) throw notFound();
  const prior = await db.prepare('SELECT id FROM salary_payments WHERE tenant_id = ? AND idempotency_key = ?').bind(a.tenantId, key).first<{ id: string }>();
  if (prior) return c.json({ id: prior.id, replay: true });
  if (it.status === 'draft') throw conflict('Approve the payroll before paying', 'not_approved');
  if (Number(it.paid_cents) + b.amountCents > Number(it.net_cents)) throw conflict('Payment exceeds the net salary payable', 'overpay');
  const payId = `spm_${(await sha256Hex(`${a.tenantId}:${key}`)).slice(0, 20)}`;
  const now = nowMs();
  const fully = Number(it.paid_cents) + b.amountCents === Number(it.net_cents);
  try {
    await db.batch([
      db.prepare('INSERT INTO salary_payments (id, tenant_id, payroll_item_id, amount_cents, method, idempotency_key, paid_at, created_by) VALUES (?,?,?,?,?,?,?,?)').bind(payId, a.tenantId, it.id, b.amountCents, b.method, key, now, a.id),
      // Guarded update: the CHECK-free predicate prevents a concurrent double payment from exceeding net pay.
      db.prepare('UPDATE payroll_items SET paid_cents = paid_cents + ? WHERE id = ? AND paid_cents + ? <= net_cents').bind(b.amountCents, it.id, b.amountCents),
      db.prepare('INSERT INTO batch_guard (reason) SELECT ? WHERE (SELECT paid_cents FROM payroll_items WHERE id = ?) <> ?').bind('overpay', it.id, Number(it.paid_cents) + b.amountCents),
      ...(fully ? [db.prepare("UPDATE commission_ledger SET state = 'paid', updated_at = ? WHERE payroll_item_id = ?").bind(now, it.id)] : []),
      ...journalStatements(db, a.tenantId, { sourceType: 'salary_payment', sourceId: payId, memo: 'Salary paid', at: now, actorId: a.id, lines: salaryPaymentJournal(b.amountCents, b.method) }),
      auditStatement(db, a.tenantId, a, 'payroll.pay', 'payroll_item', String(it.id), { paid: it.paid_cents }, { amount: b.amountCents, method: b.method }),
    ]);
  } catch (err) {
    if (isUniqueViolation(err)) return c.json({ id: payId, replay: true });
    if (isCheckViolation(err)) throw conflict('This salary was just paid by someone else — refresh', 'stale');
    throw err;
  }
  const periodDone = await db.prepare("SELECT COUNT(*) AS n FROM payroll_items WHERE payroll_period_id = ? AND paid_cents < net_cents").bind(it.payroll_period_id).first<{ n: number }>();
  if ((periodDone?.n ?? 1) === 0) await db.prepare("UPDATE payroll_periods SET status = 'paid' WHERE id = ?").bind(it.payroll_period_id).run();
  return c.json({ id: payId, replay: false }, 201);
});

finance.post('/payroll/advances', requirePerm('payroll.approve'), async (c) => {
  const a = actorOf(c);
  const b = await body(c, z.object({ staffId: z.string(), amountCents: z.number().int().positive(), method, note: z.string().max(200).optional() }));
  const id = newId('adv');
  const now = nowMs();
  await c.env.DB.batch([
    c.env.DB.prepare('INSERT INTO salary_advances (id, tenant_id, staff_id, amount_cents, method, given_at, note, created_by) VALUES (?,?,?,?,?,?,?,?)').bind(id, a.tenantId, b.staffId, b.amountCents, b.method, now, b.note ?? null, a.id),
    ...journalStatements(c.env.DB, a.tenantId, { sourceType: 'salary_advance', sourceId: id, memo: 'Salary advance', at: now, actorId: a.id, lines: salaryAdvanceJournal(b.amountCents, b.method) }),
    auditStatement(c.env.DB, a.tenantId, a, 'payroll.advance', 'salary_advance', id, undefined, b),
  ]);
  return c.json({ id }, 201);
});

finance.get('/payroll/advances', requirePerm('payroll.manage', 'payroll.approve'), async (c) => {
  const rows = (await c.env.DB.prepare('SELECT a.*, s.display_name AS staff_name FROM salary_advances a JOIN staff s ON s.id = a.staff_id WHERE a.tenant_id = ? ORDER BY a.given_at DESC LIMIT 200').bind(c.get('tenantId')).all()).results;
  return c.json({ advances: rows });
});

// Payslip (owner/accountant for anyone; staff for themselves).
finance.get('/payroll/items/:id/payslip', requirePerm('payroll.manage', 'payroll.approve', 'self.earnings'), async (c) => {
  const a = actorOf(c);
  const it = await c.env.DB.prepare('SELECT pi.*, p.period, p.status, s.display_name AS staff_name FROM payroll_items pi JOIN payroll_periods p ON p.id = pi.payroll_period_id JOIN staff s ON s.id = pi.staff_id WHERE pi.id = ? AND pi.tenant_id = ?').bind(c.req.param('id'), a.tenantId).first<Record<string, unknown>>();
  if (!it) throw notFound();
  if (!a.permissions.has('payroll.manage') && !a.permissions.has('payroll.approve') && it.staff_id !== a.staffId) throw forbidden();
  if (it.status === 'draft' && !a.permissions.has('payroll.manage')) throw forbidden('Payslip is not final yet');
  const payments = (await c.env.DB.prepare('SELECT amount_cents, method, paid_at FROM salary_payments WHERE payroll_item_id = ?').bind(it.id).all()).results;
  return c.json({ payslip: it, payments });
});

// ── Expenses ───────────────────────────────────────────────────────────
finance.get('/expenses', requirePerm('expenses.manage', 'finance.view'), async (c) => {
  const r = range(c);
  const rows = (await c.env.DB.prepare('SELECT e.*, u.display_name AS created_by_name FROM expenses e LEFT JOIN users u ON u.id = e.created_by WHERE e.tenant_id = ? AND e.expense_date BETWEEN ? AND ? ORDER BY e.expense_date DESC, e.created_at DESC').bind(c.get('tenantId'), r.from, r.to).all()).results;
  return c.json({ expenses: rows, categories: Object.keys(EXPENSE_CATEGORY_ACCOUNT) });
});

finance.post('/expenses', requirePerm('expenses.manage'), async (c) => {
  const a = actorOf(c);
  const b = await body(c, z.object({ category: z.enum(['rent', 'electricity', 'water', 'internet', 'salon_products', 'equipment', 'marketing', 'other']), description: z.string().min(2).max(200), amountCents: z.number().int().positive(), paidFrom: method, expenseDate: z.string().regex(dateRe) }));
  const key = c.req.header('Idempotency-Key') ?? newId('exk');
  const id = newId('exp');
  const at = colomboToUtcMs(b.expenseDate, '12:00');
  try {
    await c.env.DB.batch([
      c.env.DB.prepare('INSERT INTO expenses (id, tenant_id, category, description, amount_cents, paid_from, expense_date, idempotency_key, created_by, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)').bind(id, a.tenantId, b.category, b.description, b.amountCents, b.paidFrom, b.expenseDate, key, a.id, nowMs()),
      ...journalStatements(c.env.DB, a.tenantId, { sourceType: 'expense', sourceId: id, memo: b.description, at, actorId: a.id, lines: expenseJournal(b.category, b.amountCents, b.paidFrom) }),
      auditStatement(c.env.DB, a.tenantId, a, 'expense.create', 'expense', id, undefined, b),
    ]);
  } catch (err) {
    if (isUniqueViolation(err)) return c.json({ replay: true });
    throw err;
  }
  return c.json({ id }, 201);
});

// ── Accounting ─────────────────────────────────────────────────────────
async function accountBalances(db: D1Database, tenantId: string, from?: string, to?: string) {
  const rows = (
    await db
      .prepare(
        `SELECT jl.account_code, SUM(jl.debit_cents) AS dr, SUM(jl.credit_cents) AS cr FROM journal_lines jl JOIN journal_entries je ON je.id = jl.entry_id
          WHERE jl.tenant_id = ? ${from ? 'AND je.entry_date >= ? AND je.entry_date <= ?' : ''} GROUP BY jl.account_code`
      )
      .bind(tenantId, ...(from ? [from, to] : []))
      .all<{ account_code: string; dr: number; cr: number }>()
  ).results;
  const byCode = new Map(rows.map((r) => [r.account_code, r]));
  return Object.entries(ACCOUNTS).map(([key, acc]) => {
    const r = byCode.get(acc.code);
    const debit = r?.dr ?? 0;
    const credit = r?.cr ?? 0;
    const natural = ['asset', 'expense', 'contra_revenue'].includes(acc.type) ? debit - credit : credit - debit;
    return { key, code: acc.code, name: acc.name, type: acc.type, debitCents: debit, creditCents: credit, balanceCents: natural };
  });
}

function profitAndLoss(bal: Awaited<ReturnType<typeof accountBalances>>) {
  const sum = (t: string) => bal.filter((b) => b.type === t).reduce((s, b) => s + b.balanceCents, 0);
  const revenue = sum('revenue');
  const contra = sum('contra_revenue');
  const expenses = sum('expense');
  return { revenueCents: revenue, discountsAndRefundsCents: contra, netRevenueCents: revenue - contra, expensesCents: expenses, netProfitCents: revenue - contra - expenses, lines: bal.filter((b) => ['revenue', 'contra_revenue', 'expense'].includes(b.type) && (b.debitCents || b.creditCents)) };
}

finance.get('/accounting/pnl', requirePerm('accounting.view'), async (c) => {
  const r = range(c);
  return c.json(profitAndLoss(await accountBalances(c.env.DB, c.get('tenantId'), r.from, r.to)));
});

finance.get('/accounting/trial-balance', requirePerm('accounting.view'), async (c) => {
  const bal = await accountBalances(c.env.DB, c.get('tenantId'));
  const debits = bal.reduce((s, b) => s + b.debitCents, 0);
  const credits = bal.reduce((s, b) => s + b.creditCents, 0);
  return c.json({ accounts: bal, totals: { debitCents: debits, creditCents: credits, balanced: debits === credits } });
});

finance.get('/accounting/journal', requirePerm('accounting.view'), async (c) => {
  const r = range(c);
  const { limit, offset } = paginate(c, 200);
  const entries = (await c.env.DB.prepare('SELECT je.*, u.display_name AS posted_by_name FROM journal_entries je LEFT JOIN users u ON u.id = je.posted_by WHERE je.tenant_id = ? AND je.entry_date BETWEEN ? AND ? ORDER BY je.posted_at DESC LIMIT ? OFFSET ?').bind(c.get('tenantId'), r.from, r.to, limit, offset).all<{ id: string }>()).results;
  const ids = entries.map((e) => e.id);
  const lines = ids.length ? (await c.env.DB.prepare(`SELECT entry_id, account_code, debit_cents, credit_cents, memo FROM journal_lines WHERE entry_id IN (${ids.map(() => '?').join(',')})`).bind(...ids).all<{ entry_id: string }>()).results : [];
  const names = Object.fromEntries(Object.values(ACCOUNTS).map((a) => [a.code, a.name]));
  return c.json({ entries: entries.map((e) => ({ ...e, lines: lines.filter((l) => l.entry_id === e.id).map((l) => ({ ...l, account_name: names[(l as unknown as { account_code: string }).account_code] })) })) });
});

async function cashSummary(db: D1Database, tenantId: string, date: string) {
  const s = colomboToUtcMs(date, '00:00');
  const e = s + 86_400_000;
  const pay = (await db.prepare('SELECT method, SUM(amount_cents) AS t FROM payments WHERE tenant_id = ? AND received_at >= ? AND received_at < ? GROUP BY method').bind(tenantId, s, e).all<{ method: string; t: number }>()).results;
  const ref = (await db.prepare('SELECT method, SUM(amount_cents) AS t FROM refunds WHERE tenant_id = ? AND refunded_at >= ? AND refunded_at < ? GROUP BY method').bind(tenantId, s, e).all<{ method: string; t: number }>()).results;
  const exp = await db.prepare("SELECT COALESCE(SUM(amount_cents),0) AS t FROM expenses WHERE tenant_id = ? AND expense_date = ? AND paid_from = 'cash'").bind(tenantId, date).first<{ t: number }>();
  const sal = await db.prepare("SELECT COALESCE(SUM(amount_cents),0) AS t FROM salary_payments WHERE tenant_id = ? AND paid_at >= ? AND paid_at < ? AND method = 'cash'").bind(tenantId, s, e).first<{ t: number }>();
  const adv = await db.prepare("SELECT COALESCE(SUM(amount_cents),0) AS t FROM salary_advances WHERE tenant_id = ? AND given_at >= ? AND given_at < ? AND method = 'cash'").bind(tenantId, s, e).first<{ t: number }>();
  const g = (arr: Array<{ method: string; t: number }>, m: string) => arr.find((x) => x.method === m)?.t ?? 0;
  return {
    cashSalesCents: g(pay, 'cash'),
    cashRefundsCents: g(ref, 'cash'),
    cashExpensesCents: exp?.t ?? 0,
    cashSalaryCents: (sal?.t ?? 0) + (adv?.t ?? 0),
    expectedCashCents: g(pay, 'cash') - g(ref, 'cash') - (exp?.t ?? 0) - (sal?.t ?? 0) - (adv?.t ?? 0),
    cardCents: g(pay, 'card') - g(ref, 'card'),
    bankCents: g(pay, 'bank_transfer') - g(ref, 'bank_transfer'),
    loyaltyCents: g(pay, 'loyalty'),
  };
}

finance.get('/accounting/daily-closing', requirePerm('accounting.close_day', 'accounting.view'), async (c) => {
  const date = c.req.query('date') ?? utcMsToColombo(nowMs()).date;
  if (!dateRe.test(date)) throw badRequest('Invalid date');
  const t = c.get('tenantId');
  const closed = await c.env.DB.prepare('SELECT d.*, u.display_name AS closed_by_name FROM daily_closings d LEFT JOIN users u ON u.id = d.closed_by WHERE d.tenant_id = ? AND d.business_date = ?').bind(t, date).first();
  return c.json({ date, summary: await cashSummary(c.env.DB, t, date), closing: closed ?? null });
});

finance.post('/accounting/daily-closing', requirePerm('accounting.close_day'), async (c) => {
  const a = actorOf(c);
  const b = await body(c, z.object({ date: z.string().regex(dateRe), countedCashCents: z.number().int().min(0), notes: z.string().max(400).optional() }));
  const s = await cashSummary(c.env.DB, a.tenantId, b.date);
  const id = newId('dcl');
  try {
    await c.env.DB.batch([
      c.env.DB.prepare('INSERT INTO daily_closings (id, tenant_id, business_date, expected_cash_cents, counted_cash_cents, variance_cents, card_cents, bank_cents, notes, closed_by, closed_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)').bind(id, a.tenantId, b.date, s.expectedCashCents, b.countedCashCents, b.countedCashCents - s.expectedCashCents, s.cardCents, s.bankCents, b.notes ?? null, a.id, nowMs()),
      auditStatement(c.env.DB, a.tenantId, a, 'day.close', 'daily_closing', id, undefined, { ...b, expected: s.expectedCashCents }),
    ]);
  } catch (err) {
    if (isUniqueViolation(err)) throw conflict('This day is already closed', 'already_closed');
    throw err;
  }
  return c.json({ id, varianceCents: b.countedCashCents - s.expectedCashCents }, 201);
});

// ── Loyalty admin ──────────────────────────────────────────────────────
finance.get('/loyalty/lookup', requirePerm('pos.checkout', 'customers.view'), async (c) => {
  const phone = normalizePhone(c.req.query('phone') ?? '');
  if (!phone) throw badRequest('Enter a valid mobile number');
  const t = c.get('tenantId');
  const cust = await c.env.DB.prepare('SELECT id, full_name FROM customers WHERE tenant_id = ? AND phone = ? AND merged_into_id IS NULL AND deleted_at IS NULL').bind(t, phone).first<{ id: string; full_name: string }>();
  if (!cust) throw notFound('No customer with this number');
  return c.json({ customer: cust, loyalty: await loyaltySummary(c.env.DB, t, cust.id) });
});

finance.post('/loyalty/adjust', requirePerm('loyalty.adjust'), async (c) => {
  const a = actorOf(c);
  const b = await body(c, z.object({ customerId: z.string(), points: z.number().int().refine((v) => v !== 0), reason: z.string().min(3).max(200), kind: z.enum(['adjustment', 'bonus']).default('adjustment') }));
  const settings = await loadSettings(c.env.DB, a.tenantId);
  const now = nowMs();
  const id = newId('loy');
  const value = redemptionValueCents(Math.abs(b.points), settings.loyalty);
  try {
    await c.env.DB.batch([
      c.env.DB.prepare('INSERT OR IGNORE INTO loyalty_accounts (tenant_id, customer_id, balance, lifetime_earned, updated_at) VALUES (?,?,0,0,?)').bind(a.tenantId, b.customerId, now),
      c.env.DB.prepare('INSERT INTO loyalty_ledger (id, tenant_id, customer_id, kind, points, note, dedupe_key, created_by, created_at) VALUES (?,?,?,?,?,?,?,?,?)').bind(id, a.tenantId, b.customerId, b.kind, b.points, b.reason, `manual:${id}`, a.id, now),
      c.env.DB.prepare('UPDATE loyalty_accounts SET balance = balance + ?, lifetime_earned = lifetime_earned + MAX(?, 0), updated_at = ? WHERE tenant_id = ? AND customer_id = ?').bind(b.points, b.points, now, a.tenantId, b.customerId),
      ...(value > 0 ? journalStatements(c.env.DB, a.tenantId, { sourceType: 'loyalty_adjustment', sourceId: id, memo: b.reason, at: now, actorId: a.id, lines: b.points > 0 ? [dr('LOYALTY_EXPENSE', value), cr('LOYALTY_LIABILITY', value)] : [dr('LOYALTY_LIABILITY', value), cr('LOYALTY_EXPENSE', value)] }) : []),
      auditStatement(c.env.DB, a.tenantId, a, 'loyalty.adjust', 'customer', b.customerId, undefined, b),
    ]);
  } catch (err) {
    if (isCheckViolation(err)) throw conflict('Adjustment would make the balance negative', 'negative_balance');
    throw err;
  }
  return c.json({ id }, 201);
});

// ── Dashboard & reports ────────────────────────────────────────────────
finance.get('/reports/dashboard', requirePerm('dashboard.view'), async (c) => {
  const a = actorOf(c);
  const t = a.tenantId;
  const r = range(c);
  const db = c.env.DB;
  const now = nowMs();
  const today = utcMsToColombo(now).date;
  const todayStart = colomboToUtcMs(today, '00:00');
  const showFinance = a.permissions.has('finance.view');
  const [todayAppts, upcoming, statusMix, peak, newVsReturning, topServices, topStaff, sms] = await db.batch([
    db.prepare("SELECT status, COUNT(*) AS n FROM appointments WHERE tenant_id = ? AND start_at >= ? AND start_at < ? GROUP BY status").bind(t, todayStart, todayStart + 86_400_000),
    db.prepare("SELECT a.id, a.reference, a.start_at, a.status, c.full_name AS customer, s.display_name AS staff, (SELECT group_concat(service_name_snapshot, ', ') FROM appointment_items WHERE appointment_id = a.id) AS services FROM appointments a JOIN customers c ON c.id = a.customer_id JOIN staff s ON s.id = a.primary_staff_id WHERE a.tenant_id = ? AND a.start_at >= ? AND a.status IN ('pending','confirmed','checked_in') ORDER BY a.start_at LIMIT 8").bind(t, now - 30 * 60_000),
    db.prepare('SELECT status, COUNT(*) AS n FROM appointments WHERE tenant_id = ? AND start_at >= ? AND start_at < ? GROUP BY status').bind(t, r.startMs, r.endMs),
    db.prepare("SELECT CAST(((start_at / 60000 + 330) % 1440) / 60 AS INTEGER) AS hour, COUNT(*) AS n FROM appointments WHERE tenant_id = ? AND start_at >= ? AND start_at < ? AND status NOT IN ('cancelled') GROUP BY hour ORDER BY hour").bind(t, r.startMs, r.endMs),
    db.prepare(`SELECT SUM(CASE WHEN first_visit >= ? THEN 1 ELSE 0 END) AS new_customers, SUM(CASE WHEN first_visit < ? THEN 1 ELSE 0 END) AS returning_customers
                  FROM (SELECT a.customer_id, (SELECT MIN(start_at) FROM appointments x WHERE x.customer_id = a.customer_id AND x.status = 'completed') AS first_visit
                          FROM appointments a WHERE a.tenant_id = ? AND a.status = 'completed' AND a.start_at >= ? AND a.start_at < ? GROUP BY a.customer_id)`).bind(r.startMs, r.startMs, t, r.startMs, r.endMs),
    db.prepare("SELECT ii.name_snapshot AS name, SUM(ii.quantity) AS qty, SUM(ii.net_cents) AS net FROM invoice_items ii JOIN invoices i ON i.id = ii.invoice_id WHERE i.tenant_id = ? AND i.status = 'issued' AND ii.item_type = 'service' AND i.issued_at >= ? AND i.issued_at < ? GROUP BY ii.item_id ORDER BY net DESC LIMIT 6").bind(t, r.startMs, r.endMs),
    db.prepare("SELECT s.display_name AS name, COUNT(DISTINCT l.invoice_id) AS services, SUM(l.base_cents) AS revenue, SUM(l.amount_cents) AS commission FROM commission_ledger l JOIN staff s ON s.id = l.staff_id WHERE l.tenant_id = ? AND l.created_at >= ? AND l.created_at < ? AND l.state != 'reversed' GROUP BY l.staff_id ORDER BY revenue DESC LIMIT 6").bind(t, r.startMs, r.endMs),
    db.prepare('SELECT status, COUNT(*) AS n, SUM(segments) AS segments FROM sms_logs WHERE tenant_id = ? AND created_at >= ? AND created_at < ? GROUP BY status').bind(t, r.startMs, r.endMs),
  ]);
  const mix = Object.fromEntries((statusMix.results as Array<{ status: string; n: number }>).map((x) => [x.status, x.n]));
  const totalAppts = Object.values(mix).reduce((s: number, n) => s + Number(n), 0);
  const todayMix = Object.fromEntries((todayAppts.results as Array<{ status: string; n: number }>).map((x) => [x.status, x.n]));
  const out: Record<string, unknown> = {
    range: { from: r.from, to: r.to },
    today: { total: Object.values(todayMix).reduce((s: number, n) => s + Number(n), 0), completed: todayMix.completed ?? 0, inProgress: todayMix.in_progress ?? 0, upcoming: (todayMix.confirmed ?? 0) + (todayMix.pending ?? 0) + (todayMix.checked_in ?? 0) },
    upcoming: upcoming.results,
    appointments: { total: totalAppts, byStatus: mix, cancellationRate: totalAppts ? Number(mix.cancelled ?? 0) / totalAppts : 0, noShowRate: totalAppts ? Number(mix.no_show ?? 0) / totalAppts : 0 },
    peakHours: peak.results,
    customers: newVsReturning.results[0] ?? { new_customers: 0, returning_customers: 0 },
    topServices: showFinance ? topServices.results : (topServices.results as Array<Record<string, unknown>>).map((x) => ({ name: x.name, qty: x.qty })),
    topStaff: showFinance ? topStaff.results : [],
    sms: sms.results,
  };
  if (showFinance) {
    const [rev, pays, refunds, outstanding, comm, exp, loyaltyBal, daily] = await db.batch([
      db.prepare("SELECT COALESCE(SUM(total_cents - tax_cents),0) AS net, COALESCE(SUM(gross_cents),0) AS gross, COALESCE(SUM(discount_cents),0) AS disc, COUNT(*) AS n FROM invoices WHERE tenant_id = ? AND status = 'issued' AND issued_at >= ? AND issued_at < ?").bind(t, r.startMs, r.endMs),
      db.prepare('SELECT method, SUM(amount_cents) AS t FROM payments WHERE tenant_id = ? AND received_at >= ? AND received_at < ? GROUP BY method').bind(t, r.startMs, r.endMs),
      db.prepare('SELECT COALESCE(SUM(amount_cents),0) AS t FROM refunds WHERE tenant_id = ? AND refunded_at >= ? AND refunded_at < ?').bind(t, r.startMs, r.endMs),
      db.prepare("SELECT COALESCE(SUM(total_cents - paid_cents),0) AS t, COUNT(*) AS n FROM invoices WHERE tenant_id = ? AND status = 'issued' AND paid_cents < total_cents").bind(t),
      db.prepare("SELECT state, SUM(amount_cents) AS t FROM commission_ledger WHERE tenant_id = ? AND created_at >= ? AND created_at < ? GROUP BY state").bind(t, r.startMs, r.endMs),
      db.prepare('SELECT category, SUM(amount_cents) AS t FROM expenses WHERE tenant_id = ? AND expense_date BETWEEN ? AND ? GROUP BY category').bind(t, r.from, r.to),
      db.prepare('SELECT COALESCE(SUM(balance),0) AS pts FROM loyalty_accounts WHERE tenant_id = ?').bind(t),
      db.prepare("SELECT date((issued_at / 1000) + 19800, 'unixepoch') AS day, SUM(total_cents - tax_cents) AS net FROM invoices WHERE tenant_id = ? AND status = 'issued' AND issued_at >= ? AND issued_at < ? GROUP BY day ORDER BY day").bind(t, r.startMs, r.endMs),
    ]);
    const settings = await loadSettings(db, t);
    const bal = await accountBalances(db, t, r.from, r.to);
    const allTime = await accountBalances(db, t);
    const pl = profitAndLoss(bal);
    const revRow = rev.results[0] as { net: number; gross: number; disc: number; n: number };
    const days: Array<{ day: string; net: number }> = [];
    const dailyMap = new Map((daily.results as Array<{ day: string; net: number }>).map((d) => [d.day, d.net]));
    for (let d = r.from; d <= r.to && days.length < 400; d = addDays(d, 1)) days.push({ day: d, net: dailyMap.get(d) ?? 0 });
    Object.assign(out, {
      finance: {
        revenueCents: revRow.net,
        grossSalesCents: revRow.gross,
        discountsCents: revRow.disc,
        invoices: revRow.n,
        refundsCents: (refunds.results[0] as { t: number }).t,
        payments: pays.results,
        outstandingCents: (outstanding.results[0] as { t: number }).t,
        outstandingInvoices: (outstanding.results[0] as { n: number }).n,
        commission: comm.results,
        salariesPayableCents: allTime.find((x) => x.key === 'PAYROLL_PAYABLE')?.balanceCents ?? 0,
        commissionPayableCents: allTime.find((x) => x.key === 'COMMISSION_PAYABLE')?.balanceCents ?? 0,
        expenses: exp.results,
        expensesCents: (exp.results as Array<{ t: number }>).reduce((s, x) => s + x.t, 0),
        estimatedNetProfitCents: pl.netProfitCents,
        loyaltyLiabilityCents: redemptionValueCents((loyaltyBal.results[0] as { pts: number }).pts, settings.loyalty),
        loyaltyPointsOutstanding: (loyaltyBal.results[0] as { pts: number }).pts,
        daily: days,
      },
    });
  }
  return c.json(out, 200, { 'Cache-Control': 'private, no-store' });
});

const csvEscape = (v: unknown) => {
  const s = v == null ? '' : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : /^[=+\-@]/.test(s) ? `'${s}` : s;
};

finance.get('/reports/export', requirePerm('finance.view', 'accounting.view'), async (c) => {
  const r = range(c);
  const t = c.get('tenantId');
  const type = c.req.query('type') ?? 'invoices';
  const queries: Record<string, { sql: string; binds: unknown[] }> = {
    invoices: { sql: "SELECT i.invoice_number, datetime(i.issued_at/1000 + 19800, 'unixepoch') AS issued_colombo, c.full_name AS customer, i.gross_cents/100.0 AS gross, i.discount_cents/100.0 AS discount, i.tax_cents/100.0 AS tax, i.total_cents/100.0 AS total, i.paid_cents/100.0 AS paid, i.refunded_cents/100.0 AS refunded, i.payment_status, i.status FROM invoices i LEFT JOIN customers c ON c.id = i.customer_id WHERE i.tenant_id = ? AND i.issued_at >= ? AND i.issued_at < ? ORDER BY i.issued_at", binds: [t, r.startMs, r.endMs] },
    payments: { sql: "SELECT i.invoice_number, p.method, p.amount_cents/100.0 AS amount, p.reference, datetime(p.received_at/1000 + 19800, 'unixepoch') AS received_colombo FROM payments p JOIN invoices i ON i.id = p.invoice_id WHERE p.tenant_id = ? AND p.received_at >= ? AND p.received_at < ? ORDER BY p.received_at", binds: [t, r.startMs, r.endMs] },
    appointments: { sql: "SELECT a.reference, datetime(a.start_at/1000 + 19800, 'unixepoch') AS start_colombo, a.status, a.channel, c.full_name AS customer, s.display_name AS stylist, a.quoted_total_cents/100.0 AS quoted FROM appointments a JOIN customers c ON c.id = a.customer_id JOIN staff s ON s.id = a.primary_staff_id WHERE a.tenant_id = ? AND a.start_at >= ? AND a.start_at < ? ORDER BY a.start_at", binds: [t, r.startMs, r.endMs] },
    commission: { sql: "SELECT s.display_name AS staff, i.invoice_number, l.basis, l.base_cents/100.0 AS base, l.amount_cents/100.0 AS commission, l.state, l.kind, datetime(l.created_at/1000 + 19800, 'unixepoch') AS created_colombo FROM commission_ledger l JOIN staff s ON s.id = l.staff_id LEFT JOIN invoices i ON i.id = l.invoice_id WHERE l.tenant_id = ? AND l.created_at >= ? AND l.created_at < ? ORDER BY l.created_at", binds: [t, r.startMs, r.endMs] },
    expenses: { sql: 'SELECT expense_date, category, description, amount_cents/100.0 AS amount, paid_from FROM expenses WHERE tenant_id = ? AND expense_date BETWEEN ? AND ? ORDER BY expense_date', binds: [t, r.from, r.to] },
  };
  const q = queries[type];
  if (!q) throw badRequest('Unknown export type');
  const rows = (await c.env.DB.prepare(q.sql).bind(...q.binds).all<Record<string, unknown>>()).results;
  const headers = rows[0] ? Object.keys(rows[0]) : ['no_data'];
  const csv = '\uFEFF' + [headers.join(','), ...rows.map((row) => headers.map((h) => csvEscape(row[h])).join(','))].join('\r\n');
  return new Response(csv, { headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="five-seasons-${type}-${r.from}_${r.to}.csv"`, 'Cache-Control': 'private, no-store' } });
});
