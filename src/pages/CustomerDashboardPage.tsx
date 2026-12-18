import React, { useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import * as Tabs from '@radix-ui/react-tabs';
import * as Switch from '@radix-ui/react-switch';
import { Calendar, FileText, LogOut, RotateCcw, Sparkles, User } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { erpApi } from '@/lib/api/client';
import { formatLkr } from '@/lib/utils';

export const CustomerDashboardPage: React.FC = () => {
  const { isAuthenticated, ready, logout } = useAuth();
  const token = isAuthenticated ? 'session' : null;
  const queryClient = useQueryClient();
  const [savedMsg, setSavedMsg] = useState<string | null>(null);

  const { data: bookings = [] } = useQuery({
    queryKey: ['customer-bookings', token],
    queryFn: () => erpApi.getCustomerBookings(),
    enabled: isAuthenticated,
  });

  const { data: loyalty } = useQuery({
    queryKey: ['customer-loyalty', token],
    queryFn: () => erpApi.getCustomerLoyalty(),
    enabled: isAuthenticated,
  });

  const { data: invoices = [] } = useQuery({
    queryKey: ['customer-invoices', token],
    queryFn: () => erpApi.getCustomerInvoices(),
    enabled: isAuthenticated,
  });

  const { data: profile } = useQuery({
    queryKey: ['customer-profile', token],
    queryFn: () => erpApi.getCustomerProfile(),
    enabled: isAuthenticated,
  });

  if (!ready) {
    return <div className="flex min-h-[60vh] items-center justify-center text-xs tracking-[0.3em] uppercase text-champagne">Loading your portal…</div>;
  }
  if (!isAuthenticated) {
    return <Navigate to="/account/login" replace />;
  }

  const upcoming = bookings.filter((b) => b.status === 'confirmed' || b.status === 'rescheduled' || b.status === 'pending_deposit');
  const previous = bookings.filter((b) => b.status === 'completed' || b.status === 'cancelled');

  const toggleNotif = async (key: keyof NonNullable<typeof profile>['notifications'], checked: boolean) => {
    if (!profile) return;
    await erpApi.updateCustomerProfile({
      notifications: { ...profile.notifications, [key]: checked },
    });
    queryClient.invalidateQueries({ queryKey: ['customer-profile'] });
    setSavedMsg('Notification preferences updated.');
  };

  return (
    <div className="mx-auto max-w-6xl px-6 pt-32 pb-28 lg:px-10">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-champagne/20 pb-8">
        <div>
          <p className="editorial-kicker">Client Portal</p>
          <h1 className="mt-2 font-editorial text-4xl sm:text-5xl text-ivory">
            Welcome, {profile?.fullName ?? 'Guest'}
          </h1>
        </div>
        <div className="flex items-center gap-3">
          <Link to="/book" className="bg-champagne px-5 py-2.5 text-xs font-semibold tracking-widest uppercase text-obsidian">
            New Booking
          </Link>
          <button
            type="button"
            onClick={logout}
            className="inline-flex items-center gap-1.5 border border-champagne/30 px-4 py-2.5 text-xs tracking-widest uppercase text-ivory hover:border-champagne"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span>Sign Out</span>
          </button>
        </div>
      </div>

      {/* Quick KPI Row */}
      <div className="mt-8 grid gap-4 sm:grid-cols-3">
        <div className="border border-champagne/20 bg-obsidian-soft p-5">
          <p className="text-[11px] uppercase tracking-widest text-taupe">Upcoming Appointments</p>
          <p className="mt-2 font-editorial text-4xl text-ivory">{upcoming.length}</p>
        </div>
        <div className="border border-champagne/20 bg-obsidian-soft p-5">
          <p className="text-[11px] uppercase tracking-widest text-taupe">Loyalty Points ({loyalty?.tier})</p>
          <p className="mt-2 font-editorial text-4xl text-champagne">{loyalty?.pointsBalance ?? 0} pts</p>
          <p className="text-xs text-taupe">Reward value: {formatLkr(loyalty?.rewardValueLkr ?? 0)}</p>
        </div>
        <div className="border border-champagne/20 bg-obsidian-soft p-5">
          <p className="text-[11px] uppercase tracking-widest text-taupe">Invoices on File</p>
          <p className="mt-2 font-editorial text-4xl text-ivory">{invoices.length}</p>
        </div>
      </div>

      <Tabs.Root defaultValue="appointments" className="mt-10">
        <Tabs.List className="flex flex-wrap gap-2 border-b border-champagne/20 pb-3">
          {[
            { id: 'appointments', label: 'Appointments', icon: Calendar },
            { id: 'loyalty', label: 'Loyalty & Rewards', icon: Sparkles },
            { id: 'invoices', label: 'Invoices & Payments', icon: FileText },
            { id: 'profile', label: 'Profile & Alerts', icon: User },
          ].map(({ id, label, icon: Icon }) => (
            <Tabs.Trigger
              key={id}
              value={id}
              className="inline-flex items-center gap-2 border border-transparent px-4 py-2 text-xs tracking-widest uppercase text-ivory/75 data-[state=active]:border-champagne data-[state=active]:bg-champagne data-[state=active]:text-obsidian data-[state=active]:font-semibold"
            >
              <Icon className="h-3.5 w-3.5" />
              <span>{label}</span>
            </Tabs.Trigger>
          ))}
        </Tabs.List>

        <Tabs.Content value="appointments" className="mt-8 space-y-8">
          <section className="space-y-4">
            <h2 className="font-editorial text-3xl text-ivory">Upcoming</h2>
            {upcoming.length === 0 ? (
              <p className="text-sm text-taupe">No upcoming appointments scheduled yet.</p>
            ) : (
              upcoming.map((b) => (
                <div key={b.id} className="border border-champagne/20 bg-obsidian-soft p-5 flex flex-wrap items-center justify-between gap-4">
                  <div>
                    <p className="font-mono text-xs text-champagne">{b.reference} · {b.status}</p>
                    <p className="font-editorial text-2xl text-ivory mt-1">
                      {b.services.map((s) => s.name).join(', ')}
                    </p>
                    <p className="text-xs text-taupe">
                      {b.date} · {b.startTime}–{b.endTime} · {b.stylistName}
                    </p>
                  </div>
                  <Link
                    to={`/booking/manage?ref=${encodeURIComponent(b.reference)}`}
                    className="border border-champagne/40 px-4 py-2 text-xs tracking-widest uppercase text-champagne hover:bg-champagne/10"
                  >
                    Reschedule / Cancel
                  </Link>
                </div>
              ))
            )}
          </section>

          <section className="space-y-4">
            <h2 className="font-editorial text-3xl text-ivory">Previous Visits</h2>
            {previous.map((b) => (
              <div key={b.id} className="border border-champagne/15 bg-obsidian-soft/60 p-5 flex flex-wrap items-center justify-between gap-4">
                <div>
                  <p className="font-mono text-xs text-taupe">{b.reference} · {b.status}</p>
                  <p className="font-editorial text-2xl text-ivory mt-1">
                    {b.services.map((s) => s.name).join(', ')}
                  </p>
                  <p className="text-xs text-taupe">{b.date} · {b.stylistName} · {formatLkr(b.totalPriceLkr)}</p>
                </div>
                <Link
                  to={`/book?service=${b.services[0]?.serviceId ?? ''}&stylist=${b.stylistId}`}
                  className="inline-flex items-center gap-1.5 bg-champagne px-4 py-2 text-xs font-semibold tracking-widest uppercase text-obsidian"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>Rebook</span>
                </Link>
              </div>
            ))}
          </section>
        </Tabs.Content>

        <Tabs.Content value="loyalty" className="mt-8 space-y-6">
          <div className="border border-champagne/25 bg-obsidian-soft p-6 flex flex-wrap items-center justify-between gap-4">
            <div>
              <p className="editorial-kicker">Tier: {loyalty?.tier}</p>
              <p className="font-editorial text-4xl text-champagne mt-1">{loyalty?.pointsBalance ?? 0} Points</p>
              <p className="text-xs text-taupe mt-1">
                Redeemable Value: {formatLkr(loyalty?.rewardValueLkr ?? 0)} (Demo ERP Ledger)
              </p>
            </div>
            <Link to="/loyalty" className="border border-champagne/40 px-4 py-2 text-xs tracking-widest uppercase text-champagne">
              Tier Benefits
            </Link>
          </div>

          <div className="border border-champagne/15 divide-y divide-champagne/15">
            {(loyalty?.transactions ?? []).map((tx) => (
              <div key={tx.id} className="p-4 flex items-center justify-between text-sm">
                <div>
                  <p className="text-ivory">{tx.description}</p>
                  <p className="text-xs text-taupe">{tx.date}</p>
                </div>
                <span className="font-mono text-champagne">+{tx.points} pts</span>
              </div>
            ))}
          </div>
        </Tabs.Content>

        <Tabs.Content value="invoices" className="mt-8 space-y-4">
          {invoices.map((inv) => (
            <div key={inv.id} className="border border-champagne/15 bg-obsidian-soft p-5 flex flex-wrap items-center justify-between gap-4">
              <div>
                <p className="font-mono text-xs text-champagne">{inv.invoiceNumber}</p>
                <p className="text-sm text-ivory mt-1">{inv.itemsSummary}</p>
                <p className="text-xs text-taupe">{inv.issuedAt} · {inv.paymentMethod}</p>
              </div>
              <div className="text-right">
                <p className="font-editorial text-2xl text-ivory">{formatLkr(inv.totalLkr)}</p>
                <p className="text-[11px] uppercase tracking-widest text-champagne">{inv.paymentStatus}</p>
              </div>
            </div>
          ))}
        </Tabs.Content>

        <Tabs.Content value="profile" className="mt-8 space-y-6">
          {savedMsg && <p className="text-xs text-champagne">{savedMsg}</p>}
          {profile && (
            <div className="border border-champagne/20 bg-obsidian-soft p-6 space-y-5">
              <h2 className="font-editorial text-3xl text-ivory">Notification Preferences</h2>
              {(
                [
                  ['sms24hReminder', '24-Hour SMS Appointment Reminder'],
                  ['sms1hReminder', '1-Hour SMS Appointment Reminder'],
                  ['whatsappUpdates', 'WhatsApp Booking Updates'],
                  ['promotionalOffers', 'Seasonal Offers & Private Invitations'],
                ] as const
              ).map(([key, label]) => (
                <div key={key} className="flex items-center justify-between border-b border-champagne/10 pb-4">
                  <span className="text-sm text-ivory/85">{label}</span>
                  <Switch.Root
                    checked={profile.notifications[key]}
                    onCheckedChange={(checked) => toggleNotif(key, checked)}
                    className="h-6 w-11 rounded-full bg-obsidian border border-champagne/40 data-[state=checked]:bg-champagne transition-colors relative"
                  >
                    <Switch.Thumb className="block h-4 w-4 rounded-full bg-ivory transition-transform translate-x-1 data-[state=checked]:translate-x-5 data-[state=checked]:bg-obsidian" />
                  </Switch.Root>
                </div>
              ))}
            </div>
          )}
        </Tabs.Content>
      </Tabs.Root>
    </div>
  );
};
