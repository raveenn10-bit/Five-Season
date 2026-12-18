import type { Cents } from './money';

export interface PriceRule {
  kind: 'standard' | 'staff' | 'promotion';
  serviceId: string;
  staffId?: string | null;
  priceCents: Cents;
  durationMinutes?: number | null;
  effectiveFrom: number; // epoch ms (inclusive)
  effectiveTo?: number | null; // epoch ms (exclusive)
  id: string;
}

export interface ResolvedPrice {
  priceCents: Cents;
  durationMinutes: number;
  ruleId: string | null;
  source: 'promotion' | 'staff' | 'standard' | 'catalog';
}

const isEffective = (r: PriceRule, at: number) => r.effectiveFrom <= at && (r.effectiveTo == null || at < r.effectiveTo);

/**
 * Deterministic pricing precedence:
 *  1. Staff-specific promotion  2. Service-wide promotion
 *  3. Staff-specific price      4. Standard (versioned) price   5. Catalog base price
 * Within one level the most recently effective rule wins; ties break on id.
 */
export function resolvePrice(
  rules: PriceRule[],
  ctx: { serviceId: string; staffId: string | null; at: number; basePriceCents: Cents; baseDurationMinutes: number }
): ResolvedPrice {
  const candidates = rules.filter((r) => r.serviceId === ctx.serviceId && isEffective(r, ctx.at));
  const pick = (pred: (r: PriceRule) => boolean) =>
    candidates
      .filter(pred)
      .sort((a, b) => b.effectiveFrom - a.effectiveFrom || a.id.localeCompare(b.id))[0];

  // Staff-specific duration applies even when a promotion sets the price.
  const staffRule = ctx.staffId ? pick((r) => r.kind === 'staff' && r.staffId === ctx.staffId) : undefined;
  const duration = staffRule?.durationMinutes ?? ctx.baseDurationMinutes;

  const order: Array<[ResolvedPrice['source'], (r: PriceRule) => boolean]> = [
    ['promotion', (r) => r.kind === 'promotion' && !!ctx.staffId && r.staffId === ctx.staffId],
    ['promotion', (r) => r.kind === 'promotion' && !r.staffId],
    ['staff', (r) => r.kind === 'staff' && !!ctx.staffId && r.staffId === ctx.staffId],
    ['standard', (r) => r.kind === 'standard'],
  ];
  for (const [source, pred] of order) {
    const rule = pick(pred);
    if (rule) return { priceCents: rule.priceCents, durationMinutes: rule.durationMinutes ?? duration, ruleId: rule.id, source };
  }
  return { priceCents: ctx.basePriceCents, durationMinutes: duration, ruleId: null, source: 'catalog' };
}
