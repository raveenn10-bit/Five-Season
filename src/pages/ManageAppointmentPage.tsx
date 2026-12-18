import React, { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { AlertCircle, CalendarClock, CheckCircle2, Search, XCircle } from 'lucide-react';
import type { BookingRecord } from '@shared/types/erp-contracts';
import { erpApi } from '@/lib/api/client';
import { formatLkr } from '@/lib/utils';

export const ManageAppointmentPage: React.FC = () => {
  const [searchParams] = useSearchParams();
  const [reference, setReference] = useState(searchParams.get('ref') || '');
  const [token] = useState(searchParams.get('token') || '');
  const [booking, setBooking] = useState<BookingRecord | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [newDate, setNewDate] = useState(() => new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10));
  const [newTime, setNewTime] = useState('14:00');
  const [loading, setLoading] = useState(false);

  const handleLookup = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setMessage(null);
    let found;
    try {
      found = await erpApi.getBookingByReference(reference.trim(), token || undefined);
    } catch (err) {
      setBooking(null);
      setError(err instanceof Error ? err.message : 'Booking not found.');
      return;
    }
    if (!found) {
      setBooking(null);
      setError('No appointment found for that reference. Use the link from your confirmation SMS, or sign in with your mobile number.');
      return;
    }
    setBooking(found);
  };

  const handleReschedule = async () => {
    if (!booking) return;
    setLoading(true);
    setError(null);
    try {
      // Atomic on the server: if the new time is taken, the original booking is kept unchanged.
      const updated = await erpApi.rescheduleBooking(booking.reference, {
        manageToken: token || booking.manageToken,
        holdId: '',
        newDate,
        newStartTime: newTime,
      });
      setBooking(updated);
      setMessage(`Appointment rescheduled to ${updated.date} at ${updated.startTime}–${updated.endTime}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reschedule to that slot.');
    } finally {
      setLoading(false);
    }
  };

  const handleCancel = async () => {
    if (!booking) return;
    setLoading(true);
    setError(null);
    try {
      const updated = await erpApi.cancelBooking(booking.reference, {
        manageToken: token || booking.manageToken,
        reason: 'Cancelled by guest online',
      });
      setBooking(updated);
      setMessage('Your appointment has been cancelled and the slot has been released.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to cancel appointment.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="mx-auto max-w-3xl px-6 pt-32 pb-28">
      <div className="space-y-3 border-b border-champagne/20 pb-8">
        <p className="editorial-kicker">Self-Service Management</p>
        <h1 className="font-editorial text-5xl text-ivory">Manage Appointment</h1>
        <p className="text-sm text-ivory/70">
          Enter your booking reference to inspect, reschedule, or cancel an eligible appointment.
        </p>
      </div>

      <form onSubmit={handleLookup} className="mt-8 flex flex-col sm:flex-row gap-3">
        <input
          type="text"
          value={reference}
          onChange={(e) => setReference(e.target.value)}
          placeholder="Booking Reference (e.g. FS-20261219-4821)"
          required
          className="flex-1 border border-champagne/30 bg-obsidian-soft px-4 py-3 text-sm text-ivory"
        />
        <button
          type="submit"
          className="inline-flex items-center justify-center gap-2 bg-champagne px-6 py-3 text-xs font-semibold tracking-[0.2em] uppercase text-obsidian"
        >
          <Search className="h-4 w-4" />
          <span>Locate</span>
        </button>
      </form>

      {error && (
        <div role="alert" className="mt-6 flex items-start gap-2 border border-red-400/40 bg-red-950/35 p-4 text-xs text-red-200">
          <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {message && (
        <div role="status" className="mt-6 flex items-start gap-2 border border-champagne/40 bg-botanical-deep p-4 text-xs text-ivory">
          <CheckCircle2 className="h-4 w-4 text-champagne shrink-0 mt-0.5" />
          <span>{message}</span>
        </div>
      )}

      {booking && (
        <div className="mt-8 border border-champagne/25 bg-obsidian-soft p-6 sm:p-8 space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-champagne/15 pb-4">
            <div>
              <p className="text-xs uppercase tracking-widest text-taupe">Reference</p>
              <p className="font-mono text-lg text-champagne">{booking.reference}</p>
            </div>
            <span className="border border-champagne/40 px-3 py-1 text-xs uppercase tracking-widest text-ivory">
              {booking.status}
            </span>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 text-sm">
            <div>
              <p className="text-xs text-taupe">Scheduled Window</p>
              <p className="text-ivory font-medium">{booking.date} · {booking.startTime}–{booking.endTime}</p>
            </div>
            <div>
              <p className="text-xs text-taupe">Stylist &amp; Total</p>
              <p className="text-ivory font-medium">{booking.stylistName} · {formatLkr(booking.totalPriceLkr)}</p>
            </div>
          </div>

          {booking.status !== 'cancelled' && booking.status !== 'completed' && (
            <div className="border-t border-champagne/15 pt-6 space-y-4">
              <p className="editorial-kicker">Reschedule to a New Slot</p>
              <div className="grid gap-3 sm:grid-cols-2">
                <input
                  type="date"
                  value={newDate}
                  onChange={(e) => setNewDate(e.target.value)}
                  className="border border-champagne/30 bg-obsidian px-4 py-2.5 text-sm text-ivory"
                />
                <select
                  value={newTime}
                  onChange={(e) => setNewTime(e.target.value)}
                  className="border border-champagne/30 bg-obsidian px-4 py-2.5 text-sm text-ivory"
                >
                  {['09:00', '10:00', '11:00', '12:00', '13:00', '14:00', '15:00', '16:00', '17:00'].map((t) => (
                    <option key={t} value={t}>{t}</option>
                  ))}
                </select>
              </div>
              <div className="flex flex-wrap gap-3">
                <button
                  type="button"
                  disabled={loading}
                  onClick={handleReschedule}
                  className="inline-flex items-center gap-2 bg-champagne px-6 py-3 text-xs font-semibold tracking-widest uppercase text-obsidian"
                >
                  <CalendarClock className="h-4 w-4" />
                  <span>Confirm Reschedule</span>
                </button>
                <button
                  type="button"
                  disabled={loading}
                  onClick={handleCancel}
                  className="inline-flex items-center gap-2 border border-red-400/40 px-6 py-3 text-xs tracking-widest uppercase text-red-200 hover:bg-red-950/40"
                >
                  <XCircle className="h-4 w-4" />
                  <span>Cancel Appointment</span>
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
