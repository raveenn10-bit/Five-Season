import type { Cents } from './money';

export interface LoyaltyConfig {
  /** Rupees of eligible paid spending required to earn one point (default Rs. 10 = 1 point). */
  earnRupeesPerPoint: number;
  /** Points that make Rs. 1 of redemption value (confirmed rule: 10 points = Rs. 1). */
  pointsPerRupee: number;
  minRedeemPoints: number;
  /** Maximum share of an invoice that may be paid with points, in basis points. */
  maxRedeemBps: number;
  expiryDays: number | null;
}

export const DEFAULT_LOYALTY: LoyaltyConfig = {
  earnRupeesPerPoint: 10,
  pointsPerRupee: 10,
  minRedeemPoints: 100,
  maxRedeemBps: 5000,
  expiryDays: 365,
};

export function pointsEarned(eligiblePaidCents: Cents, cfg: LoyaltyConfig = DEFAULT_LOYALTY): number {
  if (eligiblePaidCents <= 0) return 0;
  return Math.floor(eligiblePaidCents / (cfg.earnRupeesPerPoint * 100));
}

export function redemptionValueCents(points: number, cfg: LoyaltyConfig = DEFAULT_LOYALTY): Cents {
  return Math.floor((points * 100) / cfg.pointsPerRupee);
}

export function validateRedemption(
  points: number,
  balance: number,
  invoiceTotalCents: Cents,
  cfg: LoyaltyConfig = DEFAULT_LOYALTY
): { ok: true; valueCents: Cents } | { ok: false; error: string } {
  if (!Number.isInteger(points) || points < 0) return { ok: false, error: 'Points must be a whole positive number' };
  if (points === 0) return { ok: true, valueCents: 0 };
  if (points > balance) return { ok: false, error: `Only ${balance} points available` };
  if (points < cfg.minRedeemPoints) return { ok: false, error: `Minimum redemption is ${cfg.minRedeemPoints} points` };
  const value = redemptionValueCents(points, cfg);
  const cap = Math.floor((invoiceTotalCents * cfg.maxRedeemBps) / 10_000);
  if (value > cap) return { ok: false, error: `Points can cover at most ${cfg.maxRedeemBps / 100}% of this bill` };
  return { ok: true, valueCents: value };
}

export type LoyaltyTier = 'Obsidian' | 'Botanical' | 'Champagne' | 'Fifth Element';
export function tierFor(lifetimePoints: number): { tier: LoyaltyTier; next: number } {
  if (lifetimePoints >= 20_000) return { tier: 'Fifth Element', next: 0 };
  if (lifetimePoints >= 8_000) return { tier: 'Champagne', next: 20_000 - lifetimePoints };
  if (lifetimePoints >= 2_000) return { tier: 'Botanical', next: 8_000 - lifetimePoints };
  return { tier: 'Obsidian', next: 2_000 - lifetimePoints };
}
