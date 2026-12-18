import { beforeEach, describe, expect, it } from 'vitest';
import { DevDemoBookingEngine } from '@/lib/api/devDemoAdapter';
import { buildGoogleCalendarUrl, buildIcsContent } from '@/lib/calendar';
import { CreateBookingSchema } from '@shared/types/erp-contracts';

describe('FIVE SEASONS Intelligent Booking Engine', () => {
  let engine: DevDemoBookingEngine;
  const testDate = '2026-12-25';

  beforeEach(() => {
    engine = new DevDemoBookingEngine();
    engine.reset();
  });

  it('prevents double-booking the same stylist while keeping other stylists bookable', () => {
    const holdA = engine.createHold({
      serviceIds: ['svc_textured_low_fade'],
      stylistId: 'sty_sachindra',
      date: testDate,
      startTime: '09:00',
      sessionKey: 'sess_customer_a',
    });

    engine.createBooking({
      holdId: holdA.holdId,
      serviceIds: ['svc_textured_low_fade'],
      stylistId: 'sty_sachindra',
      date: testDate,
      startTime: '09:00',
      customerName: 'Guest A',
      customerPhone: '0758337924',
      customerEmail: 'a@example.com',
      acceptedPolicy: true,
      depositOption: 'pay_at_salon',
    });

    // Sachindra must be unavailable at 09:00
    const availSachindra = engine.getAvailability(testDate, ['svc_textured_low_fade'], 'sty_sachindra', 'sess_customer_b');
    const slot0900 = availSachindra.slots.find((s) => s.startTime === '09:00');
    expect(slot0900?.status).toBe('unavailable');

    // Another stylist (Senior Stylist) must STILL be bookable at 09:00
    const availOther = engine.getAvailability(testDate, ['svc_textured_low_fade'], 'sty_demo_senior', 'sess_customer_b');
    const slot0900Other = availOther.slots.find((s) => s.startTime === '09:00');
    expect(slot0900Other?.status).toBe('available');
  });

  it('supports longer 120-minute appointments occupying two consecutive hourly slots', () => {
    const hold = engine.createHold({
      serviceIds: ['svc_dimensional_balayage'],
      stylistId: 'sty_demo_senior',
      date: testDate,
      startTime: '10:00',
      sessionKey: 'sess_balayage',
    });

    expect(hold.startTime).toBe('10:00');
    expect(hold.endTime).toBe('12:00');

    engine.createBooking({
      holdId: hold.holdId,
      serviceIds: ['svc_dimensional_balayage'],
      stylistId: 'sty_demo_senior',
      date: testDate,
      startTime: '10:00',
      customerName: 'Guest Color',
      customerPhone: '0771234567',
      customerEmail: '',
      acceptedPolicy: true,
      depositOption: 'pay_at_salon',
    });

    // Both 10:00 and 11:00 must now be unavailable for sty_demo_senior
    const avail = engine.getAvailability(testDate, ['svc_textured_low_fade'], 'sty_demo_senior', 'sess_other');
    expect(avail.slots.find((s) => s.startTime === '10:00')?.status).toBe('unavailable');
    expect(avail.slots.find((s) => s.startTime === '11:00')?.status).toBe('unavailable');
    expect(avail.slots.find((s) => s.startTime === '12:00')?.status).toBe('available');
  });

  it('enforces 5-minute temporary hold and releases slot after expiration', () => {
    const t0 = 1_760_000_000_000;
    const hold = engine.createHold(
      {
        serviceIds: ['svc_textured_low_fade'],
        stylistId: 'sty_sachindra',
        date: testDate,
        startTime: '14:00',
        sessionKey: 'sess_holder',
      },
      'idem_hold_1',
      t0
    );

    // 2 minutes later: slot is marked 'held' for another session
    const duringHold = engine.getAvailability(testDate, ['svc_textured_low_fade'], 'sty_sachindra', 'sess_viewer', t0 + 120_000);
    expect(duringHold.slots.find((s) => s.startTime === '14:00')?.status).toBe('held');

    // 5 minutes + 1 second later: hold automatically expires and slot becomes available
    const afterExpiry = engine.getAvailability(testDate, ['svc_textured_low_fade'], 'sty_sachindra', 'sess_viewer', t0 + 301_000);
    expect(afterExpiry.slots.find((s) => s.startTime === '14:00')?.status).toBe('available');

    // Confirming with expired hold must fail
    expect(() =>
      engine.createBooking(
        {
          holdId: hold.holdId,
          serviceIds: ['svc_textured_low_fade'],
          stylistId: 'sty_sachindra',
          date: testDate,
          startTime: '14:00',
          customerName: 'Late Guest',
          customerPhone: '0758337924',
          acceptedPolicy: true,
          depositOption: 'pay_at_salon',
        },
        undefined,
        t0 + 301_000
      )
    ).toThrow(/expired/i);
  });

  it('replays identical booking on duplicate idempotency key', () => {
    const hold = engine.createHold({
      serviceIds: ['svc_textured_low_fade'],
      stylistId: 'sty_sachindra',
      date: testDate,
      startTime: '15:00',
      sessionKey: 'sess_idem',
    });

    const input = {
      holdId: hold.holdId,
      serviceIds: ['svc_textured_low_fade'],
      stylistId: 'sty_sachindra',
      date: testDate,
      startTime: '15:00',
      customerName: 'Idempotent Guest',
      customerPhone: '0758337924',
      acceptedPolicy: true as const,
      depositOption: 'pay_at_salon' as const,
    };

    const first = engine.createBooking(input, 'idem_booking_key_123');
    const second = engine.createBooking(input, 'idem_booking_key_123');
    expect(second.id).toBe(first.id);
    expect(second.reference).toBe(first.reference);
  });

  it('generates valid Google Calendar URL and ICS export', () => {
    const hold = engine.createHold({
      serviceIds: ['svc_textured_low_fade'],
      stylistId: 'sty_sachindra',
      date: testDate,
      startTime: '16:00',
      sessionKey: 'sess_cal',
    });
    const booking = engine.createBooking({
      holdId: hold.holdId,
      serviceIds: ['svc_textured_low_fade'],
      stylistId: 'sty_sachindra',
      date: testDate,
      startTime: '16:00',
      customerName: 'Calendar Guest',
      customerPhone: '0758337924',
      acceptedPolicy: true,
      depositOption: 'pay_at_salon',
    });

    const gcal = buildGoogleCalendarUrl(booking);
    expect(gcal).toContain('calendar.google.com/calendar/render');
    expect(gcal).toContain(encodeURIComponent(booking.reference));

    const ics = buildIcsContent(booking);
    expect(ics).toContain('BEGIN:VCALENDAR');
    expect(ics).toContain(`UID:${booking.reference}@fiveseasons.lk`);
    expect(ics).toContain('END:VCALENDAR');
  });

  it('validates Sri Lankan mobile phone numbers via Zod schema', () => {
    const bad = CreateBookingSchema.safeParse({
      holdId: 'hold_12345',
      serviceIds: ['svc_textured_low_fade'],
      stylistId: 'sty_sachindra',
      date: testDate,
      startTime: '10:00',
      customerName: 'Test User',
      customerPhone: '12345',
      acceptedPolicy: true,
      depositOption: 'pay_at_salon',
    });
    expect(bad.success).toBe(false);
  });
});
