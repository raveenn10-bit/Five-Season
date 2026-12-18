import { useState } from 'react';
import { Download, Lock, Plus, Scale } from 'lucide-react';
import { api, useApi, useAction, lkr, toCents, newKey, todayColombo, monthStart, fmtDateTime, can, useMe, downloadCsv } from '../lib';
import { Badge, Button, Card, ErrorNote, Field, Input, Kpi, MoneyInput, PageHeader, Select, SuccessNote, Table, Tabs, Textarea, Skeleton } from '../ui';

export default function Accounting() {
  const me = useMe();
  const [tab, setTab] = useState(can(me, 'accounting.view') ? 'pnl' : 'expenses');
  const [from, setFrom] = useState(monthStart(todayColombo()));
  const [to, setTo] = useState(todayColombo());
  return (
    <div>
      <PageHeader title="Accounting" subtitle="Double-entry, balanced and immutable. Revenue ≠ cash collected ≠ profit — each is shown separately." actions={<><Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="h-9 w-40" aria-label="From" /><Input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="h-9 w-40" aria-label="To" /></>} />
      <Tabs value={tab} onChange={setTab} items={[...(can(me, 'accounting.view') ? [{ value: 'pnl', label: 'Profit & loss' }, { value: 'tb', label: 'Trial balance' }, { value: 'journal', label: 'Journal' }] : []), { value: 'expenses', label: 'Expenses' }, ...(can(me, 'accounting.close_day') ? [{ value: 'close', label: 'Daily cash closing' }] : [])]} />
      <div className="mt-5">
        {tab === 'pnl' && <Pnl from={from} to={to} />}
        {tab === 'tb' && <TrialBalance />}
        {tab === 'journal' && <Journal from={from} to={to} />}
        {tab === 'expenses' && <Expenses from={from} to={to} />}
        {tab === 'close' && <DailyClose />}
      </div>
    </div>
  );
}

function Pnl({ from, to }: { from: string; to: string }) {
  const q = useApi<any>(['pnl', from, to], `/admin/accounting/pnl?from=${from}&to=${to}`);
  if (!q.data) return <Skeleton className="h-64" />;
  const d = q.data;
  const group = (t: string) => d.lines.filter((l: any) => l.type === t);
  return (
    <div className="space-y-5">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi label="Gross revenue" value={d.revenueCents} format={(n) => lkr(n)} />
        <Kpi label="Discounts & refunds" value={d.discountsAndRefundsCents} format={(n) => lkr(n)} tone="red" />
        <Kpi label="Expenses (incl. commission & salaries)" value={d.expensesCents} format={(n) => lkr(n)} tone="red" />
        <Kpi label="Net profit" value={d.netProfitCents} format={(n) => lkr(n)} tone={d.netProfitCents >= 0 ? 'green' : 'red'} />
      </div>
      <Card title="Statement" action={<div className="flex gap-2"><Button size="sm" variant="outline" onClick={() => downloadCsv('expenses', from, to)}><Download className="h-3.5 w-3.5" />Expenses CSV</Button><Button size="sm" variant="outline" onClick={() => window.print()}>PDF</Button></div>}>
        {[['Revenue', 'revenue'], ['Less: discounts & refunds', 'contra_revenue'], ['Expenses', 'expense']].map(([title, t]) => (
          <div key={t} className="mb-4">
            <p className="mb-1 text-[11px] font-semibold uppercase tracking-[0.14em] fs-muted">{title}</p>
            {group(t).map((l: any) => <p key={l.code} className="flex justify-between border-b fs-line py-1.5 text-sm"><span>{l.code} · {l.name}</span><span className="tabular-nums">{lkr(l.balanceCents)}</span></p>)}
            {!group(t).length && <p className="text-xs fs-muted">—</p>}
          </div>
        ))}
        <p className="flex justify-between border-t-2 border-[var(--gold)] pt-2 text-base font-bold"><span>Net profit</span><span className={d.netProfitCents < 0 ? 'text-red-500' : 'text-emerald-500'}>{lkr(d.netProfitCents)}</span></p>
      </Card>
    </div>
  );
}

function TrialBalance() {
  const q = useApi<any>(['tb'], '/admin/accounting/trial-balance');
  if (!q.data) return <Skeleton className="h-64" />;
  return (
    <Card title={<span className="flex items-center gap-2"><Scale className="h-4 w-4" />Trial balance (all time)</span>} action={q.data.totals.balanced ? <Badge tone="green">Balanced</Badge> : <Badge tone="red">Out of balance</Badge>}>
      <Table rows={q.data.accounts.filter((a: any) => a.debitCents || a.creditCents)} rowKey={(r: any) => r.code} columns={[
        { key: 'c', header: 'Account', render: (r: any) => `${r.code} · ${r.name}` },
        { key: 't', header: 'Type', render: (r: any) => <Badge>{r.type.replace('_', ' ')}</Badge> },
        { key: 'd', header: 'Debits', align: 'right', render: (r: any) => lkr(r.debitCents) },
        { key: 'cr', header: 'Credits', align: 'right', render: (r: any) => lkr(r.creditCents) },
        { key: 'b', header: 'Balance', align: 'right', render: (r: any) => <b>{lkr(r.balanceCents)}</b> },
      ]} />
      <p className="mt-3 flex justify-end gap-6 text-sm font-bold tabular-nums"><span>Dr {lkr(q.data.totals.debitCents)}</span><span>Cr {lkr(q.data.totals.creditCents)}</span></p>
    </Card>
  );
}

function Journal({ from, to }: { from: string; to: string }) {
  const q = useApi<any>(['journal', from, to], `/admin/accounting/journal?from=${from}&to=${to}&limit=200`);
  return (
    <Card title="Journal entries">
      <ul className="space-y-3">
        {(q.data?.entries ?? []).map((e: any) => (
          <li key={e.id} className="rounded-xl border fs-line p-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs"><span><Badge tone="gold">{e.source_type.replace(/_/g, ' ')}</Badge> <span className="ml-1">{e.memo}</span></span><span className="fs-muted">{fmtDateTime(e.posted_at)} {e.posted_by_name && `· ${e.posted_by_name}`}</span></div>
            <table className="mt-2 w-full text-xs tabular-nums"><tbody>{e.lines.map((l: any, i: number) => <tr key={i}><td className={l.credit_cents ? 'pl-6' : ''}>{l.account_code} {l.account_name}</td><td className="w-28 text-right">{l.debit_cents ? lkr(l.debit_cents) : ''}</td><td className="w-28 text-right">{l.credit_cents ? lkr(l.credit_cents) : ''}</td></tr>)}</tbody></table>
          </li>
        ))}
        {!q.data?.entries?.length && <p className="py-8 text-center text-xs fs-muted">No entries in this period</p>}
      </ul>
    </Card>
  );
}

const CATS = ['rent', 'electricity', 'water', 'internet', 'salon_products', 'equipment', 'marketing', 'other'];
function Expenses({ from, to }: { from: string; to: string }) {
  const me = useMe();
  const q = useApi<any>(['expenses', from, to], `/admin/expenses?from=${from}&to=${to}`);
  const [f, setF] = useState({ category: 'electricity', description: '', amount: '', paidFrom: 'cash', expenseDate: todayColombo() });
  const [key, setKey] = useState(newKey('exp'));
  const add = useAction(() => api('/admin/expenses', { body: { ...f, amountCents: toCents(f.amount), amount: undefined }, idempotencyKey: key }), [['expenses'], ['pnl'], ['dashboard']]);
  const total = (q.data?.expenses ?? []).reduce((s: number, e: any) => s + e.amount_cents, 0);
  return (
    <div className="grid gap-6 lg:grid-cols-[360px_1fr]">
      {can(me, 'expenses.manage') && (
        <Card title={<span className="flex items-center gap-2"><Plus className="h-4 w-4" />Record expense</span>}>
          <div className="space-y-3">
            <Field label="Category"><Select value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}>{CATS.map((c) => <option key={c} value={c}>{c.replace('_', ' ')}</option>)}</Select></Field>
            <Field label="Description"><Input value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} placeholder="CEB bill – December" /></Field>
            <Field label="Amount"><MoneyInput value={f.amount} onChange={(v) => setF({ ...f, amount: v })} /></Field>
            <div className="grid grid-cols-2 gap-2">
              <Field label="Paid from"><Select value={f.paidFrom} onChange={(e) => setF({ ...f, paidFrom: e.target.value })}><option value="cash">Cash</option><option value="bank_transfer">Bank</option><option value="card">Card</option></Select></Field>
              <Field label="Date"><Input type="date" value={f.expenseDate} onChange={(e) => setF({ ...f, expenseDate: e.target.value })} /></Field>
            </div>
            <ErrorNote error={add.error} />
            <Button className="w-full" loading={add.isPending} onClick={async () => { try { await add.mutateAsync(undefined); setF({ ...f, description: '', amount: '' }); setKey(newKey('exp')); } catch { /* shown */ } }}>Save expense</Button>
          </div>
        </Card>
      )}
      <Card title={`Expenses · ${lkr(total)}`}>
        <Table rows={q.data?.expenses ?? []} rowKey={(r: any) => r.id} columns={[
          { key: 'd', header: 'Date', render: (r: any) => r.expense_date },
          { key: 'c', header: 'Category', render: (r: any) => <Badge>{r.category.replace('_', ' ')}</Badge> },
          { key: 'x', header: 'Description', render: (r: any) => r.description },
          { key: 'p', header: 'Paid from', render: (r: any) => r.paid_from.replace('_', ' ') },
          { key: 'a', header: 'Amount', align: 'right', render: (r: any) => <b>{lkr(r.amount_cents)}</b> },
        ]} />
      </Card>
    </div>
  );
}

function DailyClose() {
  const [date, setDate] = useState(todayColombo());
  const q = useApi<any>(['closing', date], `/admin/accounting/daily-closing?date=${date}`);
  const [counted, setCounted] = useState('');
  const [notes, setNotes] = useState('');
  const close = useAction(() => api<{ varianceCents: number }>('/admin/accounting/daily-closing', { body: { date, countedCashCents: toCents(counted), notes: notes || undefined } }), [['closing', date]]);
  const s = q.data?.summary;
  const variance = s ? toCents(counted) - s.expectedCashCents : 0;
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <Card title="Cash drawer" action={<Input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="h-8 w-40 text-xs" aria-label="Business date" />}>
        {!s ? <Skeleton className="h-40" /> : (
          <div className="space-y-1.5 text-sm tabular-nums">
            {[['Cash sales', s.cashSalesCents], ['Cash refunds', -s.cashRefundsCents], ['Cash expenses', -s.cashExpensesCents], ['Cash salaries & advances', -s.cashSalaryCents]].map(([k, v]) => <p key={k as string} className="flex justify-between"><span className="fs-muted">{k}</span><span>{lkr(v as number)}</span></p>)}
            <p className="flex justify-between border-t fs-line pt-2 text-base font-bold"><span>Expected cash</span><span>{lkr(s.expectedCashCents)}</span></p>
            <p className="flex justify-between pt-2"><span className="fs-muted">Card (settle with bank)</span><span>{lkr(s.cardCents)}</span></p>
            <p className="flex justify-between"><span className="fs-muted">Bank transfers</span><span>{lkr(s.bankCents)}</span></p>
            <p className="flex justify-between"><span className="fs-muted">Paid by loyalty points</span><span>{lkr(s.loyaltyCents)}</span></p>
          </div>
        )}
      </Card>
      <Card title={<span className="flex items-center gap-2"><Lock className="h-4 w-4" />Close the day</span>}>
        {q.data?.closing ? (
          <SuccessNote>Closed by {q.data.closing.closed_by_name} · counted {lkr(q.data.closing.counted_cash_cents)} · variance {lkr(q.data.closing.variance_cents)}</SuccessNote>
        ) : (
          <div className="space-y-3">
            <Field label="Counted cash in drawer"><MoneyInput value={counted} onChange={setCounted} /></Field>
            {counted && <p className={`text-sm font-bold ${variance === 0 ? 'text-emerald-500' : 'text-red-500'}`}>Variance {lkr(variance)}</p>}
            <Field label="Notes"><Textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
            <ErrorNote error={close.error} />
            <Button className="w-full" loading={close.isPending} disabled={!counted} onClick={() => close.mutate(undefined)}>Close day</Button>
          </div>
        )}
      </Card>
    </div>
  );
}
