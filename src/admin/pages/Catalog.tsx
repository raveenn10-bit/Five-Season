import { useEffect, useState } from 'react';
import { Plus, Tag } from 'lucide-react';
import { api, useApi, useAction, lkr, toCents, fmtDate, todayColombo, can, useMe } from '../lib';
import { Badge, Button, Card, Drawer, ErrorNote, Field, Input, MoneyInput, PageHeader, Select, SuccessNote, Table, Tabs, Textarea, Skeleton } from '../ui';

export default function Catalog() {
  const me = useMe();
  const [tab, setTab] = useState('services');
  const q = useApi<any>(['catalog'], '/admin/catalog');
  const staff = useApi<any>(['staff-list'], '/admin/staff');
  const [editing, setEditing] = useState<any | null>(null);
  const cats = q.data?.categories ?? [];
  return (
    <div>
      <PageHeader title="Services & Pricing" subtitle="Price changes create a new version — past invoices never change." actions={can(me, 'catalog.manage') && <Button onClick={() => setEditing({})}><Plus className="h-4 w-4" /> New service</Button>} />
      <Tabs value={tab} onChange={setTab} items={[{ value: 'services', label: 'Service catalog' }, { value: 'prices', label: 'Stylist & promo prices' }, { value: 'categories', label: 'Categories' }]} />
      <div className="mt-5">
        {q.isLoading ? <Skeleton className="h-64" /> : tab === 'services' ? (
          <Card>
            <Table rows={q.data.services} rowKey={(r: any) => r.id} onRowClick={(r: any) => setEditing(r)} columns={[
              { key: 'n', header: 'Service', render: (r: any) => <span><b>{r.name_en}</b><br /><span className="text-xs fs-muted">{r.name_si}</span></span> },
              { key: 'c', header: 'Category', render: (r: any) => cats.find((c: any) => c.id === r.category_id)?.name_en },
              { key: 'd', header: 'Duration', render: (r: any) => `${r.base_duration_minutes} min${r.buffer_minutes ? ` + ${r.buffer_minutes}` : ''}` },
              { key: 'o', header: 'Online', render: (r: any) => (r.active ? (r.bookable_online ? <Badge tone="green">Bookable</Badge> : <Badge tone="amber">Phone only</Badge>) : <Badge>Hidden</Badge>) },
              { key: 'p', header: 'Standard price', align: 'right', render: (r: any) => <b>{lkr(r.base_price_cents)}</b> },
            ]} />
          </Card>
        ) : tab === 'prices' ? (
          <Prices services={q.data.services} prices={q.data.prices} staff={staff.data?.staff ?? []} />
        ) : (
          <Categories cats={cats} />
        )}
      </div>
      <ServiceDrawer svc={editing} cats={cats} onClose={() => setEditing(null)} history={(q.data?.prices ?? []).filter((p: any) => p.service_id === editing?.id)} />
    </div>
  );
}

function ServiceDrawer({ svc, cats, onClose, history }: { svc: any | null; cats: any[]; onClose: () => void; history: any[] }) {
  const me = useMe();
  const isNew = svc && !svc.id;
  const [f, setF] = useState<any>({});
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => {
    if (!svc) return;
    setMsg(null);
    setF({ categoryId: svc.category_id ?? cats[0]?.id, nameEn: svc.name_en ?? '', nameSi: svc.name_si ?? '', shortDescEn: svc.short_desc_en ?? '', shortDescSi: svc.short_desc_si ?? '', descEn: svc.desc_en ?? '', descSi: svc.desc_si ?? '', durationMinutes: svc.base_duration_minutes ?? 60, bufferMinutes: svc.buffer_minutes ?? 0, price: svc.base_price_cents != null ? String(svc.base_price_cents / 100) : '', imageUrl: svc.image_url ?? '', featured: !!svc.featured, bookableOnline: svc.bookable_online !== 0, active: svc.active !== 0 });
  }, [svc]); // eslint-disable-line react-hooks/exhaustive-deps
  const save = useAction(async () => {
    const body = { categoryId: f.categoryId, nameEn: f.nameEn, nameSi: f.nameSi, shortDescEn: f.shortDescEn, shortDescSi: f.shortDescSi, descEn: f.descEn, descSi: f.descSi, durationMinutes: Number(f.durationMinutes), bufferMinutes: Number(f.bufferMinutes), basePriceCents: toCents(f.price), imageUrl: f.imageUrl, featured: f.featured, bookableOnline: f.bookableOnline, active: f.active };
    if (isNew) await api('/admin/catalog/services', { body });
    else await api(`/admin/catalog/services/${svc.id}`, { method: 'PATCH', body });
  }, [['catalog']]);
  return (
    <Drawer open={!!svc} onOpenChange={(o) => !o && onClose()} title={isNew ? 'New service' : f.nameEn} wide footer={<div className="flex items-center justify-between gap-3"><ErrorNote error={save.error} /><Button loading={save.isPending} onClick={async () => { try { await save.mutateAsync(undefined); setMsg('Saved — website updated'); if (isNew) onClose(); } catch { /* shown */ } }}>Save</Button></div>}>
      <div className="space-y-4">
        {msg && <SuccessNote>{msg}</SuccessNote>}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Name (English)"><Input value={f.nameEn ?? ''} onChange={(e) => setF({ ...f, nameEn: e.target.value })} /></Field>
          <Field label="නම (සිංහල)"><Input value={f.nameSi ?? ''} onChange={(e) => setF({ ...f, nameSi: e.target.value })} /></Field>
          <Field label="Category"><Select value={f.categoryId ?? ''} onChange={(e) => setF({ ...f, categoryId: e.target.value })}>{cats.map((c) => <option key={c.id} value={c.id}>{c.name_en}</option>)}</Select></Field>
          <Field label="Standard price" hint={can(me, 'pricing.manage') ? 'Changing creates a new price version from now' : 'Only owner/manager can change prices'}><MoneyInput value={f.price ?? ''} onChange={(v) => setF({ ...f, price: v })} /></Field>
          <Field label="Duration (min)"><Input type="number" min={10} step={5} value={f.durationMinutes ?? 60} onChange={(e) => setF({ ...f, durationMinutes: e.target.value })} /></Field>
          <Field label="Buffer after (min)"><Input type="number" min={0} step={5} value={f.bufferMinutes ?? 0} onChange={(e) => setF({ ...f, bufferMinutes: e.target.value })} /></Field>
        </div>
        <Field label="Short description (EN)"><Input value={f.shortDescEn ?? ''} onChange={(e) => setF({ ...f, shortDescEn: e.target.value })} /></Field>
        <Field label="කෙටි විස්තරය (SI)"><Input value={f.shortDescSi ?? ''} onChange={(e) => setF({ ...f, shortDescSi: e.target.value })} /></Field>
        <Field label="Full description (EN)"><Textarea rows={3} value={f.descEn ?? ''} onChange={(e) => setF({ ...f, descEn: e.target.value })} /></Field>
        <Field label="Image URL"><Input value={f.imageUrl ?? ''} onChange={(e) => setF({ ...f, imageUrl: e.target.value })} /></Field>
        <div className="flex flex-wrap gap-5 text-sm">
          <label className="flex items-center gap-2"><input type="checkbox" checked={!!f.featured} onChange={(e) => setF({ ...f, featured: e.target.checked })} /> Featured on home page</label>
          <label className="flex items-center gap-2"><input type="checkbox" checked={!!f.bookableOnline} onChange={(e) => setF({ ...f, bookableOnline: e.target.checked })} /> Bookable online</label>
          <label className="flex items-center gap-2"><input type="checkbox" checked={!!f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} /> Active</label>
        </div>
        {!isNew && history.length > 0 && (
          <Card title="Price history">
            <ul className="space-y-1 text-xs">{history.map((p) => <li key={p.id} className="flex justify-between"><span><Badge tone={p.kind === 'promotion' ? 'violet' : p.kind === 'staff' ? 'blue' : 'gray'}>{p.kind}</Badge> {p.staff_name ?? ''} · from {fmtDate(p.effective_from)} {p.effective_to ? `to ${fmtDate(p.effective_to)}` : '(current)'}</span><b>{lkr(p.price_cents)}</b></li>)}</ul>
          </Card>
        )}
      </div>
    </Drawer>
  );
}

function Prices({ services, prices, staff }: { services: any[]; prices: any[]; staff: any[] }) {
  const me = useMe();
  const [f, setF] = useState({ kind: 'staff', serviceId: services[0]?.id ?? '', staffId: '', price: '', durationMinutes: '', effectiveFrom: todayColombo(), effectiveTo: '', label: '' });
  const add = useAction(() => api('/admin/catalog/prices', { body: { kind: f.kind, serviceId: f.serviceId, staffId: f.kind === 'staff' ? f.staffId : f.staffId || null, priceCents: toCents(f.price), durationMinutes: f.durationMinutes ? Number(f.durationMinutes) : null, effectiveFrom: f.effectiveFrom, effectiveTo: f.effectiveTo || null, label: f.label || undefined } }), [['catalog']]);
  const end = useAction((id: string) => api(`/admin/catalog/prices/${id}/end`, { body: {} }), [['catalog']]);
  const live = prices.filter((p) => p.kind !== 'standard' && (!p.effective_to || p.effective_to > Date.now()));
  return (
    <div className="grid gap-6 lg:grid-cols-[380px_1fr]">
      {can(me, 'pricing.manage') && (
        <Card title={<span className="flex items-center gap-2"><Tag className="h-4 w-4" />Add price rule</span>}>
          <div className="space-y-3">
            <Tabs value={f.kind} onChange={(v) => setF({ ...f, kind: v })} items={[{ value: 'staff', label: 'Stylist price' }, { value: 'promotion', label: 'Promotion' }]} />
            <Field label="Service"><Select value={f.serviceId} onChange={(e) => setF({ ...f, serviceId: e.target.value })}>{services.map((s) => <option key={s.id} value={s.id}>{s.name_en} ({lkr(s.base_price_cents)})</option>)}</Select></Field>
            <Field label={f.kind === 'staff' ? 'Stylist' : 'Stylist (optional)'}><Select value={f.staffId} onChange={(e) => setF({ ...f, staffId: e.target.value })}><option value="">{f.kind === 'staff' ? 'Choose…' : 'All stylists'}</option>{staff.map((s) => <option key={s.id} value={s.id}>{s.display_name}</option>)}</Select></Field>
            <div className="grid grid-cols-2 gap-2">
              <Field label="Price"><MoneyInput value={f.price} onChange={(v) => setF({ ...f, price: v })} /></Field>
              <Field label="Duration (opt.)"><Input type="number" value={f.durationMinutes} onChange={(e) => setF({ ...f, durationMinutes: e.target.value })} placeholder="min" /></Field>
              <Field label="From"><Input type="date" value={f.effectiveFrom} onChange={(e) => setF({ ...f, effectiveFrom: e.target.value })} /></Field>
              <Field label="Until (opt.)"><Input type="date" value={f.effectiveTo} onChange={(e) => setF({ ...f, effectiveTo: e.target.value })} /></Field>
            </div>
            <Field label="Label"><Input value={f.label} onChange={(e) => setF({ ...f, label: e.target.value })} placeholder="e.g. Avurudu offer" /></Field>
            <ErrorNote error={add.error} />
            <Button className="w-full" loading={add.isPending} onClick={() => add.mutate(undefined)}>Save rule</Button>
            <p className="text-[11px] fs-muted">Precedence: stylist promotion → promotion → stylist price → standard price.</p>
          </div>
        </Card>
      )}
      <Card title="Active stylist & promotional prices">
        <Table rows={live} rowKey={(r: any) => r.id} columns={[
          { key: 's', header: 'Service', render: (r: any) => services.find((s) => s.id === r.service_id)?.name_en },
          { key: 'k', header: 'Type', render: (r: any) => <Badge tone={r.kind === 'promotion' ? 'violet' : 'blue'}>{r.kind}</Badge> },
          { key: 't', header: 'Stylist', render: (r: any) => r.staff_name ?? 'All' },
          { key: 'w', header: 'Window', render: (r: any) => <span className="text-xs">{fmtDate(r.effective_from)} → {r.effective_to ? fmtDate(r.effective_to) : 'open'}</span> },
          { key: 'p', header: 'Price', align: 'right', render: (r: any) => <b>{lkr(r.price_cents)}</b> },
          { key: 'e', header: '', align: 'right', render: (r: any) => can(me, 'pricing.manage') && <Button size="sm" variant="ghost" onClick={() => end.mutate(r.id)}>End</Button> },
        ]} />
      </Card>
    </div>
  );
}

function Categories({ cats }: { cats: any[] }) {
  const [f, setF] = useState({ nameEn: '', nameSi: '' });
  const add = useAction(() => api('/admin/catalog/categories', { body: f }), [['catalog']]);
  return (
    <Card title="Categories">
      <ul className="mb-4 flex flex-wrap gap-2">{cats.map((c) => <li key={c.id}><Badge tone="gold">{c.name_en} · {c.name_si}</Badge></li>)}</ul>
      <div className="grid max-w-xl gap-2 sm:grid-cols-[1fr_1fr_auto]">
        <Input value={f.nameEn} onChange={(e) => setF({ ...f, nameEn: e.target.value })} placeholder="English name" aria-label="Category English name" />
        <Input value={f.nameSi} onChange={(e) => setF({ ...f, nameSi: e.target.value })} placeholder="සිංහල නම" aria-label="Category Sinhala name" />
        <Button loading={add.isPending} onClick={() => add.mutate(undefined)}>Add</Button>
      </div>
      <div className="mt-2"><ErrorNote error={add.error} /></div>
    </Card>
  );
}
