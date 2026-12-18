import { allocateProportionally, applyBps, type Cents } from './money';

export type CommissionBasis = 'original_price' | 'net_after_discount' | 'collected';
export type CommissionState = 'pending' | 'earned' | 'approved' | 'paid' | 'reversed';

export interface CommissionRule {
  id: string;
  itemType: 'service' | 'product';
  serviceId?: string | null; // service or product id
  staffId?: string | null;
  categoryId?: string | null;
  calcType: 'percent' | 'fixed';
  valueBps?: number | null; // percent rules: 5000 = 50%
  fixedCents?: Cents | null; // fixed rules: per unit
  effectiveFrom: number;
  effectiveTo?: number | null;
}

/**
 * Precedence (most specific wins): staff+item > item > staff+category > category > staff > default.
 * Among equals the most recent effectiveFrom wins.
 */
export function resolveCommissionRule(
  rules: CommissionRule[],
  ctx: { itemType: 'service' | 'product'; itemId: string; categoryId?: string | null; staffId: string; at: number }
): CommissionRule | null {
  const live = rules.filter(
    (r) => r.itemType === ctx.itemType && r.effectiveFrom <= ctx.at && (r.effectiveTo == null || ctx.at < r.effectiveTo)
  );
  const tiers: Array<(r: CommissionRule) => boolean> = [
    (r) => r.staffId === ctx.staffId && r.serviceId === ctx.itemId,
    (r) => !r.staffId && r.serviceId === ctx.itemId,
    (r) => r.staffId === ctx.staffId && !r.serviceId && !!ctx.categoryId && r.categoryId === ctx.categoryId,
    (r) => !r.staffId && !r.serviceId && !!ctx.categoryId && r.categoryId === ctx.categoryId,
    (r) => r.staffId === ctx.staffId && !r.serviceId && !r.categoryId,
    (r) => !r.staffId && !r.serviceId && !r.categoryId,
  ];
  for (const t of tiers) {
    const hit = live.filter(t).sort((a, b) => b.effectiveFrom - a.effectiveFrom || a.id.localeCompare(b.id))[0];
    if (hit) return hit;
  }
  return null;
}

export interface CommissionInput {
  rule: CommissionRule | null;
  basis: CommissionBasis;
  grossCents: Cents; // unit price × qty
  netCents: Cents; // after line + allocated invoice discount (excl. tax)
  collectedRatio: number; // 0..1 fraction of the invoice collected so far
  quantity: number;
}

/** Commission for one invoice line (before splitting between staff). */
export function computeLineCommission(i: CommissionInput): { baseCents: Cents; commissionCents: Cents } {
  if (!i.rule) return { baseCents: 0, commissionCents: 0 };
  const base =
    i.basis === 'original_price'
      ? i.grossCents
      : i.basis === 'net_after_discount'
        ? i.netCents
        : Math.round(i.netCents * Math.min(1, Math.max(0, i.collectedRatio)));
  if (i.rule.calcType === 'fixed') {
    const fixed = (i.rule.fixedCents ?? 0) * i.quantity;
    const scaled = i.basis === 'collected' ? Math.round(fixed * Math.min(1, Math.max(0, i.collectedRatio))) : fixed;
    return { baseCents: base, commissionCents: Math.max(0, Math.min(scaled, Math.max(base, 0))) };
  }
  return { baseCents: base, commissionCents: Math.max(0, applyBps(base, i.rule.valueBps ?? 0)) };
}

/** Split a commission between staff who shared a service using their share weights. */
export function splitCommission(amount: Cents, shares: Array<{ staffId: string; weight: number }>) {
  const parts = allocateProportionally(amount, shares.map((s) => s.weight));
  return shares.map((s, idx) => ({ staffId: s.staffId, commissionCents: parts[idx] }));
}

/** Reverse commission proportionally for a refund of part of a line's net amount. */
export function commissionReversal(originalCommission: Cents, lineNet: Cents, refundedNet: Cents): Cents {
  if (lineNet <= 0) return originalCommission;
  return Math.min(originalCommission, Math.round((originalCommission * refundedNet) / lineNet));
}
