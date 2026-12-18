import React from 'react';
import { VERIFIED_BUSINESS_CONTENT } from '@/lib/api/devDemoAdapter';

export const PrivacyPolicyPage: React.FC = () => (
  <div className="mx-auto max-w-4xl px-6 pt-32 pb-28 space-y-8">
    <div className="border-b border-champagne/20 pb-6">
      <p className="editorial-kicker">Legal &amp; Data Protection</p>
      <h1 className="mt-2 font-editorial text-5xl text-ivory">Privacy Policy</h1>
    </div>
    <div className="space-y-5 text-sm leading-relaxed text-ivory/80">
      <p>
        Salon FiveSeason by Sachindra Sathsara ({VERIFIED_BUSINESS_CONTENT.verifiedContact.addressLine}) collects only the personal information required to schedule appointments, send SMS confirmations and reminders, and maintain your loyalty and invoice history.
      </p>
      <p>
        We never expose another guest&apos;s personal details in public availability views, and we never sell or share customer phone numbers or booking histories with third parties outside essential SMS and hosting infrastructure.
      </p>
      <p>
        To request data updates or deletion, contact us at{' '}
        <a href={`mailto:${VERIFIED_BUSINESS_CONTENT.verifiedContact.email}`} className="text-champagne underline">
          {VERIFIED_BUSINESS_CONTENT.verifiedContact.email}
        </a>{' '}
        or call {VERIFIED_BUSINESS_CONTENT.verifiedContact.phoneDisplay}.
      </p>
    </div>
  </div>
);

export const BookingPolicyPage: React.FC = () => (
  <div className="mx-auto max-w-4xl px-6 pt-32 pb-28 space-y-8">
    <div className="border-b border-champagne/20 pb-6">
      <p className="editorial-kicker">Appointments &amp; Etiquette</p>
      <h1 className="mt-2 font-editorial text-5xl text-ivory">Booking &amp; Cancellation Policy</h1>
    </div>
    <div className="space-y-5 text-sm leading-relaxed text-ivory/80">
      <p>
        <strong className="text-champagne">5-Minute Slot Hold:</strong> Selecting a time slot places a temporary 5-minute server-side lock while you complete your booking. Unconfirmed holds automatically expire and return to live availability.
      </p>
      <p>
        <strong className="text-champagne">Rescheduling &amp; Cancellations:</strong> Eligible appointments may be rescheduled or cancelled online via the Manage Appointment link or your Customer Portal. Please notify us at least 4 hours before your appointment window so another guest may reserve the stylist.
      </p>
      <p>
        <strong className="text-champagne">Extended Treatments &amp; Deposits:</strong> Multi-hour services occupy consecutive 60-minute slots and may display an optional ERP-configured deposit requirement prior to confirmation.
      </p>
    </div>
  </div>
);
