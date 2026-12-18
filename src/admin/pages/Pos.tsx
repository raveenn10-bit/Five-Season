import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { Banknote, CheckCircle2, CreditCard, Gift, Landmark, Minus, Plus, Printer, Search, ShoppingBag, Trash2, UserRound, X } from 'lucide-react';
import { api, useApi, lkr, toCents, newKey, can, useMe } from '../lib';
import { Badge, Button, Card, Empty, ErrorNote, Field, Input, MoneyInput, PageHeader, Select } from '../ui';
import { cn } from '@/lib/utils';

interface Line {
  key: string;
  itemType: 'service' | 'product';
  itemId: string;
  name: string;
  quantity: number;
  lineDiscount: string;
  staff: string[];
}

export default function Pos() {
  const me = useMe();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const apptId = params.get('appointment');
  const catalog = useApi<any>(['catalog'], '/admin/catalog');
  const staffQ = useApi<any>(['staff-list'], '/admin/staff');
  const appt = useApi<any>(['appt', apptId], apptId ? `/admin/appointments/${apptId}` : null);
  const [lines, setLines] = useState<Line[]>([]);
  const [customer, setCustomer] = useState<{ id: string; name: string; phone?: string } | null>(null);
  const [custQ, setCustQ] = useState('');
  const custSearch = useApi<any>(['pos-cust', custQ], custQ.length >= 2 ? `/admin/customers?q=${encodeURIComponent(custQ)}&limit=5` : null);
  const [filter, setFilter] = useState('');
  const [cat, setCat] = useState('all');
  const [invDisc, setInvDisc] = useState('');
  const [discReason, setDiscReason] = useState('');
  const [redeem, setRedeem] = useState('');
  const [cash, setCash] = useState('');
  const [card, setCard] = useState('');
  const [bank, setBank] = useState('');
  const [cardRef, setCardRef] = useState('');
  const [quote, setQuote] = useState<any>(null);
  const [quoteErr, setQuoteErr] = useState<unknown>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [done, setDone] = useState<{ invoiceId: string; number?: string } | null>(null);
  const keyRef = useRef(newKey('pos'));
  const canDiscount = can(me, 'discounts.manual');

  // Load an appointment into the cart.
  useEffect(() => {
    const a = appt.data?.appointment;
    if (!a) return;
    setCustomer({ id: a.customer_id, name: a.full_name, phone: a.phone });
    setLines(a.items.map((i: any, idx: number) => ({ key: `a${idx}`, itemType: 'service', itemId: i.service_id, name: i.service_name_snapshot, quantity: 1, lineDiscount: '', staff: [i.staff_id] })));
  }, [appt.data]);

  const services = (catalog.data?.services ?? []).filter((s: any) => s.active);
  const products = (catalog.data?.products ?? []).filter((p: any) => p.active && p.stock_qty > 0);
  const staffList = (staffQ.data?.staff ?? []).filter((s: any) => s.active);
  const categories = catalog.data?.categories ?? [];
  const tiles = useMemo(() => {
    const f = filter.toLowerCase();
    const svc = services.filter((s: any) => (cat === 'all' || s.category_id === cat) && (!f || s.name_en.toLowerCase().includes(f))).map((s: any) => ({ type: 'service' as const, id: s.id, name: s.name_en, price: s.base_price_cents, sub: `${s.base_duration_minutes} min` }));
    const prd = cat === 'all' || cat === 'products' ? products.filter((p: any) => !f || p.name.toLowerCase().includes(f)).map((p: any) => ({ type: 'product' as const, id: p.id, name: p.name, price: p.price_cents, sub: `${p.stock_qty} in stock` })) : [];
    return [...svc, ...prd];
  }, [services, products, filter, cat]);

  const payments = [
    { method: 'cash', amountCents: toCents(cash) },
    { method: 'card', amountCents: toCents(card), reference: cardRef || null },
    { method: 'bank_transfer', amountCents: toCents(bank) },
  ].filter((p) => p.amountCents > 0);

  const payload = () => ({
    appointmentId: apptId,
    customerId: customer?.id ?? null,
    lines: lines.map((l) => ({ itemType: l.itemType, itemId: l.itemId, quantity: l.quantity, lineDiscountCents: toCents(l.lineDiscount) || undefined, staff: l.staff.filter(Boolean).map((s) => ({ staffId: s })) })),
    invoiceDiscountCents: toCents(invDisc) || undefined,
    discountReason: discReason || null,
    redeemPoints: Number(redeem) || undefined,
    payments,
  });

  // Live server-side quote (debounced).
  useEffect(() => {
    if (!lines.length) {
      setQuote(null);
      return;
    }
    const t = setTimeout(async () => {
      try {
        setQuote(await api('/admin/pos/quote', { body: payload() }));
        setQuoteErr(null);
      } catch (err) {
        setQuoteErr(err);
      }
    }, 250);
    return () => clearTimeout(t);
  }, [lines, customer, invDisc, redeem, cash, card, bank]); // eslint-disable-line react-hooks/exhaustive-deps

  const add = (t: { type: 'service' | 'product'; id: string; name: string }) => {
    const firstStaff = t.type === 'service' ? staffList.find((s: any) => s.serviceIds.includes(t.id))?.id ?? '' : '';
    setLines((ls) => {
      const existing = ls.find((l) => l.itemId === t.id && l.itemType === 'product');
      if (existing) return ls.map((l) => (l === existing ? { ...l, quantity: l.quantity + 1 } : l));
      return [...ls, { key: newKey('l'), itemType: t.type, itemId: t.id, name: t.name, quantity: 1, lineDiscount: '', staff: firstStaff ? [firstStaff] : [] }];
    });
  };

  const due = quote ? quote.totalCents - quote.loyaltyValueCents : 0;
  const reset = () => {
    setLines([]);
    setCustomer(null);
    setInvDisc('');
    setDiscReason('');
    setRedeem('');
    setCash('');
    setCard('');
    setBank('');
    setCardRef('');
    setQuote(null);
    setDone(null);
    keyRef.current = newKey('pos');
    if (apptId) navigate('/admin/pos');
  };

  const submit = async () => {
    setSubmitting(true);
    setError(null);
    try {
      const out = await api<{ invoiceId: string }>('/admin/pos/checkout', { body: payload(), idempotencyKey: keyRef.current });
      const inv = await api<any>(`/admin/invoices/${out.invoiceId}`);
      setDone({ invoiceId: out.invoiceId, number: inv.invoice.invoice_number });
    } catch (err) {
      setError(err);
    } finally {
      setSubmitting(false);
    }
  };

  if (done) {
    return (
      <div className="grid min-h-[60vh] place-items-center">
        <motion.div initial={{ scale: 0.9, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} className="fs-card w-full max-w-md rounded-3xl p-8 text-center">
          <motion.div initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ type: 'spring', stiffness: 260, damping: 14, delay: 0.1 }} className="mx-auto grid h-16 w-16 place-items-center rounded-full bg-emerald-500/15 text-emerald-500">
            <CheckCircle2 className="h-9 w-9" />
          </motion.div>
          <h2 className="mt-4 font-editorial text-3xl">Payment recorded</h2>
          <p className="mt-1 text-sm fs-muted">Invoice {done.number}</p>
          {quote && (
            <div className="mt-5 grid grid-cols-2 gap-2 text-left text-sm">
              <div className="rounded-xl bg-[var(--hover)] p-3"><p className="text-[11px] fs-muted">Change due</p><p className="text-xl font-bold text-emerald-500">{lkr(quote.changeDueCents)}</p></div>
              <div className="rounded-xl bg-[var(--hover)] p-3"><p className="text-[11px] fs-muted">Outstanding</p><p className={cn('text-xl font-bold', quote.outstandingCents > 0 && 'text-red-500')}>{lkr(quote.outstandingCents)}</p></div>
            </div>
          )}
          <div className="mt-6 grid grid-cols-3 gap-2">
            {(['80', '58', 'a4'] as const).map((s) => (
              <Button key={s} variant="outline" size="sm" onClick={() => window.open(`/admin/invoices/print/${done.invoiceId}?size=${s}`, '_blank')}>
                <Printer className="h-3.5 w-3.5" /> {s === 'a4' ? 'A4' : `${s}mm`}
              </Button>
            ))}
          </div>
          <Button className="mt-4 w-full" onClick={reset}>New sale</Button>
        </motion.div>
      </div>
    );
  }

  return (
    <div>
      <PageHeader title="POS Checkout" subtitle={appt.data ? `Checking out ${appt.data.appointment.reference}` : 'Tap services or products to build the bill.'} actions={lines.length > 0 && <Button variant="ghost" size="sm" onClick={reset}><X className="h-4 w-4" /> Clear</Button>} />
      <div className="grid gap-6 xl:grid-cols-[1fr_420px]">
        <div className="space-y-4">
          <div className="flex flex-wrap gap-2">
            <div className="relative min-w-[220px] flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 fs-muted" />
              <Input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Search services & products" className="pl-9" aria-label="Search catalog" />
            </div>
            <div className="flex flex-wrap gap-1.5">
              {[{ id: 'all', name_en: 'All' }, ...categories, ...(products.length ? [{ id: 'products', name_en: 'Products' }] : [])].map((c: any) => (
                <button key={c.id} onClick={() => setCat(c.id)} className={cn('rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors', cat === c.id ? 'border-[var(--gold)] bg-[var(--gold-soft)] text-[var(--gold)]' : 'fs-line fs-muted hover:text-[var(--text)]')}>{c.name_en}</button>
              ))}
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 2xl:grid-cols-4">
            {tiles.map((t, i) => (
              <motion.button
                key={`${t.type}-${t.id}`}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: Math.min(i, 16) * 0.02 }}
                whileTap={{ scale: 0.95 }}
                onClick={() => add(t)}
                className="fs-card group min-h-[96px] rounded-2xl p-4 text-left transition-colors hover:border-[var(--gold)]"
              >
                <p className="line-clamp-2 text-sm font-semibold leading-snug">{t.name}</p>
                <p className="mt-2 flex items-end justify-between text-xs"><span className="fs-muted">{t.sub}</span><span className="font-bold text-[var(--gold)]">{lkr(t.price)}</span></p>
              </motion.button>
            ))}
          </div>
          {!tiles.length && <Empty title="No matching items" />}
        </div>

        <Card className="h-fit xl:sticky xl:top-20" title={<span className="flex items-center gap-2"><ShoppingBag className="h-4 w-4 text-[var(--gold)]" /> Current bill</span>}>
          <div className="space-y-4">
            {customer ? (
              <div className="flex items-center justify-between rounded-xl bg-[var(--hover)] px-3 py-2.5">
                <span className="flex items-center gap-2 text-sm"><UserRound className="h-4 w-4 text-[var(--gold)]" /><b>{customer.name}</b></span>
                <span className="flex items-center gap-2">
                  {quote && <Badge tone="gold"><Gift className="h-3 w-3" /> {quote.loyaltyBalance.toLocaleString()} pts</Badge>}
                  {!apptId && <button onClick={() => setCustomer(null)} className="text-xs fs-muted hover:text-red-500" aria-label="Remove customer">✕</button>}
                </span>
              </div>
            ) : (
              <div>
                <Input value={custQ} onChange={(e) => setCustQ(e.target.value)} placeholder="Customer (name / mobile) — optional" aria-label="Find customer" />
                {(custSearch.data?.customers ?? []).map((c: any) => (
                  <button key={c.id} onClick={() => { setCustomer({ id: c.id, name: c.full_name, phone: c.phone }); setCustQ(''); }} className="flex w-full justify-between rounded-lg px-3 py-2 text-left text-sm hover:bg-[var(--hover)]"><span>{c.full_name}</span><span className="text-xs fs-muted">{c.phone} · {c.points ?? 0} pts</span></button>
                ))}
              </div>
            )}

            <ul className="space-y-2">
              <AnimatePresence initial={false}>
                {lines.map((l) => (
                  <motion.li key={l.key} layout initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -20, height: 0 }} className="rounded-xl border fs-line p-3">
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-sm font-semibold">{l.name}</p>
                      <button onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))} className="fs-muted hover:text-red-500" aria-label={`Remove ${l.name}`}><Trash2 className="h-4 w-4" /></button>
                    </div>
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      {l.itemType === 'product' ? (
                        <div className="flex items-center gap-1">
                          <Button size="sm" variant="outline" onClick={() => setLines((ls) => ls.map((x) => (x.key === l.key ? { ...x, quantity: Math.max(1, x.quantity - 1) } : x)))} aria-label="Decrease"><Minus className="h-3 w-3" /></Button>
                          <span className="w-6 text-center text-sm font-bold">{l.quantity}</span>
                          <Button size="sm" variant="outline" onClick={() => setLines((ls) => ls.map((x) => (x.key === l.key ? { ...x, quantity: x.quantity + 1 } : x)))} aria-label="Increase"><Plus className="h-3 w-3" /></Button>
                        </div>
                      ) : (
                        l.staff.map((sid, si) => (
                          <Select key={si} value={sid} onChange={(e) => setLines((ls) => ls.map((x) => (x.key === l.key ? { ...x, staff: x.staff.map((v, vi) => (vi === si ? e.target.value : v)) } : x)))} className="h-8 w-36 text-xs" aria-label="Stylist">
                            <option value="">— stylist —</option>
                            {staffList.filter((s: any) => s.serviceIds.includes(l.itemId)).map((s: any) => <option key={s.id} value={s.id}>{s.display_name}</option>)}
                          </Select>
                        ))
                      )}
                      {l.itemType === 'service' && l.staff.length < 3 && <button className="text-[11px] text-[var(--gold)]" onClick={() => setLines((ls) => ls.map((x) => (x.key === l.key ? { ...x, staff: [...x.staff, ''] } : x)))}>+ share with stylist</button>}
                      {canDiscount && (
                        <div className="ml-auto w-28"><MoneyInput value={l.lineDiscount} onChange={(v) => setLines((ls) => ls.map((x) => (x.key === l.key ? { ...x, lineDiscount: v } : x)))} placeholder="discount" /></div>
                      )}
                    </div>
                    {quote && <p className="mt-1.5 text-right text-xs tabular-nums fs-muted">{lkr(quote.lines.find((q: any) => q.itemId === l.itemId)?.netCents ?? 0)}</p>}
                  </motion.li>
                ))}
              </AnimatePresence>
            </ul>
            {!lines.length && <Empty title="Bill is empty" hint="Select services on the left." icon={<ShoppingBag className="h-5 w-5" />} />}

            {lines.length > 0 && (
              <>
                {canDiscount && (
                  <div className="grid grid-cols-2 gap-2">
                    <Field label="Bill discount"><MoneyInput value={invDisc} onChange={setInvDisc} /></Field>
                    <Field label="Reason"><Input value={discReason} onChange={(e) => setDiscReason(e.target.value)} placeholder="e.g. regular client" /></Field>
                  </div>
                )}
                {customer && quote && quote.loyaltyBalance >= (quote.minRedeemPoints ?? 0) && (
                  <Field label={`Redeem points (${quote.pointsPerRupee} pts = Rs. 1, min ${quote.minRedeemPoints})`}>
                    <Input inputMode="numeric" value={redeem} onChange={(e) => setRedeem(e.target.value.replace(/\D/g, ''))} placeholder={`max ${quote.loyaltyBalance}`} />
                  </Field>
                )}
                <div className="space-y-2">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.14em] fs-muted">Payment (split allowed)</p>
                  {[
                    { label: 'Cash', icon: Banknote, v: cash, set: setCash },
                    { label: 'Card', icon: CreditCard, v: card, set: setCard },
                    { label: 'Bank transfer', icon: Landmark, v: bank, set: setBank },
                  ].map((p) => (
                    <div key={p.label} className="grid grid-cols-[110px_1fr] items-center gap-2">
                      <span className="flex items-center gap-2 text-sm"><p.icon className="h-4 w-4 text-[var(--gold)]" />{p.label}</span>
                      <MoneyInput value={p.v} onChange={p.set} />
                    </div>
                  ))}
                  {toCents(card) > 0 && <Input value={cardRef} onChange={(e) => setCardRef(e.target.value)} placeholder="Card slip / approval code (never the card number)" maxLength={40} />}
                  {quote && (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {[due, Math.ceil(due / 50000) * 50000, Math.ceil(due / 100000) * 100000, Math.ceil(due / 500000) * 500000].filter((v, i, a) => v > 0 && a.indexOf(v) === i).map((v) => (
                        <button key={v} onClick={() => { setCash(String(v / 100)); setCard(''); setBank(''); }} className="rounded-lg border fs-line px-2.5 py-1 text-xs font-semibold hover:border-[var(--gold)]">{v === due ? 'Exact' : lkr(v)}</button>
                      ))}
                    </div>
                  )}
                </div>
                {quoteErr ? <ErrorNote error={quoteErr} /> : null}
                {quote && (
                  <div className="space-y-1.5 rounded-xl bg-[var(--hover)] p-4 text-sm">
                    <Row k="Bill" v={lkr(quote.grossCents)} />
                    {quote.discountCents > 0 && <Row k="Discount" v={`− ${lkr(quote.discountCents)}`} />}
                    {quote.taxCents > 0 && <Row k="Tax" v={lkr(quote.taxCents)} />}
                    <Row k="Total" v={lkr(quote.totalCents)} bold />
                    {quote.loyaltyValueCents > 0 && <Row k={`Points (${quote.loyaltyRedeemedPoints})`} v={`− ${lkr(quote.loyaltyValueCents)}`} />}
                    <Row k="Paid" v={lkr(quote.tenderedCents)} />
                    <motion.div key={`${quote.changeDueCents}-${quote.outstandingCents}`} initial={{ scale: 0.96 }} animate={{ scale: 1 }} className="grid grid-cols-2 gap-2 border-t fs-line pt-2">
                      <div><p className="text-[11px] fs-muted">Change to give</p><p className="text-lg font-bold text-emerald-500">{lkr(quote.changeDueCents)}</p></div>
                      <div className="text-right"><p className="text-[11px] fs-muted">Customer owes</p><p className={cn('text-lg font-bold', quote.outstandingCents > 0 ? 'text-red-500' : '')}>{lkr(quote.outstandingCents)}</p></div>
                    </motion.div>
                    {customer && <p className="text-[11px] text-[var(--gold)]">+{quote.pointsEarned} loyalty points on this payment</p>}
                  </div>
                )}
                <ErrorNote error={error} />
                <Button className="h-14 w-full text-base" loading={submitting} disabled={!quote || lines.some((l) => l.itemType === 'service' && !l.staff.filter(Boolean).length)} onClick={submit}>
                  {quote && quote.outstandingCents > 0 && payments.length ? 'Record partial payment' : 'Complete checkout'} · {quote ? lkr(quote.totalCents) : ''}
                </Button>
                {quote && !payments.length && <p className="text-center text-[11px] fs-muted">No payment entered — the full amount will be recorded as outstanding.</p>}
              </>
            )}
          </div>
        </Card>
      </div>
    </div>
  );
}

const Row: React.FC<{ k: string; v: string; bold?: boolean }> = ({ k, v, bold }) => (
  <div className={cn('flex justify-between tabular-nums', bold && 'text-base font-bold')}><span className={bold ? '' : 'fs-muted'}>{k}</span><span>{v}</span></div>
);
