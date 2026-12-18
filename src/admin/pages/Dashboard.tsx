import React, { useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { Area, AreaChart, Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis, Cell } from 'recharts';
import { Banknote, CalendarCheck, CircleDollarSign, Clock, CreditCard, Download, Gift, Landmark, Printer, Scissors, TrendingUp, Users, Wallet } from 'lucide-react';
import { useApi, lkr, todayColombo, shiftDate, monthStart, fmtTime, can, useMe, downloadCsv } from '../lib';
import { Card, Kpi, PageHeader, Skeleton, StatusBadge, Tabs, Badge, Empty, Button, Input } from '../ui';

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

export default function Dashboard() {
  const me = useMe();
  const [range, setRange] = useState<Range>('today');
  const [custom, setCustom] = useState({ from: shiftDate(todayColombo(), -30), to: todayColombo() });
  const r = rangeFor(range, custom);
  const { data, isLoading } = useApi<any>(['dashboard', r.from, r.to], `/admin/reports/dashboard?from=${r.from}&to=${r.to}`, { refetchInterval: 60_000 });
  const { data: now } = useApi<{ staff: Array<{ id: string; name: string; state: string }> }>(['staff-now'], '/admin/availability/now', { refetchInterval: 30_000 });
  const f = data?.finance;
  const pay = (m: string) => f?.payments?.find((p: { method: string; t: number }) => p.method === m)?.t ?? 0;
  const commissionTotal = (f?.commission ?? []).filter((c: { state: string }) => c.state !== 'pending').reduce((s: number, c: { t: number }) => s + c.t, 0);
  const peak = useMemo(() => Array.from({ length: 13 }, (_, i) => ({ hour: `${String(8 + i).padStart(2, '0')}:00`, n: data?.peakHours?.find((p: { hour: number }) => p.hour === 8 + i)?.n ?? 0 })), [data]);
  const peakMax = Math.max(1, ...peak.map((p) => p.n));
  const finance = can(me, 'finance.view');
  const goalPct = data?.today?.total ? Math.round((data.today.completed / data.today.total) * 100) : 0;

  return (
    <div>
      <PageHeader
        title="Welcome to Five Seasons"
        subtitle={`${greeting()}, ${me.name.split(' ')[0]} · ${r.from === r.to ? r.from : `${r.from} → ${r.to}`}`}
        actions={
          <>
            <Tabs value={range} onChange={(v) => setRange(v as Range)} items={[{ value: 'today', label: 'Today' }, { value: 'week', label: '7 days' }, { value: 'month', label: 'Month' }, { value: 'quarter', label: 'Quarter' }, { value: 'custom', label: 'Custom' }]} />
            {finance && (
              <>
                <Button variant="outline" size="sm" onClick={() => downloadCsv('invoices', r.from, r.to)} aria-label="Export invoices to Excel (CSV)">
                  <Download className="h-3.5 w-3.5" /> Excel
                </Button>
                <Button variant="outline" size="sm" onClick={() => window.print()} aria-label="Print or save as PDF">
                  <Printer className="h-3.5 w-3.5" /> PDF
                </Button>
              </>
            )}
          </>
        }
      />
      {range === 'custom' && (
        <div className="mb-5 flex flex-wrap gap-3">
          <Input type="date" value={custom.from} onChange={(e) => setCustom((c) => ({ ...c, from: e.target.value }))} className="w-44" aria-label="From date" />
          <Input type="date" value={custom.to} onChange={(e) => setCustom((c) => ({ ...c, to: e.target.value }))} className="w-44" aria-label="To date" />
        </div>
      )}

      {isLoading || !data ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">{Array.from({ length: 8 }).map((_, i) => <Skeleton key={i} className="h-28" />)}</div>
      ) : (
        <div className="space-y-6">
          <div className="grid gap-6 xl:grid-cols-[1.6fr_1fr]">
            <motion.div initial={{ opacity: 0, y: 18 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1] }} className="fs-card relative flex flex-col justify-between gap-6 overflow-hidden p-7 sm:flex-row sm:items-center">
              <div className="max-w-sm">
                <h2 className="text-2xl font-extrabold leading-tight text-[var(--brown,var(--text))]">Smart salon management for every day</h2>
                <p className="mt-3 text-sm fs-muted">Bookings, billing, commission and payroll — one live system for reception, stylists and the owner.</p>
                <a href="/admin/calendar?new=1" className="mt-5 inline-flex rounded-xl bg-[var(--brown,#8a3410)] px-5 py-2.5 text-sm font-semibold text-white shadow-lg transition hover:-translate-y-0.5">New booking</a>
              </div>
              <motion.div initial={{ rotate: -8, y: 20, opacity: 0 }} animate={{ rotate: -4, y: [0, -8, 0], opacity: 1 }} transition={{ rotate: { duration: 0.8 }, opacity: { duration: 0.8 }, y: { duration: 5, repeat: Infinity, ease: 'easeInOut' } }} whileHover={{ rotate: 0, scale: 1.04 }} className="fs-hero-card relative w-full max-w-[290px] shrink-0 overflow-hidden rounded-[26px] p-5 text-white shadow-[0_30px_50px_-20px_rgba(217,87,26,0.7)]">
                <span className="absolute -right-10 -top-10 h-40 w-40 rounded-full border-[18px] border-white/15" />
                <span className="absolute -bottom-16 -left-6 h-36 w-36 rounded-full border-[14px] border-white/10" />
                <div className="relative flex items-center justify-between"><span className="text-sm font-bold">Five Seasons · Today</span><span className="h-5 w-8 rounded-full bg-white/30" /></div>
                <p className="relative mt-5 text-3xl font-extrabold tabular-nums tracking-wide">{finance ? lkr(f.revenueCents) : `${data.today.total} bookings`}</p>
                <div className="relative mt-4 flex justify-between text-xs text-white/85"><span>{me.name}</span><span>{data.today.completed}/{data.today.total} done</span></div>
              </motion.div>
            </motion.div>
            <motion.div initial={{ opacity: 0, y: 18 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.6, delay: 0.1 }} className="relative pt-6">
              <div className="fs-stack relative">
                <div className="fs-goal-card relative overflow-hidden rounded-[28px] p-6 text-white shadow-2xl">
                  <span className="absolute -right-8 -bottom-10 h-36 w-36 rounded-full border-[16px] border-white/10" />
                  <div className="relative flex items-center justify-between gap-4">
                    <div>
                      <p className="text-xs text-white/70">Today&apos;s goal</p>
                      <p className="mt-1 text-xl font-bold">Services completed</p>
                      <p className="mt-6 text-xs text-white/80">{data.today.completed} of {data.today.total} appointments</p>
                      <div className="mt-2 h-1.5 w-40 overflow-hidden rounded-full bg-white/20"><motion.div className="h-full rounded-full bg-[#ffb27a]" initial={{ width: 0 }} animate={{ width: `${goalPct}%` }} transition={{ duration: 1.2, ease: [0.22, 1, 0.36, 1] }} /></div>
                    </div>
                    <Ring pct={goalPct} />
                  </div>
                </div>
              </div>
            </motion.div>
          </div>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <Kpi tone="indigo" label="Today's appointments" value={data.today.total} icon={<CalendarCheck className="h-4 w-4" />} sub={`${data.today.upcoming} upcoming · ${data.today.inProgress} in chair`} delay={0} />
            <Kpi label="Completed today" value={data.today.completed} icon={<Scissors className="h-4 w-4" />} tone="green" sub="services finished & billed" delay={0.05} />
            {finance && <Kpi tone="gold" label="Revenue (net)" value={f.revenueCents} format={(n) => lkr(n)} icon={<TrendingUp className="h-4 w-4" />} sub={`${f.invoices} invoices · discounts ${lkr(f.discountsCents)}`} delay={0.1} />}
            {finance && <Kpi label="Estimated net profit" value={f.estimatedNetProfitCents} format={(n) => lkr(n)} icon={<CircleDollarSign className="h-4 w-4" />} tone={f.estimatedNetProfitCents >= 0 ? 'teal' : 'red'} sub="revenue − discounts − commission − salaries − expenses" delay={0.15} />}
            {finance && <Kpi tone="green" label="Cash collected" value={pay('cash')} format={(n) => lkr(n)} icon={<Banknote className="h-4 w-4" />} delay={0.2} />}
            {finance && <Kpi label="Card · Bank" value={pay('card') + pay('bank_transfer')} format={(n) => lkr(n)} icon={<CreditCard className="h-4 w-4" />} tone="blue" sub={`Card ${lkr(pay('card'))} · Bank ${lkr(pay('bank_transfer'))}`} delay={0.25} />}
            {finance && <Kpi label="Outstanding balances" value={f.outstandingCents} format={(n) => lkr(n)} icon={<Landmark className="h-4 w-4" />} tone="red" sub={`${f.outstandingInvoices} unpaid invoices (all time)`} delay={0.3} />}
            {finance && <Kpi tone="violet" label="Staff commission" value={commissionTotal} format={(n) => lkr(n)} icon={<Wallet className="h-4 w-4" />} sub={`Payable now ${lkr(f.commissionPayableCents)}`} delay={0.35} />}
            {finance && <Kpi tone="pink" label="Salaries payable" value={f.salariesPayableCents} format={(n) => lkr(n)} icon={<Users className="h-4 w-4" />} delay={0.4} />}
            {finance && <Kpi label="Business expenses" value={f.expensesCents} format={(n) => lkr(n)} icon={<Receipt />} tone="amber" delay={0.45} />}
            {finance && <Kpi tone="gold" label="Loyalty liability" value={f.loyaltyLiabilityCents} format={(n) => lkr(n)} icon={<Gift className="h-4 w-4" />} sub={`${f.loyaltyPointsOutstanding.toLocaleString()} points outstanding`} delay={0.5} />}
            <Kpi tone="indigo" label="New · returning clients" value={Number(data.customers.new_customers ?? 0) + Number(data.customers.returning_customers ?? 0)} icon={<Users className="h-4 w-4" />} sub={`${data.customers.new_customers ?? 0} new · ${data.customers.returning_customers ?? 0} returning`} delay={0.55} />
          </div>

          <div className="grid gap-6 xl:grid-cols-3">
            {finance && (
              <Card title="Revenue trend" className="xl:col-span-2">
                <div className="h-64">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={f.daily.map((d: { day: string; net: number }) => ({ day: d.day.slice(5), net: d.net / 100 }))} margin={{ left: 0, right: 8, top: 8 }}>
                      <defs>
                        <linearGradient id="fsGold" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="#f26a21" stopOpacity={0.45} />
                          <stop offset="100%" stopColor="#ffd7bd" stopOpacity={0} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid stroke="var(--line)" vertical={false} />
                      <XAxis dataKey="day" tick={{ fill: 'var(--muted)', fontSize: 11 }} axisLine={false} tickLine={false} />
                      <YAxis tick={{ fill: 'var(--muted)', fontSize: 11 }} axisLine={false} tickLine={false} width={64} tickFormatter={(v) => `${(v / 1000).toFixed(0)}k`} />
                      <Tooltip contentStyle={tooltipStyle} formatter={(v: any) => [`Rs. ${Number(v).toLocaleString()}`, 'Net revenue']} />
                      <Area type="monotone" dataKey="net" stroke="#8a3410" strokeWidth={2.5} activeDot={{ r: 6, fill: '#f26a21', stroke: '#fff', strokeWidth: 3 }} fill="url(#fsGold)" animationDuration={1200} />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              </Card>
            )}
            <Card title="Staff right now" action={<Badge tone="green">live</Badge>}>
              <ul className="space-y-2.5">
                {(now?.staff ?? []).map((s, i) => (
                  <motion.li key={s.id} initial={{ opacity: 0, x: 10 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: i * 0.05 }} className="flex items-center justify-between">
                    <span className="flex items-center gap-2.5 text-sm">
                      <span className={`relative h-2.5 w-2.5 rounded-full ${s.state === 'available' ? 'bg-emerald-500' : s.state === 'busy' ? 'bg-amber-500' : 'bg-zinc-500'}`}>
                        {s.state === 'available' && <span className="absolute inset-0 animate-ping rounded-full bg-emerald-500 opacity-60" />}
                      </span>
                      {s.name}
                    </span>
                    <Badge tone={s.state === 'available' ? 'green' : s.state === 'busy' ? 'amber' : 'gray'}>{s.state === 'off' ? 'Off / break' : s.state}</Badge>
                  </motion.li>
                ))}
                {!now?.staff?.length && <Empty title="No active staff" />}
              </ul>
            </Card>
          </div>

          <div className="grid gap-6 xl:grid-cols-3">
            <Card title="Upcoming bookings">
              {data.upcoming.length ? (
                <ul className="space-y-3">
                  {data.upcoming.map((u: any) => (
                    <li key={u.id} className="flex items-center gap-3">
                      <div className="w-14 shrink-0 rounded-lg bg-[var(--gold-soft)] py-1.5 text-center text-xs font-bold text-[var(--gold)]">{fmtTime(u.start_at)}</div>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold">{u.customer}</p>
                        <p className="truncate text-xs fs-muted">{u.services} · {u.staff}</p>
                      </div>
                      <StatusBadge status={u.status} />
                    </li>
                  ))}
                </ul>
              ) : (
                <Empty title="No upcoming bookings" hint="New online and walk-in bookings appear here instantly." icon={<Clock className="h-5 w-5" />} />
              )}
            </Card>
            <Card title="Peak booking hours">
              <div className="h-56">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={peak}>
                    <XAxis dataKey="hour" tick={{ fill: 'var(--muted)', fontSize: 10 }} axisLine={false} tickLine={false} interval={1} />
                    <Tooltip contentStyle={tooltipStyle} cursor={{ fill: 'var(--hover)' }} formatter={(v: any) => [v, 'Bookings']} />
                    <Bar dataKey="n" radius={[6, 6, 0, 0]} animationDuration={900}>
                      {peak.map((p) => <Cell key={p.hour} fill={p.n === peakMax && p.n > 0 ? '#8a3410' : ['#f26a21', '#d97706', '#b45309', '#e8885a', '#c2410c', '#fb923c'][Number(p.hour.slice(0, 2)) % 6]} fillOpacity={p.n === peakMax ? 1 : 0.55} />)}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </Card>
            <Card title="Booking health">
              <div className="space-y-4">
                {[
                  { label: 'Cancellation rate', v: data.appointments.cancellationRate, tone: 'bg-amber-500' },
                  { label: 'No-show rate', v: data.appointments.noShowRate, tone: 'bg-red-500' },
                ].map((m) => (
                  <div key={m.label}>
                    <div className="mb-1.5 flex justify-between text-xs"><span className="fs-muted">{m.label}</span><span className="font-bold">{(m.v * 100).toFixed(1)}%</span></div>
                    <div className="h-2 overflow-hidden rounded-full bg-[var(--hover)]"><motion.div className={`h-full ${m.tone}`} initial={{ width: 0 }} animate={{ width: `${Math.min(100, m.v * 100)}%` }} transition={{ duration: 1, ease: [0.22, 1, 0.36, 1] }} /></div>
                  </div>
                ))}
                <div className="grid grid-cols-2 gap-2 pt-2 text-xs">
                  {Object.entries(data.appointments.byStatus as Record<string, number>).map(([k, v]) => (
                    <div key={k} className="flex items-center justify-between rounded-lg bg-[var(--hover)] px-2.5 py-1.5"><StatusBadge status={k} /><span className="font-bold">{v}</span></div>
                  ))}
                </div>
                <div className="border-t fs-line pt-3 text-xs">
                  <p className="mb-1.5 font-semibold">SMS usage</p>
                  {(data.sms as Array<{ status: string; n: number; segments: number }>).length ? (
                    data.sms.map((s: { status: string; n: number; segments: number }) => (
                      <div key={s.status} className="flex justify-between py-0.5"><StatusBadge status={s.status} /><span>{s.n} msgs · {s.segments} segments</span></div>
                    ))
                  ) : (
                    <p className="fs-muted">No SMS in this period</p>
                  )}
                </div>
              </div>
            </Card>
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            <Card title="Top services">
              {data.topServices.length ? (
                <ul className="space-y-3">
                  {data.topServices.map((s: any, i: number) => {
                    const max = data.topServices[0].net ?? data.topServices[0].qty;
                    const v = s.net ?? s.qty;
                    return (
                      <li key={s.name}>
                        <div className="mb-1 flex justify-between text-sm"><span>{s.name}</span><span className="font-semibold tabular-nums">{s.net !== undefined ? lkr(s.net) : `${s.qty}×`}</span></div>
                        <div className="h-1.5 overflow-hidden rounded-full bg-[var(--hover)]"><motion.div className="h-full rounded-full" style={{ background: ['#f26a21', '#8a3410', '#d97706', '#e8885a', '#0f766e', '#db2777'][i % 6] }} initial={{ width: 0 }} animate={{ width: `${(v / max) * 100}%` }} transition={{ delay: i * 0.08, duration: 0.9 }} /></div>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <Empty title="No billed services yet" hint="Complete a checkout in POS to see rankings." />
              )}
            </Card>
            {finance && (
              <Card title="Top performing staff">
                {data.topStaff.length ? (
                  <ul className="divide-y fs-line">
                    {data.topStaff.map((s: any, i: number) => (
                      <li key={s.name} className="flex items-center gap-3 py-2.5">
                        <span className={`grid h-8 w-8 place-items-center rounded-full text-xs font-bold ${i === 0 ? 'fs-gold-btn text-black' : 'bg-[var(--hover)]'}`}>{i + 1}</span>
                        <span className="flex-1 text-sm font-semibold">{s.name}</span>
                        <span className="text-right text-xs"><span className="block font-bold tabular-nums">{lkr(s.revenue)}</span><span className="fs-muted">commission {lkr(s.commission)}</span></span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <Empty title="No staff sales yet" />
                )}
              </Card>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function greeting() {
  const h = Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Colombo', hour: '2-digit', hour12: false }).format(Date.now()));
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
}

const Ring: React.FC<{ pct: number }> = ({ pct }) => {
  const r = 38;
  const c = 2 * Math.PI * r;
  return (
    <div className="relative h-28 w-28 shrink-0">
      <svg viewBox="0 0 100 100" className="h-full w-full -rotate-90" aria-hidden="true">
        <circle cx="50" cy="50" r={r} fill="none" stroke="rgba(255,255,255,0.15)" strokeWidth="14" />
        <motion.circle cx="50" cy="50" r={r} fill="none" stroke="#ffc9a3" strokeWidth="14" strokeLinecap="round" strokeDasharray={c} initial={{ strokeDashoffset: c }} animate={{ strokeDashoffset: c - (c * pct) / 100 }} transition={{ duration: 1.4, ease: [0.22, 1, 0.36, 1] }} />
      </svg>
      <span className="absolute inset-0 grid place-items-center text-lg font-extrabold">{pct}%</span>
    </div>
  );
};

function Receipt() {
  return <Banknote className="h-4 w-4" />;
}
