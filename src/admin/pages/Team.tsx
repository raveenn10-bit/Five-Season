import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { CalendarOff, KeyRound, Plus, UserCog } from 'lucide-react';
import { api, useApi, useAction, lkr, toCents, fmtDateTime, todayColombo, can, useMe } from '../lib';
import { Badge, Button, Card, Drawer, Empty, ErrorNote, Field, Input, MoneyInput, PageHeader, Select, SuccessNote, Tabs, Textarea, Table, Skeleton } from '../ui';

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const toHm = (m: number | null) => (m == null ? '' : `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`);
const fromHm = (s: string) => (s ? Number(s.slice(0, 2)) * 60 + Number(s.slice(3, 5)) : null);

export default function Team() {
  const me = useMe();
  const [tab, setTab] = useState('staff');
  const staff = useApi<any>(['staff-list'], '/admin/staff');
  const [editing, setEditing] = useState<any | null>(null);
  return (
    <div>
      <PageHeader title="Team & Shifts" subtitle="Profiles, services each stylist offers, working hours, breaks, leave and logins." actions={<Button onClick={() => setEditing({})}><Plus className="h-4 w-4" /> Add staff</Button>} />
      <Tabs value={tab} onChange={setTab} items={[{ value: 'staff', label: 'Staff' }, { value: 'leave', label: 'Leave & holidays' }, { value: 'attendance', label: 'Attendance' }, ...(can(me, 'users.manage') ? [{ value: 'users', label: 'Logins & roles' }] : [])]} />
      <div className="mt-5">
        {tab === 'staff' && (staff.isLoading ? <Skeleton className="h-64" /> : (
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {(staff.data?.staff ?? []).map((s: any, i: number) => (
              <motion.button key={s.id} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.05 }} whileHover={{ y: -4 }} onClick={() => setEditing(s)} className="fs-card rounded-2xl p-5 text-left">
                <div className="flex items-center gap-3">
                  <div className="grid h-12 w-12 place-items-center overflow-hidden rounded-full text-lg font-bold text-black" style={{ background: s.calendar_color }}>{s.avatar_url ? <img src={s.avatar_url} alt="" className="h-full w-full object-cover" /> : s.display_name[0]}</div>
                  <div className="min-w-0 flex-1"><p className="truncate font-semibold">{s.display_name}</p><p className="text-xs fs-muted">{s.role_title_en}</p></div>
                  {!s.active ? <Badge>Inactive</Badge> : s.bookable_online ? <Badge tone="green">Online</Badge> : <Badge tone="amber">In-salon only</Badge>}
                </div>
                <div className="mt-4 flex flex-wrap gap-1">{s.shifts.sort((a: any, b: any) => a.weekday - b.weekday).map((sh: any) => <span key={sh.weekday} className="rounded-md bg-[var(--hover)] px-1.5 py-0.5 text-[10px]">{DAYS[sh.weekday]} {toHm(sh.start_minute)}–{toHm(sh.end_minute)}</span>)}</div>
                <p className="mt-3 text-xs fs-muted">{s.serviceIds.length} services {s.basic_salary_cents !== undefined && `· basic ${lkr(s.basic_salary_cents)}`} {s.email && `· login ${s.email}`}</p>
              </motion.button>
            ))}
          </div>
        ))}
        {tab === 'leave' && <Leave staff={staff.data?.staff ?? []} />}
        {tab === 'attendance' && <Attendance />}
        {tab === 'users' && <Users staff={staff.data?.staff ?? []} />}
      </div>
      <StaffDrawer staff={editing} onClose={() => setEditing(null)} />
    </div>
  );
}

function StaffDrawer({ staff, onClose }: { staff: any | null; onClose: () => void }) {
  const me = useMe();
  const catalog = useApi<any>(['catalog'], staff ? '/admin/catalog' : null);
  const isNew = staff && !staff.id;
  const [f, setF] = useState<any>({});
  const [shifts, setShifts] = useState<any[]>([]);
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => {
    if (!staff) return;
    setMsg(null);
    setF({ displayName: staff.display_name ?? '', roleTitleEn: staff.role_title_en ?? 'Stylist', roleTitleSi: staff.role_title_si ?? 'මෝස්තරකරු', bioEn: staff.bio_en ?? '', bioSi: staff.bio_si ?? '', avatarUrl: staff.avatar_url ?? '', phone: staff.phone ?? '', basicSalary: staff.basic_salary_cents ? String(staff.basic_salary_cents / 100) : '', bookableOnline: staff.bookable_online !== 0, active: staff.active !== 0, calendarColor: staff.calendar_color ?? '#D0B386', serviceIds: staff.serviceIds ?? [] });
    setShifts(DAYS.map((_, wd) => {
      const s = staff.shifts?.find((x: any) => x.weekday === wd);
      return { weekday: wd, on: !!s || isNew, start: toHm(s?.start_minute ?? 540), end: toHm(s?.end_minute ?? 1200), bs: toHm(s?.break_start_minute ?? null), be: toHm(s?.break_end_minute ?? null) };
    }));
  }, [staff]); // eslint-disable-line react-hooks/exhaustive-deps
  const save = useAction(async () => {
    const body = { displayName: f.displayName, roleTitleEn: f.roleTitleEn, roleTitleSi: f.roleTitleSi, bioEn: f.bioEn, bioSi: f.bioSi, avatarUrl: f.avatarUrl, phone: f.phone || undefined, bookableOnline: f.bookableOnline, active: f.active, calendarColor: f.calendarColor, serviceIds: f.serviceIds, ...(f.basicSalary !== '' && can(me, 'payroll.approve', 'payroll.manage') ? { basicSalaryCents: toCents(f.basicSalary) } : {}) };
    let id = staff.id;
    if (isNew) id = (await api<{ id: string }>('/admin/staff', { body })).id;
    else await api(`/admin/staff/${id}`, { method: 'PATCH', body });
    await api(`/admin/staff/${id}/shifts`, { method: 'PUT', body: { shifts: shifts.filter((s) => s.on).map((s) => ({ weekday: s.weekday, startMinute: fromHm(s.start), endMinute: fromHm(s.end), breakStartMinute: fromHm(s.bs), breakEndMinute: fromHm(s.be) })) } });
  }, [['staff-list'], ['schedule']]);
  const services = catalog.data?.services ?? [];
  return (
    <Drawer open={!!staff} onOpenChange={(o) => !o && onClose()} title={isNew ? 'Add staff member' : f.displayName || 'Staff'} wide
      footer={<div className="flex items-center justify-between gap-3"><ErrorNote error={save.error} /><Button loading={save.isPending} onClick={async () => { try { await save.mutateAsync(undefined); setMsg('Saved'); if (isNew) onClose(); } catch { /* shown */ } }}>Save</Button></div>}>
      <div className="space-y-5">
        {msg && <SuccessNote>{msg}</SuccessNote>}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Display name"><Input value={f.displayName ?? ''} onChange={(e) => setF({ ...f, displayName: e.target.value })} /></Field>
          <Field label="Mobile"><Input value={f.phone ?? ''} onChange={(e) => setF({ ...f, phone: e.target.value })} /></Field>
          <Field label="Title (English)"><Input value={f.roleTitleEn ?? ''} onChange={(e) => setF({ ...f, roleTitleEn: e.target.value })} /></Field>
          <Field label="Title (සිංහල)"><Input value={f.roleTitleSi ?? ''} onChange={(e) => setF({ ...f, roleTitleSi: e.target.value })} /></Field>
          <Field label="Photo URL"><Input value={f.avatarUrl ?? ''} onChange={(e) => setF({ ...f, avatarUrl: e.target.value })} placeholder="/media/… or https://…" /></Field>
          <Field label="Calendar colour"><Input type="color" value={f.calendarColor ?? '#D0B386'} onChange={(e) => setF({ ...f, calendarColor: e.target.value })} className="p-1" /></Field>
          {can(me, 'payroll.approve', 'payroll.manage') && <Field label="Basic monthly salary"><MoneyInput value={f.basicSalary ?? ''} onChange={(v) => setF({ ...f, basicSalary: v })} /></Field>}
        </div>
        <Field label="Bio (English)"><Textarea rows={2} value={f.bioEn ?? ''} onChange={(e) => setF({ ...f, bioEn: e.target.value })} /></Field>
        <div className="flex gap-5 text-sm">
          <label className="flex items-center gap-2"><input type="checkbox" checked={!!f.bookableOnline} onChange={(e) => setF({ ...f, bookableOnline: e.target.checked })} /> Bookable online</label>
          <label className="flex items-center gap-2"><input type="checkbox" checked={!!f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} /> Active</label>
        </div>
        <Field label="Services offered">
          <div className="flex flex-wrap gap-1.5">
            {services.map((s: any) => {
              const on = f.serviceIds?.includes(s.id);
              return <button key={s.id} type="button" onClick={() => setF({ ...f, serviceIds: on ? f.serviceIds.filter((x: string) => x !== s.id) : [...(f.serviceIds ?? []), s.id] })} className={`rounded-full border px-3 py-1 text-xs ${on ? 'border-[var(--gold)] bg-[var(--gold-soft)] text-[var(--gold)]' : 'fs-line fs-muted'}`}>{s.name_en}</button>;
            })}
          </div>
        </Field>
        <Field label="Weekly shifts & breaks">
          <div className="space-y-1.5">
            {shifts.map((s, i) => (
              <div key={s.weekday} className="grid grid-cols-[64px_1fr_1fr_1fr_1fr] items-center gap-1.5 text-xs">
                <label className="flex items-center gap-1.5 font-semibold"><input type="checkbox" checked={s.on} onChange={(e) => setShifts((x) => x.map((y, j) => (j === i ? { ...y, on: e.target.checked } : y)))} />{DAYS[s.weekday]}</label>
                {(['start', 'end', 'bs', 'be'] as const).map((k) => <Input key={k} type="time" step={900} disabled={!s.on} value={s[k]} onChange={(e) => setShifts((x) => x.map((y, j) => (j === i ? { ...y, [k]: e.target.value } : y)))} className="h-8 text-xs" aria-label={`${DAYS[s.weekday]} ${k === 'start' ? 'start' : k === 'end' ? 'end' : k === 'bs' ? 'break start' : 'break end'}`} />)}
              </div>
            ))}
            <p className="text-[11px] fs-muted">Columns: start · end · break start · break end (break optional)</p>
          </div>
        </Field>
      </div>
    </Drawer>
  );
}

function Leave({ staff }: { staff: any[] }) {
  const q = useApi<any>(['leaves'], '/admin/leaves');
  const [f, setF] = useState({ staffId: '', startDate: todayColombo(), startTime: '00:00', endDate: todayColombo(), endTime: '23:59', kind: 'leave', reason: '' });
  const [msg, setMsg] = useState<string | null>(null);
  const add = useAction(() => api<{ conflictingAppointments: number }>('/admin/leaves', { body: f }), [['leaves'], ['schedule']]);
  const decide = useAction((b: { id: string; status: string }) => api(`/admin/leaves/${b.id}/decision`, { body: { status: b.status } }), [['leaves'], ['schedule']]);
  return (
    <div className="grid gap-6 lg:grid-cols-[380px_1fr]">
      <Card title={<span className="flex items-center gap-2"><CalendarOff className="h-4 w-4" />Block time</span>}>
        <div className="space-y-3">
          <Field label="Staff"><Select value={f.staffId} onChange={(e) => setF({ ...f, staffId: e.target.value })}><option value="">Choose…</option>{staff.map((s) => <option key={s.id} value={s.id}>{s.display_name}</option>)}</Select></Field>
          <Field label="Type"><Select value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}><option value="leave">Leave</option><option value="holiday">Holiday / salon closed</option><option value="break">Break</option></Select></Field>
          <div className="grid grid-cols-2 gap-2"><Input type="date" value={f.startDate} onChange={(e) => setF({ ...f, startDate: e.target.value })} aria-label="Start date" /><Input type="time" value={f.startTime} onChange={(e) => setF({ ...f, startTime: e.target.value })} aria-label="Start time" /></div>
          <div className="grid grid-cols-2 gap-2"><Input type="date" value={f.endDate} onChange={(e) => setF({ ...f, endDate: e.target.value })} aria-label="End date" /><Input type="time" value={f.endTime} onChange={(e) => setF({ ...f, endTime: e.target.value })} aria-label="End time" /></div>
          <Field label="Reason"><Input value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} /></Field>
          {msg && <SuccessNote>{msg}</SuccessNote>}
          <ErrorNote error={add.error} />
          <Button className="w-full" loading={add.isPending} onClick={async () => { try { const r = await add.mutateAsync(undefined); setMsg(r.conflictingAppointments ? `Saved — ${r.conflictingAppointments} existing booking(s) overlap; reschedule them in the calendar.` : 'Saved — online availability updated'); } catch { /* shown */ } }}>Save</Button>
        </div>
      </Card>
      <Card title="Upcoming leave">
        <Table rows={q.data?.leaves ?? []} rowKey={(r: any) => r.id} empty={<Empty title="No leave scheduled" />} columns={[
          { key: 's', header: 'Staff', render: (r: any) => r.staff_name },
          { key: 'k', header: 'Type', render: (r: any) => <Badge>{r.kind}</Badge> },
          { key: 'f', header: 'From', render: (r: any) => <span className="text-xs">{fmtDateTime(r.start_at)}</span> },
          { key: 't', header: 'To', render: (r: any) => <span className="text-xs">{fmtDateTime(r.end_at)}</span> },
          { key: 'st', header: 'Status', render: (r: any) => (r.status === 'requested' ? <span className="flex gap-1"><Button size="sm" onClick={() => decide.mutate({ id: r.id, status: 'approved' })}>Approve</Button><Button size="sm" variant="ghost" onClick={() => decide.mutate({ id: r.id, status: 'rejected' })}>Reject</Button></span> : <Badge tone={r.status === 'approved' ? 'green' : 'red'}>{r.status}</Badge>) },
        ]} />
      </Card>
    </div>
  );
}

function Attendance() {
  const [d, setD] = useState(todayColombo());
  const q = useApi<any>(['attendance', d], `/admin/attendance?from=${d}&to=${d}`);
  return (
    <Card title="Attendance" action={<Input type="date" value={d} onChange={(e) => setD(e.target.value)} className="h-8 w-40 text-xs" aria-label="Date" />}>
      <Table rows={q.data?.attendance ?? []} rowKey={(r: any) => r.id} empty={<Empty title="No check-ins" hint="Staff check in from the mobile staff portal." />} columns={[
        { key: 's', header: 'Staff', render: (r: any) => r.staff_name },
        { key: 'i', header: 'Check-in', render: (r: any) => fmtDateTime(r.check_in_at) },
        { key: 'o', header: 'Check-out', render: (r: any) => (r.check_out_at ? fmtDateTime(r.check_out_at) : <Badge tone="green">On shift</Badge>) },
        { key: 'h', header: 'Hours', align: 'right', render: (r: any) => (r.check_out_at ? ((r.check_out_at - r.check_in_at) / 3_600_000).toFixed(1) : '—') },
      ]} />
    </Card>
  );
}

function Users({ staff }: { staff: any[] }) {
  const q = useApi<any>(['users'], '/admin/users');
  const [f, setF] = useState({ email: '', displayName: '', roles: ['receptionist'] as string[], staffId: '' });
  const [created, setCreated] = useState<string | null>(null);
  const add = useAction(() => api<{ temporaryPassword: string }>('/admin/users', { body: { ...f, staffId: f.staffId || null } }), [['users'], ['staff-list']]);
  const upd = useAction((b: { id: string; active?: boolean; roles?: string[] }) => api(`/admin/users/${b.id}`, { method: 'PATCH', body: b }), [['users']]);
  const ROLES = ['owner', 'manager', 'receptionist', 'cashier', 'stylist', 'accountant'];
  return (
    <div className="grid gap-6 lg:grid-cols-[380px_1fr]">
      <Card title={<span className="flex items-center gap-2"><KeyRound className="h-4 w-4" />New login</span>}>
        <div className="space-y-3">
          <Field label="Name"><Input value={f.displayName} onChange={(e) => setF({ ...f, displayName: e.target.value })} /></Field>
          <Field label="Email"><Input type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>
          <Field label="Roles"><div className="flex flex-wrap gap-1.5">{ROLES.map((r) => <button key={r} type="button" onClick={() => setF({ ...f, roles: f.roles.includes(r) ? f.roles.filter((x) => x !== r) : [...f.roles, r] })} className={`rounded-full border px-3 py-1 text-xs capitalize ${f.roles.includes(r) ? 'border-[var(--gold)] bg-[var(--gold-soft)] text-[var(--gold)]' : 'fs-line fs-muted'}`}>{r}</button>)}</div></Field>
          <Field label="Link to staff profile" hint="Needed for stylists to see their own appointments and earnings"><Select value={f.staffId} onChange={(e) => setF({ ...f, staffId: e.target.value })}><option value="">None</option>{staff.filter((s) => !s.user_id).map((s) => <option key={s.id} value={s.id}>{s.display_name}</option>)}</Select></Field>
          {created && <SuccessNote>Temporary password: <b className="select-all">{created}</b> — share it privately; they should change it after first login.</SuccessNote>}
          <ErrorNote error={add.error} />
          <Button className="w-full" loading={add.isPending} onClick={async () => { try { const r = await add.mutateAsync(undefined); setCreated(r.temporaryPassword); } catch { /* shown */ } }}><UserCog className="h-4 w-4" /> Create login</Button>
        </div>
      </Card>
      <Card title="Logins">
        <Table rows={q.data?.users ?? []} rowKey={(r: any) => r.id} columns={[
          { key: 'n', header: 'Name', render: (r: any) => <span><b>{r.display_name}</b><br /><span className="text-xs fs-muted">{r.email}</span></span> },
          { key: 'r', header: 'Roles', render: (r: any) => <span className="flex flex-wrap gap-1">{String(r.roles ?? '').split(',').map((x: string) => <Badge key={x} tone={x === 'owner' ? 'gold' : 'gray'}>{x}</Badge>)}</span> },
          { key: 's', header: 'Staff', render: (r: any) => r.staff_name ?? '—' },
          { key: 'a', header: '', align: 'right', render: (r: any) => <Button size="sm" variant={r.active ? 'ghost' : 'outline'} onClick={() => upd.mutate({ id: r.id, active: !r.active })}>{r.active ? 'Disable' : 'Enable'}</Button> },
        ]} />
        <ErrorNote error={upd.error} />
      </Card>
    </div>
  );
}
