import React from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { motion } from 'framer-motion';
import { Calendar, CheckCircle2, Download, MapPin, MessageSquare, Settings2 } from 'lucide-react';
import type { BookingRecord } from '@shared/types/erp-contracts';
import { erpApi } from '@/lib/api/client';
import { buildGoogleCalendarUrl, downloadIcsFile } from '@/lib/calendar';
import { formatLkr } from '@/lib/utils';

export const BookingConfirmationPage: React.FC = () => {
  const { reference = '' } = useParams();
  const location = useLocation();
  const stateBooking = (location.state as { booking?: BookingRecord } | null)?.booking;

  const { data: fetched } = useQuery({
    queryKey: ['booking', reference],
    queryFn: () => erpApi.getBookingByReference(reference),
    enabled: !stateBooking && Boolean(reference),
  });

  const booking = stateBooking ?? fetched;

  if (!booking) {
    return (
      <div className="mx-auto max-w-2xl px-6 pt-36 pb-24 text-center space-y-5">
        <h1 className="font-editorial text-4xl text-ivory">Booking Reference Not Found</h1>
        <p className="text-sm text-ivory/70">
          We could not locate reference <strong>{reference}</strong>. You can look up or manage an appointment below.
        </p>
        <Link to="/booking/manage" className="inline-block bg-champagne px-7 py-3 text-xs font-semibold tracking-widest uppercase text-obsidian">
          Manage Appointment
        </Link>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-3xl px-6 pt-32 pb-28">
      <motion.div
        initial={{ opacity: 0, scale: 0.96 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
        className="border border-champagne/35 bg-obsidian-soft p-8 sm:p-12 space-y-8"
      >
        <div className="text-center space-y-3 border-b border-champagne/20 pb-8">
          <CheckCircle2 className="mx-auto h-12 w-12 text-champagne" />
          <p className="editorial-kicker">Step 9 — Appointment Confirmed</p>
          <h1 className="font-editorial text-4xl sm:text-5xl text-ivory">We Look Forward to Welcoming You</h1>
          <p className="text-sm text-taupe">
            Booking Reference:{' '}
            <strong className="font-mono text-champagne tracking-wider">{booking.reference}</strong>
          </p>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 text-sm">
          <div className="border border-champagne/15 bg-obsidian p-4">
            <p className="text-[11px] uppercase tracking-widest text-taupe">Date &amp; Time</p>
            <p className="mt-1 font-editorial text-2xl text-ivory">{booking.date}</p>
            <p className="text-champagne">{booking.startTime} – {booking.endTime} ({booking.totalDurationMinutes} min)</p>
          </div>
          <div className="border border-champagne/15 bg-obsidian p-4">
            <p className="text-[11px] uppercase tracking-widest text-taupe">Stylist</p>
            <p className="mt-1 font-editorial text-2xl text-ivory">{booking.stylistName}</p>
            <p className="text-xs text-taupe">Salon FiveSeason · Galle</p>
          </div>
        </div>

        <div className="border border-champagne/15 bg-obsidian p-5 space-y-3">
          <p className="text-[11px] uppercase tracking-widest text-taupe">Selected Rituals</p>
          {booking.services.map((s) => (
            <div key={s.serviceId} className="flex justify-between text-sm">
              <span className="text-ivory">{s.name} ({s.durationMinutes} min)</span>
              <span className="text-champagne">{formatLkr(s.priceLkr)}</span>
            </div>
          ))}
          <div className="flex justify-between border-t border-champagne/15 pt-3 text-sm">
            <span className="text-taupe">Total · Deposit Status: {booking.depositStatus.replace('_', ' ')}</span>
            <span className="font-editorial text-2xl text-champagne">{formatLkr(booking.totalPriceLkr)}</span>
          </div>
        </div>

        <div className="flex items-start gap-3 border border-champagne/20 bg-botanical-deep/70 p-4 text-xs text-ivory/85">
          <MessageSquare className="h-4 w-4 text-champagne shrink-0 mt-0.5" />
          <p>
            Confirmation SMS queued for {booking.customerPhoneMasked}. Automated reminders are configured for 24 hours and 1 hour prior to your visit.
          </p>
        </div>

        {/* Calendar & Management Actions */}
        <div className="grid gap-3 sm:grid-cols-2">
          <a
            href={buildGoogleCalendarUrl(booking)}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center justify-center gap-2 bg-champagne py-3.5 text-xs font-semibold tracking-[0.18em] uppercase text-obsidian hover:bg-champagne-light"
          >
            <Calendar className="h-4 w-4" />
            <span>Add to Google Calendar</span>
          </a>
          <a
            href={erpApi.icsUrl(booking.reference, booking.manageToken)}
            className="flex items-center justify-center gap-2 border border-champagne/40 py-3.5 text-xs font-semibold tracking-[0.18em] uppercase text-ivory hover:border-champagne"
          >
            <Calendar className="h-4 w-4" />
            <span>Apple / Outlook (.ics)</span>
          </a>
          <button
            type="button"
            onClick={() => downloadIcsFile(booking)}
            className="flex items-center justify-center gap-2 border border-champagne py-3.5 text-xs tracking-[0.18em] uppercase text-champagne hover:bg-champagne/10"
          >
            <Download className="h-4 w-4" />
            <span>Download .ICS (Apple / Outlook)</span>
          </button>
          <Link
            to={`/booking/manage?ref=${encodeURIComponent(booking.reference)}&token=${encodeURIComponent(booking.manageToken)}`}
            className="flex items-center justify-center gap-2 border border-champagne/30 py-3.5 text-xs tracking-[0.18em] uppercase text-ivory hover:border-champagne"
          >
            <Settings2 className="h-4 w-4" />
            <span>Reschedule or Cancel</span>
          </Link>
          <a
            href="https://maps.google.com/?q=Kuruduwatta,Akmeemana,Galle,80000,Sri+Lanka"
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center justify-center gap-2 border border-champagne/30 py-3.5 text-xs tracking-[0.18em] uppercase text-ivory hover:border-champagne"
          >
            <MapPin className="h-4 w-4" />
            <span>Salon Directions (Galle)</span>
          </a>
        </div>
      </motion.div>
    </div>
  );
};
