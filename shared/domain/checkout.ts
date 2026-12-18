import { allocateProportionally, applyBps, type Cents } from './money';
import { computeLineCommission, splitCommission, type CommissionBasis, type CommissionRule } from './commission';
import { pointsEarned, validateRedemption, type LoyaltyConfig, DEFAULT_LOYALTY } from './loyalty';

export type PaymentMethod = 'cash' | 'card' | 'bank_transfer';

export interface CheckoutLineInput {
  itemType: 'service' | 'product';
  itemId: string;
  name: string;
  unitPriceCents: Cents;
  quantity: number;
  lineDiscountCents?: Cents;
  staff: Array<{ staffId: string; weight: number; rule: CommissionRule | null }>;
}

export interface CheckoutInput {
  lines: CheckoutLineInput[];
  invoiceDiscountCents?: Cents;
  taxBps?: number;
  redeemPoints?: number;
  loyaltyBalance?: number;
  payments: Array<{ method: PaymentMethod; amountCents: Cents }>;
  commissionBasis: CommissionBasis;
  loyalty?: LoyaltyConfig;
}

export interface ComputedLine extends CheckoutLineInput {
  grossCents: Cents;
  lineDiscountCents: Cents;
  allocatedInvoiceDiscountCents: Cents;
  netCents: Cents;
  taxCents: Cents;
  commissions: Array<{ staffId: string; ruleId: string | null; baseCents: Cents; commissionCents: Cents }>;
}

export interface CheckoutResult {
  lines: ComputedLine[];
  grossCents: Cents;
  discountCents: Cents;
  netCents: Cents;
  taxCents: Cents;
  totalCents: Cents;
  loyaltyRedeemedPoints: number;
  loyaltyValueCents: Cents;
  tenderedCents: Cents; // money handed over (all methods)
  appliedPaymentsCents: Cents; // money kept against the bill
  changeDueCents: Cents; // returned to the customer (cash only)
  outstandingCents: Cents; // still owed by the customer
  paymentStatus: 'paid' | 'partially_paid' | 'unpaid';
  pointsEarned: number;
  appliedPayments: Array<{ method: PaymentMethod; amountCents: Cents }>;
}

export class CheckoutError extends Error {}

export function computeCheckout(input: CheckoutInput): CheckoutResult {
  const loyaltyCfg = input.loyalty ?? DEFAULT_LOYALTY;
  if (!input.lines.length) throw new CheckoutError('Add at least one service or product');

  const base = input.lines.map((l) => {
    if (!Number.isInteger(l.quantity) || l.quantity <= 0) throw new CheckoutError('Quantity must be a positive whole number');
    if (!Number.isInteger(l.unitPriceCents) || l.unitPriceCents < 0) throw new CheckoutError('Invalid price');
    const gross = l.unitPriceCents * l.quantity;
    const lineDisc = Math.min(gross, Math.max(0, l.lineDiscountCents ?? 0));
    return { l, gross, lineDisc, afterLine: gross - lineDisc };
  });
  const afterLineTotal = base.reduce((s, b) => s + b.afterLine, 0);
  const invDisc = Math.min(afterLineTotal, Math.max(0, input.invoiceDiscountCents ?? 0));
  const invAlloc = allocateProportionally(invDisc, base.map((b) => b.afterLine));

  const netLines = base.map((b, i) => ({ ...b, alloc: invAlloc[i], net: b.afterLine - invAlloc[i] }));
  const netCents = netLines.reduce((s, b) => s + b.net, 0);
  const taxCents = applyBps(netCents, input.taxBps ?? 0);
  const taxAlloc = allocateProportionally(taxCents, netLines.map((b) => b.net));
  const totalCents = netCents + taxCents;

  // Loyalty redemption is a tender funded by the salon's loyalty liability.
  const redeem = input.redeemPoints ?? 0;
  let loyaltyValueCents = 0;
  if (redeem > 0) {
    const v = validateRedemption(redeem, input.loyaltyBalance ?? 0, totalCents, loyaltyCfg);
    if (!v.ok) throw new CheckoutError(v.error);
    loyaltyValueCents = v.valueCents;
  }

  const dueAfterPoints = totalCents - loyaltyValueCents;
  for (const p of input.payments) {
    if (!Number.isInteger(p.amountCents) || p.amountCents < 0) throw new CheckoutError('Payment amounts must be positive');
  }
  const tendered = input.payments.reduce((s, p) => s + p.amountCents, 0);
  const nonCash = input.payments.filter((p) => p.method !== 'cash').reduce((s, p) => s + p.amountCents, 0);
  if (nonCash > dueAfterPoints) throw new CheckoutError('Card and bank payments cannot exceed the amount due');

  // Apply non-cash first, then cash; any cash above what is due is change.
  let remaining = dueAfterPoints;
  const appliedPayments: CheckoutResult['appliedPayments'] = [];
  for (const p of [...input.payments].sort((a, b) => Number(a.method === 'cash') - Number(b.method === 'cash'))) {
    const applied = Math.min(p.amountCents, Math.max(0, remaining));
    remaining -= applied;
    if (applied > 0) appliedPayments.push({ method: p.method, amountCents: applied });
  }
  const applied = appliedPayments.reduce((s, p) => s + p.amountCents, 0);
  const changeDueCents = tendered - applied;
  const outstandingCents = dueAfterPoints - applied;
  const paidSoFar = applied + loyaltyValueCents;
  const collectedRatio = totalCents === 0 ? 1 : paidSoFar / totalCents;

  const lines: ComputedLine[] = netLines.map((b, i) => {
    const shares = b.l.staff.length ? b.l.staff : [];
    const commissions = shares.flatMap((s) => {
      const c = computeLineCommission({
        rule: s.rule,
        basis: input.commissionBasis,
        grossCents: b.gross,
        netCents: b.net,
        collectedRatio,
        quantity: b.l.quantity,
      });
      return [{ staffId: s.staffId, ruleId: s.rule?.id ?? null, baseCents: c.baseCents, fullCents: c.commissionCents, weight: s.weight }];
    });
    // Each staff member's commission is their own rule applied to their share of the line.
    const totalWeight = commissions.reduce((s, c) => s + c.weight, 0) || 1;
    const split = commissions.map((c) => ({
      staffId: c.staffId,
      ruleId: c.ruleId,
      baseCents: Math.round((c.baseCents * c.weight) / totalWeight),
      commissionCents: Math.round((c.fullCents * c.weight) / totalWeight),
    }));
    return {
      ...b.l,
      grossCents: b.gross,
      lineDiscountCents: b.lineDisc,
      allocatedInvoiceDiscountCents: b.alloc,
      netCents: b.net,
      taxCents: taxAlloc[i],
      commissions: split,
    };
  });

  return {
    lines,
    grossCents: base.reduce((s, b) => s + b.gross, 0),
    discountCents: base.reduce((s, b) => s + b.lineDisc, 0) + invDisc,
    netCents,
    taxCents,
    totalCents,
    loyaltyRedeemedPoints: loyaltyValueCents > 0 ? redeem : 0,
    loyaltyValueCents,
    tenderedCents: tendered,
    appliedPaymentsCents: applied,
    changeDueCents,
    outstandingCents,
    paymentStatus: outstandingCents === 0 ? 'paid' : paidSoFar > 0 ? 'partially_paid' : 'unpaid',
    pointsEarned: pointsEarned(applied, loyaltyCfg),
    appliedPayments,
  };
}

export { splitCommission };
