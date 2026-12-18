import React, { useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Banknote, CalendarCheck, CircleDollarSign, Clock, CreditCard, Download, Landmark, Plus, Printer, TrendingUp, Wallet } from 'lucide-react';
import { useApi, lkr, todayColombo, shiftDate, monthStart, fmtTime, can, useMe, downloadCsv } from '../lib';
import { Card, Skeleton, StatusBadge, Tabs, Badge, Empty, Button, Input } from '../ui';

type Range = 'today' | 'week' | 'month' | 'quarter' | 'custom';

function rangeFor(r: Range, custom: { from: string; to: string }) {
  const t = todayColombo();
  if (r === 'today') return { from: t, to: t };
  if (r === 'week') return { from: shiftDate(t, -6), to: t };
  if (r === 'month') return { from: monthStart(t), to: t };
  if (r === 'quarter') return { from: shiftDate(t, -89), to: t };
  return custom;
}

const tooltipStyle = { background: 'var(--panel)', border: '1px solid var(--line)', borderRadius: 12, fontSize: 12, color: 'var(--text)', boxShadow: '0 10px 30px -10px rgba(0,0,0,.2)' };
const fade = (i: number) => ({ initial: { opacity: 0, y: 12 }, animate: { opacity: 1, y: 0 }, transition: { duration: 0.45, delay: i * 0.05, ease: [0.22, 1, 0.36, 1] } }) as const;

const Metric: React.FC<{ label: string; value: string | number; sub?: string; icon: React.ReactNode; accent?: string; i: number }> = ({ label, value, sub, icon, accent = '#d9571a', i }) => (
  <motion.div {...fade(i)} className="min-w-0 p-4 sm:p-5">
    <div className="flex items-center gap-2">
      <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg" style={{ background: `${accent}1a`, color: accent }}>{icon}</span>
      <p className="truncate text-xs font-semibold uppercase tracking-wide fs-muted">{label}</p>
    </div>
    <p className="mt-3 truncate text-xl font-extrabold tabular-nums tracking-tight sm:text-2xl">{value}</p>
    {sub && <p className="mt-1 truncate text-xs fs-muted">{sub}</p>}
  </motion.div>
);

const Row: React.FC<{ label: string; value: string; tone?: string }> = ({ label, value, tone }) => (
  <div className="flex items-center justify-between gap-3 py-2.5 text-sm">
    <span className="flex min-w-0 items-center gap-2 fs-muted"><span className="h-2 w-2 shrink-0 rounded-full" style={{ background: tone ?? 'var(--line)' }} /><span className="truncate">{label}</span></span>
    <span className="shrink-0 font-semibold tabular-nums">{value}</span>
  </div>
);

export default function Dashboard() {
  const me = useMe();
  const [range, setRange] = useState<Range>('today');
  const [custom, setCustom] = useState({ from: shiftDate(todayColombo(), -30), to: todayColombo() });
  const r = rangeFor(range, custom);
  const { data, isLoading } = useApi<any>(['dashboard', r.from, r.to], `/admin/reports/dashboard?from=${r.from}&to=${r.to}`, { refetchInterval: 60_000 });
  const { data: now } = useApi<{ staff: Array<{ id: string; name: string; state: string }> }>(['staff-now'], '/admin/availability/now', { refetchInterval: 30_000 });
  const f = data?.finance;
  const finance = can(me, 'finance.view');
  const pay = (m: string) => f?.payments?.find((p: { method: string; t: number }) => p.method === m)?.t ?? 0;
  const commissionTotal = (f?.commission ?? []).filter((c: { state: string }) => c.state !== 'pending').reduce((s: number, c: { t: number }) => s + c.t, 0);
  const peak = useMemo(() => Array.from({ length: 13 }, (_, i) => ({ hour: `${String(8 + i).padStart(2, '0')}`, n: data?.peakHours?.find((p: { hour: number }) => p.hour === 8 + i)?.n ?? 0 })), [data]);
  const peakMax = Math.max(1, ...peak.map((p) => p.n));
  const goalPct = data?.today?.total ? Math.round((data.today.completed / data.today.total) * 100) : 0;
  const collected = pay('cash') + pay('card') + pay('bank_transfer');

  return (
    <div className="space-y-5 sm:space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[var(--gold)]">{greeting()}, {me.name.split(' ')[0]}</p>
          <h1 className="fs-title mt-1 text-2xl font-extrabold tracking-tight sm:text-3xl">Business overview</h1>
          <p className="mt-1 text-sm fs-muted">{r.from === r.to ? r.from : `${r.from} → ${r.to}`} · updates every minute</p>
        </div>
        <div className="flex min-w-0 flex-col gap-2 sm:flex-row sm:items-center">
          <Tabs value={range} onChange={(v) => setRange(v as Range)} items={[{ value: 'today', label: 'Today' }, { value: 'week', label: '7 days' }, { value: 'month', label: 'Month' }, { value: 'quarter', label: 'Quarter' }, { value: 'custom', label: 'Custom' }]} />
          <div className="flex gap-2">
            {finance && (
              <>
                <Button variant="outline" size="sm" className="flex-1 sm:flex-none" onClick={() => downloadCsv('invoices', r.from, r.to)} aria-label="Export invoices to Excel (CSV)"><Download className="h-3.5 w-3.5" /> Excel</Button>
                <Button variant="outline" size="sm" className="flex-1 sm:flex-none" onClick={() => window.print()} aria-label="Print or save as PDF"><Printer className="h-3.5 w-3.5" /> PDF</Button>
              </>
            )}
            <a href="/admin/calendar?new=1" className="inline-flex h-9 flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl bg-[var(--brown,#8a3410)] px-4 text-xs font-semibold text-white shadow-md transition hover:brightness-110 sm:flex-none"><Plus className="h-3.5 w-3.5" /> New booking</a>
          </div>
        </div>
      </div>
      {range === 'custom' && (
        <div className="grid grid-cols-2 gap-2 sm:flex sm:gap-3">
          <Input type="date" value={custom.from} onChange={(e) => setCustom((c) => ({ ...c, from: e.target.value }))} className="sm:w-44" aria-label="From date" />
          <Input type="date" value={custom.to} onChange={(e) => setCustom((c) => ({ ...c, to: e.target.value }))} className="sm:w-44" aria-label="To date" />
        </div>
      )}

      {isLoading || !data ? (
        <div className="space-y-4"><Skeleton className="h-32" /><div className="grid gap-4 lg:grid-cols-3"><Skeleton className="h-72 lg:col-span-2" /><Skeleton className="h-72" /></div></div>
      ) : (
        <>
          {/* Primary metrics strip */}
          <section className="fs-card grid grid-cols-2 divide-[var(--line)] overflow-hidden lg:grid-cols-4 lg:divide-x [&>*:nth-child(-n+2)]:border-b [&>*:nth-child(-n+2)]:border-[var(--line)] lg:[&>*:nth-child(-n+2)]:border-b-0 [&>*:nth-child(odd)]:border-r [&>*:nth-child(odd)]:border-[var(--line)] lg:[&>*:nth-child(odd)]:border-r-0">
            <Metric i={0} label="Appointments" value={data.today.total} sub={`${data.today.upcoming} upcoming · ${data.today.inProgress} in chair`} icon={<CalendarCheck className="h-4 w-4" />} accent="#4f46e5" />
            {finance ? (
              <>
                <Metric i={1} label="Net revenue" value={lkr(f.revenueCents)} sub={`${f.invoices} invoices`} icon={<TrendingUp className="h-4 w-4" />} />
                <Metric i={2} label="Net profit" value={lkr(f.estimatedNetProfitCents)} sub="after commission & costs" icon={<CircleDollarSign className="h-4 w-4" />} accent={f.estimatedNetProfitCents >= 0 ? '#0f766e' : '#dc2626'} />
                <Metric i={3} label="Commission" value={lkr(commissionTotal)} sub={`Payable ${lkr(f.commissionPayableCents)}`} icon={<Wallet className="h-4 w-4" />} accent="#7c3aed" />
              </>
            ) : (
              <>
                <Metric i={1} label="Completed" value={data.today.completed} icon={<CalendarCheck className="h-4 w-4" />} accent="#0f766e" />
                <Metric i={2} label="New clients" value={Number(data.customers.new_customers ?? 0)} icon={<CalendarCheck className="h-4 w-4" />} />
                <Metric i={3} label="Returning" value={Number(data.customers.returning_customers ?? 0)} icon={<CalendarCheck className="h-4 w-4" />} accent="#7c3aed" />
              </>
            )}
          </section>

          {/* Trend + today */}
          <div className="grid gap-5 lg:grid-cols-3">
            {finance ? (
              <Card title="Revenue trend" action={<span className="text-xs fs-muted">Rs. · per day</span>} className="lg:col-span-2">
                <div className="h-56 sm:h-72">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={f.daily.map((d: { day: string; net: number }) => ({ day: d.day.slice(5), net: d.net / 100 }))} margin={{ left: -12, right: 8, top: 8 }}>
                      <defs>
                        <linearGradient id="fsRev" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="#d9571a" stopOpacity={0.3} />
                          <stop offset="100%" stopColor="#d9571a" stopOpacity={0} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid stroke="var(--line)" vertical={false} />
                      <XAxis dataKey="day" tick={{ fill: 'var(--muted)', fontSize: 11 }} axisLine={false} tickLine={false} minTickGap={16} />
                      <YAxis tick={{ fill: 'var(--muted)', fontSize: 11 }} axisLine={false} tickLine={false} width={52} tickFormatter={(v) => (v >= 1000 ? `${(v / 1000).toFixed(0)}k` : v)} />
                      <Tooltip contentStyle={tooltipStyle} formatter={(v: any) => [`Rs. ${Number(v).toLocaleString()}`, 'Net revenue']} />
                      <Area type="monotone" dataKey="net" stroke="#d9571a" strokeWidth={2.5} activeDot={{ r: 5, fill: '#d9571a', stroke: '#fff', strokeWidth: 2 }} fill="url(#fsRev)" animationDuration={900} />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              </Card>
            ) : (
              <Card title="Peak booking hours" className="lg:col-span-2"><PeakChart peak={peak} peakMax={peakMax} /></Card>
            )}
            <Card title="Today" action={<Badge tone="green">live</Badge>}>
              <div className="flex items-center gap-4">
                <Ring pct={goalPct} />
                <div className="min-w-0 space-y-1 text-sm">
                  <p className="font-semibold">{data.today.completed} of {data.today.total} done</p>
                  <p className="text-xs fs-muted">{data.today.upcoming} upcoming · {data.today.inProgress} in chair</p>
                </div>
              </div>
              <p className="mt-5 text-xs font-semibold uppercase tracking-wide fs-muted">Staff now</p>
              <ul className="mt-2 divide-y divide-[var(--line)]">
                {(now?.staff ?? []).map((s) => (
                  <li key={s.id} className="flex items-center justify-between gap-2 py-2.5">
                    <span className="flex min-w-0 items-center gap-2.5 text-sm">
                      <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${s.state === 'available' ? 'bg-emerald-500' : s.state === 'busy' ? 'bg-amber-500' : 'bg-zinc-400'}`} />
                      <span className="truncate">{s.name}</span>
                    </span>
                    <Badge tone={s.state === 'available' ? 'green' : s.state === 'busy' ? 'amber' : 'gray'}>{s.state === 'off' ? 'Off' : s.state}</Badge>
                  </li>
                ))}
                {!now?.staff?.length && <li className="py-3 text-sm fs-muted">No staff on shift</li>}
              </ul>
            </Card>
          </div>

          {/* Bookings + money */}
          <div className="grid gap-5 lg:grid-cols-3">
            <Card title="Upcoming bookings" className={finance ? '' : 'lg:col-span-2'}>
              {data.upcoming.length ? (
                <ul className="divide-y divide-[var(--line)]">
                  {data.upcoming.map((u: any) => (
                    <li key={u.id} className="flex items-center gap-3 py-2.5">
                      <div className="w-14 shrink-0 rounded-lg bg-[var(--gold-soft)] py-1.5 text-center text-xs font-bold tabular-nums text-[var(--gold)]">{fmtTime(u.start_at)}</div>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold">{u.customer}</p>
                        <p className="truncate text-xs fs-muted">{u.services} · {u.staff}</p>
                      </div>
                      <StatusBadge status={u.status} />
                    </li>
                  ))}
                </ul>
              ) : (
                <Empty title="No upcoming bookings" hint="Online and walk-in bookings appear here instantly." icon={<Clock className="h-5 w-5" />} />
              )}
            </Card>
            {finance && (
              <Card title="Payments received">
                <p className="text-2xl font-extrabold tabular-nums">{lkr(collected)}</p>
                <div className="mt-3 flex h-2 overflow-hidden rounded-full bg-[var(--hover)]">
                  {[['cash', '#0f766e'], ['card', '#2563eb'], ['bank_transfer', '#7c3aed']].map(([m, c]) => <div key={m} style={{ width: `${collected ? (pay(m) / collected) * 100 : 0}%`, background: c }} />)}
                </div>
                <div className="mt-2 divide-y divide-[var(--line)]">
                  <Row label="Cash" value={lkr(pay('cash'))} tone="#0f766e" />
                  <Row label="Card" value={lkr(pay('card'))} tone="#2563eb" />
                  <Row label="Bank transfer" value={lkr(pay('bank_transfer'))} tone="#7c3aed" />
                  <Row label="Discounts given" value={lkr(f.discountsCents)} />
                </div>
              </Card>
            )}
            {finance && (
              <Card title="Liabilities & costs">
                <div className="divide-y divide-[var(--line)]">
                  <Row label={`Outstanding (${f.outstandingInvoices} invoices)`} value={lkr(f.outstandingCents)} tone="#dc2626" />
                  <Row label="Commission payable" value={lkr(f.commissionPayableCents)} tone="#7c3aed" />
                  <Row label="Salaries payable" value={lkr(f.salariesPayableCents)} tone="#db2777" />
                  <Row label="Business expenses" value={lkr(f.expensesCents)} tone="#d97706" />
                  <Row label={`Loyalty (${f.loyaltyPointsOutstanding.toLocaleString()} pts)`} value={lkr(f.loyaltyLiabilityCents)} tone="#d9571a" />
                </div>
              </Card>
            )}
          </div>

          {/* Performance */}
          <div className="grid gap-5 lg:grid-cols-3">
            <Card title="Top services">
              {data.topServices.length ? (
                <ul className="space-y-3.5">
                  {data.topServices.map((s: any, i: number) => {
                    const max = data.topServices[0].net ?? data.topServices[0].qty;
                    const v = s.net ?? s.qty;
                    return (
                      <li key={s.name}>
                        <div className="mb-1.5 flex justify-between gap-3 text-sm"><span className="truncate">{s.name}</span><span className="shrink-0 font-semibold tabular-nums">{s.net !== undefined ? lkr(s.net) : `${s.qty}×`}</span></div>
                        <div className="h-1.5 overflow-hidden rounded-full bg-[var(--hover)]"><motion.div className="h-full rounded-full bg-[#d9571a]" style={{ opacity: 1 - i * 0.12 }} initial={{ width: 0 }} animate={{ width: `${(v / max) * 100}%` }} transition={{ delay: i * 0.06, duration: 0.8 }} /></div>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <Empty title="No billed services yet" hint="Complete a POS checkout to see rankings." />
              )}
            </Card>
            {finance ? (
              <Card title="Top staff">
                {data.topStaff.length ? (
                  <ul className="divide-y divide-[var(--line)]">
                    {data.topStaff.map((s: any, i: number) => (
                      <li key={s.name} className="flex items-center gap-3 py-2.5">
                        <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-full text-xs font-bold ${i === 0 ? 'bg-[var(--brown,#8a3410)] text-white' : 'bg-[var(--hover)]'}`}>{i + 1}</span>
                        <span className="min-w-0 flex-1 truncate text-sm font-semibold">{s.name}</span>
                        <span className="text-right text-xs"><span className="block font-bold tabular-nums">{lkr(s.revenue)}</span><span className="fs-muted">comm. {lkr(s.commission)}</span></span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <Empty title="No staff sales yet" />
                )}
              </Card>
            ) : null}
            <Card title="Booking health" className={finance ? '' : 'lg:col-span-2'}>
              <div className="space-y-4">
                {[
                  { label: 'Cancellation rate', v: data.appointments.cancellationRate, tone: 'bg-amber-500' },
                  { label: 'No-show rate', v: data.appointments.noShowRate, tone: 'bg-red-500' },
                ].map((m) => (
                  <div key={m.label}>
                    <div className="mb-1.5 flex justify-between text-xs"><span className="fs-muted">{m.label}</span><span className="font-bold tabular-nums">{(m.v * 100).toFixed(1)}%</span></div>
                    <div className="h-1.5 overflow-hidden rounded-full bg-[var(--hover)]"><motion.div className={`h-full ${m.tone}`} initial={{ width: 0 }} animate={{ width: `${Math.min(100, m.v * 100)}%` }} transition={{ duration: 0.8 }} /></div>
                  </div>
                ))}
                <div className="grid grid-cols-2 gap-2 text-xs">
                  {Object.entries(data.appointments.byStatus as Record<string, number>).map(([k, v]) => (
                    <div key={k} className="flex items-center justify-between rounded-lg bg-[var(--hover)] px-2.5 py-1.5"><StatusBadge status={k} /><span className="font-bold">{v}</span></div>
                  ))}
                </div>
                <p className="border-t border-[var(--line)] pt-3 text-xs fs-muted">
                  Clients: {data.customers.new_customers ?? 0} new · {data.customers.returning_customers ?? 0} returning · SMS {(data.sms as Array<{ n: number }>).reduce((s, x) => s + x.n, 0)} sent
                </p>
              </div>
            </Card>
          </div>

          {finance && (
            <Card title="Peak booking hours" action={<span className="flex items-center gap-1 text-xs fs-muted"><Banknote className="h-3.5 w-3.5" /><CreditCard className="h-3.5 w-3.5" /><Landmark className="h-3.5 w-3.5" /></span>}>
              <PeakChart peak={peak} peakMax={peakMax} />
            </Card>
          )}
        </>
      )}
    </div>
  );
}

const PeakChart: React.FC<{ peak: Array<{ hour: string; n: number }>; peakMax: number }> = ({ peak, peakMax }) => (
  <div className="h-48 sm:h-56">
    <ResponsiveContainer width="100%" height="100%">
      <BarChart data={peak} margin={{ left: -20, right: 4 }}>
        <XAxis dataKey="hour" tick={{ fill: 'var(--muted)', fontSize: 11 }} axisLine={false} tickLine={false} />
        <YAxis allowDecimals={false} tick={{ fill: 'var(--muted)', fontSize: 11 }} axisLine={false} tickLine={false} width={40} />
        <Tooltip contentStyle={tooltipStyle} cursor={{ fill: 'var(--hover)' }} labelFormatter={(h) => `${h}:00`} formatter={(v: any) => [v, 'Bookings']} />
        <Bar dataKey="n" radius={[6, 6, 0, 0]} animationDuration={800}>
          {peak.map((p) => <Cell key={p.hour} fill={p.n === peakMax && p.n > 0 ? '#8a3410' : '#d9571a'} fillOpacity={p.n === peakMax && p.n > 0 ? 1 : 0.45} />)}
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  </div>
);

function greeting() {
  const h = Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Colombo', hour: '2-digit', hour12: false }).format(Date.now()));
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
}

const Ring: React.FC<{ pct: number }> = ({ pct }) => {
  const r = 38;
  const c = 2 * Math.PI * r;
  return (
    <div className="relative h-20 w-20 shrink-0">
      <svg viewBox="0 0 100 100" className="h-full w-full -rotate-90" aria-hidden="true">
        <circle cx="50" cy="50" r={r} fill="none" stroke="var(--hover)" strokeWidth="12" />
        <motion.circle cx="50" cy="50" r={r} fill="none" stroke="#d9571a" strokeWidth="12" strokeLinecap="round" strokeDasharray={c} initial={{ strokeDashoffset: c }} animate={{ strokeDashoffset: c - (c * pct) / 100 }} transition={{ duration: 1.2, ease: [0.22, 1, 0.36, 1] }} />
      </svg>
      <span className="absolute inset-0 grid place-items-center text-base font-extrabold tabular-nums">{pct}%</span>
    </div>
  );
};
