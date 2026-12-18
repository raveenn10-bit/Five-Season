import type { BookingRecord } from '@shared/types/erp-contracts';

const SALON_ADDRESS = 'Salon FiveSeason by Sachindra Sathsara, Kuruduwatta, Akmeemana, Galle, Sri Lanka, 80000';

function toUtcCompact(dateStr: string, timeStr: string): string {
  // Sri Lanka Standard Time is UTC+05:30
  const local = new Date(`${dateStr}T${timeStr}:00+05:30`);
  return local.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
}

export function buildGoogleCalendarUrl(booking: BookingRecord): string {
  const start = toUtcCompact(booking.date, booking.startTime);
  const end = toUtcCompact(booking.date, booking.endTime);
  const servicesList = booking.services.map((s) => s.name).join(', ') || 'Salon Appointment';
  const details = [
    `Booking Reference: ${booking.reference}`,
    `Stylist: ${booking.stylistName}`,
    `Services: ${servicesList}`,
    `Phone / WhatsApp: +94 75 833 7924`,
  ].join('\n');

  const params = new URLSearchParams({
    action: 'TEMPLATE',
    text: `FIVE SEASONS — ${servicesList}`,
    dates: `${start}/${end}`,
    details,
    location: SALON_ADDRESS,
  });
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}

export function buildIcsContent(booking: BookingRecord): string {
  const start = toUtcCompact(booking.date, booking.startTime);
  const end = toUtcCompact(booking.date, booking.endTime);
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
  const servicesList = booking.services.map((s) => s.name).join(', ') || 'Salon Appointment';

  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Harsh Apex Digital Solutions//FIVE SEASONS Booking//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:${booking.reference}@fiveseasons.lk`,
    `DTSTAMP:${stamp}`,
    `DTSTART:${start}`,
    `DTEND:${end}`,
    `SUMMARY:FIVE SEASONS — ${servicesList}`,
    `DESCRIPTION:Reference: ${booking.reference}\\nStylist: ${booking.stylistName}\\nServices: ${servicesList}\\nPhone: +94 75 833 7924`,
    `LOCATION:${SALON_ADDRESS}`,
    'STATUS:CONFIRMED',
    'END:VEVENT',
    'END:VCALENDAR',
  ].join('\r\n');
}

export function downloadIcsFile(booking: BookingRecord): void {
  const content = buildIcsContent(booking);
  const blob = new Blob([content], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `five-seasons-${booking.reference.toLowerCase()}.ics`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
