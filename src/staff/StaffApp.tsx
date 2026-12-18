import React, { useCallback, useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { useQueryClient } from '@tanstack/react-query';
import { CalendarDays, Clock, Coins, LogIn, LogOut, Play, Sun, UserRound, Wallet } from 'lucide-react';
import { api, setCsrf, useApi, useAction, MeContext, lkr, fmtTime, fmtDate, todayColombo, shiftDate, type Me } from '@/admin/lib';
import { Badge, Button, Card, Empty, ErrorNote, Field, Input, Select, StatusBadge, SuccessNote } from '@/admin/ui';
import { LoginScreen } from '@/admin/AdminApp';
import { Payslip } from '@/admin/pages/Payroll';
import { cn } from '@/lib/utils';

/** Mobile-first staff portal (installable PWA). Shows only the signed-in stylist's own data. */
export default function StaffApp() {
  const [me, setMe] = useState<Me | null | undefined>(undefined);
  const qc = useQueryClient();
  const load = useCallback(async () => {
    try {
      const m = await api<Me>('/auth/me');
      setCsrf(m.csrf);
      setMe(m);
    } catch {
      setMe(null);
    }
  }, []);
  useEffect(() => {
    document.documentElement.dataset.fsTheme = 'light';
    void load();
    return () => {
      delete document.documentElement.dataset.fsTheme;
    };
  }, [load]);
  if (me === undefined) return <div className="fs-admin min-h-screen" />;
  if (me === null) return <div className="fs-admin"><LoginScreen onDone={load} /></div>;
  return (
    <MeContext.Provider value={me}>
      <Portal me={me} onLogout={async () => { await api('/auth/logout', { method: 'POST' }).catch(() => undefined); qc.clear(); setMe(null); }} />
    </MeContext.Provider>
  );
}

function Portal({ me, onLogout }: { me: Me; onLogout: () => void }) {
  const [tab, setTab] = useState<'today' | 'schedule' | 'earnings' | 'me'>('today');
  const tabs = [
    { id: 'today', label: 'Today', icon: Sun },
    { id: 'schedule', label: 'Schedule', icon: CalendarDays },
    { id: 'earnings', label: 'Earnings', icon: Coins },
    { id: 'me', label: 'Me', icon: UserRound },
  ] as const;
  return (
    <div className="fs-admin min-h-screen pb-24">
      <header className="sticky top-0 z-20 flex items-center justify-between border-b fs-line bg-[var(--bg)]/85 px-5 py-4 backdrop-blur-xl">
        <div className="flex items-center gap-3">
          <img src="/images/brand/logo-five-season.webp" alt="" className="h-9 w-9" />
          <div className="leading-tight"><p className="text-sm font-bold">{me.name}</p><p className="text-[10px] uppercase tracking-[0.2em] fs-muted">Staff portal</p></div>
        </div>
        {me.roles.some((r) => r !== 'stylist') && <a href="/admin" className="text-xs text-[var(--gold)]">Open ERP →</a>}
      </header>
      <main className="mx-auto max-w-xl px-4 pt-5">
        {!me.staffId ? (
          <Empty title="Your login is not linked to a staff profile" hint="Ask the owner to link it in Team & Shifts → Logins." />
        ) : (
          <AnimatePresence mode="wait">
            <motion.div key={tab} initial={{ opacity: 0, x: 16 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -16 }} transition={{ duration: 0.22 }}>
              {tab === 'today' && <Today />}
              {tab === 'schedule' && <Schedule />}
              {tab === 'earnings' && <Earnings />}
              {tab === 'me' && <MeTab onLogout={onLogout} />}
            </motion.div>
          </AnimatePresence>
        )}
      </main>
      <nav aria-label="Staff navigation" className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-4 border-t fs-line bg-[var(--panel)]/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl">
        {tabs.map((t) => (
          <button key={t.id} onClick={() => setTab(t.id)} className={cn('relative flex min-h-[60px] flex-col items-center justify-center gap-1 text-[11px] font-semibold', tab === t.id ? 'text-[var(--gold)]' : 'fs-muted')} aria-current={tab === t.id ? 'page' : undefined}>
            {tab === t.id && <motion.span layoutId="staff-tab" className="absolute inset-x-6 top-0 h-0.5 rounded-full bg-[var(--gold)]" />}
            <t.icon className="h-5 w-5" />
            {t.label}
          </button>
        ))}
      </nav>
    </div>
  );
}

function ApptCard({ a, actions }: { a: any; actions?: React.ReactNode }) {
  return (
    <motion.div layout className="fs-card rounded-2xl p-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-lg font-bold">{fmtTime(a.startAt)} <span className="text-sm font-normal fs-muted">– {fmtTime(a.endAt)}</span></p>
          <p className="font-semibold">{a.customer.name}</p>
          <p className="text-sm fs-muted">{a.items.map((i: any) => i.name).join(' · ')}</p>
          {a.notes && <p className="mt-1 text-xs text-amber-500">Note: {a.notes}</p>}
        </div>
        <StatusBadge status={a.status} />
      </div>
      {actions && <div className="mt-3 flex gap-2">{actions}</div>}
    </motion.div>
  );
}

function Today() {
  const d = todayColombo();
  const q = useApi<any>(['my-appts', d], `/admin/appointments?from=${d}&to=${d}`, { refetchInterval: 30_000 });
  const sum = useApi<any>(['me-summary'], '/admin/me/summary');
  const start = useAction((id: string) => api(`/admin/appointments/${id}/status`, { body: { status: 'in_progress' } }), [['my-appts', d]]);
  const att = useAction((action: string) => api('/admin/me/attendance', { body: { action } }), [['me-summary']]);
  const a = sum.data?.attendance;
  const list = (q.data?.appointments ?? []).filter((x: any) => x.status !== 'cancelled');
  return (
    <div className="space-y-4">
      <Card>
        <div className="flex items-center justify-between gap-3">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.14em] fs-muted">Attendance</p>
            <p className="text-sm">{a ? `In at ${fmtTime(a.check_in_at)}${a.check_out_at ? ` · out ${fmtTime(a.check_out_at)}` : ''}` : 'Not checked in'}</p>
          </div>
          {!a ? <Button onClick={() => att.mutate('check_in')} loading={att.isPending}><LogIn className="h-4 w-4" />Check in</Button> : !a.check_out_at ? <Button variant="outline" onClick={() => att.mutate('check_out')} loading={att.isPending}><LogOut className="h-4 w-4" />Check out</Button> : <Badge tone="green">Done</Badge>}
        </div>
        <div className="mt-2"><ErrorNote error={att.error} /></div>
      </Card>
      <div className="grid grid-cols-2 gap-3">
        <div className="fs-card fs-kpi-tinted fs-tone-sky rounded-2xl p-4"><p className="text-[11px] fs-muted">Clients today</p><p className="text-2xl font-bold text-sky-600">{list.length}</p></div>
        <div className="fs-card fs-kpi-tinted fs-tone-green rounded-2xl p-4"><p className="text-[11px] fs-muted">Earned today</p><p className="text-2xl font-bold text-emerald-600">{lkr(sum.data?.todayCommissionCents ?? 0)}</p></div>
      </div>
      <ErrorNote error={start.error} />
      {list.map((x: any) => <ApptCard key={x.id} a={x} actions={['confirmed', 'checked_in'].includes(x.status) && <Button size="sm" onClick={() => start.mutate(x.id)}><Play className="h-3.5 w-3.5" />Start service</Button>} />)}
      {!q.isLoading && !list.length && <Empty title="No clients booked today" icon={<Clock className="h-5 w-5" />} />}
    </div>
  );
}

function Schedule() {
  const from = todayColombo();
  const to = shiftDate(from, 13);
  const q = useApi<any>(['my-appts', from, to], `/admin/appointments?from=${from}&to=${to}`);
  const list = (q.data?.appointments ?? []).filter((x: any) => !['cancelled', 'no_show'].includes(x.status));
  const byDay = list.reduce((m: Record<string, any[]>, a: any) => {
    const d = fmtDate(a.startAt);
    (m[d] ??= []).push(a);
    return m;
  }, {});
  return (
    <div className="space-y-5">
      {Object.entries(byDay).map(([day, arr]) => (
        <section key={day}>
          <p className="mb-2 text-xs font-bold uppercase tracking-[0.18em] text-[var(--gold)]">{day}</p>
          <div className="space-y-2">{(arr as any[]).map((a) => <ApptCard key={a.id} a={a} />)}</div>
        </section>
      ))}
      {!q.isLoading && !list.length && <Empty title="Nothing booked in the next 2 weeks" />}
      <LeaveRequest />
    </div>
  );
}

function LeaveRequest() {
  const [f, setF] = useState({ startDate: todayColombo(), endDate: todayColombo(), kind: 'leave', reason: '' });
  const [msg, setMsg] = useState<string | null>(null);
  const req = useAction(() => api('/admin/leaves', { body: { ...f, startTime: '00:00', endTime: '23:59' } }));
  return (
    <Card title="Request leave">
      <div className="space-y-3">
        <div className="grid grid-cols-2 gap-2"><Field label="From"><Input type="date" value={f.startDate} onChange={(e) => setF({ ...f, startDate: e.target.value })} /></Field><Field label="To"><Input type="date" value={f.endDate} onChange={(e) => setF({ ...f, endDate: e.target.value })} /></Field></div>
        <Field label="Type"><Select value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}><option value="leave">Leave</option><option value="break">Short break</option></Select></Field>
        <Field label="Reason"><Input value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} /></Field>
        {msg && <SuccessNote>{msg}</SuccessNote>}
        <ErrorNote error={req.error} />
        <Button className="w-full" loading={req.isPending} onClick={async () => { try { await req.mutateAsync(undefined); setMsg('Request sent to the owner'); } catch { /* shown */ } }}>Send request</Button>
      </div>
    </Card>
  );
}

function Earnings() {
  const from = `${todayColombo().slice(0, 8)}01`;
  const sum = useApi<any>(['me-summary'], '/admin/me/summary');
  const ledger = useApi<any>(['my-ledger', from], `/admin/commission/ledger?from=${from}&to=${todayColombo()}`);
  const [slip, setSlip] = useState<string | null>(null);
  const m = Object.fromEntries((sum.data?.monthCommission ?? []).map((x: any) => [x.state, x.t]));
  return (
    <div className="space-y-4">
      <div className="relative overflow-hidden rounded-3xl p-6 text-white shadow-xl" style={{ background: 'linear-gradient(135deg,#6366f1,#8b5cf6 45%,#ec4899)' }}>
        <p className="text-xs font-bold uppercase tracking-[0.25em]">This month</p>
        <p className="mt-3 text-4xl font-bold tabular-nums">{lkr((m.earned ?? 0) + (m.approved ?? 0) + (m.paid ?? 0))}</p>
        <p className="text-sm">commission earned · {lkr(m.pending ?? 0)} pending payment</p>
      </div>
      <Card title="Commission history">
        <ul className="divide-y fs-line">
          {(ledger.data?.ledger ?? []).map((l: any) => (
            <li key={l.id} className="flex items-center justify-between py-2.5 text-sm"><span>{l.item ?? l.note}<br /><span className="text-[11px] fs-muted">{fmtDate(l.created_at)}</span></span><span className="text-right"><b className={l.amount_cents < 0 ? 'text-red-500' : ''}>{lkr(l.amount_cents)}</b><br /><StatusBadge status={l.state} /></span></li>
          ))}
          {!ledger.data?.ledger?.length && <p className="py-6 text-center text-xs fs-muted">No commission yet this month</p>}
        </ul>
      </Card>
      <Card title={<span className="flex items-center gap-2"><Wallet className="h-4 w-4" />Salary slips</span>}>
        <ul className="divide-y fs-line">
          {(sum.data?.payslips ?? []).map((p: any) => <li key={p.id}><button className="flex w-full justify-between py-2.5 text-sm" onClick={() => setSlip(p.id)}><span>{p.period}</span><span>{lkr(p.net_cents)} {p.paid_cents >= p.net_cents ? <Badge tone="green">Paid</Badge> : <Badge tone="amber">Due</Badge>}</span></button></li>)}
          {!sum.data?.payslips?.length && <p className="py-6 text-center text-xs fs-muted">No payslips yet</p>}
        </ul>
      </Card>
      <Payslip id={slip} onClose={() => setSlip(null)} />
    </div>
  );
}

function MeTab({ onLogout }: { onLogout: () => void }) {
  const [f, setF] = useState({ currentPassword: '', newPassword: '' });
  const [msg, setMsg] = useState<string | null>(null);
  const change = useAction(() => api('/auth/change-password', { body: f }));
  return (
    <div className="space-y-4">
      <Card title="Change password">
        <div className="space-y-3">
          <Input type="password" placeholder="Current password" value={f.currentPassword} onChange={(e) => setF({ ...f, currentPassword: e.target.value })} aria-label="Current password" />
          <Input type="password" placeholder="New password (10+ chars)" value={f.newPassword} onChange={(e) => setF({ ...f, newPassword: e.target.value })} aria-label="New password" />
          {msg && <SuccessNote>{msg}</SuccessNote>}
          <ErrorNote error={change.error} />
          <Button className="w-full" loading={change.isPending} onClick={async () => { try { await change.mutateAsync(undefined); setMsg('Updated'); } catch { /* shown */ } }}>Update</Button>
        </div>
      </Card>
      <Button variant="outline" className="w-full" onClick={onLogout}><LogOut className="h-4 w-4" /> Sign out</Button>
    </div>
  );
}
