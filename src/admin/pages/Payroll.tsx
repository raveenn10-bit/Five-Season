import { useState } from 'react';
import { motion } from 'framer-motion';
import { BadgeCheck, Calculator, FileText, HandCoins, Lock, Printer } from 'lucide-react';
import { api, useApi, useAction, lkr, toCents, newKey, todayColombo, fmtDate, can, useMe } from '../lib';
import { Badge, Button, Card, Drawer, Empty, ErrorNote, Field, Input, Modal, MoneyInput, PageHeader, Select, StatusBadge, SuccessNote, Table, Tabs } from '../ui';

export default function Payroll() {
  const me = useMe();
  const periods = useApi<any>(['payroll-periods'], '/admin/payroll/periods');
  const [open, setOpen] = useState<string | null>(null);
  const [period, setPeriod] = useState(todayColombo().slice(0, 7));
  const [tab, setTab] = useState('periods');
  const create = useAction(() => api<{ id: string }>('/admin/payroll/periods', { body: { period } }), [['payroll-periods']]);
  return (
    <div>
      <PageHeader title="Payroll" subtitle="Basic + approved commission + bonus + overtime − authorised deductions − advances." />
      <Tabs value={tab} onChange={setTab} items={[{ value: 'periods', label: 'Monthly payroll' }, { value: 'advances', label: 'Salary advances' }]} />
      <div className="mt-5">
        {tab === 'periods' ? (
          <div className="space-y-5">
            {can(me, 'payroll.manage') && (
              <Card>
                <div className="flex flex-wrap items-end gap-3">
                  <Field label="Month"><Input type="month" value={period} onChange={(e) => setPeriod(e.target.value)} className="w-44" /></Field>
                  <Button loading={create.isPending} onClick={async () => { try { const r = await create.mutateAsync(undefined); setOpen(r.id); } catch { /* shown */ } }}><Calculator className="h-4 w-4" /> Calculate / refresh draft</Button>
                  <p className="text-xs fs-muted">Only <b>approved</b> commission is included. Approve commission first.</p>
                </div>
                <div className="mt-2"><ErrorNote error={create.error} /></div>
              </Card>
            )}
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {(periods.data?.periods ?? []).map((p: any, i: number) => (
                <motion.button key={p.id} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.05 }} whileHover={{ y: -3 }} onClick={() => setOpen(p.id)} className="fs-card rounded-2xl p-5 text-left">
                  <div className="flex items-center justify-between"><p className="font-editorial text-2xl">{p.period}</p><StatusBadge status={p.status} /></div>
                  <p className="mt-3 text-sm">Net payable <b>{lkr(p.net_total)}</b></p>
                  <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-[var(--hover)]"><div className="h-full bg-emerald-500" style={{ width: `${p.net_total ? (p.paid_total / p.net_total) * 100 : 0}%` }} /></div>
                  <p className="mt-1 text-[11px] fs-muted">Paid {lkr(p.paid_total)}</p>
                </motion.button>
              ))}
              {!periods.data?.periods?.length && <Empty title="No payroll yet" hint="Choose a month and calculate the draft." />}
            </div>
          </div>
        ) : (
          <Advances />
        )}
      </div>
      <PeriodDrawer id={open} onClose={() => setOpen(null)} />
    </div>
  );
}

function PeriodDrawer({ id, onClose }: { id: string | null; onClose: () => void }) {
  const me = useMe();
  const q = useApi<any>(['payroll-period', id], id ? `/admin/payroll/periods/${id}` : null);
  const [edit, setEdit] = useState<any | null>(null);
  const [paying, setPaying] = useState<any | null>(null);
  const [slip, setSlip] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const inval = [['payroll-period', id], ['payroll-periods'], ['dashboard']];
  const approve = useAction(() => api(`/admin/payroll/periods/${id}/approve`, { body: {} }), inval);
  const upd = useAction((b: any) => api(`/admin/payroll/items/${b.id}`, { method: 'PATCH', body: { bonusCents: toCents(b.bonus), overtimeCents: toCents(b.overtime), deductionCents: toCents(b.deduction) } }), inval);
  const pay = useAction((b: any) => api(`/admin/payroll/items/${b.id}/pay`, { body: { amountCents: toCents(b.amount), method: b.method }, idempotencyKey: b.key }), inval);
  const p = q.data?.period;
  const draft = p?.status === 'draft';
  return (
    <Drawer open={!!id} onOpenChange={(o) => !o && onClose()} title={p ? `Payroll ${p.period}` : 'Payroll'} wide>
      {p && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2"><StatusBadge status={p.status} />{!draft && <Badge><Lock className="h-3 w-3" /> Locked — corrections via commission adjustments</Badge>}</div>
          {msg && <SuccessNote>{msg}</SuccessNote>}
          <ErrorNote error={approve.error ?? upd.error ?? pay.error} />
          <Table rows={q.data.items} rowKey={(r: any) => r.id} columns={[
            { key: 's', header: 'Staff', render: (r: any) => <b>{r.staff_name}</b> },
            { key: 'b', header: 'Basic', align: 'right', render: (r: any) => lkr(r.basic_cents) },
            { key: 'c', header: 'Commission', align: 'right', render: (r: any) => lkr(r.commission_cents) },
            { key: 'x', header: 'Bonus+OT', align: 'right', render: (r: any) => lkr(r.bonus_cents + r.overtime_cents) },
            { key: 'd', header: 'Deductions', align: 'right', render: (r: any) => lkr(r.deduction_cents + r.advance_cents + r.statutory_cents) },
            { key: 'n', header: 'Net', align: 'right', render: (r: any) => <b>{lkr(r.net_cents)}</b> },
            { key: 'p', header: 'Paid', align: 'right', render: (r: any) => <span className={r.paid_cents >= r.net_cents ? 'text-emerald-500' : ''}>{lkr(r.paid_cents)}</span> },
            {
              key: 'a', header: '', align: 'right', render: (r: any) => (
                <span className="flex justify-end gap-1">
                  {draft && can(me, 'payroll.manage') && <Button size="sm" variant="ghost" onClick={() => setEdit({ id: r.id, name: r.staff_name, bonus: String(r.bonus_cents / 100), overtime: String(r.overtime_cents / 100), deduction: String(r.deduction_cents / 100) })}>Edit</Button>}
                  {!draft && r.paid_cents < r.net_cents && can(me, 'payroll.approve') && <Button size="sm" onClick={() => setPaying({ id: r.id, name: r.staff_name, amount: String((r.net_cents - r.paid_cents) / 100), method: 'bank_transfer', key: newKey('sal') })}><HandCoins className="h-3.5 w-3.5" />Pay</Button>}
                  <Button size="sm" variant="ghost" onClick={() => setSlip(r.id)} aria-label="Payslip"><FileText className="h-3.5 w-3.5" /></Button>
                </span>
              ),
            },
          ]} />
          {draft && can(me, 'payroll.approve') && <Button loading={approve.isPending} onClick={async () => { if (!window.confirm('Approve and lock this payroll? Commission lines will be attached and journal entries posted.')) return; try { await approve.mutateAsync(undefined); setMsg('Payroll approved and locked'); } catch { /* shown */ } }}><BadgeCheck className="h-4 w-4" /> Approve & lock</Button>}
          <p className="text-[11px] fs-muted">Statutory deductions (e.g. EPF) apply only once enabled and marked verified in Settings, after checking current Sri Lankan requirements.</p>
        </div>
      )}
      <Modal open={!!edit} onOpenChange={(o) => !o && setEdit(null)} title={`Adjust ${edit?.name ?? ''}`}>
        {edit && (
          <div className="space-y-3">
            <Field label="Bonus"><MoneyInput value={edit.bonus} onChange={(v) => setEdit({ ...edit, bonus: v })} /></Field>
            <Field label="Overtime"><MoneyInput value={edit.overtime} onChange={(v) => setEdit({ ...edit, overtime: v })} /></Field>
            <Field label="Authorised deductions"><MoneyInput value={edit.deduction} onChange={(v) => setEdit({ ...edit, deduction: v })} /></Field>
            <Button className="w-full" loading={upd.isPending} onClick={async () => { try { await upd.mutateAsync(edit); setEdit(null); } catch { /* shown */ } }}>Save</Button>
          </div>
        )}
      </Modal>
      <Modal open={!!paying} onOpenChange={(o) => !o && setPaying(null)} title={`Pay ${paying?.name ?? ''}`}>
        {paying && (
          <div className="space-y-3">
            <Field label="Amount"><MoneyInput value={paying.amount} onChange={(v) => setPaying({ ...paying, amount: v })} /></Field>
            <Field label="Method"><Select value={paying.method} onChange={(e) => setPaying({ ...paying, method: e.target.value })}><option value="bank_transfer">Bank transfer</option><option value="cash">Cash</option></Select></Field>
            <Button className="w-full" loading={pay.isPending} onClick={async () => { try { await pay.mutateAsync(paying); setPaying(null); setMsg('Salary payment recorded'); } catch { /* shown */ } }}>Confirm payment</Button>
            <p className="text-[11px] fs-muted">Duplicate clicks are safe — each payment has a unique key.</p>
          </div>
        )}
      </Modal>
      <Payslip id={slip} onClose={() => setSlip(null)} />
    </Drawer>
  );
}

export function Payslip({ id, onClose }: { id: string | null; onClose: () => void }) {
  const q = useApi<any>(['payslip', id], id ? `/admin/payroll/items/${id}/payslip` : null);
  const s = q.data?.payslip;
  return (
    <Modal open={!!id} onOpenChange={(o) => !o && onClose()} title="Payslip">
      {s ? (
        <div className="space-y-3 text-sm">
          <div className="fs-print-area rounded-xl border fs-line p-4">
            <p className="font-editorial text-xl">Five Seasons Salon</p>
            <p className="text-xs fs-muted">Payslip · {s.period} · {s.staff_name}</p>
            <div className="mt-3 space-y-1 tabular-nums">
              {[
                ['Basic salary', s.basic_cents],
                ['Approved commission', s.commission_cents],
                ['Bonus', s.bonus_cents],
                ['Overtime', s.overtime_cents],
                ['Authorised deductions', -s.deduction_cents],
                ['Salary advances recovered', -s.advance_cents],
                ['Statutory deductions', -s.statutory_cents],
              ].map(([k, v]) => <p key={k as string} className="flex justify-between"><span className="fs-muted">{k}</span><span>{lkr(v as number)}</span></p>)}
              <p className="flex justify-between border-t fs-line pt-1 font-bold"><span>Net pay</span><span>{lkr(s.net_cents)}</span></p>
              {q.data.payments.map((p: any, i: number) => <p key={i} className="flex justify-between text-xs"><span>Paid {fmtDate(p.paid_at)} · {p.method.replace('_', ' ')}</span><span>{lkr(p.amount_cents)}</span></p>)}
            </div>
          </div>
          <Button variant="outline" size="sm" onClick={() => window.print()}><Printer className="h-3.5 w-3.5" /> Print</Button>
        </div>
      ) : (
        <ErrorNote error={q.error} />
      )}
    </Modal>
  );
}

function Advances() {
  const me = useMe();
  const staff = useApi<any>(['staff-list'], '/admin/staff');
  const q = useApi<any>(['advances'], '/admin/payroll/advances');
  const [f, setF] = useState({ staffId: '', amount: '', method: 'cash', note: '' });
  const add = useAction(() => api('/admin/payroll/advances', { body: { staffId: f.staffId, amountCents: toCents(f.amount), method: f.method, note: f.note || undefined } }), [['advances']]);
  return (
    <div className="grid gap-6 lg:grid-cols-[360px_1fr]">
      {can(me, 'payroll.approve') && (
        <Card title="Give advance">
          <div className="space-y-3">
            <Field label="Staff"><Select value={f.staffId} onChange={(e) => setF({ ...f, staffId: e.target.value })}><option value="">Choose…</option>{(staff.data?.staff ?? []).map((s: any) => <option key={s.id} value={s.id}>{s.display_name}</option>)}</Select></Field>
            <Field label="Amount"><MoneyInput value={f.amount} onChange={(v) => setF({ ...f, amount: v })} /></Field>
            <Field label="Paid from"><Select value={f.method} onChange={(e) => setF({ ...f, method: e.target.value })}><option value="cash">Cash</option><option value="bank_transfer">Bank</option></Select></Field>
            <Field label="Note"><Input value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></Field>
            <ErrorNote error={add.error} />
            <Button className="w-full" loading={add.isPending} onClick={() => add.mutate(undefined)}>Record advance</Button>
          </div>
        </Card>
      )}
      <Card title="Advances">
        <Table rows={q.data?.advances ?? []} rowKey={(r: any) => r.id} columns={[
          { key: 's', header: 'Staff', render: (r: any) => r.staff_name },
          { key: 'd', header: 'Date', render: (r: any) => fmtDate(r.given_at) },
          { key: 'a', header: 'Amount', align: 'right', render: (r: any) => lkr(r.amount_cents) },
          { key: 'r', header: 'Status', render: (r: any) => (r.recovered_in_payroll_item_id ? <Badge tone="green">Recovered</Badge> : <Badge tone="amber">Outstanding</Badge>) },
        ]} />
      </Card>
    </div>
  );
}
