import { useMemo, useState } from 'react';
import { CheckCheck, Percent, Plus } from 'lucide-react';
import { api, useApi, useAction, lkr, toCents, fmtDateTime, fmtDate, todayColombo, monthStart, can, useMe, downloadCsv } from '../lib';
import { Badge, Button, Card, ErrorNote, Field, Input, Kpi, MoneyInput, PageHeader, Select, StatusBadge, SuccessNote, Table, Tabs } from '../ui';

export default function Commission() {
  const me = useMe();
  const [tab, setTab] = useState('ledger');
  return (
    <div>
      <PageHeader title="Commission" subtitle="Rules are versioned; every amount is snapshotted on the invoice and never changed silently." />
      <Tabs value={tab} onChange={setTab} items={[{ value: 'ledger', label: 'Ledger & approval' }, ...(can(me, 'commission.manage') ? [{ value: 'rules', label: 'Rules' }, { value: 'adjust', label: 'Adjustments' }] : [])]} />
      <div className="mt-5">{tab === 'ledger' ? <Ledger /> : tab === 'rules' ? <Rules /> : <Adjust />}</div>
    </div>
  );
}

function Ledger() {
  const me = useMe();
  const [from, setFrom] = useState(monthStart(todayColombo()));
  const [to, setTo] = useState(todayColombo());
  const [staffId, setStaffId] = useState('');
  const [state, setState] = useState('');
  const staff = useApi<any>(['staff-list'], '/admin/staff');
  const q = useApi<any>(['commission', from, to, staffId, state], `/admin/commission/ledger?from=${from}&to=${to}${staffId ? `&staffId=${staffId}` : ''}${state ? `&state=${state}` : ''}`);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const approve = useAction(() => api<{ approved: number }>('/admin/commission/approve', { body: { ids: [...sel] } }), [['commission'], ['dashboard']]);
  const [msg, setMsg] = useState<string | null>(null);
  const rows = q.data?.ledger ?? [];
  const earnedIds = rows.filter((r: any) => r.state === 'earned').map((r: any) => r.id);
  const t = q.data?.totals ?? {};
  return (
    <div className="space-y-5">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi label="Pending (unpaid invoices)" value={t.pending ?? 0} format={(n) => lkr(n)} tone="red" />
        <Kpi label="Earned (awaiting approval)" value={t.earned ?? 0} format={(n) => lkr(n)} tone="blue" />
        <Kpi label="Approved (next payroll)" value={t.approved ?? 0} format={(n) => lkr(n)} />
        <Kpi label="Paid" value={t.paid ?? 0} format={(n) => lkr(n)} tone="green" />
      </div>
      <div className="flex flex-wrap gap-2">
        <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="h-9 w-40" aria-label="From" />
        <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="h-9 w-40" aria-label="To" />
        <Select value={staffId} onChange={(e) => setStaffId(e.target.value)} className="h-9 w-44" aria-label="Staff"><option value="">All staff</option>{(staff.data?.staff ?? []).map((s: any) => <option key={s.id} value={s.id}>{s.display_name}</option>)}</Select>
        <Select value={state} onChange={(e) => setState(e.target.value)} className="h-9 w-40" aria-label="State"><option value="">All states</option>{['pending', 'earned', 'approved', 'paid', 'reversed'].map((s) => <option key={s} value={s}>{s}</option>)}</Select>
        <Button variant="outline" size="sm" onClick={() => downloadCsv('commission', from, to)}>Excel</Button>
        {can(me, 'commission.approve') && (
          <>
            <Button variant="outline" size="sm" onClick={() => setSel(new Set(earnedIds))} disabled={!earnedIds.length}>Select all earned</Button>
            <Button size="sm" disabled={!sel.size} loading={approve.isPending} onClick={async () => { try { const r = await approve.mutateAsync(undefined); setMsg(`${r.approved} commission lines approved for payroll`); setSel(new Set()); } catch { /* shown */ } }}><CheckCheck className="h-4 w-4" /> Approve {sel.size || ''}</Button>
          </>
        )}
      </div>
      {msg && <SuccessNote>{msg}</SuccessNote>}
      <ErrorNote error={approve.error} />
      <Card>
        <Table rows={rows} rowKey={(r: any) => r.id} columns={[
          { key: 'x', header: '', render: (r: any) => r.state === 'earned' && can(me, 'commission.approve') ? <input type="checkbox" aria-label="Select" checked={sel.has(r.id)} onChange={(e) => setSel((s) => { const n = new Set(s); if (e.target.checked) n.add(r.id); else n.delete(r.id); return n; })} /> : null },
          { key: 'd', header: 'Date', render: (r: any) => <span className="text-xs">{fmtDateTime(r.created_at)}</span> },
          { key: 's', header: 'Staff', render: (r: any) => r.staff_name },
          { key: 'i', header: 'Item', render: (r: any) => <span>{r.item ?? r.note}<br /><span className="text-[11px] fs-muted">{r.invoice_number ?? r.kind} · basis {r.basis.replace(/_/g, ' ')}</span></span> },
          { key: 'b', header: 'Base', align: 'right', render: (r: any) => lkr(r.base_cents) },
          { key: 'a', header: 'Commission', align: 'right', render: (r: any) => <b className={r.amount_cents < 0 ? 'text-red-500' : ''}>{lkr(r.amount_cents)}</b> },
          { key: 'st', header: 'State', render: (r: any) => <StatusBadge status={r.state} /> },
        ]} />
      </Card>
    </div>
  );
}

function Rules() {
  const catalog = useApi<any>(['catalog'], '/admin/catalog');
  const staff = useApi<any>(['staff-list'], '/admin/staff');
  const rules = useApi<any>(['comm-rules'], '/admin/commission/rules');
  const [f, setF] = useState({ scope: 'category', itemType: 'service', itemId: '', categoryId: '', staffId: '', calcType: 'percent', pct: '', fixed: '', effectiveFrom: todayColombo(), label: '' });
  const add = useAction(() => api('/admin/commission/rules', { body: { itemType: f.itemType, itemId: f.scope === 'item' ? f.itemId : null, categoryId: f.scope === 'category' ? f.categoryId : null, staffId: f.staffId || null, calcType: f.calcType, valueBps: f.calcType === 'percent' ? Math.round(Number(f.pct) * 100) : null, fixedCents: f.calcType === 'fixed' ? toCents(f.fixed) : null, effectiveFrom: f.effectiveFrom, label: f.label || undefined } }), [['comm-rules']]);
  const end = useAction((id: string) => api(`/admin/commission/rules/${id}/end`, { body: {} }), [['comm-rules']]);
  const preview = useMemo(() => (f.calcType === 'percent' && f.pct ? `Rs. 1,000 → staff ${lkr(Number(f.pct) * 1000)} · salon ${lkr((100 - Number(f.pct)) * 1000)}` : ''), [f]);
  const items = f.itemType === 'service' ? catalog.data?.services ?? [] : (catalog.data?.products ?? []).map((p: any) => ({ id: p.id, name_en: p.name }));
  return (
    <div className="grid gap-6 lg:grid-cols-[400px_1fr]">
      <Card title={<span className="flex items-center gap-2"><Percent className="h-4 w-4" />New rule version</span>}>
        <div className="space-y-3">
          <Tabs value={f.itemType} onChange={(v) => setF({ ...f, itemType: v, scope: v === 'product' ? 'item' : f.scope })} items={[{ value: 'service', label: 'Services' }, { value: 'product', label: 'Product sales' }]} />
          <Field label="Applies to"><Select value={f.scope} onChange={(e) => setF({ ...f, scope: e.target.value })}>{f.itemType === 'service' && <option value="category">A category</option>}<option value="item">A specific {f.itemType}</option><option value="all">Everything (default)</option></Select></Field>
          {f.scope === 'category' && <Field label="Category"><Select value={f.categoryId} onChange={(e) => setF({ ...f, categoryId: e.target.value })}><option value="">Choose…</option>{(catalog.data?.categories ?? []).map((c: any) => <option key={c.id} value={c.id}>{c.name_en}</option>)}</Select></Field>}
          {f.scope === 'item' && <Field label="Item"><Select value={f.itemId} onChange={(e) => setF({ ...f, itemId: e.target.value })}><option value="">Choose…</option>{items.map((s: any) => <option key={s.id} value={s.id}>{s.name_en}</option>)}</Select></Field>}
          <Field label="Only for stylist (override)"><Select value={f.staffId} onChange={(e) => setF({ ...f, staffId: e.target.value })}><option value="">All staff</option>{(staff.data?.staff ?? []).map((s: any) => <option key={s.id} value={s.id}>{s.display_name}</option>)}</Select></Field>
          <Tabs value={f.calcType} onChange={(v) => setF({ ...f, calcType: v })} items={[{ value: 'percent', label: 'Percentage' }, { value: 'fixed', label: 'Fixed amount' }]} />
          {f.calcType === 'percent' ? <Field label="Staff commission %" hint={preview}><Input inputMode="decimal" value={f.pct} onChange={(e) => setF({ ...f, pct: e.target.value.replace(/[^\d.]/g, '') })} placeholder="50" /></Field> : <Field label="Fixed per unit"><MoneyInput value={f.fixed} onChange={(v) => setF({ ...f, fixed: v })} /></Field>}
          <Field label="Effective from"><Input type="date" value={f.effectiveFrom} onChange={(e) => setF({ ...f, effectiveFrom: e.target.value })} /></Field>
          <Field label="Label"><Input value={f.label} onChange={(e) => setF({ ...f, label: e.target.value })} placeholder="Haircut 50%" /></Field>
          <ErrorNote error={add.error} />
          <Button className="w-full" loading={add.isPending} onClick={() => add.mutate(undefined)}><Plus className="h-4 w-4" /> Save rule</Button>
          <p className="text-[11px] fs-muted">Saving replaces the previous rule for the same scope from the effective date. Old invoices keep their original commission.</p>
        </div>
      </Card>
      <Card title="Rules">
        <Table rows={rules.data?.rules ?? []} rowKey={(r: any) => r.id} columns={[
          { key: 'l', header: 'Rule', render: (r: any) => <span><b>{r.label ?? r.item_name ?? r.category_name ?? 'Default'}</b><br /><span className="text-[11px] fs-muted">{r.item_type} · {r.item_name ?? r.category_name ?? 'all'} {r.staff_name ? `· only ${r.staff_name}` : ''}</span></span> },
          { key: 'v', header: 'Value', render: (r: any) => <Badge tone="gold">{r.calc_type === 'percent' ? `${r.value_bps / 100}%` : `${lkr(r.fixed_cents)} fixed`}</Badge> },
          { key: 'w', header: 'Effective', render: (r: any) => <span className="text-xs">{fmtDate(r.effective_from)} → {r.effective_to ? fmtDate(r.effective_to) : 'now'}</span> },
          { key: 'e', header: '', align: 'right', render: (r: any) => (!r.effective_to ? <Button size="sm" variant="ghost" onClick={() => window.confirm('End this rule now?') && end.mutate(r.id)}>End</Button> : <Badge>Ended</Badge>) },
        ]} />
      </Card>
    </div>
  );
}

function Adjust() {
  const staff = useApi<any>(['staff-list'], '/admin/staff');
  const [f, setF] = useState({ staffId: '', amount: '', sign: '1', note: '' });
  const [msg, setMsg] = useState<string | null>(null);
  const add = useAction(() => api('/admin/commission/adjustments', { body: { staffId: f.staffId, amountCents: Number(f.sign) * toCents(f.amount), note: f.note } }), [['commission']]);
  return (
    <Card title="Commission adjustment" className="max-w-lg">
      <div className="space-y-3">
        <Field label="Staff"><Select value={f.staffId} onChange={(e) => setF({ ...f, staffId: e.target.value })}><option value="">Choose…</option>{(staff.data?.staff ?? []).map((s: any) => <option key={s.id} value={s.id}>{s.display_name}</option>)}</Select></Field>
        <div className="grid grid-cols-[120px_1fr] gap-2"><Select value={f.sign} onChange={(e) => setF({ ...f, sign: e.target.value })} aria-label="Direction"><option value="1">Add</option><option value="-1">Deduct</option></Select><MoneyInput value={f.amount} onChange={(v) => setF({ ...f, amount: v })} /></div>
        <Field label="Reason (audit-logged)"><Input value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></Field>
        {msg && <SuccessNote>{msg}</SuccessNote>}
        <ErrorNote error={add.error} />
        <Button className="w-full" loading={add.isPending} onClick={async () => { try { await add.mutateAsync(undefined); setMsg('Adjustment recorded — it must be approved before payroll'); } catch { /* shown */ } }}>Record adjustment</Button>
      </div>
    </Card>
  );
}
