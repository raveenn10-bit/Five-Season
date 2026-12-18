import { useState } from 'react';
import { motion } from 'framer-motion';
import { Gift, Search } from 'lucide-react';
import { api, useApi, useAction, fmtDate, can, useMe } from '../lib';
import { Badge, Button, Card, ErrorNote, Field, Input, PageHeader, Select, SuccessNote } from '../ui';

export default function Loyalty() {
  const me = useMe();
  const [phone, setPhone] = useState('');
  const [lookup, setLookup] = useState('');
  const q = useApi<any>(['loyalty-lookup', lookup], lookup ? `/admin/loyalty/lookup?phone=${encodeURIComponent(lookup)}` : null);
  const [adj, setAdj] = useState({ points: '', sign: '1', reason: '', kind: 'adjustment' });
  const [msg, setMsg] = useState<string | null>(null);
  const add = useAction(() => api('/admin/loyalty/adjust', { body: { customerId: q.data.customer.id, points: Number(adj.sign) * Number(adj.points), reason: adj.reason, kind: adj.kind } }), [['loyalty-lookup', lookup]]);
  const l = q.data?.loyalty;
  return (
    <div>
      <PageHeader title="Loyalty Rewards" subtitle="Ledger-based points · 10 points = Rs. 1 · balances can never go negative." />
      <form onSubmit={(e) => { e.preventDefault(); setLookup(phone); setMsg(null); }} className="mb-6 flex max-w-md gap-2">
        <Input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="Customer mobile number" aria-label="Customer mobile" />
        <Button type="submit"><Search className="h-4 w-4" /> Look up</Button>
      </form>
      <ErrorNote error={q.error} />
      {l && (
        <div className="grid gap-6 lg:grid-cols-[1fr_380px]">
          <motion.div initial={{ opacity: 0, rotateX: -10 }} animate={{ opacity: 1, rotateX: 0 }} className="space-y-5">
            <div className="relative overflow-hidden rounded-3xl p-6 text-black shadow-2xl" style={{ background: 'linear-gradient(135deg,#f6dd96,#d4af5f 45%,#8a6a26)' }}>
              <div className="absolute -right-10 -top-10 h-40 w-40 rounded-full bg-white/20 blur-2xl" />
              <p className="text-xs font-bold uppercase tracking-[0.3em]">Five Seasons · {l.tier}</p>
              <p className="mt-6 text-4xl font-bold tabular-nums">{l.pointsBalance.toLocaleString()} <span className="text-base">pts</span></p>
              <p className="text-sm">Worth Rs. {l.rewardValueLkr.toLocaleString()}</p>
              <p className="mt-6 font-editorial text-xl">{q.data.customer.full_name}</p>
              {l.nextTierPointsRequired > 0 && <p className="text-xs">{l.nextTierPointsRequired.toLocaleString()} points to next tier</p>}
            </div>
            <Card title="History">
              <ul className="divide-y fs-line">
                {l.transactions.map((t: any) => (
                  <li key={t.id} className="flex items-center justify-between py-2 text-sm"><span>{t.description} <span className="text-xs fs-muted">· {fmtDate(Date.parse(t.date))}</span></span><span className={`font-bold tabular-nums ${t.points < 0 ? 'text-red-500' : 'text-emerald-500'}`}>{t.points > 0 ? '+' : ''}{t.points}</span></li>
                ))}
              </ul>
            </Card>
          </motion.div>
          {can(me, 'loyalty.adjust') && (
            <Card title={<span className="flex items-center gap-2"><Gift className="h-4 w-4" />Manual adjustment / bonus</span>}>
              <div className="space-y-3">
                <Field label="Type"><Select value={adj.kind} onChange={(e) => setAdj({ ...adj, kind: e.target.value })}><option value="adjustment">Correction</option><option value="bonus">Promotional bonus</option></Select></Field>
                <div className="grid grid-cols-[110px_1fr] gap-2"><Select value={adj.sign} onChange={(e) => setAdj({ ...adj, sign: e.target.value })} aria-label="Direction"><option value="1">Add</option><option value="-1">Remove</option></Select><Input inputMode="numeric" value={adj.points} onChange={(e) => setAdj({ ...adj, points: e.target.value.replace(/\D/g, '') })} placeholder="points" aria-label="Points" /></div>
                <Field label="Reason"><Input value={adj.reason} onChange={(e) => setAdj({ ...adj, reason: e.target.value })} /></Field>
                {msg && <SuccessNote>{msg}</SuccessNote>}
                <ErrorNote error={add.error} />
                <Button className="w-full" loading={add.isPending} onClick={async () => { try { await add.mutateAsync(undefined); setMsg('Points updated'); setAdj({ ...adj, points: '', reason: '' }); } catch { /* shown */ } }}>Apply</Button>
                <p className="text-[11px] fs-muted"><Badge>Audit-logged</Badge> Redemption happens in POS.</p>
              </div>
            </Card>
          )}
        </div>
      )}
    </div>
  );
}
