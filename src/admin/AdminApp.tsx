import React, { Suspense, lazy, useCallback, useEffect, useMemo, useState } from 'react';
import { NavLink, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { useQueryClient } from '@tanstack/react-query';
import {
  BarChart3, BookOpen, Boxes, CalendarDays, ChevronLeft, Command, Crown, Globe, HandCoins, LayoutDashboard, LogOut, Menu, MessageSquare, Moon, Receipt, ScrollText, Search, Settings, ShoppingBag, Sparkles, Sun, Users, Wallet, UserCog, Gift, X,
} from 'lucide-react';
import { api, MeContext, setCsrf, can, type Me, AdminApiError } from './lib';
import { Button, Field, Input, ErrorNote, Skeleton } from './ui';
import { cn } from '@/lib/utils';

const Dashboard = lazy(() => import('./pages/Dashboard'));
const CalendarPage = lazy(() => import('./pages/CalendarPage'));
const Pos = lazy(() => import('./pages/Pos'));
const Invoices = lazy(() => import('./pages/Invoices'));
const Customers = lazy(() => import('./pages/Customers'));
const Team = lazy(() => import('./pages/Team'));
const Catalog = lazy(() => import('./pages/Catalog'));
const Commission = lazy(() => import('./pages/Commission'));
const Payroll = lazy(() => import('./pages/Payroll'));
const Accounting = lazy(() => import('./pages/Accounting'));
const Loyalty = lazy(() => import('./pages/Loyalty'));
const Messaging = lazy(() => import('./pages/Messaging'));
const Website = lazy(() => import('./pages/Website'));
const SettingsPage = lazy(() => import('./pages/SettingsPage'));
const Audit = lazy(() => import('./pages/Audit'));
const Inventory = lazy(() => import('./pages/Inventory'));

export interface NavItem {
  to: string;
  label: string;
  si: string;
  icon: React.ElementType;
  perms: string[];
  group: string;
  module?: keyof Me['modules'];
  el: React.ReactNode;
}

export const NAV: NavItem[] = [
  { to: 'dashboard', label: 'Dashboard', si: 'උපකරණ පුවරුව', icon: LayoutDashboard, perms: ['dashboard.view'], group: 'Operate', el: <Dashboard /> },
  { to: 'calendar', label: 'Calendar', si: 'දින දර්ශනය', icon: CalendarDays, perms: ['appointments.view_all'], group: 'Operate', el: <CalendarPage /> },
  { to: 'pos', label: 'POS Checkout', si: 'බිල්පත්', icon: ShoppingBag, perms: ['pos.checkout'], group: 'Operate', el: <Pos /> },
  { to: 'invoices', label: 'Invoices', si: 'ඉන්වොයිස්', icon: Receipt, perms: ['pos.checkout', 'finance.view'], group: 'Operate', el: <Invoices /> },
  { to: 'customers', label: 'Customers', si: 'පාරිභෝගිකයින්', icon: Users, perms: ['customers.view'], group: 'Operate', el: <Customers /> },
  { to: 'loyalty', label: 'Loyalty', si: 'ලෝයල්ටි', icon: Gift, perms: ['loyalty.adjust', 'pos.checkout'], group: 'Operate', module: 'loyalty', el: <Loyalty /> },
  { to: 'team', label: 'Team & Shifts', si: 'කාර්ය මණ්ඩලය', icon: UserCog, perms: ['staff.manage'], group: 'Manage', el: <Team /> },
  { to: 'services', label: 'Services & Pricing', si: 'සේවා සහ මිල', icon: Sparkles, perms: ['catalog.manage', 'pricing.manage'], group: 'Manage', el: <Catalog /> },
  { to: 'inventory', label: 'Inventory', si: 'තොග', icon: Boxes, perms: ['inventory.manage'], group: 'Manage', module: 'inventory', el: <Inventory /> },
  { to: 'commission', label: 'Commission', si: 'කොමිස්', icon: HandCoins, perms: ['commission.manage', 'commission.approve'], group: 'Finance', el: <Commission /> },
  { to: 'payroll', label: 'Payroll', si: 'වැටුප්', icon: Wallet, perms: ['payroll.manage', 'payroll.approve'], group: 'Finance', el: <Payroll /> },
  { to: 'accounting', label: 'Accounting', si: 'ගිණුම්', icon: BarChart3, perms: ['accounting.view', 'expenses.manage'], group: 'Finance', el: <Accounting /> },
  { to: 'sms', label: 'SMS', si: 'SMS', icon: MessageSquare, perms: ['sms.manage'], group: 'System', el: <Messaging /> },
  { to: 'website', label: 'Website CMS', si: 'වෙබ් අඩවිය', icon: Globe, perms: ['cms.manage'], group: 'System', el: <Website /> },
  { to: 'settings', label: 'Settings', si: 'සැකසුම්', icon: Settings, perms: ['settings.manage', 'users.manage'], group: 'System', el: <SettingsPage /> },
  { to: 'audit', label: 'Audit Log', si: 'විගණන', icon: ScrollText, perms: ['audit.view'], group: 'System', el: <Audit /> },
];

function useTheme() {
  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    try {
      return (localStorage.getItem('fs_admin_theme_v2') as 'dark' | 'light') || 'light';
    } catch {
      return 'light';
    }
  });
  useEffect(() => {
    document.documentElement.dataset.fsTheme = theme;
    try {
      localStorage.setItem('fs_admin_theme_v2', theme);
    } catch {
      /* ignore */
    }
    return () => {
      delete document.documentElement.dataset.fsTheme;
    };
  }, [theme]);
  return [theme, () => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))] as const;
}

export const LoginScreen: React.FC<{ onDone: () => void }> = ({ onDone }) => {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  return (
    <div className="relative grid min-h-screen place-items-center overflow-hidden px-4">
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top,rgba(212,175,95,0.18),transparent_60%)]" />
      <motion.form
        initial={{ opacity: 0, y: 24, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1] }}
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError(null);
          try {
            await api('/auth/login', { body: { email, password } });
            onDone();
          } catch (err) {
            setError(err);
          } finally {
            setBusy(false);
          }
        }}
        className="fs-card relative w-full max-w-sm space-y-5 rounded-3xl p-8 shadow-2xl"
      >
        <div className="text-center">
          <motion.img src="/images/brand/logo-five-season.webp" alt="" className="mx-auto h-20 w-20 object-contain" initial={{ rotate: -8, opacity: 0 }} animate={{ rotate: 0, opacity: 1 }} transition={{ delay: 0.2, duration: 0.8 }} />
          <h1 className="mt-3 font-editorial text-3xl font-semibold"><span className="fs-gold-text">Five Seasons</span> ERP</h1>
          <p className="mt-1 text-xs fs-muted">Staff sign in · කාර්ය මණ්ඩල පිවිසුම</p>
        </div>
        <Field label="Username or email">
          <Input type="text" autoCapitalize="none" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </Field>
        <Field label="Password">
          <Input type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
        </Field>
        <ErrorNote error={error} />
        <Button type="submit" className="w-full" loading={busy}>
          Sign in
        </Button>
        <p className="text-center text-[11px] fs-muted">Sessions expire after 12 hours. Every action is audit-logged.</p>
      </motion.form>
    </div>
  );
};

const CommandPalette: React.FC<{ open: boolean; onClose: () => void; items: NavItem[] }> = ({ open, onClose, items }) => {
  const [q, setQ] = useState('');
  const [idx, setIdx] = useState(0);
  const navigate = useNavigate();
  const actions = useMemo(() => {
    const base = [
      ...items.map((i) => ({ id: i.to, label: i.label, hint: i.si, run: () => navigate(`/admin/${i.to}`) })),
      { id: 'new-booking', label: 'New walk-in / phone booking', hint: 'Calendar', run: () => navigate('/admin/calendar?new=1') },
      { id: 'site', label: 'Open public website', hint: 'fiveseasons', run: () => window.open('/', '_blank') },
      { id: 'staff', label: 'Open staff mobile portal', hint: '/staff', run: () => navigate('/staff') },
    ];
    const s = q.trim().toLowerCase();
    return s ? base.filter((a) => `${a.label} ${a.hint}`.toLowerCase().includes(s)) : base;
  }, [items, q, navigate]);
  useEffect(() => {
    if (open) {
      setQ('');
      setIdx(0);
    }
  }, [open]);
  return (
    <AnimatePresence>
      {open && (
        <motion.div className="fixed inset-0 z-[60] flex items-start justify-center bg-black/50 px-4 pt-[12vh] backdrop-blur-sm" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose}>
          <motion.div role="dialog" aria-label="Command palette" initial={{ y: -12, scale: 0.98 }} animate={{ y: 0, scale: 1 }} exit={{ y: -12, opacity: 0 }} className="fs-card w-full max-w-lg overflow-hidden rounded-2xl shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center gap-2 border-b fs-line px-4">
              <Search className="h-4 w-4 fs-muted" />
              <input
                autoFocus
                value={q}
                onChange={(e) => {
                  setQ(e.target.value);
                  setIdx(0);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'ArrowDown') setIdx((i) => Math.min(i + 1, actions.length - 1));
                  if (e.key === 'ArrowUp') setIdx((i) => Math.max(i - 1, 0));
                  if (e.key === 'Enter' && actions[idx]) {
                    actions[idx].run();
                    onClose();
                  }
                  if (e.key === 'Escape') onClose();
                }}
                placeholder="Jump to… (Dashboard, POS, Payroll…)"
                aria-label="Search commands"
                className="h-12 flex-1 bg-transparent text-sm outline-none"
              />
              <kbd className="rounded border fs-line px-1.5 text-[10px] fs-muted">ESC</kbd>
            </div>
            <ul className="fs-scroll max-h-80 overflow-y-auto p-2" role="listbox">
              {actions.map((a, i) => (
                <li key={a.id} role="option" aria-selected={i === idx}>
                  <button
                    onMouseEnter={() => setIdx(i)}
                    onClick={() => {
                      a.run();
                      onClose();
                    }}
                    className={cn('flex w-full items-center justify-between rounded-lg px-3 py-2.5 text-left text-sm', i === idx && 'bg-[var(--gold-soft)] text-[var(--gold)]')}
                  >
                    <span>{a.label}</span>
                    <span className="text-[11px] fs-muted">{a.hint}</span>
                  </button>
                </li>
              ))}
              {!actions.length && <li className="px-3 py-6 text-center text-xs fs-muted">No matches</li>}
            </ul>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};

const PageFallback = () => (
  <div className="space-y-4">
    <Skeleton className="h-10 w-64" />
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      {[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-28" />)}
    </div>
    <Skeleton className="h-80" />
  </div>
);

const Shell: React.FC<{ me: Me; onLogout: () => void }> = ({ me, onLogout }) => {
  const [theme, toggleTheme] = useTheme();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();
  const items = NAV.filter((n) => can(me, ...n.perms) && (!n.module || me.modules[n.module]));
  const groups = [...new Set(items.map((i) => i.group))];

  useEffect(() => setMobileOpen(false), [location.pathname]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((o) => !o);
      }
      if (e.altKey && /^[1-9]$/.test(e.key)) {
        const target = items[Number(e.key) - 1];
        if (target) navigate(`/admin/${target.to}`);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [items, navigate]);

  const sidebar = (
    <nav aria-label="ERP navigation" className="flex h-full flex-col">
      <div className="flex items-center gap-3 px-4 py-5">
        <img src="/images/brand/logo-five-season.webp" alt="" className="h-10 w-10 shrink-0 object-contain" />
        {!collapsed && (
          <div className="leading-tight">
            <p className="text-lg font-extrabold tracking-tight"><span className="text-[#d9571a]">Five</span> <span className="text-[#5a2a16]">Seasons</span></p>
            <p className="text-[10px] uppercase tracking-[0.2em] fs-muted">Salon ERP</p>
          </div>
        )}
      </div>
      <div className="fs-scroll flex-1 space-y-5 overflow-y-auto px-3 pb-6">
        {groups.map((g) => (
          <div key={g}>
            {!collapsed && <p className="px-3 pb-1.5 text-[10px] font-bold uppercase tracking-[0.2em] fs-muted">{g}</p>}
            <ul className="space-y-0.5">
              {items.filter((i) => i.group === g).map((i) => (
                <li key={i.to}>
                  <NavLink to={`/admin/${i.to}`} title={collapsed ? i.label : undefined} className="fs-sidebar-link group flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-colors hover:bg-[var(--hover)]">
                    <i.icon className="h-[18px] w-[18px] shrink-0 transition-transform group-hover:scale-110" />
                    {!collapsed && <span className="truncate">{i.label}</span>}
                  </NavLink>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      <div className="border-t fs-line p-3">
        <button onClick={onLogout} className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm fs-muted hover:bg-[var(--hover)] hover:text-red-500">
          <LogOut className="h-[18px] w-[18px]" />
          {!collapsed && 'Sign out'}
        </button>
      </div>
    </nav>
  );

  const current = items.find((i) => location.pathname.startsWith(`/admin/${i.to}`));
  const bottom = items.filter((i) => ['dashboard', 'calendar', 'pos', 'customers'].includes(i.to));

  return (
    <div className="fs-admin relative min-h-screen lg:p-5">
      <div className="fs-shell-bg fs-no-print" aria-hidden="true">
        <motion.span style={{ width: 620, height: 620, left: -260, bottom: -300 }} animate={{ rotate: 360 }} transition={{ duration: 120, repeat: Infinity, ease: 'linear' }} />
        <motion.span style={{ width: 520, height: 520, right: '18%', top: -380 }} animate={{ y: [0, 30, 0] }} transition={{ duration: 14, repeat: Infinity }} />
        <motion.span style={{ width: 380, height: 380, right: -160, top: '45%' }} animate={{ y: [0, -24, 0] }} transition={{ duration: 11, repeat: Infinity }} />
      </div>
      <div className="fs-frame relative z-10 flex min-h-screen overflow-hidden lg:min-h-[calc(100vh-2.5rem)] lg:rounded-[40px] lg:shadow-[0_40px_80px_-30px_rgba(0,0,0,0.6)]">
      <a href="#erp-main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[70] focus:rounded-lg focus:bg-[var(--gold)] focus:px-3 focus:py-2 focus:text-black">Skip to content</a>
      <aside className={cn('fs-no-print sticky top-0 hidden h-screen shrink-0 bg-white/95 transition-[width] duration-300 lg:block lg:h-[calc(100vh-2.5rem)]', collapsed ? 'w-[84px]' : 'w-64')}>{sidebar}</aside>
      <AnimatePresence>
        {mobileOpen && (
          <>
            <motion.div className="fixed inset-0 z-40 bg-black/50 lg:hidden" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setMobileOpen(false)} />
            <motion.aside className="fs-card fixed inset-y-0 left-0 z-50 w-72 rounded-none lg:hidden" initial={{ x: -300 }} animate={{ x: 0 }} exit={{ x: -300 }} transition={{ type: 'spring', stiffness: 320, damping: 34 }}>
              <button onClick={() => setMobileOpen(false)} className="absolute right-3 top-5 rounded-lg p-1.5 hover:bg-[var(--hover)]" aria-label="Close menu">
                <X className="h-4 w-4" />
              </button>
              {sidebar}
            </motion.aside>
          </>
        )}
      </AnimatePresence>

      <div className="flex min-w-0 flex-1 flex-col lg:max-h-[calc(100vh-2.5rem)]">
        <header className="fs-no-print sticky top-0 z-30 flex h-16 items-center gap-2 sm:h-20 sm:gap-3 bg-[#efe4dc]/70 px-4 backdrop-blur-xl sm:px-8">
          <button className="rounded-lg p-2 hover:bg-[var(--hover)] lg:hidden" onClick={() => setMobileOpen(true)} aria-label="Open menu">
            <Menu className="h-5 w-5" />
          </button>
          <button className="hidden rounded-lg p-2 hover:bg-[var(--hover)] lg:block" onClick={() => setCollapsed((c) => !c)} aria-label="Collapse sidebar">
            <ChevronLeft className={cn('h-5 w-5 transition-transform', collapsed && 'rotate-180')} />
          </button>
          <div className="min-w-0 flex-1">
            <p className="truncate text-xs fs-muted">
              {current?.group ?? 'ERP'} <span className="mx-1">/</span> <span className="text-[var(--text)]">{current?.label}</span> <span className="ml-1 hidden sm:inline">· {current?.si}</span>
            </p>
          </div>
          <button onClick={() => setPaletteOpen(true)} className="fs-input hidden h-9 items-center gap-2 rounded-xl px-3 text-xs fs-muted sm:flex" aria-label="Open command palette">
            <Search className="h-3.5 w-3.5" /> Search
            <kbd className="ml-4 flex items-center gap-0.5 rounded border fs-line px-1 text-[10px]"><Command className="h-3 w-3" />K</kbd>
          </button>
          <button onClick={toggleTheme} className="rounded-lg p-2 hover:bg-[var(--hover)]" aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}>
            <motion.span key={theme} initial={{ rotate: -90, opacity: 0 }} animate={{ rotate: 0, opacity: 1 }} className="block">
              {theme === 'dark' ? <Sun className="h-5 w-5" /> : <Moon className="h-5 w-5" />}
            </motion.span>
          </button>
          <div className="flex items-center gap-2 rounded-xl px-2 py-1">
            <div className="fs-gold-btn grid h-8 w-8 place-items-center rounded-full text-xs font-bold text-black">{me.name.slice(0, 1)}</div>
            <div className="hidden leading-tight md:block">
              <p className="text-xs font-semibold">{me.name}</p>
              <p className="text-[10px] capitalize fs-muted">{me.roles.join(', ')}</p>
            </div>
            {me.roles.includes('owner') && <Crown className="hidden h-4 w-4 text-[var(--gold)] md:block" />}
          </div>
        </header>

        <main id="erp-main" className="fs-scroll flex-1 overflow-y-auto px-4 pb-24 pt-2 sm:px-8 lg:max-h-[calc(100vh-7.5rem)] lg:pb-10">
          <motion.div key={location.pathname.split('/')[2]} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}>
            <Suspense fallback={<PageFallback />}>
              <Routes>
                {items.map((i) => (
                  <Route key={i.to} path={`${i.to}/*`} element={i.el} />
                ))}
                <Route path="*" element={<Navigate to={items[0] ? `/admin/${items[0].to}` : '/staff'} replace />} />
              </Routes>
            </Suspense>
          </motion.div>
        </main>

        <nav aria-label="Quick navigation" className="fs-no-print fixed inset-x-3 bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-30 grid grid-cols-5 rounded-[28px] border border-white/70 bg-white/85 shadow-2xl backdrop-blur-xl lg:hidden">
          {bottom.map((i) => (
            <NavLink key={i.to} to={`/admin/${i.to}`} className={({ isActive }) => cn('flex flex-col items-center gap-0.5 py-2.5 text-[10px] font-semibold', isActive ? 'text-[var(--gold)]' : 'fs-muted')}>
              <i.icon className="h-5 w-5" />
              {i.label.split(' ')[0]}
            </NavLink>
          ))}
          <button onClick={() => setMobileOpen(true)} className="flex flex-col items-center gap-0.5 py-2.5 text-[10px] font-semibold fs-muted">
            <BookOpen className="h-5 w-5" />
            More
          </button>
        </nav>
      </div>
      </div>
      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} items={items} />
    </div>
  );
};

export const AdminApp: React.FC = () => {
  const [me, setMe] = useState<Me | null | undefined>(undefined);
  const qc = useQueryClient();
  const navigate = useNavigate();
  useTheme();
  const load = useCallback(async () => {
    try {
      const m = await api<Me>('/auth/me');
      setCsrf(m.csrf);
      setMe(m);
    } catch (err) {
      if (err instanceof AdminApiError && err.status === 401) setMe(null);
      else setMe(null);
    }
  }, []);
  useEffect(() => {
    void load();
    const onUnauthorized = () => setMe(null);
    window.addEventListener('fs:unauthorized', onUnauthorized);
    return () => window.removeEventListener('fs:unauthorized', onUnauthorized);
  }, [load]);

  if (me === undefined)
    return (
      <div className="fs-admin grid min-h-screen place-items-center">
        <motion.img src="/images/brand/logo-five-season.webp" alt="Loading" className="h-16 w-16" animate={{ scale: [1, 1.08, 1], opacity: [0.6, 1, 0.6] }} transition={{ repeat: Infinity, duration: 1.4 }} />
      </div>
    );
  if (me === null) return <div className="fs-admin"><LoginScreen onDone={load} /></div>;
  if (me.roles.length === 1 && me.roles[0] === 'stylist') return <Navigate to="/staff" replace />;

  return (
    <MeContext.Provider value={me}>
      <Shell
        me={me}
        onLogout={async () => {
          await api('/auth/logout', { method: 'POST' }).catch(() => undefined);
          qc.clear();
          setMe(null);
          navigate('/admin');
        }}
      />
    </MeContext.Provider>
  );
};

export default AdminApp;

