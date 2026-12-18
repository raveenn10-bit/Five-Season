import { describe, it, expect } from 'vitest';
import { allocateProportionally, rs } from '../shared/domain/money';
import { occupancyUnits, colomboToUtcMs, utcMsToColombo } from '../shared/domain/time';
import { resolvePrice, type PriceRule } from '../shared/domain/pricing';
import { computeLineCommission, resolveCommissionRule, type CommissionRule } from '../shared/domain/commission';
import { computeCheckout } from '../shared/domain/checkout';
import { pointsEarned, redemptionValueCents, validateRedemption } from '../shared/domain/loyalty';
import { computePayroll } from '../shared/domain/payroll';
import { assertBalanced, payrollJournal, saleJournal, paymentJournal } from '../shared/domain/accounting';

const pct = (id: string, bps: number, extra: Partial<CommissionRule> = {}): CommissionRule => ({ id, itemType: 'service', calcType: 'percent', valueBps: bps, effectiveFrom: 0, ...extra });

describe('time & occupancy units', () => {
  it('converts Asia/Colombo wall time to UTC and back', () => {
    const ms = colomboToUtcMs('2026-12-20', '10:00');
    expect(new Date(ms).toISOString()).toBe('2026-12-20T04:30:00.000Z');
    expect(utcMsToColombo(ms)).toMatchObject({ date: '2026-12-20', time: '10:00' });
  });
  it('a two-hour appointment occupies every 15-minute unit (test 3)', () => {
    const s = colomboToUtcMs('2026-12-20', '10:00');
    const units = occupancyUnits(s, s + 120 * 60_000, 15);
    expect(units).toHaveLength(8);
    expect(units[7] - units[0]).toBe(7);
  });
  it('uses half-open intervals: back-to-back bookings do not share a unit', () => {
    const s = colomboToUtcMs('2026-12-20', '10:00');
    const a = occupancyUnits(s, s + 60 * 60_000);
    const b = occupancyUnits(s + 60 * 60_000, s + 120 * 60_000);
    expect(a.filter((u) => b.includes(u))).toEqual([]);
  });
});

describe('pricing precedence (test 7)', () => {
  const rules: PriceRule[] = [
    { id: 'std', kind: 'standard', serviceId: 'cut', priceCents: rs(1000), effectiveFrom: 0 },
    { id: 'stf', kind: 'staff', serviceId: 'cut', staffId: 'senior', priceCents: rs(1500), durationMinutes: 40, effectiveFrom: 0 },
    { id: 'promo', kind: 'promotion', serviceId: 'cut', priceCents: rs(800), effectiveFrom: 100, effectiveTo: 200 },
  ];
  const ctx = { serviceId: 'cut', basePriceCents: rs(900), baseDurationMinutes: 45 };
  it('applies the staff-specific price and duration', () => {
    expect(resolvePrice(rules, { ...ctx, staffId: 'senior', at: 50 })).toMatchObject({ priceCents: rs(1500), durationMinutes: 40, source: 'staff' });
  });
  it('falls back to the standard price for other staff', () => {
    expect(resolvePrice(rules, { ...ctx, staffId: 'junior', at: 50 })).toMatchObject({ priceCents: rs(1000), source: 'standard' });
  });
  it('promotions win only inside their effective window', () => {
    expect(resolvePrice(rules, { ...ctx, staffId: 'senior', at: 150 }).priceCents).toBe(rs(800));
    expect(resolvePrice(rules, { ...ctx, staffId: 'senior', at: 250 }).priceCents).toBe(rs(1500));
  });
});

describe('commission engine (tests 8–11)', () => {
  const base = { basis: 'net_after_discount' as const, collectedRatio: 1, quantity: 1 };
  it('Haircut Rs. 1,000 at 50% → Rs. 500', () => {
    expect(computeLineCommission({ ...base, rule: pct('h', 5000), grossCents: rs(1000), netCents: rs(1000) }).commissionCents).toBe(rs(500));
  });
  it('Pedicure Rs. 2,000 at 30% → Rs. 600', () => {
    expect(computeLineCommission({ ...base, rule: pct('p', 3000), grossCents: rs(2000), netCents: rs(2000) }).commissionCents).toBe(rs(600));
  });
  it('Hair Colour Rs. 5,000 at 20% → Rs. 1,000', () => {
    expect(computeLineCommission({ ...base, rule: pct('c', 2000), grossCents: rs(5000), netCents: rs(5000) }).commissionCents).toBe(rs(1000));
  });
  it('discounts follow the configured basis', () => {
    const rule = pct('h', 5000);
    expect(computeLineCommission({ ...base, rule, basis: 'net_after_discount', grossCents: rs(1000), netCents: rs(900) }).commissionCents).toBe(rs(450));
    expect(computeLineCommission({ ...base, rule, basis: 'original_price', grossCents: rs(1000), netCents: rs(900) }).commissionCents).toBe(rs(500));
    expect(computeLineCommission({ ...base, rule, basis: 'collected', grossCents: rs(1000), netCents: rs(900), collectedRatio: 0.5 }).commissionCents).toBe(rs(225));
  });
  it('staff+service override beats service, category and default rules', () => {
    const rules = [pct('default', 1000), pct('cat', 4000, { categoryId: 'haircut' }), pct('svc', 5000, { serviceId: 'cut' }), pct('vip', 6000, { serviceId: 'cut', staffId: 'sachindra' })];
    expect(resolveCommissionRule(rules, { itemType: 'service', itemId: 'cut', categoryId: 'haircut', staffId: 'sachindra', at: 1 })?.id).toBe('vip');
    expect(resolveCommissionRule(rules, { itemType: 'service', itemId: 'cut', categoryId: 'haircut', staffId: 'other', at: 1 })?.id).toBe('svc');
    expect(resolveCommissionRule(rules, { itemType: 'service', itemId: 'shave', categoryId: 'haircut', staffId: 'other', at: 1 })?.id).toBe('cat');
  });
  it('invoice-level discounts are allocated proportionally and exactly', () => {
    const parts = allocateProportionally(rs(500), [rs(1000), rs(2000), rs(5000)]);
    expect(parts.reduce((s, p) => s + p, 0)).toBe(rs(500));
    expect(parts).toEqual([6250, 12500, 31250]);
    const odd = allocateProportionally(100, [1, 1, 1]);
    expect(odd.reduce((s, p) => s + p, 0)).toBe(100);
  });
});

describe('checkout maths', () => {
  const line = (price: number, bps: number) => ({ itemType: 'service' as const, itemId: `s${price}`, name: 'x', unitPriceCents: rs(price), quantity: 1, staff: [{ staffId: 'a', weight: 1, rule: pct('r', bps) }] });
  it('matches the SMS receipt example: Bill 5,000, discount 500, paid 5,000 → change 500, 450 points', () => {
    const r = computeCheckout({ lines: [line(5000, 2000)], invoiceDiscountCents: rs(500), payments: [{ method: 'cash', amountCents: rs(5000) }], commissionBasis: 'net_after_discount' });
    expect(r).toMatchObject({ grossCents: rs(5000), discountCents: rs(500), totalCents: rs(4500), changeDueCents: rs(500), outstandingCents: 0, pointsEarned: 450, paymentStatus: 'paid' });
  });
  it('distinguishes change due from an outstanding balance', () => {
    const r = computeCheckout({ lines: [line(5000, 2000)], payments: [{ method: 'cash', amountCents: rs(2000) }], commissionBasis: 'net_after_discount' });
    expect(r).toMatchObject({ changeDueCents: 0, outstandingCents: rs(3000), paymentStatus: 'partially_paid' });
  });
  it('split payments apply card first; card cannot exceed the bill', () => {
    const r = computeCheckout({ lines: [line(3000, 0)], payments: [{ method: 'cash', amountCents: rs(2000) }, { method: 'card', amountCents: rs(1500) }], commissionBasis: 'net_after_discount' });
    expect(r.appliedPayments).toEqual([{ method: 'card', amountCents: rs(1500) }, { method: 'cash', amountCents: rs(1500) }]);
    expect(r.changeDueCents).toBe(rs(500));
    expect(() => computeCheckout({ lines: [line(1000, 0)], payments: [{ method: 'card', amountCents: rs(1200) }], commissionBasis: 'net_after_discount' })).toThrow(/cannot exceed/);
  });
  it('multiple staff share commission by weight', () => {
    const r = computeCheckout({ lines: [{ ...line(1000, 5000), staff: [{ staffId: 'a', weight: 1, rule: pct('r', 5000) }, { staffId: 'b', weight: 1, rule: pct('r', 5000) }] }], payments: [{ method: 'cash', amountCents: rs(1000) }], commissionBasis: 'net_after_discount' });
    expect(r.lines[0].commissions.map((c) => c.commissionCents)).toEqual([rs(250), rs(250)]);
  });
});

describe('loyalty (test 14)', () => {
  it('10 points = Rs. 1 and Rs. 10 spent = 1 point', () => {
    expect(pointsEarned(rs(5000))).toBe(500);
    expect(redemptionValueCents(500)).toBe(rs(50));
  });
  it('cannot redeem more than the balance', () => {
    expect(validateRedemption(600, 500, rs(5000))).toMatchObject({ ok: false });
    expect(validateRedemption(500, 500, rs(5000))).toMatchObject({ ok: true, valueCents: rs(50) });
  });
});

describe('payroll & accounting (tests 15, 19)', () => {
  it('Basic + approved commission + bonus + overtime − deductions − advances', () => {
    const p = computePayroll({ basicCents: rs(40000), approvedCommissionCents: rs(12000), bonusCents: rs(2000), overtimeCents: rs(1000), authorizedDeductionCents: rs(500), advancesCents: rs(5000), statutory: [] });
    expect(p.netPayableCents).toBe(rs(49500));
  });
  it('unverified statutory deductions are never applied', () => {
    const p = computePayroll({ basicCents: rs(40000), approvedCommissionCents: 0, bonusCents: 0, overtimeCents: 0, authorizedDeductionCents: 0, advancesCents: 0, statutory: [{ code: 'EPF', label: 'EPF', bps: 800, enabled: true, verified: false }] });
    expect(p.statutoryCents).toBe(0);
  });
  it('payroll moves commission from payable instead of expensing it twice', () => {
    const lines = payrollJournal({ basic: rs(40000), bonus: 0, overtime: 0, commission: rs(12000), statutory: 0, otherDeductions: 0, advances: 0 });
    expect(lines.find((l) => l.account === 'COMMISSION_EXPENSE')).toBeUndefined();
    expect(lines.find((l) => l.account === 'COMMISSION_PAYABLE')?.debitCents).toBe(rs(12000));
  });
  it('every generated journal is balanced; unbalanced ones are rejected', () => {
    expect(() => saleJournal({ serviceGross: rs(5000), productGross: rs(1200), discount: rs(500), tax: 0 })).not.toThrow();
    expect(() => paymentJournal([{ method: 'cash', amountCents: rs(4000) }], rs(50))).not.toThrow();
    expect(() => assertBalanced([{ account: 'CASH', debitCents: 100, creditCents: 0 }, { account: 'SERVICE_REVENUE', debitCents: 0, creditCents: 99 }])).toThrow(/Unbalanced/);
  });
});
