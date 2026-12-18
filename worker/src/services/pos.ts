import type { Env, Actor } from '../env';
import { auditStatement, journalStatements, loadSettings, newId, nowMs, sha256Hex } from '../lib/db';
import { badRequest, conflict, forbidden, isCheckViolation, isUniqueViolation, notFound } from '../lib/http';
import { computeCheckout, CheckoutError, type PaymentMethod } from '../../../shared/domain/checkout';
import { resolveCommissionRule, commissionReversal, type CommissionRule } from '../../../shared/domain/commission';
import { resolvePrice } from '../../../shared/domain/pricing';
import { pointsEarned, redemptionValueCents, tierFor } from '../../../shared/domain/loyalty';
import {
  commissionAccrualJournal,
  commissionReversalJournal,
  loyaltyIssueJournal,
  paymentJournal,
  refundJournal,
  saleJournal,
  dr,
  cr,
} from '../../../shared/domain/accounting';
import { formatLkr } from '../../../shared/domain/money';
import { utcMsToColombo } from '../../../shared/domain/time';
import { loadPriceRules } from './booking';
import { enqueue } from './notify';

export interface CheckoutRequest {
  appointmentId?: string | null;
  customerId?: string | null;
  lines: Array<{
    itemType: 'service' | 'product';
    itemId: string;
    quantity: number;
    unitPriceCents?: number | null; // manual price override (needs discounts.manual)
    lineDiscountCents?: number;
    staff: Array<{ staffId: string; weight?: number }>;
  }>;
  invoiceDiscountCents?: number;
  discountReason?: string | null;
  redeemPoints?: number;
  payments: Array<{ method: PaymentMethod; amountCents: number; reference?: string | null }>;
}

export async function loadCommissionRules(db: D1Database, tenantId: string): Promise<CommissionRule[]> {
  const rows = (await db.prepare('SELECT * FROM commission_rules WHERE tenant_id = ?').bind(tenantId).all<Record<string, unknown>>()).results;
  return rows.map((r) => ({
    id: String(r.id),
    itemType: r.item_type as 'service' | 'product',
    serviceId: (r.item_id as string) ?? null,
    staffId: (r.staff_id as string) ?? null,
    categoryId: (r.category_id as string) ?? null,
    calcType: r.calc_type as 'percent' | 'fixed',
    valueBps: (r.value_bps as number) ?? null,
    fixedCents: (r.fixed_cents as number) ?? null,
    effectiveFrom: Number(r.effective_from),
    effectiveTo: r.effective_to == null ? null : Number(r.effective_to),
  }));
}

/** Builds the loyalty statements: atomic redemption (CHECK balance >= 0 rolls back the batch on overdraw). */
function loyaltyStatements(db: D1Database, tenantId: string, customerId: string, opts: { redeem?: number; earn?: number; invoiceId: string; dedupe: string; actorId: string | null; expiresAt: number | null; now: number }) {
  const s: D1PreparedStatement[] = [db.prepare('INSERT OR IGNORE INTO loyalty_accounts (tenant_id, customer_id, balance, lifetime_earned, updated_at) VALUES (?,?,0,0,?)').bind(tenantId, customerId, opts.now)];
  if (opts.redeem) {
    s.push(
      db.prepare('INSERT INTO loyalty_ledger (id, tenant_id, customer_id, kind, points, invoice_id, note, dedupe_key, created_by, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)').bind(newId('loy'), tenantId, customerId, 'redeem', -opts.redeem, opts.invoiceId, 'Redeemed at checkout', `redeem:${opts.dedupe}`, opts.actorId, opts.now),
      db.prepare('UPDATE loyalty_accounts SET balance = balance - ?, updated_at = ? WHERE tenant_id = ? AND customer_id = ?').bind(opts.redeem, opts.now, tenantId, customerId)
    );
  }
  if (opts.earn) {
    s.push(
      db.prepare('INSERT INTO loyalty_ledger (id, tenant_id, customer_id, kind, points, invoice_id, note, expires_at, dedupe_key, created_by, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)').bind(newId('loy'), tenantId, customerId, 'earn', opts.earn, opts.invoiceId, 'Earned on payment', opts.expiresAt, `earn:${opts.dedupe}`, opts.actorId, opts.now),
      db.prepare('UPDATE loyalty_accounts SET balance = balance + ?, lifetime_earned = lifetime_earned + ?, updated_at = ? WHERE tenant_id = ? AND customer_id = ?').bind(opts.earn, opts.earn, opts.now, tenantId, customerId)
    );
  }
  return s;
}

export async function checkout(env: Env, tenantId: string, actor: Actor, req: CheckoutRequest, idempotencyKey: string) {
  const db = env.DB;
  if (!idempotencyKey || idempotencyKey.length < 8) throw badRequest('Idempotency-Key header is required');
  const existing = await db.prepare('SELECT id FROM invoices WHERE tenant_id = ? AND idempotency_key = ?').bind(tenantId, idempotencyKey).first<{ id: string }>();
  if (existing) return { invoiceId: existing.id, replay: true };

  const settings = await loadSettings(db, tenantId);
  const now = nowMs();
  let customerId = req.customerId ?? null;
  let appointment: { id: string; status: string; customer_id: string; invoice_id: string | null } | null = null;
  if (req.appointmentId) {
    appointment = await db.prepare('SELECT id, status, customer_id, invoice_id FROM appointments WHERE id = ? AND tenant_id = ?').bind(req.appointmentId, tenantId).first();
    if (!appointment) throw notFound('Appointment not found');
    if (appointment.invoice_id) throw conflict('This appointment has already been checked out', 'already_invoiced');
    if (['cancelled', 'no_show'].includes(appointment.status)) throw conflict('Cancelled appointments cannot be checked out');
    customerId = appointment.customer_id;
  }
  if ((req.redeemPoints ?? 0) > 0 && !customerId) throw badRequest('Select a customer to redeem points');
  const manualDiscount = (req.invoiceDiscountCents ?? 0) > 0 || req.lines.some((l) => (l.lineDiscountCents ?? 0) > 0 || l.unitPriceCents != null);
  if (manualDiscount && !actor.permissions.has('discounts.manual')) throw forbidden('Manual discounts and price overrides need manager approval');

  // Price every line on the server (client prices are never trusted).
  const serviceIds = req.lines.filter((l) => l.itemType === 'service').map((l) => l.itemId);
  const productIds = req.lines.filter((l) => l.itemType === 'product').map((l) => l.itemId);
  const services = serviceIds.length
    ? (await db.prepare(`SELECT id, name_en, category_id, base_price_cents, base_duration_minutes FROM services WHERE tenant_id = ? AND id IN (${serviceIds.map(() => '?').join(',')})`).bind(tenantId, ...serviceIds).all<{ id: string; name_en: string; category_id: string; base_price_cents: number; base_duration_minutes: number }>()).results
    : [];
  const products = productIds.length
    ? (await db.prepare(`SELECT id, name, price_cents, cost_cents, stock_qty FROM products WHERE tenant_id = ? AND active = 1 AND id IN (${productIds.map(() => '?').join(',')})`).bind(tenantId, ...productIds).all<{ id: string; name: string; price_cents: number; cost_cents: number; stock_qty: number }>()).results
    : [];
  const priceRules = serviceIds.length ? await loadPriceRules(db, tenantId, serviceIds) : [];
  const commissionRules = await loadCommissionRules(db, tenantId);
  const apptItems = appointment
    ? (await db.prepare('SELECT service_id, staff_id, price_cents_snapshot FROM appointment_items WHERE appointment_id = ?').bind(appointment.id).all<{ service_id: string; staff_id: string; price_cents_snapshot: number }>()).results
    : [];

  let loyaltyBalance = 0;
  if (customerId) {
    const acc = await db.prepare('SELECT balance FROM loyalty_accounts WHERE tenant_id = ? AND customer_id = ?').bind(tenantId, customerId).first<{ balance: number }>();
    loyaltyBalance = acc?.balance ?? 0;
  }

  const lines = req.lines.map((l) => {
    if (!l.staff.length && l.itemType === 'service') throw badRequest('Assign a stylist to every service');
    let name: string;
    let unit: number;
    let categoryId: string | null = null;
    if (l.itemType === 'service') {
      const s = services.find((x) => x.id === l.itemId);
      if (!s) throw badRequest('Unknown service');
      name = s.name_en;
      categoryId = s.category_id;
      // Appointment snapshot price wins (the customer was quoted it); otherwise resolve by primary stylist.
      const snap = apptItems.find((a) => a.service_id === l.itemId);
      unit = snap?.price_cents_snapshot ?? resolvePrice(priceRules, { serviceId: s.id, staffId: l.staff[0]?.staffId ?? null, at: now, basePriceCents: s.base_price_cents, baseDurationMinutes: s.base_duration_minutes }).priceCents;
    } else {
      const p = products.find((x) => x.id === l.itemId);
      if (!p) throw badRequest('Unknown or inactive product');
      if (p.stock_qty < l.quantity) throw conflict(`Only ${p.stock_qty} × ${p.name} in stock`, 'insufficient_stock');
      name = p.name;
      unit = p.price_cents;
    }
    if (l.unitPriceCents != null) unit = l.unitPriceCents;
    return {
      itemType: l.itemType,
      itemId: l.itemId,
      name,
      unitPriceCents: unit,
      quantity: l.quantity,
      lineDiscountCents: l.lineDiscountCents ?? 0,
      staff: l.staff.map((s) => ({ staffId: s.staffId, weight: s.weight ?? 1, rule: resolveCommissionRule(commissionRules, { itemType: l.itemType, itemId: l.itemId, categoryId, staffId: s.staffId, at: now }) })),
    };
  });

  let result;
  try {
    result = computeCheckout({ lines, invoiceDiscountCents: req.invoiceDiscountCents, taxBps: settings.taxBps, redeemPoints: req.redeemPoints, loyaltyBalance, payments: req.payments, commissionBasis: settings.commissionBasis, loyalty: settings.loyalty });
  } catch (err) {
    if (err instanceof CheckoutError) throw badRequest(err.message);
    throw err;
  }
  const discountShare = result.grossCents ? (result.discountCents * 10_000) / result.grossCents : 0;
  if (manualDiscount && discountShare > settings.manualDiscountMaxBps && !actor.roles.includes('owner')) throw forbidden(`Discounts above ${settings.manualDiscountMaxBps / 100}% need the owner`);

  const invoiceId = newId('inv');
  const year = Number(utcMsToColombo(now).date.slice(0, 4));
  const fullyPaid = result.outstandingCents === 0;
  const stmts: D1PreparedStatement[] = [
    db.prepare('INSERT INTO invoice_counters (tenant_id, year, last_number) VALUES (?,?,1) ON CONFLICT(tenant_id, year) DO UPDATE SET last_number = last_number + 1').bind(tenantId, year),
    db
      .prepare(
        `INSERT INTO invoices (id, tenant_id, invoice_number, customer_id, appointment_id, status, payment_status, gross_cents, discount_cents, tax_cents, total_cents, paid_cents, loyalty_points_redeemed, loyalty_value_cents, commission_basis, discount_reason, idempotency_key, issued_at, created_by)
         SELECT ?, ?, 'FS' || ? || '-' || printf('%05d', last_number), ?, ?, 'issued', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ? FROM invoice_counters WHERE tenant_id = ? AND year = ?`
      )
      .bind(invoiceId, tenantId, String(year).slice(2), customerId, appointment?.id ?? null, result.paymentStatus, result.grossCents, result.discountCents, result.taxCents, result.totalCents, result.appliedPaymentsCents + result.loyaltyValueCents, result.loyaltyRedeemedPoints, result.loyaltyValueCents, settings.commissionBasis, req.discountReason ?? null, idempotencyKey, now, actor.id, tenantId, year),
  ];

  let commissionEarnedTotal = 0;
  const commissionState = settings.commissionBasis === 'collected' || fullyPaid ? 'earned' : 'pending';
  for (const line of result.lines) {
    const itemId = newId('iit');
    stmts.push(
      db
        .prepare('INSERT INTO invoice_items (id, tenant_id, invoice_id, item_type, item_id, name_snapshot, unit_price_cents, quantity, gross_cents, line_discount_cents, invoice_discount_cents, net_cents, tax_cents, staff_json) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
        .bind(itemId, tenantId, invoiceId, line.itemType, line.itemId, line.name, line.unitPriceCents, line.quantity, line.grossCents, line.lineDiscountCents, line.allocatedInvoiceDiscountCents, line.netCents, line.taxCents, JSON.stringify(line.staff.map((s) => ({ staffId: s.staffId, weight: s.weight }))))
    );
    for (const c of line.commissions) {
      if (c.commissionCents <= 0) continue;
      const rule = line.staff.find((s) => s.staffId === c.staffId)?.rule ?? null;
      stmts.push(
        db
          .prepare('INSERT INTO commission_ledger (id, tenant_id, staff_id, invoice_id, invoice_item_id, rule_id, rule_snapshot_json, basis, base_cents, amount_cents, state, kind, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
          .bind(newId('com'), tenantId, c.staffId, invoiceId, itemId, c.ruleId, JSON.stringify(rule), settings.commissionBasis, c.baseCents, c.commissionCents, commissionState, 'sale', now, now)
      );
      if (commissionState === 'earned') commissionEarnedTotal += c.commissionCents;
    }
    if (line.itemType === 'product') {
      const p = products.find((x) => x.id === line.itemId)!;
      stmts.push(
        db.prepare('UPDATE products SET stock_qty = stock_qty - ? WHERE id = ?').bind(line.quantity, line.itemId),
        db.prepare("INSERT INTO inventory_movements (id, tenant_id, product_id, qty_delta, reason, ref_id, unit_cost_cents, created_by, created_at) VALUES (?,?,?,?, 'sale', ?, ?, ?, ?)").bind(newId('mov'), tenantId, line.itemId, -line.quantity, invoiceId, p.cost_cents, actor.id, now)
      );
      if (p.cost_cents > 0) stmts.push(
        ...journalStatements(db, tenantId, { sourceType: 'cogs', sourceId: `${invoiceId}:${line.itemId}`, memo: `Cost of ${line.name}`, at: now, actorId: actor.id, lines: [dr('COGS', p.cost_cents * line.quantity), cr('INVENTORY', p.cost_cents * line.quantity)] })

      );
    }
  }

  // Payments — same allocation order as computeCheckout: non-cash first, then cash; cash overflow is change.
  let remaining = result.totalCents - result.loyaltyValueCents;
  const appliedForJournal: Array<{ method: PaymentMethod; amountCents: number }> = [];
  for (const p of [...req.payments].sort((x, y) => Number(x.method === 'cash') - Number(y.method === 'cash'))) {
    const applied = Math.min(p.amountCents, Math.max(0, remaining));
    remaining -= applied;
    if (applied <= 0) continue;
    appliedForJournal.push({ method: p.method, amountCents: applied });
    stmts.push(db.prepare('INSERT INTO payments (id, tenant_id, invoice_id, method, amount_cents, tendered_cents, change_cents, reference, received_at, received_by) VALUES (?,?,?,?,?,?,?,?,?,?)').bind(newId('pay'), tenantId, invoiceId, p.method, applied, p.amountCents, p.amountCents - applied, p.reference ?? null, now, actor.id));
  }
  if (result.loyaltyValueCents > 0) {
    stmts.push(db.prepare("INSERT INTO payments (id, tenant_id, invoice_id, method, amount_cents, received_at, received_by) VALUES (?,?,?, 'loyalty', ?, ?, ?)").bind(newId('pay'), tenantId, invoiceId, result.loyaltyValueCents, now, actor.id));
  }

  const productGross = result.lines.filter((l) => l.itemType === 'product').reduce((s, l) => s + l.grossCents, 0);
  stmts.push(...journalStatements(db, tenantId, { sourceType: 'invoice', sourceId: invoiceId, memo: 'Sale', at: now, actorId: actor.id, lines: saleJournal({ serviceGross: result.grossCents - productGross, productGross, discount: result.discountCents, tax: result.taxCents }) }));
  if (result.appliedPaymentsCents + result.loyaltyValueCents > 0) {
    stmts.push(...journalStatements(db, tenantId, { sourceType: 'invoice_payment', sourceId: invoiceId, memo: 'Payment at checkout', at: now, actorId: actor.id, lines: paymentJournal(appliedForJournal, result.loyaltyValueCents) }));
  }
  if (commissionEarnedTotal > 0) stmts.push(...journalStatements(db, tenantId, { sourceType: 'commission_accrual', sourceId: invoiceId, memo: 'Commission earned', at: now, actorId: actor.id, lines: commissionAccrualJournal(commissionEarnedTotal) }));

  const earn = customerId && settings.modules.loyalty ? result.pointsEarned : 0;
  if (customerId && (result.loyaltyRedeemedPoints || earn)) {
    stmts.push(...loyaltyStatements(db, tenantId, customerId, { redeem: result.loyaltyRedeemedPoints, earn, invoiceId, dedupe: `${invoiceId}:checkout`, actorId: actor.id, expiresAt: settings.loyalty.expiryDays ? now + settings.loyalty.expiryDays * 86_400_000 : null, now }));
    if (earn) stmts.push(...journalStatements(db, tenantId, { sourceType: 'loyalty_issue', sourceId: `${invoiceId}:checkout`, memo: 'Points issued', at: now, actorId: actor.id, lines: loyaltyIssueJournal(redemptionValueCents(earn, settings.loyalty)) }));
  }
  if (appointment) {
    stmts.push(
      db.prepare("UPDATE appointments SET status = 'completed', payment_status = ?, invoice_id = ?, version = version + 1, updated_at = ? WHERE id = ?").bind(result.paymentStatus === 'unpaid' ? 'unpaid' : result.paymentStatus, invoiceId, now, appointment.id),
      db.prepare('INSERT INTO appointment_status_history (id, tenant_id, appointment_id, from_status, to_status, actor, note, at) VALUES (?,?,?,?,?,?,?,?)').bind(newId('ash'), tenantId, appointment.id, appointment.status, 'completed', actor.id, 'checked out', now),
      db.prepare('DELETE FROM staff_slot_reservations WHERE appointment_id = ? AND unit > ?').bind(appointment.id, Math.ceil(now / (settings.unitMinutes * 60_000)))
    );
  }
  stmts.push(auditStatement(db, tenantId, actor, 'invoice.create', 'invoice', invoiceId, undefined, { total: result.totalCents, discount: result.discountCents, reason: req.discountReason ?? null }));

  try {
    await db.batch(stmts);
  } catch (err) {
    if (isUniqueViolation(err)) {
      const again = await db.prepare('SELECT id FROM invoices WHERE tenant_id = ? AND idempotency_key = ?').bind(tenantId, idempotencyKey).first<{ id: string }>();
      if (again) return { invoiceId: again.id, replay: true };
      if (appointment) throw conflict('This appointment has already been checked out', 'already_invoiced');
      throw err;
    }
    if (isCheckViolation(err)) throw conflict('Not enough loyalty points or stock — please refresh and try again', 'balance_changed');
    throw err;
  }

  // Receipt SMS after commit (outbox → provider failure can never undo the sale).
  if (customerId) {
    const cust = await db.prepare('SELECT phone FROM customers WHERE id = ?').bind(customerId).first<{ phone: string }>();
    const acc = await db.prepare('SELECT balance FROM loyalty_accounts WHERE tenant_id = ? AND customer_id = ?').bind(tenantId, customerId).first<{ balance: number }>();
    if (cust && settings.modules.sms) {
      await db.batch([
        enqueue(db, tenantId, {
          channel: 'sms',
          event: 'payment_receipt',
          dedupeKey: `receipt:${invoiceId}`,
          payload: {
            to: cust.phone,
            vars: {
              bill: formatLkr(result.grossCents),
              discount: formatLkr(result.discountCents),
              total: formatLkr(result.totalCents),
              paid: formatLkr(result.tenderedCents + result.loyaltyValueCents),
              change: formatLkr(result.changeDueCents),
              outstanding: formatLkr(result.outstandingCents),
              points: earn,
              balance: acc?.balance ?? 0,
            },
          },
        }),
      ]);
    }
  }
  return { invoiceId, replay: false, result };
}

/** Settle an outstanding balance (partial payments). Commission/points follow the configured policy. */
export async function addPayment(env: Env, tenantId: string, actor: Actor, invoiceId: string, p: { method: PaymentMethod; amountCents: number; reference?: string | null }, idempotencyKey: string) {
  const db = env.DB;
  const settings = await loadSettings(db, tenantId);
  const inv = await db.prepare('SELECT * FROM invoices WHERE id = ? AND tenant_id = ?').bind(invoiceId, tenantId).first<Record<string, number | string | null>>();
  if (!inv) throw notFound('Invoice not found');
  if (inv.status === 'void') throw conflict('Invoice is void');
  const outstanding = Number(inv.total_cents) - Number(inv.paid_cents);
  if (outstanding <= 0) throw conflict('Invoice is already fully paid', 'already_paid');
  const tendered = p.amountCents;
  if (p.method !== 'cash' && tendered > outstanding) throw badRequest('Card and bank payments cannot exceed the balance');
  const applied = Math.min(tendered, outstanding);
  const change = tendered - applied;
  const now = nowMs();
  const payId = `pay_${(await sha256Hex(`${tenantId}:${idempotencyKey}`)).slice(0, 20)}`; // deterministic → duplicate submits collide
  const newPaid = Number(inv.paid_cents) + applied;
  const fully = newPaid >= Number(inv.total_cents);
  const stmts: D1PreparedStatement[] = [
    guard(db, 'paid_changed', 'NOT EXISTS (SELECT 1 FROM invoices WHERE id = ? AND paid_cents = ?)', invoiceId, inv.paid_cents),
    db.prepare('INSERT INTO payments (id, tenant_id, invoice_id, method, amount_cents, tendered_cents, change_cents, reference, received_at, received_by) VALUES (?,?,?,?,?,?,?,?,?,?)').bind(payId, tenantId, invoiceId, p.method, applied, tendered, change, p.reference ?? null, now, actor.id),
    db.prepare('UPDATE invoices SET paid_cents = ?, payment_status = ? WHERE id = ?').bind(newPaid, fully ? 'paid' : 'partially_paid', invoiceId),
    ...journalStatements(db, tenantId, { sourceType: 'invoice_payment', sourceId: payId, memo: 'Balance payment', at: now, actorId: actor.id, lines: paymentJournal([{ method: p.method, amountCents: applied }], 0) }),
    auditStatement(db, tenantId, actor, 'invoice.payment', 'invoice', invoiceId, { paid: inv.paid_cents }, { paid: newPaid, method: p.method }),
  ];
  if (inv.appointment_id) stmts.push(db.prepare('UPDATE appointments SET payment_status = ? WHERE id = ?').bind(fully ? 'paid' : 'partially_paid', inv.appointment_id));

  // Commission recognition.
  if (inv.commission_basis === 'collected') {
    const rows = (await db.prepare("SELECT staff_id, invoice_item_id, rule_id, rule_snapshot_json, SUM(amount_cents) AS total FROM commission_ledger WHERE invoice_id = ? AND kind != 'reversal' GROUP BY staff_id, invoice_item_id").bind(invoiceId).all<{ staff_id: string; invoice_item_id: string; rule_id: string | null; rule_snapshot_json: string | null; total: number }>()).results;
    const ratioNew = newPaid / Number(inv.total_cents);
    const ratioOld = Number(inv.paid_cents) / Number(inv.total_cents);
    let accrual = 0;
    for (const r of rows) {
      if (ratioOld <= 0) continue;
      const full = Math.round(r.total / ratioOld);
      const delta = Math.round(full * ratioNew) - r.total;
      if (delta <= 0) continue;
      accrual += delta;
      stmts.push(db.prepare("INSERT INTO commission_ledger (id, tenant_id, staff_id, invoice_id, invoice_item_id, rule_id, rule_snapshot_json, basis, base_cents, amount_cents, state, kind, created_at, updated_at) VALUES (?,?,?,?,?,?,?,'collected',?,?,'earned','sale',?,?)").bind(newId('com'), tenantId, r.staff_id, invoiceId, r.invoice_item_id, r.rule_id, r.rule_snapshot_json, applied, delta, now, now));
    }
    if (accrual > 0) stmts.push(...journalStatements(db, tenantId, { sourceType: 'commission_accrual', sourceId: payId, memo: 'Commission on collection', at: now, actorId: actor.id, lines: commissionAccrualJournal(accrual) }));
  } else if (fully) {
    const pending = await db.prepare("SELECT COALESCE(SUM(amount_cents),0) AS total FROM commission_ledger WHERE invoice_id = ? AND state = 'pending'").bind(invoiceId).first<{ total: number }>();
    stmts.push(db.prepare("UPDATE commission_ledger SET state = 'earned', updated_at = ? WHERE invoice_id = ? AND state = 'pending'").bind(now, invoiceId));
    if ((pending?.total ?? 0) > 0) stmts.push(...journalStatements(db, tenantId, { sourceType: 'commission_accrual', sourceId: payId, memo: 'Commission earned on settlement', at: now, actorId: actor.id, lines: commissionAccrualJournal(pending!.total) }));
  }
  const earn = inv.customer_id && settings.modules.loyalty ? pointsEarned(applied, settings.loyalty) : 0;
  if (earn && inv.customer_id) {
    stmts.push(...loyaltyStatements(db, tenantId, String(inv.customer_id), { earn, invoiceId, dedupe: payId, actorId: actor.id, expiresAt: settings.loyalty.expiryDays ? now + settings.loyalty.expiryDays * 86_400_000 : null, now }));
    stmts.push(...journalStatements(db, tenantId, { sourceType: 'loyalty_issue', sourceId: payId, memo: 'Points issued', at: now, actorId: actor.id, lines: loyaltyIssueJournal(redemptionValueCents(earn, settings.loyalty)) }));
  }
  try {
    await db.batch(stmts);
  } catch (err) {
    if (isUniqueViolation(err)) return { paymentId: payId, replay: true, changeCents: change };
    if (isCheckViolation(err)) throw conflict('Another payment was just recorded on this invoice — please refresh', 'stale');
    throw err;
  }
  return { paymentId: payId, replay: false, changeCents: change, outstandingCents: Number(inv.total_cents) - newPaid };
}

const guard = (db: D1Database, reason: string, conditionSql: string, ...binds: unknown[]) => db.prepare(`INSERT INTO batch_guard (reason) SELECT ? WHERE ${conditionSql}`).bind(reason, ...binds);

/** Refunds reverse revenue, commission and earned points proportionally. Never edits history in place. */
export async function refund(env: Env, tenantId: string, actor: Actor, invoiceId: string, r: { amountCents: number; method: PaymentMethod; reason: string }, idempotencyKey: string) {
  const db = env.DB;
  const settings = await loadSettings(db, tenantId);
  const inv = await db.prepare('SELECT * FROM invoices WHERE id = ? AND tenant_id = ?').bind(invoiceId, tenantId).first<Record<string, number | string | null>>();
  if (!inv) throw notFound('Invoice not found');
  if (inv.status === 'void') throw conflict('Invoice is void');
  const refundable = Number(inv.paid_cents) - Number(inv.loyalty_value_cents) - Number(inv.refunded_cents);
  if (r.amountCents <= 0 || r.amountCents > refundable) throw badRequest(`Refund must be between Rs. 0.01 and ${formatLkr(refundable)}`);
  const now = nowMs();
  const refundId = `ref_${(await sha256Hex(`${tenantId}:${idempotencyKey}`)).slice(0, 20)}`;
  const ratio = r.amountCents / Number(inv.total_cents);
  const stmts: D1PreparedStatement[] = [
    guard(db, 'refund_changed', 'NOT EXISTS (SELECT 1 FROM invoices WHERE id = ? AND refunded_cents = ?)', invoiceId, inv.refunded_cents),
    db.prepare('INSERT INTO refunds (id, tenant_id, invoice_id, amount_cents, method, reason, idempotency_key, refunded_at, created_by) VALUES (?,?,?,?,?,?,?,?,?)').bind(refundId, tenantId, invoiceId, r.amountCents, r.method, r.reason, idempotencyKey, now, actor.id),
    db.prepare('UPDATE invoices SET refunded_cents = refunded_cents + ?, payment_status = ? WHERE id = ?').bind(r.amountCents, Number(inv.refunded_cents) + r.amountCents >= refundable + Number(inv.refunded_cents) ? 'refunded' : 'partially_refunded', invoiceId),
    ...journalStatements(db, tenantId, { sourceType: 'refund', sourceId: refundId, memo: r.reason, at: now, actorId: actor.id, lines: refundJournal({ amountCents: r.amountCents, method: r.method }) }),
  ];
  // Commission reversal (state 'reversed', negative amount). Already-paid commission is recovered in the next payroll.
  const comm = (await db.prepare("SELECT staff_id, invoice_item_id, rule_id, SUM(amount_cents) AS total FROM commission_ledger WHERE invoice_id = ? AND state IN ('earned','approved','paid','pending') GROUP BY staff_id, invoice_item_id, rule_id").bind(invoiceId).all<{ staff_id: string; invoice_item_id: string; rule_id: string | null; total: number }>()).results;
  let reversedEarned = 0;
  for (const c of comm) {
    const amt = commissionReversal(c.total, Number(inv.total_cents), Math.round(Number(inv.total_cents) * ratio));
    if (amt <= 0) continue;
    reversedEarned += amt;
    stmts.push(db.prepare("INSERT INTO commission_ledger (id, tenant_id, staff_id, invoice_id, invoice_item_id, refund_id, rule_id, basis, base_cents, amount_cents, state, kind, note, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?, 'earned', 'reversal', ?, ?, ?)").bind(newId('com'), tenantId, c.staff_id, invoiceId, c.invoice_item_id, refundId, c.rule_id, String(inv.commission_basis), -r.amountCents, -amt, `Refund: ${r.reason}`, now, now));
  }
  if (reversedEarned > 0) stmts.push(...journalStatements(db, tenantId, { sourceType: 'commission_reversal', sourceId: refundId, memo: 'Commission reversed on refund', at: now, actorId: actor.id, lines: commissionReversalJournal(reversedEarned) }));
  // Loyalty: reverse points earned on this invoice proportionally, never below zero balance.
  if (inv.customer_id) {
    const earned = await db.prepare("SELECT COALESCE(SUM(points),0) AS p FROM loyalty_ledger WHERE invoice_id = ? AND kind = 'earn'").bind(invoiceId).first<{ p: number }>();
    const acc = await db.prepare('SELECT balance FROM loyalty_accounts WHERE tenant_id = ? AND customer_id = ?').bind(tenantId, inv.customer_id).first<{ balance: number }>();
    const reverse = Math.min(acc?.balance ?? 0, Math.round((earned?.p ?? 0) * (r.amountCents / Math.max(1, Number(inv.paid_cents)))));
    if (reverse > 0) {
      stmts.push(
        db.prepare('INSERT INTO loyalty_ledger (id, tenant_id, customer_id, kind, points, invoice_id, refund_id, note, dedupe_key, created_by, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)').bind(newId('loy'), tenantId, inv.customer_id, 'reversal', -reverse, invoiceId, refundId, 'Reversed on refund', `reversal:${refundId}`, actor.id, now),
        db.prepare('UPDATE loyalty_accounts SET balance = balance - ?, updated_at = ? WHERE tenant_id = ? AND customer_id = ?').bind(reverse, now, tenantId, inv.customer_id),
        ...journalStatements(db, tenantId, { sourceType: 'loyalty_reversal', sourceId: refundId, memo: 'Points reversed', at: now, actorId: actor.id, lines: [dr('LOYALTY_LIABILITY', redemptionValueCents(reverse, settings.loyalty)), cr('LOYALTY_EXPENSE', redemptionValueCents(reverse, settings.loyalty))] })
      );
    }
  }
  stmts.push(auditStatement(db, tenantId, actor, 'invoice.refund', 'invoice', invoiceId, { refunded: inv.refunded_cents }, { refund: r.amountCents, reason: r.reason }));
  try {
    await db.batch(stmts);
  } catch (err) {
    if (isUniqueViolation(err)) return { refundId, replay: true };
    if (isCheckViolation(err)) throw conflict('Invoice changed — please refresh', 'stale');
    throw err;
  }
  return { refundId, replay: false };
}

export async function loyaltySummary(db: D1Database, tenantId: string, customerId: string) {
  const acc = await db.prepare('SELECT balance, lifetime_earned FROM loyalty_accounts WHERE tenant_id = ? AND customer_id = ?').bind(tenantId, customerId).first<{ balance: number; lifetime_earned: number }>();
  const settings = await loadSettings(db, tenantId);
  const txs = (await db.prepare('SELECT id, kind, points, note, created_at FROM loyalty_ledger WHERE tenant_id = ? AND customer_id = ? ORDER BY created_at DESC LIMIT 50').bind(tenantId, customerId).all<{ id: string; kind: string; points: number; note: string | null; created_at: number }>()).results;
  const balance = acc?.balance ?? 0;
  const tier = tierFor(acc?.lifetime_earned ?? 0);
  let running = balance;
  return {
    pointsBalance: balance,
    rewardValueLkr: redemptionValueCents(balance, settings.loyalty) / 100,
    tier: tier.tier,
    pointsPerThousandLkr: Math.floor(1000 / settings.loyalty.earnRupeesPerPoint),
    nextTierPointsRequired: tier.next,
    isDemoData: false,
    transactions: txs.map((t) => {
      const row = { id: t.id, date: new Date(t.created_at).toISOString(), type: (t.kind === 'earn' || t.kind === 'bonus' ? 'earn' : t.kind === 'redeem' ? 'redeem' : 'adjustment') as 'earn' | 'redeem' | 'adjustment', description: t.note ?? t.kind, points: t.points, balanceAfter: running };
      running -= t.points;
      return row;
    }),
  };
}
