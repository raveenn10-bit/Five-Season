import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { CalendarDays, CheckCircle2, ShieldCheck, XCircle } from 'lucide-react';
import { api, useApi, useAction, fmtDateTime, can, useMe } from '../lib';
import { Badge, Button, Card, ErrorNote, Field, Input, PageHeader, Select, SuccessNote, Tabs } from '../ui';

export default function SettingsPage() {
  const me = useMe();
  const [params] = useSearchParams();
  const [tab, setTab] = useState(params.get('calendar') ? 'integrations' : 'booking');
  return (
    <div>
      <PageHeader title="Settings" subtitle="Owner controls for booking rules, finance policy, modules and integrations." />
      <Tabs value={tab} onChange={setTab} items={[{ value: 'booking', label: 'Booking' }, { value: 'finance', label: 'Finance & loyalty' }, { value: 'modules', label: 'Modules & SMS' }, { value: 'integrations', label: 'Integrations' }, { value: 'security', label: 'Security' }]} />
      <div className="mt-5 max-w-3xl">
        {tab === 'integrations' ? <Integrations /> : tab === 'security' ? <Security /> : can(me, 'settings.manage') ? <SettingsForm tab={tab} /> : <p className="text-sm fs-muted">Owner only.</p>}
      </div>
    </div>
  );
}

function SettingsForm({ tab }: { tab: string }) {
  const q = useApi<any>(['settings'], '/admin/settings');
  const [s, setS] = useState<any>(null);
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => {
    if (q.data) setS(q.data.settings);
  }, [q.data]);
  const save = useAction((patch: any) => api('/admin/settings', { method: 'PUT', body: patch }), [['settings']]);
  if (!s) return null;
  const doSave = async (keys: string[]) => {
    setMsg(null);
    try {
      await save.mutateAsync(Object.fromEntries(keys.map((k) => [k, s[k]])));
      setMsg('Saved');
    } catch {
      /* shown */
    }
  };
  const num = (k: string, v: string) => setS({ ...s, [k]: Number(v) });
  return (
    <Card>
      <div className="space-y-4">
        {msg && <SuccessNote>{msg}</SuccessNote>}
        <ErrorNote error={save.error} />
        {tab === 'booking' && (
          <>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Slot interval shown to clients"><Select value={s.slotIntervalMinutes} onChange={(e) => num('slotIntervalMinutes', e.target.value)}>{[15, 20, 30, 45, 60, 90, 120].map((v) => <option key={v} value={v}>{v} minutes</option>)}</Select></Field>
              <Field label="Reservation unit (double-booking guard)" hint="Locked once bookings exist"><Select value={s.unitMinutes} onChange={(e) => num('unitMinutes', e.target.value)}>{[5, 10, 15, 30].map((v) => <option key={v} value={v}>{v} minutes</option>)}</Select></Field>
              <Field label="Online hold time (minutes)"><Input type="number" min={2} max={30} value={s.holdTtlMinutes} onChange={(e) => num('holdTtlMinutes', e.target.value)} /></Field>
              <Field label="Minimum notice (minutes)"><Input type="number" min={0} value={s.minLeadMinutes} onChange={(e) => num('minLeadMinutes', e.target.value)} /></Field>
              <Field label="Book up to (days ahead)"><Input type="number" min={1} max={365} value={s.maxAdvanceDays} onChange={(e) => num('maxAdvanceDays', e.target.value)} /></Field>
              <Field label="Online change/cancel cutoff (hours)"><Input type="number" min={0} max={72} value={s.cancellationCutoffHours} onChange={(e) => num('cancellationCutoffHours', e.target.value)} /></Field>
            </div>
            <div className="flex gap-5 text-sm">
              <label className="flex items-center gap-2"><input type="checkbox" checked={s.reminder24h} onChange={(e) => setS({ ...s, reminder24h: e.target.checked })} /> 24-hour reminder SMS</label>
              <label className="flex items-center gap-2"><input type="checkbox" checked={s.reminder1h} onChange={(e) => setS({ ...s, reminder1h: e.target.checked })} /> 1-hour reminder SMS</label>
            </div>
            <Button loading={save.isPending} onClick={() => doSave(['slotIntervalMinutes', 'unitMinutes', 'holdTtlMinutes', 'minLeadMinutes', 'maxAdvanceDays', 'cancellationCutoffHours', 'reminder24h', 'reminder1h'])}>Save booking rules</Button>
          </>
        )}
        {tab === 'finance' && (
          <>
            <Field label="Commission calculated on" hint="Default: net service revenue after discounts (excludes tax & tips). Refunds reverse commission.">
              <Select value={s.commissionBasis} onChange={(e) => setS({ ...s, commissionBasis: e.target.value })}>
                <option value="net_after_discount">Price after discount (recommended)</option>
                <option value="original_price">Original service price</option>
                <option value="collected">Collected amount (partial payments earn proportionally)</option>
              </Select>
            </Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Tax rate (%)" hint="Leave 0 unless registered for VAT/SSCL"><Input type="number" min={0} step={0.01} value={s.taxBps / 100} onChange={(e) => setS({ ...s, taxBps: Math.round(Number(e.target.value) * 100) })} /></Field>
              <Field label="Max manual discount without owner (%)"><Input type="number" min={0} max={100} value={s.manualDiscountMaxBps / 100} onChange={(e) => setS({ ...s, manualDiscountMaxBps: Math.round(Number(e.target.value) * 100) })} /></Field>
              <Field label="Earn: Rs. spent per 1 point"><Input type="number" min={1} value={s.loyalty.earnRupeesPerPoint} onChange={(e) => setS({ ...s, loyalty: { ...s.loyalty, earnRupeesPerPoint: Number(e.target.value) } })} /></Field>
              <Field label="Redeem: points per Rs. 1"><Input type="number" min={1} value={s.loyalty.pointsPerRupee} onChange={(e) => setS({ ...s, loyalty: { ...s.loyalty, pointsPerRupee: Number(e.target.value) } })} /></Field>
              <Field label="Minimum redemption (points)"><Input type="number" min={0} value={s.loyalty.minRedeemPoints} onChange={(e) => setS({ ...s, loyalty: { ...s.loyalty, minRedeemPoints: Number(e.target.value) } })} /></Field>
              <Field label="Max % of bill payable with points"><Input type="number" min={0} max={100} value={s.loyalty.maxRedeemBps / 100} onChange={(e) => setS({ ...s, loyalty: { ...s.loyalty, maxRedeemBps: Math.round(Number(e.target.value) * 100) } })} /></Field>
              <Field label="Points expire after (days)"><Input type="number" min={1} value={s.loyalty.expiryDays ?? ''} onChange={(e) => setS({ ...s, loyalty: { ...s.loyalty, expiryDays: e.target.value ? Number(e.target.value) : null } })} /></Field>
            </div>
            <Card title="Statutory payroll deductions">
              {s.statutory.map((r: any, i: number) => (
                <div key={r.code} className="grid grid-cols-[1fr_90px_auto_auto] items-center gap-3 text-sm">
                  <span>{r.label}</span>
                  <Input type="number" value={r.bps / 100} onChange={(e) => setS({ ...s, statutory: s.statutory.map((x: any, j: number) => (j === i ? { ...x, bps: Math.round(Number(e.target.value) * 100) } : x)) })} aria-label={`${r.label} %`} />
                  <label className="flex items-center gap-1 text-xs"><input type="checkbox" checked={r.verified} onChange={(e) => setS({ ...s, statutory: s.statutory.map((x: any, j: number) => (j === i ? { ...x, verified: e.target.checked } : x)) })} />Verified</label>
                  <label className="flex items-center gap-1 text-xs"><input type="checkbox" checked={r.enabled} onChange={(e) => setS({ ...s, statutory: s.statutory.map((x: any, j: number) => (j === i ? { ...x, enabled: e.target.checked } : x)) })} />Enabled</label>
                </div>
              ))}
              <p className="mt-2 text-[11px] fs-muted">Confirm rates with your accountant against current EPF/ETF rules before enabling.</p>
            </Card>
            <Button loading={save.isPending} onClick={() => doSave(['commissionBasis', 'taxBps', 'manualDiscountMaxBps', 'loyalty', 'statutory'])}>Save finance policy</Button>
          </>
        )}
        {tab === 'modules' && (
          <>
            {[['loyalty', 'Loyalty rewards'], ['sms', 'SMS notifications'], ['inventory', 'Inventory & product sales'], ['googleCalendar', 'Google Calendar sync']].map(([k, label]) => (
              <label key={k} className="flex items-center justify-between rounded-xl border fs-line p-3 text-sm"><span>{label}</span><input type="checkbox" checked={s.modules[k]} onChange={(e) => setS({ ...s, modules: { ...s.modules, [k]: e.target.checked } })} /></label>
            ))}
            <label className="flex items-center justify-between rounded-xl border border-violet-500/40 p-3 text-sm"><span>SMS test mode <span className="block text-[11px] fs-muted">Messages are logged but not sent to Text.lk</span></span><input type="checkbox" checked={s.smsTestMode} onChange={(e) => setS({ ...s, smsTestMode: e.target.checked })} /></label>
            <Button loading={save.isPending} onClick={() => doSave(['modules', 'smsTestMode'])}>Save</Button>
          </>
        )}
      </div>
    </Card>
  );
}

function Integrations() {
  const [params] = useSearchParams();
  const health = useApi<any>(['health'], '/admin/system/health');
  const cal = useApi<any>(['cal-conns'], '/admin/calendar/connections');
  const staff = useApi<any>(['staff-list'], '/admin/staff');
  const [staffId, setStaffId] = useState('');
  const connect = useAction(() => api<{ url: string }>('/admin/calendar/connect', { body: { staffId: staffId || null } }));
  const upd = useAction((b: any) => api(`/admin/calendar/connections/${b.id}`, { body: b.body }), [['cal-conns']]);
  const i = health.data?.integrations ?? {};
  const Row = ({ ok, label, hint }: { ok: boolean; label: string; hint: string }) => (
    <div className="flex items-start gap-3 py-2">{ok ? <CheckCircle2 className="h-5 w-5 text-emerald-500" /> : <XCircle className="h-5 w-5 fs-muted" />}<div><p className="text-sm font-semibold">{label}</p><p className="text-xs fs-muted">{hint}</p></div></div>
  );
  return (
    <div className="space-y-5">
      {params.get('calendar') === 'connected' && <SuccessNote>Google Calendar connected</SuccessNote>}
      {params.get('calendar') === 'error' && <ErrorNote error={new Error('Google Calendar connection failed — please try again')} />}
      <Card title="Integration status">
        <Row ok={i.sms} label="Text.lk SMS" hint="Secret TEXTLK_API_TOKEN + approved sender ID FIVESEASONS" />
        <Row ok={i.googleCalendar} label="Google Calendar OAuth" hint="Secrets GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, TOKEN_ENC_KEY" />
        <Row ok={i.turnstile} label="Cloudflare Turnstile" hint="Protects public booking from bots (TURNSTILE_SECRET)" />
        <Row ok={i.r2} label="Cloudflare R2 media" hint="Logo, gallery and receipt uploads" />
        <p className="mt-2 text-[11px] fs-muted">Card payment gateways stay disabled until merchant credentials are supplied. Card payments are recorded manually by slip reference.</p>
      </Card>
      <Card title={<span className="flex items-center gap-2"><CalendarDays className="h-4 w-4" />Google Calendar</span>}>
        <div className="space-y-3">
          {(cal.data?.connections ?? []).map((c: any) => (
            <div key={c.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border fs-line p-3 text-sm">
              <span><b>{c.staff_name ?? 'Salon calendar'}</b> <span className="text-xs fs-muted">· {c.account_email ?? c.google_calendar_id} {c.last_sync_at && `· synced ${fmtDateTime(c.last_sync_at)}`}</span>{c.last_error && <span className="block text-xs text-red-500">{c.last_error}</span>}</span>
              <span className="flex items-center gap-2">
                <Badge tone={c.status === 'connected' ? 'green' : c.status === 'error' ? 'red' : 'gray'}>{c.status}</Badge>
                {c.staff_id && c.status !== 'disconnected' && <label className="flex items-center gap-1 text-xs"><input type="checkbox" checked={!!c.import_busy} onChange={(e) => upd.mutate({ id: c.id, body: { importBusy: e.target.checked } })} />Block busy times</label>}
                {c.status !== 'disconnected' && <Button size="sm" variant="ghost" onClick={() => upd.mutate({ id: c.id, body: { disconnect: true } })}>Disconnect</Button>}
              </span>
            </div>
          ))}
          <div className="flex flex-wrap gap-2">
            <Select value={staffId} onChange={(e) => setStaffId(e.target.value)} className="w-56" aria-label="Calendar owner"><option value="">Salon calendar</option>{(staff.data?.staff ?? []).map((s: any) => <option key={s.id} value={s.id}>{s.display_name}’s calendar</option>)}</Select>
            <Button loading={connect.isPending} onClick={async () => { try { const r = await connect.mutateAsync(undefined); window.location.href = r.url; } catch { /* shown */ } }}>Connect Google Calendar</Button>
          </div>
          <ErrorNote error={connect.error} />
          <p className="text-[11px] fs-muted">The salon database stays the source of truth. Only service names, stylist and time are sent to Google — never client phone numbers or notes.</p>
        </div>
      </Card>
    </div>
  );
}

function Security() {
  const me = useMe();
  const [f, setF] = useState({ currentPassword: '', newPassword: '' });
  const [msg, setMsg] = useState<string | null>(null);
  const change = useAction(() => api('/auth/change-password', { body: f }));
  return (
    <Card title={<span className="flex items-center gap-2"><ShieldCheck className="h-4 w-4" />Change password · {me.name}</span>}>
      <div className="max-w-sm space-y-3">
        <Field label="Current password"><Input type="password" autoComplete="current-password" value={f.currentPassword} onChange={(e) => setF({ ...f, currentPassword: e.target.value })} /></Field>
        <Field label="New password" hint="10+ characters with letters and numbers. Other sessions are signed out."><Input type="password" autoComplete="new-password" value={f.newPassword} onChange={(e) => setF({ ...f, newPassword: e.target.value })} /></Field>
        {msg && <SuccessNote>{msg}</SuccessNote>}
        <ErrorNote error={change.error} />
        <Button loading={change.isPending} onClick={async () => { try { await change.mutateAsync(undefined); setMsg('Password changed'); setF({ currentPassword: '', newPassword: '' }); } catch { /* shown */ } }}>Update password</Button>
      </div>
    </Card>
  );
}
