import React, { useEffect, useRef, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { motion, useInView, useMotionValue, animate } from 'framer-motion';
import { AlertTriangle, CheckCircle2, Inbox, Loader2, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { STATUS_META, AdminApiError } from './lib';

export const Card: React.FC<Omit<React.HTMLAttributes<HTMLDivElement>, 'title'> & { title?: React.ReactNode; action?: React.ReactNode; pad?: boolean }> = ({ title, action, pad = true, className, children, ...rest }) => (
  <section className={cn('fs-card rounded-2xl', className)} {...rest}>
    {(title || action) && (
      <header className="flex items-center justify-between gap-3 px-4 pt-4 pb-1 sm:px-6 sm:pt-5">
        <h2 className="text-[15px] font-bold tracking-tight text-[var(--brown,var(--text))]">{title}</h2>
        {action}
      </header>
    )}
    <div className={cn(pad && 'p-4 sm:p-6')}>{children}</div>
  </section>
);

type BtnVariant = 'gold' | 'ghost' | 'outline' | 'danger' | 'green';
export const Button = React.forwardRef<HTMLButtonElement, React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: BtnVariant; loading?: boolean; size?: 'sm' | 'md' }>(
  ({ variant = 'gold', loading, size = 'md', className, children, disabled, ...rest }, ref) => (
    <button
      ref={ref}
      disabled={disabled || loading}
      className={cn(
        'inline-flex items-center justify-center gap-2 rounded-xl font-semibold transition-all duration-200 active:scale-[0.97] disabled:opacity-50 disabled:pointer-events-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--gold)]',
        size === 'sm' ? 'h-9 px-3 text-xs' : 'h-11 px-4 text-sm',
        variant === 'gold' && 'fs-gold-btn text-[#14110b] shadow-[0_6px_20px_-8px_rgba(212,175,95,0.8)] hover:brightness-110',
        variant === 'green' && 'bg-emerald-600 text-white hover:bg-emerald-500',
        variant === 'outline' && 'border fs-line hover:border-[var(--gold)] hover:text-[var(--gold)]',
        variant === 'ghost' && 'hover:bg-[var(--hover)]',
        variant === 'danger' && 'bg-red-600/90 text-white hover:bg-red-600',
        className
      )}
      {...rest}
    >
      {loading && <Loader2 className="h-4 w-4 animate-spin" />}
      {children}
    </button>
  )
);
Button.displayName = 'Button';

export const Field: React.FC<{ label: string; hint?: string; error?: string; children: React.ReactNode; className?: string }> = ({ label, hint, error, children, className }) => (
  <label className={cn('block space-y-1.5', className)}>
    <span className="text-[11px] font-semibold uppercase tracking-[0.14em] fs-muted">{label}</span>
    {children}
    {hint && !error && <span className="block text-[11px] fs-muted">{hint}</span>}
    {error && <span className="block text-[11px] text-red-500">{error}</span>}
  </label>
);

export const Input = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(({ className, ...rest }, ref) => (
  <input ref={ref} className={cn('fs-input h-11 w-full rounded-xl px-3.5 text-sm', className)} {...rest} />
));
Input.displayName = 'Input';

export const Select: React.FC<React.SelectHTMLAttributes<HTMLSelectElement>> = ({ className, children, ...rest }) => (
  <select className={cn('fs-input h-11 w-full rounded-xl px-3 text-sm', className)} {...rest}>
    {children}
  </select>
);

export const Textarea: React.FC<React.TextareaHTMLAttributes<HTMLTextAreaElement>> = ({ className, ...rest }) => <textarea className={cn('fs-input w-full rounded-xl p-3 text-sm', className)} {...rest} />;

const TONES: Record<string, string> = {
  gold: 'bg-[var(--gold-soft)] text-[var(--gold)]',
  green: 'bg-emerald-500/15 text-emerald-600',
  red: 'bg-red-500/15 text-red-600',
  amber: 'bg-amber-500/15 text-amber-600',
  blue: 'bg-sky-500/15 text-sky-600',
  violet: 'bg-violet-500/15 text-violet-600',
  pink: 'bg-pink-500/15 text-pink-600',
  indigo: 'bg-indigo-500/15 text-indigo-600',
  teal: 'bg-teal-500/15 text-teal-600',
  gray: 'bg-zinc-500/15 fs-muted',
};
export const Badge: React.FC<{ tone?: string; children: React.ReactNode; className?: string }> = ({ tone = 'gray', children, className }) => (
  <span className={cn('inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-0.5 text-[11px] font-semibold', TONES[tone] ?? TONES.gray, className)}>{children}</span>
);
export const StatusBadge: React.FC<{ status: string }> = ({ status }) => {
  const m = STATUS_META[status] ?? { label: status, tone: 'gray' };
  return <Badge tone={m.tone}>{m.label}</Badge>;
};

/** Animated number that counts up when it scrolls into view. */
export const CountUp: React.FC<{ value: number; format?: (n: number) => string }> = ({ value, format = (n) => Math.round(n).toLocaleString() }) => {
  const ref = useRef<HTMLSpanElement>(null);
  const inView = useInView(ref, { once: true });
  const mv = useMotionValue(0);
  const [text, setText] = useState(format(0));
  useEffect(() => {
    if (!inView) return;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduce) {
      setText(format(value));
      return;
    }
    const c = animate(mv, value, { duration: 1.1, ease: [0.22, 1, 0.36, 1], onUpdate: (v) => setText(format(v)) });
    return () => c.stop();
  }, [inView, value]); // eslint-disable-line react-hooks/exhaustive-deps
  return <span ref={ref}>{text}</span>;
};

const KPI_TONES = ['indigo', 'green', 'gold', 'pink', 'blue', 'violet', 'teal', 'amber', 'red'] as const;
export type Tone = (typeof KPI_TONES)[number];
let kpiCursor = 0;
export const Kpi: React.FC<{ label: string; value: number; format?: (n: number) => string; icon?: React.ReactNode; sub?: React.ReactNode; tone?: Tone; delay?: number }> = ({ label, value, format, icon, sub, tone, delay = 0 }) => {
  const [t] = useState<Tone>(() => tone ?? KPI_TONES[kpiCursor++ % KPI_TONES.length]);
  return (
    <motion.div
      initial={{ opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.5, delay, ease: [0.22, 1, 0.36, 1] }}
      whileHover={{ y: -4 }}
      className={cn('fs-card group relative overflow-hidden p-5', `fs-tone-${t}`)}
    >
      <div className="absolute -right-8 -top-8 h-24 w-24 rounded-full opacity-20 blur-2xl transition-opacity group-hover:opacity-40" style={{ background: 'var(--tone)' }} />
      <div className="relative flex items-start justify-between gap-2">
        {icon && <span className="fs-kpi-icon grid h-10 w-10 place-items-center rounded-2xl">{icon}</span>}
      </div>
      <p className="relative mt-3 text-xs font-medium fs-muted">{label}</p>
      <p className="relative mt-1 text-2xl font-extrabold tabular-nums tracking-tight text-[var(--brown,var(--text))]">
        <CountUp value={value} format={format} />
      </p>
      {sub && <div className="relative mt-1 text-[11px] fs-muted">{sub}</div>}
    </motion.div>
  );
};

export const Skeleton: React.FC<{ className?: string }> = ({ className }) => <div className={cn('fs-skeleton rounded-xl', className)} />;

export const Empty: React.FC<{ title: string; hint?: string; action?: React.ReactNode; icon?: React.ReactNode }> = ({ title, hint, action, icon }) => (
  <div className="flex flex-col items-center justify-center gap-2 py-12 text-center">
    <div className="grid h-12 w-12 place-items-center rounded-2xl bg-[var(--gold-soft)] text-[var(--gold)]">{icon ?? <Inbox className="h-5 w-5" />}</div>
    <p className="text-sm font-semibold">{title}</p>
    {hint && <p className="max-w-sm text-xs fs-muted">{hint}</p>}
    {action}
  </div>
);

export const ErrorNote: React.FC<{ error: unknown }> = ({ error }) => {
  if (!error) return null;
  const e = error as AdminApiError;
  return (
    <div role="alert" className="flex items-start gap-2 rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-500">
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
      <div>
        <p className="font-semibold">{e.message ?? 'Something went wrong'}</p>
        {e.details?.length ? <ul className="mt-1 list-disc pl-4">{e.details.map((d, i) => <li key={i}>{d.path ? `${d.path}: ` : ''}{d.message}</li>)}</ul> : null}
      </div>
    </div>
  );
};

export const SuccessNote: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <motion.div initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} className="flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs text-emerald-500" role="status">
    <CheckCircle2 className="h-4 w-4" />
    {children}
  </motion.div>
);

export const Drawer: React.FC<{ open: boolean; onOpenChange: (o: boolean) => void; title: string; children: React.ReactNode; wide?: boolean; footer?: React.ReactNode }> = ({ open, onOpenChange, title, children, wide, footer }) => (
  <Dialog.Root open={open} onOpenChange={onOpenChange}>
    <Dialog.Portal>
      <Dialog.Overlay className="fs-overlay fixed inset-0 z-50 bg-black/50 backdrop-blur-sm" />
      <Dialog.Content className={cn('fs-admin-portal fs-drawer fixed inset-y-0 right-0 z-50 flex w-full flex-col shadow-2xl', wide ? 'max-w-2xl' : 'max-w-md')}>
        <div className="flex items-center justify-between border-b fs-line px-5 py-4">
          <Dialog.Title className="text-base font-semibold">{title}</Dialog.Title>
          <Dialog.Close className="rounded-lg p-1.5 hover:bg-[var(--hover)]" aria-label="Close">
            <X className="h-4 w-4" />
          </Dialog.Close>
        </div>
        <Dialog.Description className="sr-only">{title}</Dialog.Description>
        <div className="flex-1 overflow-y-auto p-5">{children}</div>
        {footer && <div className="border-t fs-line p-4">{footer}</div>}
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>
);

export const Modal: React.FC<{ open: boolean; onOpenChange: (o: boolean) => void; title: string; children: React.ReactNode }> = ({ open, onOpenChange, title, children }) => (
  <Dialog.Root open={open} onOpenChange={onOpenChange}>
    <Dialog.Portal>
      <Dialog.Overlay className="fs-overlay fixed inset-0 z-50 bg-black/50 backdrop-blur-sm" />
      <Dialog.Content className="fs-admin-portal fs-modal fixed left-1/2 top-1/2 z-50 w-[calc(100%-2rem)] max-w-lg -translate-x-1/2 -translate-y-1/2 rounded-2xl p-5 shadow-2xl">
        <div className="mb-4 flex items-center justify-between">
          <Dialog.Title className="text-base font-semibold">{title}</Dialog.Title>
          <Dialog.Close className="rounded-lg p-1.5 hover:bg-[var(--hover)]" aria-label="Close">
            <X className="h-4 w-4" />
          </Dialog.Close>
        </div>
        <Dialog.Description className="sr-only">{title}</Dialog.Description>
        {children}
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>
);

export interface Column<T> {
  key: string;
  header: string;
  render: (row: T) => React.ReactNode;
  className?: string;
  align?: 'right';
}
export function Table<T>({ columns, rows, rowKey, onRowClick, empty }: { columns: Column<T>[]; rows: T[]; rowKey: (r: T) => string; onRowClick?: (r: T) => void; empty?: React.ReactNode }) {
  if (!rows.length) return <>{empty ?? <Empty title="Nothing here yet" />}</>;
  return (
    <div className="-mx-4 overflow-x-auto sm:-mx-5">
      <table className="w-full min-w-[640px] text-sm">
        <thead>
          <tr className="border-b fs-line">
            {columns.map((c) => (
              <th key={c.key} scope="col" className={cn('px-5 py-2.5 text-left text-[11px] font-semibold uppercase tracking-[0.12em] fs-muted', c.align === 'right' && 'text-right', c.className)}>
                {c.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr
              key={rowKey(r)}
              onClick={onRowClick ? () => onRowClick(r) : undefined}
              onKeyDown={onRowClick ? (e) => e.key === 'Enter' && onRowClick(r) : undefined}
              tabIndex={onRowClick ? 0 : undefined}
              className={cn('border-b fs-line last:border-0 transition-colors', onRowClick && 'cursor-pointer hover:bg-[var(--hover)] focus:bg-[var(--hover)] focus:outline-none')}
            >
              {columns.map((c) => (
                <td key={c.key} className={cn('px-5 py-3 align-middle', c.align === 'right' && 'text-right tabular-nums', c.className)}>
                  {c.render(r)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export const Tabs: React.FC<{ value: string; onChange: (v: string) => void; items: Array<{ value: string; label: string }> }> = ({ value, onChange, items }) => (
  <div role="tablist" className="fs-tabs fs-noscroll inline-flex max-w-full gap-1 overflow-x-auto rounded-xl p-1">
    {items.map((i) => (
      <button key={i.value} role="tab" aria-selected={value === i.value} onClick={() => onChange(i.value)} className={cn('relative shrink-0 whitespace-nowrap rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors', value === i.value ? 'text-[#14110b]' : 'fs-muted hover:text-[var(--text)]')}>
        {value === i.value && <motion.span layoutId="fs-tab-pill" className="fs-gold-btn absolute inset-0 rounded-lg" transition={{ type: 'spring', stiffness: 400, damping: 32 }} />}
        <span className="relative">{i.label}</span>
      </button>
    ))}
  </div>
);

export const PageHeader: React.FC<{ title: string; subtitle?: string; actions?: React.ReactNode }> = ({ title, subtitle, actions }) => (
  <div className="mb-5 flex flex-col gap-3 sm:mb-6 sm:flex-row sm:flex-wrap sm:items-end sm:justify-between sm:gap-4">
    <div className="min-w-0">
      <motion.h1 initial={{ opacity: 0, x: -8 }} animate={{ opacity: 1, x: 0 }} className="fs-title text-2xl font-extrabold tracking-tight sm:text-3xl">
        {title}
      </motion.h1>
      {subtitle && <p className="mt-1 text-sm fs-muted">{subtitle}</p>}
    </div>
    {actions && <div className="flex min-w-0 flex-wrap items-center gap-2">{actions}</div>}
  </div>
);

export const MoneyInput: React.FC<{ value: string; onChange: (v: string) => void; id?: string; placeholder?: string; autoFocus?: boolean }> = ({ value, onChange, ...rest }) => (
  <div className="relative">
    <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-xs fs-muted">Rs.</span>
    <Input inputMode="decimal" value={value} onChange={(e) => onChange(e.target.value.replace(/[^\d.]/g, ''))} className="pl-10 tabular-nums" {...rest} />
  </div>
);
