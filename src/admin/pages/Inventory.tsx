import { useState } from 'react';
import { AlertTriangle, PackagePlus } from 'lucide-react';
import { api, useApi, useAction, lkr, toCents } from '../lib';
import { Badge, Button, Card, ErrorNote, Field, Input, Modal, MoneyInput, PageHeader, Select, SuccessNote, Table, Tabs } from '../ui';

export default function Inventory() {
  const [tab, setTab] = useState('products');
  const products = useApi<any>(['products'], '/admin/inventory/products');
  const suppliers = useApi<any>(['suppliers'], '/admin/inventory/suppliers');
  const [move, setMove] = useState<any | null>(null);
  const [f, setF] = useState({ sku: '', name: '', kind: 'retail', price: '', cost: '', reorderLevel: '2', supplierId: '', expiryDate: '' });
  const [sup, setSup] = useState({ name: '', phone: '' });
  const [msg, setMsg] = useState<string | null>(null);
  const add = useAction(() => api('/admin/inventory/products', { body: { sku: f.sku, name: f.name, kind: f.kind, priceCents: toCents(f.price), costCents: toCents(f.cost), reorderLevel: Number(f.reorderLevel), supplierId: f.supplierId || null, expiryDate: f.expiryDate || null } }), [['products'], ['catalog']]);
  const addSup = useAction(() => api('/admin/inventory/suppliers', { body: sup }), [['suppliers']]);
  const doMove = useAction(() => api('/admin/inventory/movements', { body: { productId: move.id, qtyDelta: Number(move.sign) * Number(move.qty), reason: move.reason, unitCostCents: move.cost ? toCents(move.cost) : undefined, paidFrom: move.reason === 'purchase' ? move.paidFrom : undefined, note: move.note || undefined } }), [['products'], ['catalog']]);
  const rows = products.data?.products ?? [];
  const low = rows.filter((p: any) => p.active && p.stock_qty <= p.reorder_level);
  return (
    <div>
      <PageHeader title="Inventory" subtitle="Retail stock and salon consumables, with movement history and costing." />
      {low.length > 0 && <div className="mb-4 flex items-center gap-2 rounded-xl bg-amber-500/10 p-3 text-sm text-amber-500"><AlertTriangle className="h-4 w-4" />{low.length} product(s) at or below reorder level: {low.map((p: any) => p.name).join(', ')}</div>}
      <Tabs value={tab} onChange={setTab} items={[{ value: 'products', label: 'Products' }, { value: 'new', label: 'Add product' }, { value: 'suppliers', label: 'Suppliers' }]} />
      <div className="mt-5">
        {msg && <div className="mb-3"><SuccessNote>{msg}</SuccessNote></div>}
        {tab === 'products' && (
          <Card>
            <Table rows={rows} rowKey={(r: any) => r.id} columns={[
              { key: 'n', header: 'Product', render: (r: any) => <span><b>{r.name}</b><br /><span className="text-xs fs-muted">{r.sku} · {r.kind}</span></span> },
              { key: 's', header: 'Stock', render: (r: any) => <Badge tone={r.stock_qty <= r.reorder_level ? 'red' : 'green'}>{r.stock_qty}</Badge> },
              { key: 'e', header: 'Expiry', render: (r: any) => r.expiry_date ?? '—' },
              { key: 'c', header: 'Cost', align: 'right', render: (r: any) => lkr(r.cost_cents) },
              { key: 'p', header: 'Price', align: 'right', render: (r: any) => lkr(r.price_cents) },
              { key: 'm', header: 'Margin', align: 'right', render: (r: any) => (r.price_cents ? `${Math.round(((r.price_cents - r.cost_cents) / r.price_cents) * 100)}%` : '—') },
              { key: 'a', header: '', align: 'right', render: (r: any) => <Button size="sm" variant="outline" onClick={() => setMove({ id: r.id, name: r.name, sign: '1', qty: '', reason: 'purchase', cost: '', paidFrom: 'cash', note: '' })}>Stock in/out</Button> },
            ]} />
          </Card>
        )}
        {tab === 'new' && (
          <Card title={<span className="flex items-center gap-2"><PackagePlus className="h-4 w-4" />New product</span>} className="max-w-xl">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="SKU"><Input value={f.sku} onChange={(e) => setF({ ...f, sku: e.target.value })} /></Field>
              <Field label="Name"><Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
              <Field label="Type"><Select value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}><option value="retail">Retail (sold at POS)</option><option value="consumable">Salon consumable</option></Select></Field>
              <Field label="Supplier"><Select value={f.supplierId} onChange={(e) => setF({ ...f, supplierId: e.target.value })}><option value="">—</option>{(suppliers.data?.suppliers ?? []).map((s: any) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select></Field>
              <Field label="Selling price"><MoneyInput value={f.price} onChange={(v) => setF({ ...f, price: v })} /></Field>
              <Field label="Unit cost"><MoneyInput value={f.cost} onChange={(v) => setF({ ...f, cost: v })} /></Field>
              <Field label="Reorder level"><Input type="number" min={0} value={f.reorderLevel} onChange={(e) => setF({ ...f, reorderLevel: e.target.value })} /></Field>
              <Field label="Expiry"><Input type="date" value={f.expiryDate} onChange={(e) => setF({ ...f, expiryDate: e.target.value })} /></Field>
            </div>
            <div className="mt-3"><ErrorNote error={add.error} /></div>
            <Button className="mt-3" loading={add.isPending} onClick={async () => { try { await add.mutateAsync(undefined); setMsg('Product added'); setTab('products'); } catch { /* shown */ } }}>Save product</Button>
          </Card>
        )}
        {tab === 'suppliers' && (
          <Card title="Suppliers" className="max-w-xl">
            <ul className="mb-4 space-y-1 text-sm">{(suppliers.data?.suppliers ?? []).map((s: any) => <li key={s.id}>{s.name} <span className="fs-muted">{s.phone}</span></li>)}</ul>
            <div className="grid gap-2 sm:grid-cols-[1fr_1fr_auto]"><Input value={sup.name} onChange={(e) => setSup({ ...sup, name: e.target.value })} placeholder="Name" aria-label="Supplier name" /><Input value={sup.phone} onChange={(e) => setSup({ ...sup, phone: e.target.value })} placeholder="Phone" aria-label="Supplier phone" /><Button loading={addSup.isPending} onClick={() => addSup.mutate(undefined)}>Add</Button></div>
          </Card>
        )}
      </div>
      <Modal open={!!move} onOpenChange={(o) => !o && setMove(null)} title={`Stock movement · ${move?.name ?? ''}`}>
        {move && (
          <div className="space-y-3">
            <Field label="Reason"><Select value={move.reason} onChange={(e) => setMove({ ...move, reason: e.target.value, sign: e.target.value === 'purchase' || e.target.value === 'return' ? '1' : '-1' })}><option value="purchase">Purchase (stock in)</option><option value="consumption">Used in services</option><option value="adjustment">Adjustment / count</option><option value="return">Customer return</option></Select></Field>
            <div className="grid grid-cols-[110px_1fr] gap-2"><Select value={move.sign} onChange={(e) => setMove({ ...move, sign: e.target.value })} aria-label="Direction"><option value="1">In (+)</option><option value="-1">Out (−)</option></Select><Input type="number" min={1} value={move.qty} onChange={(e) => setMove({ ...move, qty: e.target.value })} placeholder="quantity" aria-label="Quantity" /></div>
            {move.reason === 'purchase' && <div className="grid grid-cols-2 gap-2"><Field label="Unit cost"><MoneyInput value={move.cost} onChange={(v) => setMove({ ...move, cost: v })} /></Field><Field label="Paid from"><Select value={move.paidFrom} onChange={(e) => setMove({ ...move, paidFrom: e.target.value })}><option value="cash">Cash</option><option value="bank_transfer">Bank</option><option value="card">Card</option></Select></Field></div>}
            <ErrorNote error={doMove.error} />
            <Button className="w-full" loading={doMove.isPending} onClick={async () => { try { await doMove.mutateAsync(undefined); setMove(null); setMsg('Stock updated'); } catch { /* shown */ } }}>Save</Button>
          </div>
        )}
      </Modal>
    </div>
  );
}
