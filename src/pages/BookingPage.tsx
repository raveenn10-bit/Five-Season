import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { AnimatePresence, motion } from 'framer-motion';
import { AlertCircle, Check, Clock, Lock, RefreshCw, ShieldCheck, Sparkles, UserCheck } from 'lucide-react';
import {
  CreateBookingSchema,
  type BookingHoldResponse,
  type CreateBookingInput,
} from '@shared/types/erp-contracts';
import { erpApi } from '@/lib/api/client';
import { useI18n } from '@/lib/i18n';
import { formatLkr, generateIdempotencyKey, getSessionKey } from '@/lib/utils';

const STEPS = [
  '1. Services',
  '2. Stylist',
  '3. Pricing',
  '4. Date',
  '5. Time Slot',
  '6. Details',
  '7. Review',
  '8. Confirm',
];

function getUpcomingDates(days = 14): string[] {
  const out: string[] = [];
  const base = new Date();
  for (let i = 0; i < days; i++) {
    const d = new Date(base.getTime() + i * 86_400_000);
    out.push(d.toISOString().slice(0, 10));
  }
  return out;
}

export const BookingPage: React.FC = () => {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { t } = useI18n();
  const sessionKey = useMemo(() => getSessionKey(), []);

  const [step, setStep] = useState(1);
  const [selectedServiceIds, setSelectedServiceIds] = useState<string[]>(() => {
    const s = searchParams.get('service');
    return s ? [s] : [];
  });
  const [selectedStylistId, setSelectedStylistId] = useState<string | 'any'>(
    () => searchParams.get('stylist') || 'any'
  );
  const [selectedDate, setSelectedDate] = useState<string>(() => getUpcomingDates(2)[1]);
  const [activeHold, setActiveHold] = useState<BookingHoldResponse | null>(null);
  const [secondsLeft, setSecondsLeft] = useState<number>(0);
  const [holdError, setHoldError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const { data: services = [] } = useQuery({ queryKey: ['services'], queryFn: erpApi.getServices });
  const { data: stylists = [] } = useQuery({ queryKey: ['stylists'], queryFn: erpApi.getStylists });

  const { data: pricing } = useQuery({
    queryKey: ['pricing', selectedServiceIds, selectedStylistId],
    queryFn: () => erpApi.getPricing(selectedServiceIds, selectedStylistId),
    enabled: selectedServiceIds.length > 0,
  });

  const {
    data: availability,
    isFetching: loadingAvailability,
    refetch: refetchAvailability,
  } = useQuery({
    queryKey: ['availability', selectedDate, selectedServiceIds, selectedStylistId],
    queryFn: () => erpApi.getAvailability(selectedDate, selectedServiceIds, selectedStylistId, sessionKey),
    enabled: selectedServiceIds.length > 0 && Boolean(selectedDate),
  });

  const form = useForm<CreateBookingInput>({
    resolver: zodResolver(CreateBookingSchema),
    defaultValues: {
      holdId: '',
      serviceIds: selectedServiceIds,
      stylistId: selectedStylistId,
      date: selectedDate,
      startTime: '',
      customerName: '',
      customerPhone: '',
      customerEmail: '',
      notes: '',
      acceptedPolicy: true,
      depositOption: 'pay_at_salon',
    },
  });

  // Live 5-minute countdown timer for server-controlled temporary hold
  useEffect(() => {
    if (!activeHold) {
      setSecondsLeft(0);
      return;
    }
    const update = () => {
      const diff = Math.max(0, Math.floor((new Date(activeHold.expiresAt).getTime() - Date.now()) / 1000));
      setSecondsLeft(diff);
      if (diff === 0) {
        setActiveHold(null);
        setHoldError('Your 5-minute temporary slot reservation expired. Please choose a fresh slot.');
        refetchAvailability();
      }
    };
    update();
    const id = window.setInterval(update, 1000);
    return () => window.clearInterval(id);
  }, [activeHold, refetchAvailability]);

  // Clear hold if user changes services, stylist, or date
  useEffect(() => {
    setActiveHold(null);
    setHoldError(null);
  }, [selectedServiceIds, selectedStylistId, selectedDate]);

  const toggleService = (id: string) => {
    setSelectedServiceIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleSelectSlot = async (startTime: string) => {
    setHoldError(null);
    try {
      const hold = await erpApi.createBookingHold({
        serviceIds: selectedServiceIds,
        stylistId: selectedStylistId,
        date: selectedDate,
        startTime,
        sessionKey,
      });
      setActiveHold(hold);
      form.setValue('holdId', hold.holdId);
      form.setValue('serviceIds', selectedServiceIds);
      form.setValue('stylistId', hold.resolvedStylistId);
      form.setValue('date', hold.date);
      form.setValue('startTime', hold.startTime);
    } catch (err) {
      setHoldError(err instanceof Error ? err.message : 'Unable to reserve slot.');
      refetchAvailability();
    }
  };

  const handleConfirmBooking = form.handleSubmit(async (values) => {
    if (!activeHold) {
      setSubmitError('Your reservation hold has expired. Please return to Step 5 and select a slot.');
      return;
    }
    setSubmitting(true);
    setSubmitError(null);
    try {
      const idempotencyKey = generateIdempotencyKey(`confirm_${activeHold.holdId}`);
      const booking = await erpApi.createBooking(
        {
          ...values,
          holdId: activeHold.holdId,
          serviceIds: selectedServiceIds,
          stylistId: activeHold.resolvedStylistId,
          date: activeHold.date,
          startTime: activeHold.startTime,
        },
        idempotencyKey
      );
      navigate(`/booking/confirmation/${booking.reference}`, { state: { booking } });
    } catch (err) {
      setSubmitError(
        err instanceof Error
          ? err.message
          : 'Could not confirm booking. No appointment was created.'
      );
    } finally {
      setSubmitting(false);
    }
  });

  const countdownLabel = `${String(Math.floor(secondsLeft / 60)).padStart(2, '0')}:${String(secondsLeft % 60).padStart(2, '0')}`;
  const dates = useMemo(() => getUpcomingDates(14), []);

  return (
    <div className="mx-auto max-w-6xl px-6 pt-32 pb-28 lg:px-10">
      <div className="mb-10 flex flex-col gap-4 md:flex-row md:items-end md:justify-between border-b border-champagne/20 pb-6">
        <div>
          <p className="editorial-kicker">Intelligent Online Scheduling</p>
          <h1 className="mt-2 font-editorial text-4xl sm:text-5xl text-ivory">
            Reserve Your Appointment
          </h1>
        </div>

        {activeHold && secondsLeft > 0 && (
          <div
            role="status"
            className="inline-flex items-center gap-2.5 border border-champagne bg-botanical-deep px-4 py-2.5 text-xs text-ivory"
          >
            <Lock className="h-4 w-4 text-champagne" />
            <span>
              Slot held ({activeHold.startTime}–{activeHold.endTime}) · Expires in{' '}
              <strong className="text-champagne font-mono">{countdownLabel}</strong>
            </span>
          </div>
        )}
      </div>

      {/* Stepper */}
      <ol className="mb-10 grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2" aria-label="Booking progress">
        {STEPS.map((label, idx) => {
          const stepNum = idx + 1;
          const active = step === stepNum;
          const done = step > stepNum;
          return (
            <li
              key={label}
              className={`border px-3 py-2 text-[11px] tracking-wider uppercase transition-colors ${
                active
                  ? 'border-champagne bg-champagne text-obsidian font-semibold'
                  : done
                  ? 'border-champagne/50 bg-obsidian-soft text-champagne'
                  : 'border-champagne/15 text-taupe'
              }`}
            >
              {label}
            </li>
          );
        })}
      </ol>

      <div className="grid gap-10 lg:grid-cols-12">
        <div className="lg:col-span-8">
          <AnimatePresence mode="wait">
            <motion.div
              key={step}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              transition={{ duration: 0.25 }}
              className="border border-champagne/20 bg-obsidian-soft p-6 sm:p-8"
            >
              {/* STEP 1: SELECT SERVICES */}
              {step === 1 && (
                <div className="space-y-5">
                  <h2 className="font-editorial text-3xl text-ivory">Step 1 — Select Services</h2>
                  <p className="text-sm text-ivory/70">
                    Choose one or multiple rituals. Multi-service or extended treatments automatically reserve consecutive 60-minute slots.
                  </p>
                  <div className="grid gap-4 sm:grid-cols-2">
                    {services.map((svc) => {
                      const checked = selectedServiceIds.includes(svc.id);
                      return (
                        <button
                          key={svc.id}
                          type="button"
                          onClick={() => toggleService(svc.id)}
                          aria-pressed={checked}
                          className={`text-left border p-4 transition-colors ${
                            checked
                              ? 'border-champagne bg-obsidian'
                              : 'border-champagne/15 hover:border-champagne/40'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <span className="font-editorial text-2xl text-ivory">{t(svc.name)}</span>
                            <span
                              className={`flex h-5 w-5 items-center justify-center border ${
                                checked ? 'border-champagne bg-champagne text-obsidian' : 'border-champagne/30'
                              }`}
                            >
                              {checked && <Check className="h-3.5 w-3.5" />}
                            </span>
                          </div>
                          <p className="mt-1 text-xs text-ivory/65">{t(svc.shortDescription)}</p>
                          <div className="mt-3 flex items-center justify-between text-xs text-champagne">
                            <span>{svc.baseDurationMinutes} min</span>
                            <span>{svc.priceLabel}</span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* STEP 2: SELECT STYLIST */}
              {step === 2 && (
                <div className="space-y-5">
                  <h2 className="font-editorial text-3xl text-ivory">Step 2 — Select Preferred Stylist</h2>
                  <p className="text-sm text-ivory/70">
                    Choose a specific specialist or select “Any Available Stylist” for maximum time-slot flexibility.
                  </p>
                  <div className="space-y-3">
                    <button
                      type="button"
                      onClick={() => setSelectedStylistId('any')}
                      className={`w-full text-left border p-5 transition-colors ${
                        selectedStylistId === 'any'
                          ? 'border-champagne bg-obsidian'
                          : 'border-champagne/15 hover:border-champagne/40'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-editorial text-2xl text-ivory">Any Available Stylist</span>
                        <Sparkles className="h-4 w-4 text-champagne" />
                      </div>
                      <p className="mt-1 text-xs text-taupe">
                        Automatically assigns the first available specialist for your chosen services and time.
                      </p>
                    </button>

                    {stylists.map((st) => (
                      <button
                        key={st.id}
                        type="button"
                        onClick={() => setSelectedStylistId(st.id)}
                        className={`w-full text-left border p-5 transition-colors flex items-center gap-4 ${
                          selectedStylistId === st.id
                            ? 'border-champagne bg-obsidian'
                            : 'border-champagne/15 hover:border-champagne/40'
                        }`}
                      >
                        <img
                          src={st.avatarUrl}
                          alt={st.name}
                          className="h-14 w-14 object-cover border border-champagne/25"
                        />
                        <div className="flex-1">
                          <div className="flex items-center justify-between">
                            <span className="font-editorial text-2xl text-ivory">{st.name}</span>
                            {st.isVerifiedFounder && (
                              <span className="text-[10px] tracking-widest uppercase text-champagne">Founder</span>
                            )}
                          </div>
                          <p className="text-xs text-taupe">{t(st.role)}</p>
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* STEP 3: STAFF-SPECIFIC PRICING & DURATION */}
              {step === 3 && (
                <div className="space-y-5">
                  <h2 className="font-editorial text-3xl text-ivory">Step 3 — Staff-Specific Pricing &amp; Duration</h2>
                  <p className="text-sm text-ivory/70">
                    Transparent breakdown fetched directly from <code className="text-champagne">GET /api/v1/public/pricing</code>.
                  </p>
                  {pricing && (
                    <div className="border border-champagne/20 bg-obsidian divide-y divide-champagne/15">
                      {pricing.items.map((item) => (
                        <div key={item.serviceId} className="flex items-center justify-between p-4">
                          <div>
                            <p className="text-sm font-medium text-ivory">{item.serviceName}</p>
                            <p className="text-xs text-taupe">
                              {item.stylistName} · {item.durationMinutes} minutes
                            </p>
                          </div>
                          <p className="text-sm text-champagne font-medium">{formatLkr(item.priceLkr)}</p>
                        </div>
                      ))}
                      <div className="flex items-center justify-between p-4 bg-obsidian-elevated">
                        <div>
                          <p className="text-xs tracking-widest uppercase text-taupe">Total Duration</p>
                          <p className="text-base text-ivory font-medium">
                            {pricing.totalDurationMinutes} minutes ({Math.ceil(pricing.totalDurationMinutes / 60)} hourly slot{pricing.totalDurationMinutes > 60 ? 's' : ''})
                          </p>
                        </div>
                        <div className="text-right">
                          <p className="text-xs tracking-widest uppercase text-taupe">Estimated Total</p>
                          <p className="font-editorial text-3xl text-champagne">{formatLkr(pricing.subtotalLkr)}</p>
                        </div>
                      </div>
                    </div>
                  )}
                  {pricing?.isDemoPricing && (
                    <p className="text-xs text-taupe">
                      * Demo development pricing shown. Final staff-specific rates are synchronized live from the FIVE SEASONS ERP.
                    </p>
                  )}
                </div>
              )}

              {/* STEP 4: SELECT DATE */}
              {step === 4 && (
                <div className="space-y-5">
                  <h2 className="font-editorial text-3xl text-ivory">Step 4 — Select Appointment Date</h2>
                  <p className="text-sm text-ivory/70">
                    Changing the date automatically refreshes live backend availability.
                  </p>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    {dates.map((d) => {
                      const parsed = new Date(`${d}T00:00:00`);
                      const selected = d === selectedDate;
                      return (
                        <button
                          key={d}
                          type="button"
                          onClick={() => setSelectedDate(d)}
                          className={`border p-3 text-left transition-colors ${
                            selected
                              ? 'border-champagne bg-champagne text-obsidian'
                              : 'border-champagne/20 bg-obsidian text-ivory hover:border-champagne/50'
                          }`}
                        >
                          <span className="block text-[10px] tracking-widest uppercase opacity-75">
                            {parsed.toLocaleDateString('en-LK', { weekday: 'short' })}
                          </span>
                          <span className="block font-editorial text-2xl mt-0.5">
                            {parsed.toLocaleDateString('en-LK', { day: '2-digit', month: 'short' })}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* STEP 5: SELECT TIME SLOT (60-MIN / MULTI-SLOT + HOLD) */}
              {step === 5 && (
                <div className="space-y-5">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h2 className="font-editorial text-3xl text-ivory">Step 5 — Select Available Time Slot</h2>
                      <p className="text-xs text-taupe mt-1">
                        {availability?.openingHoursLabel} · Requires {availability?.consecutiveSlotsRequired ?? 1} consecutive slot(s)
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => refetchAvailability()}
                      className="inline-flex items-center gap-1.5 border border-champagne/30 px-3 py-1.5 text-xs text-ivory hover:border-champagne"
                    >
                      <RefreshCw className={`h-3.5 w-3.5 ${loadingAvailability ? 'animate-spin' : ''}`} />
                      Refresh
                    </button>
                  </div>

                  {/* Slot State Legend */}
                  <div className="flex flex-wrap gap-4 text-[11px] uppercase tracking-wider text-ivory/75">
                    <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 border border-champagne/50 bg-obsidian" /> Available</span>
                    <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 bg-champagne" /> Selected / Held by You</span>
                    <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 bg-botanical border border-champagne/40" /> Temporarily Held</span>
                    <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 bg-obsidian-elevated opacity-45" /> Unavailable</span>
                  </div>

                  {holdError && (
                    <div role="alert" className="flex items-start gap-2 border border-red-400/50 bg-red-950/40 p-3 text-xs text-red-200">
                      <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                      <span>{holdError}</span>
                    </div>
                  )}

                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                    {(availability?.slots ?? []).map((slot) => {
                      const isSelected = activeHold?.startTime === slot.startTime && activeHold?.date === selectedDate;
                      const disabled = slot.status === 'unavailable' || slot.status === 'held';
                      return (
                        <button
                          key={slot.slotId}
                          type="button"
                          disabled={disabled}
                          onClick={() => handleSelectSlot(slot.startTime)}
                          className={`border px-4 py-3.5 text-left transition-colors ${
                            isSelected
                              ? 'border-champagne bg-champagne text-obsidian font-semibold'
                              : slot.status === 'available'
                              ? 'border-champagne/25 bg-obsidian text-ivory hover:border-champagne'
                              : slot.status === 'held'
                              ? 'border-champagne/20 bg-botanical/50 text-ivory/60 cursor-not-allowed'
                              : 'border-ivory/10 bg-obsidian-elevated text-ivory/35 line-through cursor-not-allowed'
                          }`}
                        >
                          <div className="flex items-center justify-between">
                            <span className="text-sm font-medium">{slot.startTime}–{slot.endTime}</span>
                            <Clock className="h-3.5 w-3.5 opacity-70" />
                          </div>
                          <span className="block text-[10px] uppercase tracking-wider mt-1 opacity-75">
                            {isSelected
                              ? 'Held for You'
                              : slot.status === 'available'
                              ? `${slot.availableStylistIds.length} stylist${slot.availableStylistIds.length > 1 ? 's' : ''} free`
                              : slot.status === 'held'
                              ? 'Held (5m)'
                              : 'Booked'}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* STEP 6: CUSTOMER DETAILS */}
              {step === 6 && (
                <div className="space-y-5">
                  <h2 className="font-editorial text-3xl text-ivory">Step 6 — Your Contact Details</h2>
                  <p className="text-sm text-ivory/70">
                    Used solely for SMS confirmation, 24-hour &amp; 1-hour reminders, and managing your appointment.
                  </p>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div className="sm:col-span-2">
                      <label htmlFor="customerName" className="block text-xs tracking-widest uppercase text-champagne mb-2">
                        Full Name *
                      </label>
                      <input
                        id="customerName"
                        type="text"
                        {...form.register('customerName')}
                        placeholder="e.g., Kavinda Perera"
                        className="w-full border border-champagne/30 bg-obsidian px-4 py-3 text-sm text-ivory"
                      />
                      {form.formState.errors.customerName && (
                        <p className="mt-1 text-xs text-red-300">{form.formState.errors.customerName.message}</p>
                      )}
                    </div>
                    <div>
                      <label htmlFor="customerPhone" className="block text-xs tracking-widest uppercase text-champagne mb-2">
                        Sri Lankan Mobile Number *
                      </label>
                      <input
                        id="customerPhone"
                        type="tel"
                        {...form.register('customerPhone')}
                        placeholder="075 833 7924"
                        className="w-full border border-champagne/30 bg-obsidian px-4 py-3 text-sm text-ivory"
                      />
                      {form.formState.errors.customerPhone && (
                        <p className="mt-1 text-xs text-red-300">{form.formState.errors.customerPhone.message}</p>
                      )}
                    </div>
                    <div>
                      <label htmlFor="customerEmail" className="block text-xs tracking-widest uppercase text-champagne mb-2">
                        Email (Optional)
                      </label>
                      <input
                        id="customerEmail"
                        type="email"
                        {...form.register('customerEmail')}
                        placeholder="you@example.com"
                        className="w-full border border-champagne/30 bg-obsidian px-4 py-3 text-sm text-ivory"
                      />
                      {form.formState.errors.customerEmail && (
                        <p className="mt-1 text-xs text-red-300">{form.formState.errors.customerEmail.message}</p>
                      )}
                    </div>
                    <div className="sm:col-span-2">
                      <label htmlFor="notes" className="block text-xs tracking-widest uppercase text-champagne mb-2">
                        Style Preferences / Notes (Optional)
                      </label>
                      <textarea
                        id="notes"
                        rows={3}
                        {...form.register('notes')}
                        placeholder="Any hair texture notes or preferences..."
                        className="w-full border border-champagne/30 bg-obsidian px-4 py-3 text-sm text-ivory"
                      />
                    </div>
                  </div>
                </div>
              )}

              {/* STEP 7: REVIEW & POLICY */}
              {step === 7 && (
                <div className="space-y-5">
                  <h2 className="font-editorial text-3xl text-ivory">Step 7 — Review &amp; Booking Policy</h2>
                  <div className="border border-champagne/20 bg-obsidian p-5 space-y-3 text-sm">
                    <div className="flex justify-between">
                      <span className="text-taupe">Date &amp; Window</span>
                      <span className="text-ivory font-medium">
                        {activeHold?.date} · {activeHold?.startTime}–{activeHold?.endTime}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-taupe">Assigned Stylist</span>
                      <span className="text-ivory font-medium">{activeHold?.resolvedStylistName}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-taupe">Guest</span>
                      <span className="text-ivory">{form.watch('customerName')} ({form.watch('customerPhone')})</span>
                    </div>
                    <div className="flex justify-between border-t border-champagne/15 pt-3">
                      <span className="text-taupe">Total (Demo Rate)</span>
                      <span className="font-editorial text-2xl text-champagne">
                        {formatLkr(pricing?.subtotalLkr ?? 0)}
                      </span>
                    </div>
                  </div>

                  <label className="flex items-start gap-3 text-xs text-ivory/80 cursor-pointer">
                    <input
                      type="checkbox"
                      {...form.register('acceptedPolicy')}
                      className="mt-0.5 accent-champagne"
                    />
                    <span>
                      I agree to the FIVE SEASONS Booking &amp; Cancellation Policy and consent to receiving automated SMS appointment confirmation and 24-hour / 1-hour reminders.
                    </span>
                  </label>
                </div>
              )}

              {/* STEP 8: CONFIRM OR OPTIONAL DEPOSIT */}
              {step === 8 && (
                <div className="space-y-5">
                  <h2 className="font-editorial text-3xl text-ivory">Step 8 — Confirm Appointment</h2>
                  {pricing?.depositRequired ? (
                    <div className="space-y-3 border border-champagne/30 bg-obsidian p-5">
                      <p className="text-sm text-champagne font-medium">
                        Optional / Configured Deposit: {formatLkr(pricing.depositAmountLkr)}
                      </p>
                      <p className="text-xs text-ivory/75">
                        Extended color rituals support an optional ERP-configured deposit workflow. Choose how you wish to proceed:
                      </p>
                      <div className="grid gap-3 sm:grid-cols-2 pt-2">
                        <label className="border border-champagne/30 p-3 text-xs flex items-center gap-2 cursor-pointer">
                          <input type="radio" value="pay_at_salon" {...form.register('depositOption')} />
                          <span>Confirm &amp; Pay at Salon</span>
                        </label>
                        <label className="border border-champagne/30 p-3 text-xs flex items-center gap-2 cursor-pointer">
                          <input type="radio" value="deposit_now" {...form.register('depositOption')} />
                          <span>Include Deposit ({formatLkr(pricing.depositAmountLkr)})</span>
                        </label>
                      </div>
                    </div>
                  ) : (
                    <div className="flex items-start gap-3 border border-champagne/25 bg-obsidian p-5 text-sm text-ivory/80">
                      <ShieldCheck className="h-5 w-5 text-champagne shrink-0 mt-0.5" />
                      <p>
                        No upfront deposit is required for your selected services. Availability will be revalidated server-side with an idempotency key upon confirmation.
                      </p>
                    </div>
                  )}

                  {submitError && (
                    <div role="alert" className="border border-red-400/50 bg-red-950/40 p-3 text-xs text-red-200">
                      {submitError}
                    </div>
                  )}

                  <button
                    type="button"
                    disabled={submitting || !activeHold}
                    onClick={handleConfirmBooking}
                    className="w-full bg-champagne py-4 text-xs font-semibold tracking-[0.24em] uppercase text-obsidian hover:bg-champagne-light disabled:opacity-50"
                  >
                    {submitting ? 'Revalidating & Confirming...' : 'Confirm & Lock Appointment'}
                  </button>
                </div>
              )}

              {/* Navigation Controls */}
              <div className="mt-8 flex items-center justify-between border-t border-champagne/15 pt-6">
                <button
                  type="button"
                  disabled={step === 1}
                  onClick={() => setStep((s) => Math.max(1, s - 1))}
                  className="border border-champagne/30 px-5 py-2.5 text-xs tracking-widest uppercase text-ivory disabled:opacity-35"
                >
                  Back
                </button>
                {step < 8 && (
                  <button
                    type="button"
                    onClick={async () => {
                      if (step === 1 && selectedServiceIds.length === 0) return;
                      if (step === 5 && !activeHold) return;
                      if (step === 6) {
                        const valid = await form.trigger(['customerName', 'customerPhone', 'customerEmail']);
                        if (!valid) return;
                      }
                      setStep((s) => Math.min(8, s + 1));
                    }}
                    disabled={
                      (step === 1 && selectedServiceIds.length === 0) ||
                      (step === 5 && !activeHold)
                    }
                    className="bg-champagne px-7 py-2.5 text-xs font-semibold tracking-[0.2em] uppercase text-obsidian hover:bg-champagne-light disabled:opacity-40"
                  >
                    Continue
                  </button>
                )}
              </div>
            </motion.div>
          </AnimatePresence>
        </div>

        {/* Live Booking Summary Sidebar */}
        <aside className="lg:col-span-4 space-y-6">
          <div className="border border-champagne/25 bg-obsidian-soft p-6 space-y-4 sticky top-28">
            <p className="editorial-kicker">Reservation Summary</p>
            {selectedServiceIds.length === 0 ? (
              <p className="text-sm text-taupe">Select one or more services to begin.</p>
            ) : (
              <>
                <ul className="space-y-2.5 text-sm border-b border-champagne/15 pb-4">
                  {(pricing?.items ?? []).map((item) => (
                    <li key={item.serviceId} className="flex justify-between gap-2">
                      <span className="text-ivory/85">{item.serviceName}</span>
                      <span className="text-champagne shrink-0">{formatLkr(item.priceLkr)}</span>
                    </li>
                  ))}
                </ul>
                <div className="space-y-2 text-xs text-ivory/75">
                  <div className="flex justify-between">
                    <span className="text-taupe">Stylist</span>
                    <span>{activeHold?.resolvedStylistName ?? (selectedStylistId === 'any' ? 'Any Available' : stylists.find((s) => s.id === selectedStylistId)?.name)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-taupe">Duration</span>
                    <span>{pricing?.totalDurationMinutes ?? 60} min</span>
                  </div>
                  {activeHold && (
                    <div className="flex justify-between text-champagne">
                      <span>Reserved Window</span>
                      <span>{activeHold.date} · {activeHold.startTime}–{activeHold.endTime}</span>
                    </div>
                  )}
                </div>
                <div className="border-t border-champagne/20 pt-4 flex items-baseline justify-between">
                  <span className="text-xs uppercase tracking-widest text-taupe">Total</span>
                  <span className="font-editorial text-3xl text-champagne">
                    {formatLkr(pricing?.subtotalLkr ?? 0)}
                  </span>
                </div>
                <div className="flex items-center gap-2 text-[11px] text-taupe pt-1">
                  <UserCheck className="h-3.5 w-3.5 text-champagne" />
                  <span>Est. +{pricing?.loyaltyPointsEarnedEstimate ?? 0} Loyalty Points</span>
                </div>
              </>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
};
