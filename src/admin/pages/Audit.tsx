import { useState } from 'react';
import { useApi, fmtDateTime } from '../lib';
import { Badge, Button, Card, PageHeader, Select, Table } from '../ui';

export default function Audit() {
  const [entity, setEntity] = useState('');
  const [offset, setOffset] = useState(0);
  const q = useApi<any>(['audit', entity, offset], `/admin/audit?limit=50&offset=${offset}${entity ? `&entityType=${entity}` : ''}`);
  return (
    <div>
      <PageHeader title="Audit Log" subtitle="Append-only record of every sensitive change (cannot be edited or deleted)." />
      <Select value={entity} onChange={(e) => { setEntity(e.target.value); setOffset(0); }} className="mb-4 h-9 w-56" aria-label="Entity type">
        <option value="">All activity</option>
        {['appointment', 'invoice', 'commission', 'commission_rule', 'payroll_period', 'payroll_item', 'expense', 'customer', 'staff', 'service', 'price', 'settings', 'user', 'website_content', 'daily_closing'].map((e) => <option key={e} value={e}>{e.replace('_', ' ')}</option>)}
      </Select>
      <Card>
        <Table rows={q.data?.logs ?? []} rowKey={(r: any) => r.id} columns={[
          { key: 't', header: 'When', render: (r: any) => <span className="text-xs">{fmtDateTime(r.at)}</span> },
          { key: 'a', header: 'Who', render: (r: any) => r.actor_label },
          { key: 'x', header: 'Action', render: (r: any) => <Badge tone="gold">{r.action}</Badge> },
          { key: 'e', header: 'Record', render: (r: any) => <span className="text-xs fs-muted">{r.entity_type} {r.entity_id ?? ''}</span> },
          { key: 'd', header: 'Change', render: (r: any) => <details className="max-w-md text-xs"><summary className="cursor-pointer text-[var(--gold)]">details</summary><pre className="mt-1 whitespace-pre-wrap break-all fs-muted">{r.before_json && `before: ${r.before_json}\n`}{r.after_json && `after: ${r.after_json}`}</pre></details> },
        ]} />
        <div className="mt-4 flex justify-end gap-2">
          <Button size="sm" variant="outline" disabled={!offset} onClick={() => setOffset((o) => Math.max(0, o - 50))}>Newer</Button>
          <Button size="sm" variant="outline" disabled={!q.data?.hasMore} onClick={() => setOffset((o) => o + 50)}>Older</Button>
        </div>
      </Card>
    </div>
  );
}
