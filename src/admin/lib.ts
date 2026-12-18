import { useQuery, useMutation, useQueryClient, type QueryKey } from '@tanstack/react-query';
import { createContext, useContext } from 'react';

export interface Me {
  id: string;
  name: string;
  roles: string[];
  permissions: string[];
  staffId: string | null;
  csrf: string;
  modules: { inventory: boolean; loyalty: boolean; sms: boolean; googleCalendar: boolean };
}

export class AdminApiError extends Error {
  constructor(message: string, public status: number, public code?: string, public details?: Array<{ path: string; message: string }>) {
    super(message);
  }
}

let csrf = '';
export const setCsrf = (t: string) => {
  csrf = t;
};

export const newKey = (p = 'k') => `${p}_${crypto.randomUUID()}`;

export async function api<T = any>(path: string, opts: { method?: string; body?: unknown; idempotencyKey?: string; raw?: boolean } = {}): Promise<T> {
  const method = opts.method ?? (opts.body !== undefined ? 'POST' : 'GET');
  const res = await fetch(`/api/v1${path}`, {
    method,
    credentials: 'include',
    headers: {
      ...(opts.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(method !== 'GET' ? { 'X-CSRF-Token': csrf } : {}),
      ...(opts.idempotencyKey ? { 'Idempotency-Key': opts.idempotencyKey } : {}),
    },
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  if (!res.ok) {
    const b = (await res.json().catch(() => ({}))) as { error?: string; code?: string; details?: Array<{ path: string; message: string }> };
    if (res.status === 401 && !path.startsWith('/auth/')) window.dispatchEvent(new Event('fs:unauthorized'));
    throw new AdminApiError(b.error ?? `Request failed (${res.status})`, res.status, b.code, b.details);
  }
  if (opts.raw) return res as unknown as T;
  return res.json() as Promise<T>;
}

export function useApi<T = any>(key: QueryKey, path: string | null, opts: { refetchInterval?: number; enabled?: boolean } = {}) {
  return useQuery<T>({ queryKey: key, queryFn: () => api<T>(path!), enabled: path !== null && opts.enabled !== false, refetchInterval: opts.refetchInterval, staleTime: 10_000 });
}

export function useAction<TIn = any, TOut = any>(fn: (input: TIn) => Promise<TOut>, invalidate: QueryKey[] = []) {
  const qc = useQueryClient();
  return useMutation<TOut, AdminApiError, TIn>({
    mutationFn: fn,
    onSuccess: () => invalidate.forEach((k) => qc.invalidateQueries({ queryKey: k })),
  });
}

export const MeContext = createContext<Me | null>(null);
export function useMe(): Me {
  const me = useContext(MeContext);
  if (!me) throw new Error('MeContext missing');
  return me;
}
export const can = (me: Me, ...perms: string[]) => perms.some((p) => me.permissions.includes(p));

// ── Formatting (Asia/Colombo, LKR cents) ───────────────────────────────
const TZ = 'Asia/Colombo';
export const lkr = (cents: number | null | undefined, opts: { decimals?: boolean } = {}) => {
  const v = (cents ?? 0) / 100;
  const dec = opts.decimals ?? !Number.isInteger(v);
  return `Rs. ${v.toLocaleString('en-LK', { minimumFractionDigits: dec ? 2 : 0, maximumFractionDigits: dec ? 2 : 0 })}`;
};
export const toCents = (rupees: string | number) => Math.round(Number(String(rupees).replace(/,/g, '')) * 100) || 0;
export const fmtTime = (ms: number) => new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false }).format(ms);
export const fmtDate = (ms: number) => new Intl.DateTimeFormat('en-GB', { timeZone: TZ, day: '2-digit', month: 'short', year: 'numeric' }).format(ms);
export const fmtDateTime = (ms: number) => `${fmtDate(ms)} · ${fmtTime(ms)}`;
export const todayColombo = () => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(Date.now());
export const shiftDate = (date: string, days: number) => {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};
export const colomboMs = (date: string, time: string) => Date.parse(`${date}T${time}:00+05:30`);
export const monthStart = (date: string) => `${date.slice(0, 8)}01`;
export const minutesOfDayColombo = (ms: number) => {
  const d = new Date(ms + 330 * 60_000);
  return d.getUTCHours() * 60 + d.getUTCMinutes();
};

export const STATUS_META: Record<string, { label: string; tone: string }> = {
  pending: { label: 'Pending', tone: 'amber' },
  confirmed: { label: 'Confirmed', tone: 'indigo' },
  checked_in: { label: 'Checked in', tone: 'teal' },
  in_progress: { label: 'In progress', tone: 'violet' },
  completed: { label: 'Completed', tone: 'green' },
  cancelled: { label: 'Cancelled', tone: 'gray' },
  no_show: { label: 'No show', tone: 'red' },
  paid: { label: 'Paid', tone: 'green' },
  partially_paid: { label: 'Part paid', tone: 'amber' },
  unpaid: { label: 'Unpaid', tone: 'red' },
  refunded: { label: 'Refunded', tone: 'gray' },
  partially_refunded: { label: 'Part refunded', tone: 'amber' },
  void: { label: 'Void', tone: 'gray' },
  earned: { label: 'Earned', tone: 'blue' },
  approved: { label: 'Approved', tone: 'violet' },
  reversed: { label: 'Reversed', tone: 'red' },
  draft: { label: 'Draft', tone: 'amber' },
  locked: { label: 'Locked', tone: 'gray' },
  accepted: { label: 'Accepted by gateway', tone: 'blue' },
  delivered: { label: 'Delivered', tone: 'green' },
  failed: { label: 'Failed', tone: 'red' },
  test_mode: { label: 'Test mode', tone: 'violet' },
  queued: { label: 'Queued', tone: 'amber' },
  sent: { label: 'Sent', tone: 'green' },
  skipped: { label: 'Skipped', tone: 'gray' },
};

export function downloadCsv(type: string, from: string, to: string) {
  const a = document.createElement('a');
  a.href = `/api/v1/admin/reports/export?type=${type}&from=${from}&to=${to}`;
  a.download = '';
  a.click();
}
