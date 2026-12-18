import type { Cents } from './money';
import type { PaymentMethod } from './checkout';

/** Chart of accounts (codes are stable identifiers stored on journal lines). */
export const ACCOUNTS = {
  CASH: { code: '1000', name: 'Cash on hand', type: 'asset' },
  CARD_CLEARING: { code: '1010', name: 'Card clearing', type: 'asset' },
  BANK: { code: '1020', name: 'Bank account', type: 'asset' },
  RECEIVABLES: { code: '1100', name: 'Customer receivables', type: 'asset' },
  INVENTORY: { code: '1200', name: 'Inventory', type: 'asset' },
  STAFF_ADVANCES: { code: '1300', name: 'Staff salary advances', type: 'asset' },
  COMMISSION_PAYABLE: { code: '2000', name: 'Staff commission payable', type: 'liability' },
  PAYROLL_PAYABLE: { code: '2010', name: 'Payroll payable', type: 'liability' },
  STATUTORY_PAYABLE: { code: '2020', name: 'Statutory deductions payable', type: 'liability' },
  LOYALTY_LIABILITY: { code: '2100', name: 'Loyalty points liability', type: 'liability' },
  TAX_PAYABLE: { code: '2300', name: 'Tax payable', type: 'liability' },
  SUPPLIER_PAYABLE: { code: '2400', name: 'Supplier payables', type: 'liability' },
  OWNER_EQUITY: { code: '3000', name: 'Owner equity', type: 'equity' },
  SERVICE_REVENUE: { code: '4000', name: 'Service revenue', type: 'revenue' },
  PRODUCT_REVENUE: { code: '4010', name: 'Product revenue', type: 'revenue' },
  SALES_DISCOUNTS: { code: '4900', name: 'Sales discounts', type: 'contra_revenue' },
  SALES_REFUNDS: { code: '4910', name: 'Sales refunds', type: 'contra_revenue' },
  DEDUCTION_RECOVERIES: { code: '4950', name: 'Staff deduction recoveries', type: 'revenue' },
  COMMISSION_EXPENSE: { code: '5000', name: 'Commission expense', type: 'expense' },
  SALARY_EXPENSE: { code: '5010', name: 'Salary, bonus & overtime', type: 'expense' },
  LOYALTY_EXPENSE: { code: '5020', name: 'Loyalty rewards expense', type: 'expense' },
  COGS: { code: '5030', name: 'Cost of products sold', type: 'expense' },
  RENT: { code: '5100', name: 'Rent', type: 'expense' },
  ELECTRICITY: { code: '5110', name: 'Electricity', type: 'expense' },
  WATER: { code: '5120', name: 'Water', type: 'expense' },
  INTERNET: { code: '5130', name: 'Internet', type: 'expense' },
  SALON_PRODUCTS: { code: '5140', name: 'Salon products', type: 'expense' },
  EQUIPMENT: { code: '5150', name: 'Equipment', type: 'expense' },
  MARKETING: { code: '5160', name: 'Marketing', type: 'expense' },
  OTHER_EXPENSE: { code: '5190', name: 'Other expenses', type: 'expense' },
} as const;

export type AccountKey = keyof typeof ACCOUNTS;
export const EXPENSE_CATEGORY_ACCOUNT: Record<string, AccountKey> = {
  rent: 'RENT',
  electricity: 'ELECTRICITY',
  water: 'WATER',
  internet: 'INTERNET',
  salon_products: 'SALON_PRODUCTS',
  equipment: 'EQUIPMENT',
  marketing: 'MARKETING',
  other: 'OTHER_EXPENSE',
};

export interface JournalLine {
  account: AccountKey;
  debitCents: Cents;
  creditCents: Cents;
  memo?: string;
}

export const dr = (account: AccountKey, amount: Cents, memo?: string): JournalLine => ({ account, debitCents: amount, creditCents: 0, memo });
export const cr = (account: AccountKey, amount: Cents, memo?: string): JournalLine => ({ account, debitCents: 0, creditCents: amount, memo });

export function assertBalanced(lines: JournalLine[]): JournalLine[] {
  const clean = lines.filter((l) => l.debitCents !== 0 || l.creditCents !== 0);
  for (const l of clean) {
    if (!Number.isInteger(l.debitCents) || !Number.isInteger(l.creditCents) || l.debitCents < 0 || l.creditCents < 0) {
      throw new Error('Journal amounts must be non-negative integer cents');
    }
  }
  const d = clean.reduce((s, l) => s + l.debitCents, 0);
  const c = clean.reduce((s, l) => s + l.creditCents, 0);
  if (d !== c) throw new Error(`Unbalanced journal entry: debits ${d} ≠ credits ${c}`);
  if (clean.length < 2) throw new Error('A journal entry needs at least two lines');
  return clean;
}

export const paymentAccount = (m: PaymentMethod): AccountKey => (m === 'cash' ? 'CASH' : m === 'card' ? 'CARD_CLEARING' : 'BANK');

/** Sale recognised at checkout (accrual): receivable for the bill, revenue gross, discounts as contra revenue. */
export function saleJournal(s: { serviceGross: Cents; productGross: Cents; discount: Cents; tax: Cents }): JournalLine[] {
  const total = s.serviceGross + s.productGross - s.discount + s.tax;
  return assertBalanced([
    dr('RECEIVABLES', total, 'Invoice total'),
    dr('SALES_DISCOUNTS', s.discount),
    cr('SERVICE_REVENUE', s.serviceGross),
    cr('PRODUCT_REVENUE', s.productGross),
    cr('TAX_PAYABLE', s.tax),
  ]);
}

export function paymentJournal(payments: Array<{ method: PaymentMethod; amountCents: Cents }>, loyaltyValue: Cents): JournalLine[] {
  const total = payments.reduce((s, p) => s + p.amountCents, 0) + loyaltyValue;
  return assertBalanced([
    ...payments.map((p) => dr(paymentAccount(p.method), p.amountCents, `${p.method} received`)),
    dr('LOYALTY_LIABILITY', loyaltyValue, 'Points redeemed'),
    cr('RECEIVABLES', total),
  ]);
}

export const loyaltyIssueJournal = (valueCents: Cents) =>
  assertBalanced([dr('LOYALTY_EXPENSE', valueCents), cr('LOYALTY_LIABILITY', valueCents)]);

export const commissionAccrualJournal = (amount: Cents) =>
  assertBalanced([dr('COMMISSION_EXPENSE', amount), cr('COMMISSION_PAYABLE', amount)]);

export const commissionReversalJournal = (amount: Cents) =>
  assertBalanced([dr('COMMISSION_PAYABLE', amount), cr('COMMISSION_EXPENSE', amount)]);

export function refundJournal(r: { amountCents: Cents; method: PaymentMethod }): JournalLine[] {
  return assertBalanced([dr('SALES_REFUNDS', r.amountCents), cr(paymentAccount(r.method), r.amountCents)]);
}

export function expenseJournal(category: string, amount: Cents, paidFrom: PaymentMethod): JournalLine[] {
  return assertBalanced([dr(EXPENSE_CATEGORY_ACCOUNT[category] ?? 'OTHER_EXPENSE', amount), cr(paymentAccount(paidFrom), amount)]);
}

/**
 * Payroll accrual. Commission was already expensed when earned (Dr Commission expense / Cr Commission payable),
 * so payroll only moves it from commission payable to payroll payable — it is never expensed twice.
 */
export function payrollJournal(p: {
  basic: Cents;
  bonus: Cents;
  overtime: Cents;
  commission: Cents;
  statutory: Cents;
  otherDeductions: Cents;
  advances: Cents;
}): JournalLine[] {
  const gross = p.basic + p.bonus + p.overtime + p.commission;
  const net = gross - p.statutory - p.otherDeductions - p.advances;
  if (net < 0) throw new Error('Deductions exceed gross pay');
  return assertBalanced([
    dr('SALARY_EXPENSE', p.basic + p.bonus + p.overtime),
    dr('COMMISSION_PAYABLE', p.commission),
    cr('STATUTORY_PAYABLE', p.statutory),
    cr('STAFF_ADVANCES', p.advances),
    cr('DEDUCTION_RECOVERIES', p.otherDeductions),
    cr('PAYROLL_PAYABLE', net),
  ]);
}

export function salaryPaymentJournal(amount: Cents, method: PaymentMethod) {
  return assertBalanced([dr('PAYROLL_PAYABLE', amount), cr(paymentAccount(method), amount)]);
}

export function salaryAdvanceJournal(amount: Cents, method: PaymentMethod) {
  return assertBalanced([dr('STAFF_ADVANCES', amount), cr(paymentAccount(method), amount)]);
}
