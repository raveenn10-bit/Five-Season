/**
 * Money is always handled as integer minor units (cents of LKR).
 * Rs. 1 = 100 cents. Never use floating point for stored amounts.
 */
export type Cents = number;

export const rs = (rupees: number): Cents => Math.round(rupees * 100);
export const toRupees = (cents: Cents): number => cents / 100;

export function assertCents(value: number, label = 'amount'): Cents {
  if (!Number.isInteger(value)) throw new Error(`${label} must be an integer number of cents`);
  return value;
}

/** Apply basis points (1% = 100 bps) to an amount, rounding half-up to the nearest cent. */
export function applyBps(amount: Cents, bps: number): Cents {
  return Math.round((amount * bps) / 10_000);
}

/**
 * Split an amount across weights so that the parts always sum exactly to the amount
 * (largest-remainder method). Used for proportional invoice discount allocation and
 * shared-service commission splits.
 */
export function allocateProportionally(amount: Cents, weights: number[]): Cents[] {
  const total = weights.reduce((s, w) => s + w, 0);
  if (weights.length === 0) return [];
  if (total <= 0) {
    const even = weights.map(() => 1);
    return allocateProportionally(amount, even);
  }
  const raw = weights.map((w) => (amount * w) / total);
  const floored = raw.map((r) => Math.floor(r));
  let remainder = amount - floored.reduce((s, v) => s + v, 0);
  const order = raw
    .map((r, i) => ({ i, frac: r - Math.floor(r) }))
    .sort((a, b) => b.frac - a.frac || a.i - b.i);
  for (let k = 0; remainder > 0; k = (k + 1) % order.length, remainder--) {
    floored[order[k].i] += 1;
  }
  return floored;
}

export function formatLkr(cents: Cents, opts: { decimals?: boolean } = {}): string {
  const rupees = cents / 100;
  const decimals = opts.decimals ?? !Number.isInteger(rupees);
  return `Rs. ${rupees.toLocaleString('en-LK', {
    minimumFractionDigits: decimals ? 2 : 0,
    maximumFractionDigits: decimals ? 2 : 0,
  })}`;
}
