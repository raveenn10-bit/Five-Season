import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { CalendarPlus, ChevronLeft, ChevronRight, GripVertical, Phone, Repeat, ShoppingBag, UserPlus } from 'lucide-react';
import { api, useApi, useAction, todayColombo, shiftDate, fmtTime, fmtDate, lkr, colomboMs, STATUS_META, can, useMe } from '../lib';
import { Badge, Button, Card, Drawer, Empty, ErrorNote, Field, Input, PageHeader, Select, StatusBadge, SuccessNote, Tabs, Textarea, Skeleton } from '../ui';
import { cn } from '@/lib/utils';

interface Appt {
  id: string;
  reference: string;
  status: string;
  paymentStatus: string;
  channel: string;
  startAt: number;
  endAt: number;
  staffId: string;
  staffName: string;
  color: string;
  totalCents: number;
  notes: string | null;
  invoiceId: string | null;
  customer: { id: string; name: string; phone: string | null };
  items: Array<{ serviceId: string; staffId: string; name: string; priceCents: number; startAt: number; endAt: number }>;
}

const START_H = 8;
const END_H = 21;
const PX_PER_MIN = 1.4;
const KANBAN = ['confirmed', 'checked_in', 'in_progress', 'completed', 'no_show', 'cancelled'];

export default function CalendarPage() {
  const me = useMe();
  const [params, setParams] = useSearchParams();
  const [date, setDate] = useState(todayColombo());
  const [view, setView] = useState('timeline');
  const [staffFilter, setStaffFilter] = useState('');
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<Appt | null>(null);
  const [creating, setCreating] = useState<{ staffId?: string; time?: string } | null>(params.get('new') ? {} : null);
  const [dragMsg, setDragMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const range = view === 'week' || view === 'agenda' ? { from: date, to: shiftDate(date, 6) } : view === 'month' ? { from: `${date.slice(0, 8)}01`, to: shiftDate(`${date.slice(0, 8)}01`, 41) } : { from: date, to: date };
  const appts = useApi<{ appointments: Appt[] }>(['appointments', range.from, range.to], `/admin/appointments?from=${range.from}&to=${range.to}`, { refetchInterval: 20_000 });
  const schedule = useApi<{ staff: Array<{ id: string; name: string; color: string; shift: { start: number; end: number; breakStart: number | null; breakEnd: number | null } | null; blocks: Array<[number, number]> }> }>(['schedule', date], `/admin/schedule?date=${date}`);
  const reschedule = useAction((b: { id: string; date: string; startTime: string; staffId?: string }) => api(`/admin/appointments/${b.id}/reschedule`, { body: b }), [['appointments'], ['dashboard']]);

  const list = useMemo(() => {
    const s = search.trim().toLowerCase();
    return (appts.data?.appointments ?? []).filter((a) => (!staffFilter || a.staffId === staffFilter || a.items.some((i) => i.staffId === staffFilter)) && (!s || `${a.customer.name} ${a.reference} ${a.items.map((i) => i.name).join(' ')}`.toLowerCase().includes(s)));
  }, [appts.data, staffFilter, search]);
  const staff = (schedule.data?.staff ?? []).filter((s) => !staffFilter || s.id === staffFilter);

  useEffect(() => {
    if (!dragMsg) return;
    const t = setTimeout(() => setDragMsg(null), 4000);
    return () => clearTimeout(t);
  }, [dragMsg]);

  const onDrop = async (e: React.DragEvent, staffId: string) => {
    e.preventDefault();
    const id = e.dataTransfer.getData('text/appt');
    const appt = list.find((a) => a.id === id);
    if (!appt) return;
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const mins = Math.round(((e.clientY - rect.top) / PX_PER_MIN) / 15) * 15 + START_H * 60;
    const time = `${String(Math.floor(mins / 60)).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}`;
    try {
      await reschedule.mutateAsync({ id, date, startTime: time, staffId: staffId !== appt.staffId ? staffId : undefined });
      setDragMsg({ ok: true, text: `${appt.customer.name} moved to ${time}` });
    } catch (err) {
      setDragMsg({ ok: false, text: (err as Error).message });
    }
  };

  return (
    <div>
      <PageHeader
        title="Booking Calendar"
        subtitle="Online, phone and walk-in bookings share one engine — the backend confirms every slot."
        actions={
          can(me, 'appointments.manage') && (
            <Button onClick={() => setCreating({})}>
              <CalendarPlus className="h-4 w-4" /> New booking
            </Button>
          )
        }
      />
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-1">
          <Button variant="outline" size="sm" onClick={() => setDate((d) => shiftDate(d, view === 'month' ? -30 : view === 'week' ? -7 : -1))} aria-label="Previous">
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <Button variant="outline" size="sm" onClick={() => setDate(todayColombo())}>Today</Button>
          <Button variant="outline" size="sm" onClick={() => setDate((d) => shiftDate(d, view === 'month' ? 30 : view === 'week' ? 7 : 1))} aria-label="Next">
            <ChevronRight className="h-4 w-4" />
          </Button>
        </div>
        <Input type="date" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} className="h-8 w-40 text-xs" aria-label="Calendar date" />
        <Tabs value={view} onChange={setView} items={[{ value: 'timeline', label: 'Staff timeline' }, { value: 'kanban', label: 'Kanban' }, { value: 'week', label: 'Week' }, { value: 'month', label: 'Month' }, { value: 'agenda', label: 'Agenda' }]} />
        <Select value={staffFilter} onChange={(e) => setStaffFilter(e.target.value)} className="h-8 w-44 text-xs" aria-label="Filter by staff">
          <option value="">All staff</option>
          {(schedule.data?.staff ?? []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </Select>
        <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search client, service, ref…" className="h-8 w-56 text-xs" aria-label="Search appointments" />
      </div>
      <AnimatePresence>
        {dragMsg && (
          <motion.div initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className={cn('mb-3 rounded-xl px-4 py-2.5 text-xs font-semibold', dragMsg.ok ? 'bg-emerald-500/15 text-emerald-500' : 'bg-red-500/15 text-red-500')} role="status">
            {dragMsg.text}
          </motion.div>
        )}
      </AnimatePresence>

      {appts.isLoading || schedule.isLoading ? (
        <Skeleton className="h-[600px]" />
      ) : view === 'timeline' ? (
        <Card pad={false} className="overflow-hidden">
          <div className="fs-scroll overflow-x-auto">
            <div className="flex min-w-max">
              <div className="sticky left-0 z-10 w-16 shrink-0 border-r fs-line bg-[var(--panel)]">
                <div className="h-12 border-b fs-line" />
                {Array.from({ length: END_H - START_H }).map((_, i) => (
                  <div key={i} style={{ height: 60 * PX_PER_MIN }} className="relative border-b fs-line pr-2 text-right text-[10px] fs-muted">
                    <span className="relative -top-2">{String(START_H + i).padStart(2, '0')}:00</span>
                  </div>
                ))}
              </div>
              {staff.map((s) => {
                const dayStart = colomboMs(date, '00:00');
                const toY = (ms: number) => ((ms - dayStart) / 60_000 - START_H * 60) * PX_PER_MIN;
                const items = list.filter((a) => a.staffId === s.id && a.startAt < dayStart + 86_400_000 && a.startAt >= dayStart);
                return (
                  <div key={s.id} className="w-52 shrink-0 border-r fs-line last:border-r-0">
                    <div className="sticky top-0 flex h-12 items-center gap-2 border-b fs-line px-3">
                      <span className="h-2.5 w-2.5 rounded-full" style={{ background: s.color }} />
                      <span className="truncate text-sm font-semibold">{s.name}</span>
                      {!s.shift && <Badge>Off</Badge>}
                    </div>
                    <div className="relative" style={{ height: (END_H - START_H) * 60 * PX_PER_MIN }} onDragOver={(e) => e.preventDefault()} onDrop={(e) => onDrop(e, s.id)}
                      onDoubleClick={(e) => {
                        if (!can(me, 'appointments.manage')) return;
                        const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
                        const mins = Math.floor(((e.clientY - rect.top) / PX_PER_MIN) / 15) * 15 + START_H * 60;
                        setCreating({ staffId: s.id, time: `${String(Math.floor(mins / 60)).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}` });
                      }}>
                      {Array.from({ length: END_H - START_H }).map((_, i) => <div key={i} style={{ top: i * 60 * PX_PER_MIN, height: 60 * PX_PER_MIN }} className="absolute inset-x-0 border-b fs-line" />)}
                      {s.shift ? (
                        <>
                          <div className="absolute inset-x-0 bg-[var(--hover)]" style={{ top: 0, height: Math.max(0, toY(s.shift.start)) }} />
                          <div className="absolute inset-x-0 bg-[var(--hover)]" style={{ top: toY(s.shift.end), bottom: 0 }} />
                          {s.shift.breakStart && s.shift.breakEnd && (
                            <div className="absolute inset-x-1 rounded-md border border-dashed fs-line text-center text-[10px] fs-muted" style={{ top: toY(s.shift.breakStart), height: toY(s.shift.breakEnd) - toY(s.shift.breakStart) }}>Break</div>
                          )}
                        </>
                      ) : (
                        <div className="absolute inset-0 bg-[repeating-linear-gradient(45deg,var(--hover),var(--hover)_8px,transparent_8px,transparent_16px)]" />
                      )}
                      {s.blocks.map(([b0, b1], i) => (
                        <div key={i} className="absolute inset-x-1 grid place-items-center rounded-md bg-red-500/10 text-[10px] text-red-500" style={{ top: Math.max(0, toY(b0)), height: Math.max(12, toY(b1) - Math.max(toY(b0), 0)) }}>Leave / busy</div>
                      ))}
                      {date === todayColombo() && <NowLine toY={toY} />}
                      {items.map((a, i) => {
                        const top = toY(a.startAt);
                        const h = Math.max(28, toY(a.endAt) - top - 2);
                        const draggable = can(me, 'appointments.manage') && ['confirmed', 'pending', 'checked_in'].includes(a.status);
                        return (
                          <motion.button
                            key={a.id}
                            layout
                            initial={{ opacity: 0, scale: 0.95 }}
                            animate={{ opacity: 1, scale: 1 }}
                            transition={{ delay: i * 0.03 }}
                            draggable={draggable}
                            onDragStart={(e) => (e as unknown as React.DragEvent).dataTransfer.setData('text/appt', a.id)}
                            onClick={() => setSelected(a)}
                            className={cn('group absolute inset-x-1.5 overflow-hidden rounded-lg border-l-[3px] px-2 py-1 text-left text-[11px] shadow-sm transition-shadow hover:z-10 hover:shadow-lg', ['cancelled', 'no_show'].includes(a.status) ? 'opacity-40' : '')}
                            style={{ top, height: h, borderColor: a.color, background: `color-mix(in srgb, ${a.color} 16%, var(--panel))` }}
                            aria-label={`${a.customer.name}, ${fmtTime(a.startAt)}, ${STATUS_META[a.status]?.label}`}
                          >
                            <div className="flex items-center justify-between gap-1">
                              <span className="truncate font-bold">{a.customer.name}</span>
                              {draggable && <GripVertical className="h-3 w-3 shrink-0 opacity-0 group-hover:opacity-60" />}
                            </div>
                            <div className="truncate fs-muted">{fmtTime(a.startAt)}–{fmtTime(a.endAt)} · {a.items.map((x) => x.name).join(', ')}</div>
                            {h > 50 && <div className="mt-0.5"><StatusBadge status={a.status} /></div>}
                          </motion.button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
              {!staff.length && <div className="p-10"><Empty title="No active staff" hint="Add team members under Team & Shifts." /></div>}
            </div>
          </div>
          <p className="border-t fs-line px-4 py-2 text-[11px] fs-muted">Drag a booking to move it (server re-checks availability). Double-click an empty slot to create a booking.</p>
        </Card>
      ) : view === 'kanban' ? (
        <div className="fs-scroll grid auto-cols-[260px] grid-flow-col gap-4 overflow-x-auto pb-2">
          {KANBAN.map((st) => {
            const col = list.filter((a) => a.status === st || (st === 'confirmed' && a.status === 'pending'));
            return (
              <div key={st} className="fs-card rounded-2xl p-3">
                <div className="mb-3 flex items-center justify-between px-1"><StatusBadge status={st} /><span className="text-xs fs-muted">{col.length}</span></div>
                <div className="space-y-2">
                  {col.map((a) => (
                    <motion.button layout key={a.id} onClick={() => setSelected(a)} whileHover={{ y: -2 }} className="w-full rounded-xl border fs-line bg-[var(--panel-2)] p-3 text-left">
                      <p className="text-sm font-semibold">{a.customer.name}</p>
                      <p className="text-xs fs-muted">{fmtTime(a.startAt)} · {a.staffName}</p>
                      <p className="mt-1 truncate text-xs">{a.items.map((i) => i.name).join(', ')}</p>
                    </motion.button>
                  ))}
                  {!col.length && <p className="py-6 text-center text-xs fs-muted">—</p>}
                </div>
              </div>
            );
          })}
        </div>
      ) : view === 'month' ? (
        <Card>
          <div className="grid grid-cols-7 gap-1.5 text-center text-[11px] fs-muted">{['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => <div key={d}>{d}</div>)}</div>
          <div className="mt-2 grid grid-cols-7 gap-1.5">
            {(() => {
              const first = `${date.slice(0, 8)}01`;
              const pad = new Date(`${first}T12:00:00Z`).getUTCDay();
              const cells = Array.from({ length: 42 }, (_, i) => shiftDate(first, i - pad));
              return cells.map((d) => {
                const n = list.filter((a) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Colombo' }).format(a.startAt) === d && !['cancelled'].includes(a.status)).length;
                return (
                  <button key={d} onClick={() => { setDate(d); setView('timeline'); }} className={cn('min-h-[72px] rounded-xl border fs-line p-2 text-left text-xs transition-colors hover:border-[var(--gold)]', d.slice(0, 7) !== date.slice(0, 7) && 'opacity-40', d === todayColombo() && 'border-[var(--gold)]')}>
                    <span className="font-semibold">{Number(d.slice(8))}</span>
                    {n > 0 && <span className="mt-2 block rounded-md bg-[var(--gold-soft)] px-1.5 py-0.5 text-[10px] font-bold text-[var(--gold)]">{n} booking{n > 1 ? 's' : ''}</span>}
                  </button>
                );
              });
            })()}
          </div>
        </Card>
      ) : (
        <Card>
          {list.length ? (
            <ul className="divide-y fs-line">
              {list.map((a, i) => (
                <motion.li key={a.id} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: Math.min(i, 20) * 0.02 }}>
                  <button onClick={() => setSelected(a)} className="flex w-full items-center gap-4 py-3 text-left hover:bg-[var(--hover)]">
                    <div className="w-28 shrink-0 text-xs"><p className="font-bold">{fmtDate(a.startAt)}</p><p className="fs-muted">{fmtTime(a.startAt)}–{fmtTime(a.endAt)}</p></div>
                    <div className="min-w-0 flex-1"><p className="truncate text-sm font-semibold">{a.customer.name}</p><p className="truncate text-xs fs-muted">{a.items.map((x) => x.name).join(', ')} · {a.staffName}</p></div>
                    <Badge>{a.channel.replace('_', '-')}</Badge>
                    <StatusBadge status={a.status} />
                  </button>
                </motion.li>
              ))}
            </ul>
          ) : (
            <Empty title="No appointments in this range" />
          )}
        </Card>
      )}

      <AppointmentDrawer appt={selected} onClose={() => setSelected(null)} />
      <NewBookingDrawer open={creating !== null} preset={creating ?? {}} date={date} onClose={() => { setCreating(null); if (params.get('new')) setParams({}); }} />
      {can(me, 'appointments.manage') && <Waitlist />}
    </div>
  );
}

const NowLine: React.FC<{ toY: (ms: number) => number }> = ({ toY }) => {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(t);
  }, []);
  const y = toY(now);
  if (y < 0) return null;
  return (
    <div className="pointer-events-none absolute inset-x-0 z-20" style={{ top: y }}>
      <div className="h-px bg-red-500" />
      <div className="absolute -left-1 -top-1 h-2 w-2 rounded-full bg-red-500" />
    </div>
  );
};

function AppointmentDrawer({ appt, onClose }: { appt: Appt | null; onClose: () => void }) {
  const me = useMe();
  const navigate = useNavigate();
  const [msg, setMsg] = useState<string | null>(null);
  const [newDate, setNewDate] = useState('');
  const [newTime, setNewTime] = useState('');
  const [notes, setNotes] = useState('');
  const history = useApi<{ history: Array<{ from_status: string | null; to_status: string; note: string | null; at: number; actor: string | null }> }>(['appt-history', appt?.id], appt ? `/admin/appointments/${appt.id}/history` : null);
  useEffect(() => {
    setMsg(null);
    if (appt) {
      setNewDate(new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Colombo' }).format(appt.startAt));
      setNewTime(fmtTime(appt.startAt));
      setNotes(appt.notes ?? '');
    }
  }, [appt]);
  const status = useAction((b: { status: string; note?: string }) => api(`/admin/appointments/${appt!.id}/status`, { body: b }), [['appointments'], ['dashboard'], ['appt-history']]);
  const move = useAction((b: { date: string; startTime: string }) => api(`/admin/appointments/${appt!.id}/reschedule`, { body: b }), [['appointments'], ['appt-history']]);
  const saveNotes = useAction((b: { notes: string }) => api(`/admin/appointments/${appt!.id}`, { method: 'PATCH', body: b }), [['appointments']]);
  if (!appt) return <Drawer open={false} onOpenChange={() => undefined} title="">{null}</Drawer>;
  const manage = can(me, 'appointments.manage');
  const act = async (s: string, note?: string) => {
    try {
      await status.mutateAsync({ status: s, note });
      setMsg(`Marked ${STATUS_META[s]?.label}`);
    } catch {
      /* shown */
    }
  };
  return (
    <Drawer open={!!appt} onOpenChange={(o) => !o && onClose()} title={`Booking ${appt.reference}`} wide>
      <div className="space-y-5">
        <div className="flex flex-wrap items-center gap-2"><StatusBadge status={appt.status} /><StatusBadge status={appt.paymentStatus} /><Badge>{appt.channel.replace('_', '-')}</Badge></div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="rounded-xl bg-[var(--hover)] p-3"><p className="text-[11px] fs-muted">Client</p><p className="font-semibold">{appt.customer.name}</p>{appt.customer.phone && <a href={`tel:${appt.customer.phone}`} className="flex items-center gap-1 text-xs text-[var(--gold)]"><Phone className="h-3 w-3" />{appt.customer.phone}</a>}</div>
          <div className="rounded-xl bg-[var(--hover)] p-3"><p className="text-[11px] fs-muted">When</p><p className="font-semibold">{fmtDate(appt.startAt)}</p><p className="text-xs">{fmtTime(appt.startAt)} – {fmtTime(appt.endAt)} · {appt.staffName}</p></div>
        </div>
        <ul className="divide-y fs-line rounded-xl border fs-line">
          {appt.items.map((i, k) => <li key={k} className="flex justify-between px-3 py-2 text-sm"><span>{i.name}</span><span className="tabular-nums">{lkr(i.priceCents)}</span></li>)}
          <li className="flex justify-between px-3 py-2 text-sm font-bold"><span>Quoted total</span><span>{lkr(appt.totalCents)}</span></li>
        </ul>
        {status.error && <ErrorNote error={status.error} />}
        {msg && <SuccessNote>{msg}</SuccessNote>}
        <div className="flex flex-wrap gap-2">
          {manage && ['confirmed', 'pending'].includes(appt.status) && <Button size="sm" variant="outline" onClick={() => act('checked_in')}>Check in</Button>}
          {['confirmed', 'checked_in'].includes(appt.status) && <Button size="sm" variant="outline" onClick={() => act('in_progress')}>Start service</Button>}
          {can(me, 'pos.checkout') && !appt.invoiceId && ['confirmed', 'checked_in', 'in_progress'].includes(appt.status) && (
            <Button size="sm" onClick={() => { onClose(); navigate(`/admin/pos?appointment=${appt.id}`); }}><ShoppingBag className="h-3.5 w-3.5" /> Checkout</Button>
          )}
          {appt.invoiceId && <Button size="sm" variant="outline" onClick={() => { onClose(); navigate(`/admin/invoices?id=${appt.invoiceId}`); }}>View invoice</Button>}
          {manage && ['confirmed', 'checked_in'].includes(appt.status) && <Button size="sm" variant="outline" onClick={() => act('no_show')}>No show</Button>}
          {manage && ['confirmed', 'pending', 'checked_in'].includes(appt.status) && <Button size="sm" variant="danger" onClick={() => window.confirm('Cancel this booking and notify the client?') && act('cancelled', 'Cancelled by reception')}>Cancel</Button>}
          {manage && appt.status === 'no_show' && <Button size="sm" variant="outline" onClick={() => act('confirmed')}>Undo no-show</Button>}
        </div>
        {manage && ['confirmed', 'pending', 'checked_in'].includes(appt.status) && (
          <Card title="Reschedule">
            <div className="grid gap-3 sm:grid-cols-[1fr_1fr_auto]">
              <Input type="date" value={newDate} onChange={(e) => setNewDate(e.target.value)} aria-label="New date" />
              <Input type="time" step={900} value={newTime} onChange={(e) => setNewTime(e.target.value)} aria-label="New time" />
              <Button loading={move.isPending} onClick={async () => { try { await move.mutateAsync({ date: newDate, startTime: newTime }); setMsg('Rescheduled — client notified by SMS'); } catch { /* shown */ } }}>Move</Button>
            </div>
            <div className="mt-2"><ErrorNote error={move.error} /></div>
          </Card>
        )}
        {manage && (
          <Field label="Internal notes">
            <Textarea rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} onBlur={() => notes !== (appt.notes ?? '') && saveNotes.mutate({ notes })} />
          </Field>
        )}
        <div>
          <p className="mb-2 text-[11px] font-semibold uppercase tracking-[0.14em] fs-muted">Status history</p>
          <ol className="space-y-2 border-l fs-line pl-4">
            {(history.data?.history ?? []).map((h, i) => (
              <li key={i} className="relative text-xs"><span className="absolute -left-[21px] top-1 h-2 w-2 rounded-full bg-[var(--gold)]" />{STATUS_META[h.to_status]?.label ?? h.to_status} <span className="fs-muted">· {fmtDate(h.at)} {fmtTime(h.at)} {h.actor ? `· ${h.actor}` : ''} {h.note ? `· ${h.note}` : ''}</span></li>
            ))}
          </ol>
        </div>
      </div>
    </Drawer>
  );
}

function NewBookingDrawer({ open, preset, date, onClose }: { open: boolean; preset: { staffId?: string; time?: string }; date: string; onClose: () => void }) {
  const me = useMe();
  const catalog = useApi<any>(['catalog'], open ? '/admin/catalog' : null);
  const staffQ = useApi<any>(['staff-list'], open ? '/admin/staff' : null);
  const [q, setQ] = useState('');
  const customers = useApi<any>(['cust-search', q], open && q.length >= 2 ? `/admin/customers?q=${encodeURIComponent(q)}&limit=6` : null);
  const [customer, setCustomer] = useState<{ id: string; name: string } | null>(null);
  const [newCust, setNewCust] = useState({ name: '', phone: '' });
  const [items, setItems] = useState<Array<{ serviceId: string; staffId: string }>>([]);
  const [d, setD] = useState(date);
  const [time, setTime] = useState('10:00');
  const [channel, setChannel] = useState<'walk_in' | 'phone'>('walk_in');
  const [notes, setNotes] = useState('');
  const [repeat, setRepeat] = useState({ on: false, everyDays: 7, count: 4 });
  const [override, setOverride] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const create = useAction((b: unknown) => api<{ created: Array<{ reference: string }>; failed: Array<{ startAt: number; error: string }> }>('/admin/appointments', { body: b }), [['appointments'], ['dashboard']]);
  useEffect(() => {
    if (open) {
      setD(date);
      setTime(preset.time ?? (channel === 'walk_in' ? new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Colombo', hour: '2-digit', minute: '2-digit', hour12: false }).format(Math.ceil(Date.now() / 900_000) * 900_000) : '10:00'));
      setItems([]);
      setCustomer(null);
      setNewCust({ name: '', phone: '' });
      setDone(null);
      create.reset();
    }
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const services = (catalog.data?.services ?? []).filter((s: any) => s.active);
  const staffList = (staffQ.data?.staff ?? []).filter((s: any) => s.active);
  const eligible = (serviceId: string) => staffList.filter((s: any) => s.serviceIds.includes(serviceId));
  const owner = me.roles.some((r) => r === 'owner' || r === 'manager');
  return (
    <Drawer open={open} onOpenChange={(o) => !o && onClose()} title="New booking" wide
      footer={
        <div className="flex items-center justify-between gap-3">
          <ErrorNote error={create.error} />
          <Button
            loading={create.isPending}
            disabled={!items.length || (!customer && (!newCust.name || !newCust.phone))}
            onClick={async () => {
              try {
                const out = await create.mutateAsync({ customerId: customer?.id, newCustomer: customer ? undefined : newCust, items, date: d, startTime: time, channel, notes: notes || undefined, overrideHours: override || undefined, recurrence: repeat.on ? { everyDays: repeat.everyDays, count: repeat.count } : undefined });
                setDone(`Booked ${out.created.map((c) => c.reference).join(', ')}${out.failed.length ? ` · ${out.failed.length} occurrence(s) unavailable` : ''}`);
              } catch {
                /* shown */
              }
            }}
          >
            Confirm booking
          </Button>
        </div>
      }
    >
      <div className="space-y-5">
        {done && <SuccessNote>{done}</SuccessNote>}
        <Tabs value={channel} onChange={(v) => setChannel(v as 'walk_in' | 'phone')} items={[{ value: 'walk_in', label: 'Walk-in' }, { value: 'phone', label: 'Telephone' }]} />
        <Field label="Client">
          {customer ? (
            <div className="flex items-center justify-between rounded-xl border border-[var(--gold)] px-3 py-2.5 text-sm"><span className="font-semibold">{customer.name}</span><button className="text-xs text-[var(--gold)]" onClick={() => setCustomer(null)}>Change</button></div>
          ) : (
            <div className="space-y-2">
              <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by name or mobile…" />
              {(customers.data?.customers ?? []).map((c: any) => (
                <button key={c.id} onClick={() => setCustomer({ id: c.id, name: c.full_name })} className="flex w-full justify-between rounded-lg px-3 py-2 text-left text-sm hover:bg-[var(--hover)]"><span>{c.full_name}</span><span className="text-xs fs-muted">{c.phone}</span></button>
              ))}
              <div className="grid gap-2 sm:grid-cols-2">
                <Input value={newCust.name} onChange={(e) => setNewCust((n) => ({ ...n, name: e.target.value }))} placeholder="New client name" aria-label="New client name" />
                <Input value={newCust.phone} onChange={(e) => setNewCust((n) => ({ ...n, phone: e.target.value }))} placeholder="07X XXX XXXX" aria-label="New client mobile" />
              </div>
              <p className="flex items-center gap-1 text-[11px] fs-muted"><UserPlus className="h-3 w-3" /> Existing numbers are matched automatically — no duplicates.</p>
            </div>
          )}
        </Field>
        <Field label="Services & stylists">
          <div className="space-y-2">
            {items.map((it, i) => (
              <div key={i} className="grid grid-cols-[1fr_1fr_auto] gap-2">
                <Select value={it.serviceId} onChange={(e) => setItems((x) => x.map((y, j) => (j === i ? { serviceId: e.target.value, staffId: eligible(e.target.value)[0]?.id ?? '' } : y)))} aria-label="Service">
                  {services.map((s: any) => <option key={s.id} value={s.id}>{s.name_en} · {lkr(s.base_price_cents)}</option>)}
                </Select>
                <Select value={it.staffId} onChange={(e) => setItems((x) => x.map((y, j) => (j === i ? { ...y, staffId: e.target.value } : y)))} aria-label="Stylist">
                  {eligible(it.serviceId).map((s: any) => <option key={s.id} value={s.id}>{s.display_name}</option>)}
                </Select>
                <Button variant="ghost" size="sm" onClick={() => setItems((x) => x.filter((_, j) => j !== i))} aria-label="Remove service">✕</Button>
              </div>
            ))}
            <Button variant="outline" size="sm" onClick={() => { const s = services[0]; if (s) setItems((x) => [...x, { serviceId: s.id, staffId: preset.staffId && eligible(s.id).some((e: any) => e.id === preset.staffId) ? preset.staffId : eligible(s.id)[0]?.id ?? '' }]); }}>+ Add service</Button>
          </div>
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Date"><Input type="date" value={d} onChange={(e) => setD(e.target.value)} /></Field>
          <Field label="Start time" hint="Services run back-to-back"><Input type="time" step={900} value={time} onChange={(e) => setTime(e.target.value)} /></Field>
        </div>
        <div className="flex flex-wrap gap-4 text-sm">
          <label className="flex items-center gap-2"><input type="checkbox" checked={repeat.on} onChange={(e) => setRepeat((r) => ({ ...r, on: e.target.checked }))} /> <Repeat className="h-3.5 w-3.5" /> Recurring</label>
          {owner && <label className="flex items-center gap-2"><input type="checkbox" checked={override} onChange={(e) => setOverride(e.target.checked)} /> Allow outside working hours</label>}
        </div>
        {repeat.on && (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Every (days)"><Input type="number" min={1} max={60} value={repeat.everyDays} onChange={(e) => setRepeat((r) => ({ ...r, everyDays: Number(e.target.value) }))} /></Field>
            <Field label="Occurrences"><Input type="number" min={2} max={12} value={repeat.count} onChange={(e) => setRepeat((r) => ({ ...r, count: Number(e.target.value) }))} /></Field>
          </div>
        )}
        <Field label="Notes"><Textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
      </div>
    </Drawer>
  );
}

function Waitlist() {
  const wl = useApi<any>(['waitlist'], '/admin/waitlist');
  const upd = useAction((b: { id: string; status: string }) => api(`/admin/waitlist/${b.id}/status`, { body: { status: b.status } }), [['waitlist']]);
  const rows = wl.data?.waitlist ?? [];
  if (!rows.length) return null;
  return (
    <Card title={`Waiting list (${rows.length})`} className="mt-6">
      <ul className="divide-y fs-line">
        {rows.map((w: any) => (
          <li key={w.id} className="flex flex-wrap items-center gap-3 py-2.5 text-sm">
            <span className="flex-1"><b>{w.full_name}</b> <span className="fs-muted">· {w.service_name ?? 'Any service'} · prefers {w.preferred_date}</span></span>
            <a href={`tel:0${String(w.phone).slice(2)}`} className="text-xs text-[var(--gold)]">0{String(w.phone).slice(2)}</a>
            <StatusBadge status={w.status === 'waiting' ? 'queued' : w.status} />
            <Button size="sm" variant="outline" onClick={() => upd.mutate({ id: w.id, status: 'offered' })}>Offered</Button>
            <Button size="sm" variant="ghost" onClick={() => upd.mutate({ id: w.id, status: 'closed' })}>Close</Button>
          </li>
        ))}
      </ul>
    </Card>
  );
}
