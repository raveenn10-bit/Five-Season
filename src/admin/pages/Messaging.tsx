import { useEffect, useState } from 'react';
import { MessageSquare, RefreshCw, Send } from 'lucide-react';
import { api, useApi, useAction, fmtDateTime } from '../lib';
import { Badge, Button, Card, ErrorNote, Field, Input, PageHeader, StatusBadge, SuccessNote, Table, Tabs, Textarea } from '../ui';

const LABELS: Record<string, string> = {
  booking_confirmed: 'Booking confirmation',
  booking_rescheduled: 'Booking rescheduled',
  booking_cancelled: 'Booking cancelled',
  reminder_24h: 'Reminder · 24 hours before',
  reminder_1h: 'Reminder · 1 hour before',
  payment_receipt: 'Payment receipt',
  loyalty_earned: 'Loyalty points earned',
  balance_reminder: 'Outstanding balance reminder',
  birthday: 'Birthday wishes (optional)',
  promotion: 'Promotional offer (consent required)',
  otp: 'Login verification code',
};

export default function Messaging() {
  const [tab, setTab] = useState('templates');
  const q = useApi<any>(['sms-templates'], '/admin/sms/templates');
  return (
    <div>
      <PageHeader title="SMS · Text.lk" subtitle="Outbox-based: a failed SMS is retried and can never undo a booking or payment." />
      {q.data && (
        <div className="mb-5 flex flex-wrap gap-2">
          <Badge tone={q.data.providerConfigured ? 'green' : 'red'}>{q.data.providerConfigured ? 'Text.lk API token configured' : 'Text.lk token not configured'}</Badge>
          <Badge tone="gold">Sender ID: {q.data.senderId}</Badge>
          <Badge tone={q.data.testMode ? 'violet' : 'green'}>{q.data.testMode ? 'Test mode ON — nothing is sent' : 'Live sending'}</Badge>
        </div>
      )}
      <Tabs value={tab} onChange={setTab} items={[{ value: 'templates', label: 'Templates' }, { value: 'logs', label: 'Delivery log' }, { value: 'test', label: 'Send test' }]} />
      <div className="mt-5">{tab === 'templates' ? <Templates rows={q.data?.templates ?? []} /> : tab === 'logs' ? <Logs /> : <TestSend />}</div>
    </div>
  );
}

function Templates({ rows }: { rows: any[] }) {
  const [open, setOpen] = useState<string | null>(null);
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      {rows.map((t) => <TemplateCard key={t.event} t={t} open={open === t.event} onToggle={() => setOpen(open === t.event ? null : t.event)} />)}
    </div>
  );
}

function TemplateCard({ t, open, onToggle }: { t: any; open: boolean; onToggle: () => void }) {
  const [body, setBody] = useState(t.body);
  const [enabled, setEnabled] = useState(t.enabled);
  const [preview, setPreview] = useState<string | null>(null);
  useEffect(() => setBody(t.body), [t.body]);
  const save = useAction(() => api<{ preview: string }>(`/admin/sms/templates/${t.event}`, { method: 'PUT', body: { body, enabled } }), [['sms-templates']]);
  return (
    <Card title={<span className="flex items-center gap-2"><MessageSquare className="h-4 w-4 text-[var(--gold)]" />{LABELS[t.event] ?? t.event}</span>} action={<span className="flex items-center gap-2"><Badge>{t.segments} segment{t.segments > 1 ? 's' : ''}</Badge><button className="text-xs text-[var(--gold)]" onClick={onToggle}>{open ? 'Close' : 'Edit'}</button></span>}>
      {!open ? (
        <p className="whitespace-pre-line text-xs fs-muted">{t.body}</p>
      ) : (
        <div className="space-y-3">
          <Textarea rows={6} value={body} onChange={(e) => setBody(e.target.value)} className="font-mono text-xs" />
          <p className="text-[11px] fs-muted">Variables: {'{name} {ref} {staff} {date} {time} {link} {bill} {discount} {total} {paid} {change} {outstanding} {points} {balance} {code}'}</p>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} disabled={t.event === 'otp'} /> Enabled</label>
          {preview && <div className="whitespace-pre-line rounded-xl bg-[var(--hover)] p-3 text-xs">{preview}</div>}
          <ErrorNote error={save.error} />
          <Button size="sm" loading={save.isPending} onClick={async () => { try { const r = await save.mutateAsync(undefined); setPreview(r.preview); } catch { /* shown */ } }}>Save & preview</Button>
        </div>
      )}
    </Card>
  );
}

function Logs() {
  const q = useApi<any>(['sms-logs'], '/admin/sms/logs?limit=100', { refetchInterval: 30_000 });
  const retry = useAction((id: string) => api(`/admin/outbox/${id}/retry`, { body: {} }), [['sms-logs']]);
  return (
    <div className="space-y-5">
      {(q.data?.outbox ?? []).length > 0 && (
        <Card title="Queue (pending / failed)">
          <Table rows={q.data.outbox} rowKey={(r: any) => r.id} columns={[
            { key: 'e', header: 'Event', render: (r: any) => <span>{LABELS[r.event] ?? r.event}<br /><span className="text-[11px] fs-muted">{r.channel}</span></span> },
            { key: 's', header: 'Status', render: (r: any) => <StatusBadge status={r.status} /> },
            { key: 'a', header: 'Attempts', render: (r: any) => r.attempts },
            { key: 'n', header: 'Next try', render: (r: any) => <span className="text-xs">{fmtDateTime(r.next_attempt_at)}</span> },
            { key: 'l', header: 'Last error', render: (r: any) => <span className="text-xs text-red-500">{r.last_error}</span> },
            { key: 'r', header: '', align: 'right', render: (r: any) => r.status === 'failed' && <Button size="sm" variant="outline" onClick={() => retry.mutate(r.id)}><RefreshCw className="h-3 w-3" />Retry</Button> },
          ]} />
        </Card>
      )}
      <Card title="Sent log">
        <Table rows={q.data?.logs ?? []} rowKey={(r: any) => r.id} columns={[
          { key: 't', header: 'Time', render: (r: any) => <span className="text-xs">{fmtDateTime(r.created_at)}</span> },
          { key: 'to', header: 'To', render: (r: any) => `0${String(r.recipient).slice(2)}` },
          { key: 'e', header: 'Event', render: (r: any) => LABELS[r.event] ?? r.event },
          { key: 'm', header: 'Message', render: (r: any) => <span className="line-clamp-2 max-w-xs text-xs fs-muted">{r.message}</span> },
          { key: 's', header: 'Status', render: (r: any) => <StatusBadge status={r.status} /> },
        ]} />
        <p className="mt-3 text-[11px] fs-muted">“Accepted by gateway” means Text.lk accepted the request — it is not proof the handset received it.</p>
      </Card>
    </div>
  );
}

function TestSend() {
  const [phone, setPhone] = useState('');
  const [message, setMessage] = useState('Test message from Five Seasons ERP.');
  const [msg, setMsg] = useState<string | null>(null);
  const send = useAction(() => api<{ processed: number; failed: number }>('/admin/sms/test', { body: { phone, message } }), [['sms-logs']]);
  return (
    <Card title="Send a test SMS" className="max-w-lg">
      <div className="space-y-3">
        <Field label="Mobile"><Input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="07X XXX XXXX" /></Field>
        <Field label="Message"><Textarea rows={3} value={message} onChange={(e) => setMessage(e.target.value)} /></Field>
        {msg && <SuccessNote>{msg}</SuccessNote>}
        <ErrorNote error={send.error} />
        <Button loading={send.isPending} onClick={async () => { try { const r = await send.mutateAsync(undefined); setMsg(r.failed ? 'Gateway rejected the message — see the queue for the error' : 'Processed — check the delivery log'); } catch { /* shown */ } }}><Send className="h-4 w-4" /> Send</Button>
      </div>
    </Card>
  );
}
