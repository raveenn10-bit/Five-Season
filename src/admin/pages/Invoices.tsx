import { useEffect, useState } from 'react';
import { Route, Routes, useParams, useSearchParams, useNavigate } from 'react-router-dom';
import { Download, Printer } from 'lucide-react';
import { api, useApi, useAction, lkr, toCents, newKey, todayColombo, shiftDate, fmtDateTime, can, useMe, downloadCsv } from '../lib';
import { Button, Card, Drawer, ErrorNote, Field, Input, MoneyInput, PageHeader, Select, StatusBadge, SuccessNote, Table, Skeleton } from '../ui';

export default function Invoices() {
  return (
    <Routes>
      <Route path="print/:id" element={<PrintInvoice />} />
      <Route path="*" element={<InvoiceList />} />
    </Routes>
  );
}

function InvoiceList() {
  const me = useMe();
  const [params, setParams] = useSearchParams();
  const [from, setFrom] = useState(shiftDate(todayColombo(), -6));
  const [to, setTo] = useState(todayColombo());
  const [status, setStatus] = useState('');
  const q = useApi<any>(['invoices', from, to, status], `/admin/invoices?from=${from}&to=${to}&limit=100${status ? `&paymentStatus=${status}` : ''}`);
  const openId = params.get('id');
  return (
    <div>
      <PageHeader
        title="Invoices"
        subtitle="Every sale, payment, refund and void — numbered and immutable."
        actions={can(me, 'finance.view') && <Button variant="outline" size="sm" onClick={() => downloadCsv('invoices', from, to)}><Download className="h-3.5 w-3.5" /> Excel</Button>}
      />
      <div className="mb-4 flex flex-wrap gap-2">
        <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="h-9 w-40" aria-label="From" />
        <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="h-9 w-40" aria-label="To" />
        <Select value={status} onChange={(e) => setStatus(e.target.value)} className="h-9 w-48" aria-label="Payment status">
          <option value="">All payment states</option>
          <option value="partially_paid">Outstanding (part paid)</option>
          <option value="unpaid">Unpaid</option>
          <option value="paid">Paid</option>
          <option value="partially_refunded">Part refunded</option>
          <option value="refunded">Refunded</option>
        </Select>
      </div>
      <Card>
        {q.isLoading ? (
          <Skeleton className="h-64" />
        ) : (
          <Table
            rows={q.data?.invoices ?? []}
            rowKey={(r: any) => r.id}
            onRowClick={(r: any) => setParams({ id: r.id })}
            columns={[
              { key: 'n', header: 'Invoice', render: (r: any) => <span className="font-semibold">{r.invoice_number}</span> },
              { key: 'd', header: 'Issued', render: (r: any) => <span className="text-xs">{fmtDateTime(r.issued_at)}</span> },
              { key: 'c', header: 'Customer', render: (r: any) => r.customer ?? <span className="fs-muted">Walk-in</span> },
              { key: 's', header: 'Status', render: (r: any) => (r.status === 'void' ? <StatusBadge status="void" /> : <StatusBadge status={r.payment_status} />) },
              { key: 't', header: 'Total', align: 'right', render: (r: any) => lkr(r.total_cents) },
              { key: 'o', header: 'Balance', align: 'right', render: (r: any) => (r.total_cents - r.paid_cents > 0 && r.status !== 'void' ? <span className="text-red-500">{lkr(r.total_cents - r.paid_cents)}</span> : '—') },
            ]}
          />
        )}
      </Card>
      <InvoiceDrawer id={openId} onClose={() => setParams({})} />
    </div>
  );
}

function InvoiceDrawer({ id, onClose }: { id: string | null; onClose: () => void }) {
  const me = useMe();
  const q = useApi<any>(['invoice', id], id ? `/admin/invoices/${id}` : null);
  const [payAmt, setPayAmt] = useState('');
  const [payMethod, setPayMethod] = useState('cash');
  const [refundAmt, setRefundAmt] = useState('');
  const [refundMethod, setRefundMethod] = useState('cash');
  const [reason, setReason] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const inval = [['invoice', id], ['invoices'], ['dashboard']];
  const pay = useAction(() => api(`/admin/invoices/${id}/payments`, { body: { method: payMethod, amountCents: toCents(payAmt) }, idempotencyKey: newKey('pay') }), inval);
  const refund = useAction(() => api(`/admin/invoices/${id}/refunds`, { body: { method: refundMethod, amountCents: toCents(refundAmt), reason }, idempotencyKey: newKey('ref') }), inval);
  const voidInv = useAction(() => api(`/admin/invoices/${id}/void`, { body: { reason } }), inval);
  useEffect(() => setMsg(null), [id]);
  const inv = q.data?.invoice;
  const outstanding = inv ? inv.total_cents - inv.paid_cents : 0;
  return (
    <Drawer open={!!id} onOpenChange={(o) => !o && onClose()} title={inv ? `Invoice ${inv.invoice_number}` : 'Invoice'} wide>
      {!inv ? (
        <Skeleton className="h-64" />
      ) : (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center gap-2">
            {inv.status === 'void' ? <StatusBadge status="void" /> : <StatusBadge status={inv.payment_status} />}
            <span className="text-xs fs-muted">{fmtDateTime(inv.issued_at)} · by {inv.cashier ?? '—'}</span>
          </div>
          <p className="text-sm"><b>{inv.customer_name ?? 'Walk-in customer'}</b> {inv.customer_phone && <span className="fs-muted">· {inv.customer_phone}</span>}</p>
          <ul className="divide-y fs-line rounded-xl border fs-line text-sm">
            {q.data.items.map((i: any) => (
              <li key={i.id} className="px-3 py-2">
                <div className="flex justify-between"><span>{i.name_snapshot} {i.quantity > 1 && `× ${i.quantity}`}</span><span className="tabular-nums">{lkr(i.net_cents)}</span></div>
                <p className="text-[11px] fs-muted">{i.staff.filter(Boolean).join(', ')} {i.line_discount_cents + i.invoice_discount_cents > 0 && `· discount ${lkr(i.line_discount_cents + i.invoice_discount_cents)}`}</p>
              </li>
            ))}
          </ul>
          <div className="space-y-1 rounded-xl bg-[var(--hover)] p-4 text-sm tabular-nums">
            <div className="flex justify-between"><span className="fs-muted">Gross</span><span>{lkr(inv.gross_cents)}</span></div>
            <div className="flex justify-between"><span className="fs-muted">Discount {inv.discount_reason && `(${inv.discount_reason})`}</span><span>− {lkr(inv.discount_cents)}</span></div>
            <div className="flex justify-between font-bold"><span>Total</span><span>{lkr(inv.total_cents)}</span></div>
            <div className="flex justify-between"><span className="fs-muted">Paid {inv.loyalty_value_cents > 0 && `(incl. ${inv.loyalty_points_redeemed} pts)`}</span><span>{lkr(inv.paid_cents)}</span></div>
            {inv.refunded_cents > 0 && <div className="flex justify-between text-amber-500"><span>Refunded</span><span>{lkr(inv.refunded_cents)}</span></div>}
            <div className="flex justify-between font-bold"><span>Outstanding</span><span className={outstanding > 0 ? 'text-red-500' : ''}>{lkr(Math.max(0, outstanding))}</span></div>
          </div>
          <div>
            <p className="mb-2 text-[11px] font-semibold uppercase tracking-[0.14em] fs-muted">Payments</p>
            {q.data.payments.map((p: any, i: number) => <p key={i} className="flex justify-between text-xs"><span className="capitalize">{p.method.replace('_', ' ')} {p.reference && `· ${p.reference}`} · {fmtDateTime(p.received_at)}</span><span>{lkr(p.amount_cents)} {p.change_cents > 0 && <span className="fs-muted">(change {lkr(p.change_cents)})</span>}</span></p>)}
            {q.data.refunds.map((r: any, i: number) => <p key={i} className="flex justify-between text-xs text-amber-500"><span>Refund · {r.reason}</span><span>− {lkr(r.amount_cents)}</span></p>)}
          </div>
          <div className="flex flex-wrap gap-2">
            {(['80', '58', 'a4'] as const).map((s) => <Button key={s} size="sm" variant="outline" onClick={() => window.open(`/admin/invoices/print/${inv.id}?size=${s}`, '_blank')}><Printer className="h-3.5 w-3.5" />{s === 'a4' ? 'A4' : `${s}mm`}</Button>)}
          </div>
          {msg && <SuccessNote>{msg}</SuccessNote>}
          {inv.status !== 'void' && outstanding > 0 && can(me, 'pos.checkout') && (
            <Card title="Collect balance">
              <div className="grid gap-2 sm:grid-cols-[1fr_140px_auto]">
                <MoneyInput value={payAmt} onChange={setPayAmt} placeholder={String(outstanding / 100)} />
                <Select value={payMethod} onChange={(e) => setPayMethod(e.target.value)} aria-label="Method"><option value="cash">Cash</option><option value="card">Card</option><option value="bank_transfer">Bank</option></Select>
                <Button loading={pay.isPending} onClick={async () => { try { const r: any = await pay.mutateAsync(undefined); setMsg(`Payment saved${r.changeCents ? ` · change ${lkr(r.changeCents)}` : ''}`); setPayAmt(''); } catch { /* shown */ } }}>Record</Button>
              </div>
              <div className="mt-2"><ErrorNote error={pay.error} /></div>
            </Card>
          )}
          {inv.status !== 'void' && can(me, 'payments.refund', 'payments.void') && (
            <Card title="Refund or void">
              <div className="space-y-2">
                <Field label="Reason (required, audit-logged)"><Input value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
                {can(me, 'payments.refund') && inv.paid_cents > 0 && (
                  <div className="grid gap-2 sm:grid-cols-[1fr_140px_auto]">
                    <MoneyInput value={refundAmt} onChange={setRefundAmt} placeholder="amount" />
                    <Select value={refundMethod} onChange={(e) => setRefundMethod(e.target.value)} aria-label="Refund method"><option value="cash">Cash</option><option value="card">Card</option><option value="bank_transfer">Bank</option></Select>
                    <Button variant="danger" loading={refund.isPending} disabled={reason.length < 3} onClick={async () => { if (!window.confirm(`Refund ${lkr(toCents(refundAmt))}? Commission and points will be reversed proportionally.`)) return; try { await refund.mutateAsync(undefined); setMsg('Refund recorded'); } catch { /* shown */ } }}>Refund</Button>
                  </div>
                )}
                {can(me, 'payments.void') && inv.paid_cents === 0 && <Button variant="danger" size="sm" disabled={reason.length < 3} loading={voidInv.isPending} onClick={async () => { if (!window.confirm('Void this invoice?')) return; try { await voidInv.mutateAsync(undefined); setMsg('Invoice voided'); } catch { /* shown */ } }}>Void invoice</Button>}
                <ErrorNote error={refund.error ?? voidInv.error} />
              </div>
            </Card>
          )}
        </div>
      )}
    </Drawer>
  );
}

/** Printable receipt: A4, 80mm or 58mm thermal. */
function PrintInvoice() {
  const { id } = useParams();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const size = (params.get('size') ?? '80') as '80' | '58' | 'a4';
  const q = useApi<any>(['invoice', id], `/admin/invoices/${id}`);
  useEffect(() => {
    if (q.data) setTimeout(() => window.print(), 400);
  }, [q.data]);
  if (!q.data) return <Skeleton className="h-96" />;
  const { invoice: inv, items, payments, salon, pointsEarned } = q.data;
  const change = payments.reduce((s: number, p: any) => s + (p.change_cents ?? 0), 0);
  const tendered = payments.reduce((s: number, p: any) => s + (p.tendered_cents ?? p.amount_cents), 0);
  return (
    <div>
      <div className="fs-no-print mb-4 flex gap-2">
        <Button variant="outline" size="sm" onClick={() => navigate(-1)}>Back</Button>
        <Button size="sm" onClick={() => window.print()}><Printer className="h-3.5 w-3.5" /> Print</Button>
      </div>
      <style>{`@page { size: ${size === 'a4' ? 'A4' : `${size}mm auto`}; margin: ${size === 'a4' ? '12mm' : '2mm'}; } @media print { aside, header, nav { display: none !important; } main { padding: 0 !important; } }`}</style>
      <div className="fs-receipt mx-auto rounded-lg p-4 shadow" data-size={size}>
        <div className="text-center">
          <p style={{ fontWeight: 800, letterSpacing: '0.2em' }}>FIVE SEASONS</p>
          <p>Salon FiveSeason by Sachindra Sathsara</p>
          <p>{salon.address}</p>
          <p>Tel {salon.phone}</p>
        </div>
        <hr className="my-2 border-dashed border-black" />
        <p>Invoice: <b>{inv.invoice_number}</b>{inv.status === 'void' && ' (VOID)'}</p>
        <p>Date: {fmtDateTime(inv.issued_at)}</p>
        {inv.customer_name && <p>Customer: {inv.customer_name}</p>}
        <hr className="my-2 border-dashed border-black" />
        <table className="w-full">
          <tbody>
            {items.map((i: any) => (
              <tr key={i.id}><td>{i.name_snapshot}{i.quantity > 1 && ` ×${i.quantity}`}<br /><small>{i.staff.filter(Boolean).join(', ')}</small></td><td className="text-right align-top">{lkr(i.gross_cents)}</td></tr>
            ))}
          </tbody>
        </table>
        <hr className="my-2 border-dashed border-black" />
        {[
          ['Bill', lkr(inv.gross_cents)],
          ['Discount', lkr(inv.discount_cents)],
          ...(inv.tax_cents ? [['Tax', lkr(inv.tax_cents)]] : []),
          ['Total', lkr(inv.total_cents)],
          ...(inv.loyalty_value_cents ? [[`Points (${inv.loyalty_points_redeemed})`, lkr(inv.loyalty_value_cents)]] : []),
          ['Paid', lkr(tendered)],
          ['Change', lkr(change)],
          ['Outstanding', lkr(Math.max(0, inv.total_cents - inv.paid_cents))],
          ['Points earned', String(pointsEarned)],
        ].map(([k, v]) => <p key={k} className="flex justify-between" style={k === 'Total' ? { fontWeight: 800 } : undefined}><span>{k}</span><span>{v}</span></p>)}
        <hr className="my-2 border-dashed border-black" />
        <p className="text-center">Thank you for visiting Five Seasons!<br />We look forward to seeing you again.</p>
      </div>
    </div>
  );
}
