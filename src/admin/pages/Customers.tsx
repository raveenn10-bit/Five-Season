import { useEffect, useState } from 'react';
import { Gift, Merge, Phone, UserPlus } from 'lucide-react';
import { api, useApi, useAction, lkr, fmtDate, can, useMe } from '../lib';
import { Badge, Button, Card, Drawer, ErrorNote, Field, Input, Modal, PageHeader, StatusBadge, SuccessNote, Table, Tabs, Textarea, Skeleton } from '../ui';

export default function Customers() {
  const me = useMe();
  const [q, setQ] = useState('');
  const [debounced, setDebounced] = useState('');
  const [offset, setOffset] = useState(0);
  const [open, setOpen] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => {
      setDebounced(q);
      setOffset(0);
    }, 250);
    return () => clearTimeout(t);
  }, [q]);
  const list = useApi<any>(['customers', debounced, offset], `/admin/customers?q=${encodeURIComponent(debounced)}&limit=25&offset=${offset}`);
  return (
    <div>
      <PageHeader title="Customers" subtitle="Profiles, visit history, balances, loyalty and consent — one record per mobile number." actions={can(me, 'customers.manage') && <Button onClick={() => setAdding(true)}><UserPlus className="h-4 w-4" /> Add customer</Button>} />
      <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name or mobile number…" className="mb-4 max-w-md" aria-label="Search customers" />
      <Card>
        {list.isLoading ? (
          <Skeleton className="h-64" />
        ) : (
          <>
            <Table
              rows={list.data?.customers ?? []}
              rowKey={(r: any) => r.id}
              onRowClick={(r: any) => setOpen(r.id)}
              columns={[
                { key: 'n', header: 'Name', render: (r: any) => <span className="font-semibold">{r.full_name}</span> },
                { key: 'p', header: 'Mobile', render: (r: any) => r.phone },
                { key: 'v', header: 'Visits', render: (r: any) => r.visits },
                { key: 'l', header: 'Last visit', render: (r: any) => (r.last_visit ? fmtDate(r.last_visit) : '—') },
                { key: 'pt', header: 'Points', render: (r: any) => <Badge tone="gold">{(r.points ?? 0).toLocaleString()}</Badge> },
                { key: 'o', header: 'Owes', align: 'right', render: (r: any) => (r.outstanding > 0 ? <span className="text-red-500">{lkr(r.outstanding)}</span> : '—') },
              ]}
            />
            <div className="mt-4 flex justify-end gap-2">
              <Button size="sm" variant="outline" disabled={offset === 0} onClick={() => setOffset((o) => Math.max(0, o - 25))}>Previous</Button>
              <Button size="sm" variant="outline" disabled={!list.data?.hasMore} onClick={() => setOffset((o) => o + 25)}>Next</Button>
            </div>
          </>
        )}
      </Card>
      <CustomerDrawer id={open} onClose={() => setOpen(null)} />
      <AddCustomer open={adding} onClose={() => setAdding(false)} onCreated={(id) => { setAdding(false); setOpen(id); }} />
    </div>
  );
}

function AddCustomer({ open, onClose, onCreated }: { open: boolean; onClose: () => void; onCreated: (id: string) => void }) {
  const [f, setF] = useState({ name: '', phone: '', email: '' });
  const create = useAction(() => api<{ id: string }>('/admin/customers', { body: f }), [['customers']]);
  return (
    <Modal open={open} onOpenChange={(o) => !o && onClose()} title="Add customer">
      <div className="space-y-3">
        <Field label="Full name"><Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
        <Field label="Mobile"><Input value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} placeholder="07X XXX XXXX" /></Field>
        <Field label="Email (optional)"><Input type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>
        <ErrorNote error={create.error} />
        <Button className="w-full" loading={create.isPending} onClick={async () => { try { const r = await create.mutateAsync(undefined); onCreated(r.id); } catch { /* shown */ } }}>Save</Button>
      </div>
    </Modal>
  );
}

function CustomerDrawer({ id, onClose }: { id: string | null; onClose: () => void }) {
  const me = useMe();
  const q = useApi<any>(['customer', id], id ? `/admin/customers/${id}` : null);
  const [tab, setTab] = useState('history');
  const [edit, setEdit] = useState<any>(null);
  const [mergeQ, setMergeQ] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const mergeSearch = useApi<any>(['merge-search', mergeQ], mergeQ.length >= 2 ? `/admin/customers?q=${encodeURIComponent(mergeQ)}&limit=5` : null);
  const save = useAction((b: any) => api(`/admin/customers/${id}`, { method: 'PATCH', body: b }), [['customer', id], ['customers']]);
  const merge = useAction((dup: string) => api(`/admin/customers/${id}/merge`, { body: { duplicateId: dup } }), [['customer', id], ['customers']]);
  useEffect(() => {
    if (q.data) setEdit({ fullName: q.data.customer.full_name, phone: q.data.customer.phone, email: q.data.customer.email ?? '', birthday: q.data.customer.birthday ?? '', notes: q.data.customer.notes ?? '' });
    setMsg(null);
  }, [q.data]);
  const c = q.data?.customer;
  return (
    <Drawer open={!!id} onOpenChange={(o) => !o && onClose()} title={c?.full_name ?? 'Customer'} wide>
      {!c ? (
        <Skeleton className="h-64" />
      ) : (
        <div className="space-y-5">
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="rounded-xl bg-[var(--hover)] p-3"><p className="text-[11px] fs-muted">Mobile</p><a href={`tel:${c.phone}`} className="flex items-center gap-1 font-semibold"><Phone className="h-3.5 w-3.5 text-[var(--gold)]" />{c.phone}</a></div>
            <div className="rounded-xl bg-[var(--hover)] p-3"><p className="text-[11px] fs-muted">Loyalty</p><p className="flex items-center gap-1 font-semibold"><Gift className="h-3.5 w-3.5 text-[var(--gold)]" />{q.data.loyalty.pointsBalance.toLocaleString()} pts · {q.data.loyalty.tier}</p></div>
            <div className="rounded-xl bg-[var(--hover)] p-3"><p className="text-[11px] fs-muted">Preferred stylist</p><p className="font-semibold">{c.preferred_staff ?? '—'}</p></div>
          </div>
          {msg && <SuccessNote>{msg}</SuccessNote>}
          <Tabs value={tab} onChange={setTab} items={[{ value: 'history', label: 'Visits' }, { value: 'invoices', label: 'Purchases' }, { value: 'profile', label: 'Profile & notes' }, { value: 'consent', label: 'Consent' }]} />
          {tab === 'history' && (
            <ul className="divide-y fs-line">
              {q.data.appointments.map((a: any) => (
                <li key={a.id} className="flex items-center justify-between gap-3 py-2.5 text-sm"><span><b>{fmtDate(a.start_at)}</b> <span className="fs-muted">· {a.services} · {a.staff}</span></span><StatusBadge status={a.status} /></li>
              ))}
              {!q.data.appointments.length && <p className="py-6 text-center text-xs fs-muted">No visits yet</p>}
            </ul>
          )}
          {tab === 'invoices' && (
            <ul className="divide-y fs-line">
              {q.data.invoices.map((i: any) => (
                <li key={i.id} className="flex items-center justify-between py-2.5 text-sm"><span><b>{i.invoice_number}</b> <span className="fs-muted">· {fmtDate(i.issued_at)}</span></span><span className="flex items-center gap-2">{i.total_cents - i.paid_cents > 0 && i.status !== 'void' && <span className="text-xs text-red-500">owes {lkr(i.total_cents - i.paid_cents)}</span>}<span className="tabular-nums">{lkr(i.total_cents)}</span><StatusBadge status={i.status === 'void' ? 'void' : i.payment_status} /></span></li>
              ))}
              {!q.data.invoices.length && <p className="py-6 text-center text-xs fs-muted">No purchases yet</p>}
            </ul>
          )}
          {tab === 'profile' && edit && (
            <div className="space-y-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Name"><Input value={edit.fullName} onChange={(e) => setEdit({ ...edit, fullName: e.target.value })} disabled={!can(me, 'customers.manage')} /></Field>
                <Field label="Mobile"><Input value={edit.phone} onChange={(e) => setEdit({ ...edit, phone: e.target.value })} disabled={!can(me, 'customers.manage')} /></Field>
                <Field label="Email"><Input value={edit.email} onChange={(e) => setEdit({ ...edit, email: e.target.value })} disabled={!can(me, 'customers.manage')} /></Field>
                <Field label="Birthday (MM-DD)"><Input value={edit.birthday} onChange={(e) => setEdit({ ...edit, birthday: e.target.value })} placeholder="04-23" disabled={!can(me, 'customers.manage')} /></Field>
              </div>
              <Field label="Notes (allergies, preferences…)"><Textarea rows={4} value={edit.notes} onChange={(e) => setEdit({ ...edit, notes: e.target.value })} disabled={!can(me, 'customers.manage')} /></Field>
              <ErrorNote error={save.error} />
              {can(me, 'customers.manage') && <Button loading={save.isPending} onClick={async () => { try { await save.mutateAsync(edit); setMsg('Saved'); } catch { /* shown */ } }}>Save profile</Button>}
              {can(me, 'customers.merge') && (
                <Card title={<span className="flex items-center gap-2"><Merge className="h-4 w-4" /> Merge a duplicate into this customer</span>}>
                  <Input value={mergeQ} onChange={(e) => setMergeQ(e.target.value)} placeholder="Find the duplicate record…" />
                  {(mergeSearch.data?.customers ?? []).filter((x: any) => x.id !== id).map((x: any) => (
                    <div key={x.id} className="flex items-center justify-between py-2 text-sm">
                      <span>{x.full_name} <span className="fs-muted">· {x.phone} · {x.visits} visits</span></span>
                      <Button size="sm" variant="outline" onClick={async () => { if (!window.confirm(`Merge ${x.full_name} into ${c.full_name}? All history and points move here.`)) return; try { await merge.mutateAsync(x.id); setMsg('Merged — all history preserved'); setMergeQ(''); } catch { /* shown */ } }}>Merge</Button>
                    </div>
                  ))}
                  <ErrorNote error={merge.error} />
                </Card>
              )}
            </div>
          )}
          {tab === 'consent' && (
            <ul className="space-y-2 text-sm">
              {q.data.consents.map((x: any, i: number) => <li key={i} className="flex justify-between"><span>{x.channel.replace(/_/g, ' ')} <span className="text-xs fs-muted">· {x.source} · {fmtDate(x.recorded_at)}</span></span><Badge tone={x.granted ? 'green' : 'red'}>{x.granted ? 'Granted' : 'Withdrawn'}</Badge></li>)}
              {!q.data.consents.length && <p className="text-xs fs-muted">No consent records</p>}
            </ul>
          )}
        </div>
      )}
    </Drawer>
  );
}
