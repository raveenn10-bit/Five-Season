import { applyBps, type Cents } from './money';

export interface StatutoryRule {
  code: string; // e.g. EPF_EMPLOYEE
  label: string;
  bps: number; // applied to basic salary
  enabled: boolean;
  /** Must be confirmed by the owner/accountant against current Sri Lankan requirements before enabling. */
  verified: boolean;
}

/** Disabled by default — rates must be verified against current EPF/ETF rules before use. */
export const DEFAULT_STATUTORY: StatutoryRule[] = [
  { code: 'EPF_EMPLOYEE', label: 'EPF (employee share)', bps: 800, enabled: false, verified: false },
];

export interface PayrollInput {
  basicCents: Cents;
  approvedCommissionCents: Cents;
  bonusCents: Cents;
  overtimeCents: Cents;
  authorizedDeductionCents: Cents;
  advancesCents: Cents;
  statutory: StatutoryRule[];
}

export interface PayrollResult {
  grossCents: Cents;
  statutoryCents: Cents;
  statutoryBreakdown: Array<{ code: string; label: string; amountCents: Cents }>;
  netPayableCents: Cents;
}

/** Basic + approved commission + bonuses + overtime − authorized deductions − salary advances (− verified statutory). */
export function computePayroll(p: PayrollInput): PayrollResult {
  for (const [k, v] of Object.entries(p)) {
    if (k !== 'statutory' && (!Number.isInteger(v as number) || (v as number) < 0)) throw new Error(`${k} must be non-negative cents`);
  }
  const gross = p.basicCents + p.approvedCommissionCents + p.bonusCents + p.overtimeCents;
  const breakdown = p.statutory
    .filter((s) => s.enabled && s.verified)
    .map((s) => ({ code: s.code, label: s.label, amountCents: applyBps(p.basicCents, s.bps) }));
  const statutory = breakdown.reduce((s, b) => s + b.amountCents, 0);
  const net = gross - p.authorizedDeductionCents - p.advancesCents - statutory;
  if (net < 0) throw new Error('Deductions and advances exceed gross pay — carry the balance to the next period');
  return { grossCents: gross, statutoryCents: statutory, statutoryBreakdown: breakdown, netPayableCents: net };
}
