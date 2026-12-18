import React, { useState } from 'react';
import { CheckCircle2, Mail, MapPin, MessageCircle, Phone } from 'lucide-react';
import { VERIFIED_BUSINESS_CONTENT } from '@/lib/api/devDemoAdapter';

export const ContactPage: React.FC = () => {
  const contact = VERIFIED_BUSINESS_CONTENT.verifiedContact;
  const [submitted, setSubmitted] = useState(false);

  return (
    <div className="mx-auto max-w-6xl px-6 pt-32 pb-28 lg:px-10">
      <div className="max-w-3xl space-y-4 border-b border-champagne/20 pb-8">
        <p className="editorial-kicker">Concierge &amp; Directions</p>
        <h1 className="font-editorial text-5xl sm:text-6xl text-ivory">Contact Five Seasons</h1>
        <p className="text-sm text-ivory/75">
          Verified studio contact details for Salon FiveSeason by Sachindra Sathsara in Galle, Sri Lanka.
        </p>
      </div>

      <div className="mt-12 grid gap-12 lg:grid-cols-12">
        <div className="lg:col-span-5 space-y-6">
          <div className="border border-champagne/20 bg-obsidian-soft p-6 space-y-4 text-sm">
            <div className="flex items-start gap-3">
              <MapPin className="h-5 w-5 text-champagne shrink-0 mt-0.5" />
              <div>
                <p className="text-xs uppercase tracking-widest text-taupe">Address</p>
                <p className="text-ivory mt-0.5">{contact.addressLine}</p>
                <p className="text-xs text-taupe mt-0.5">{contact.servingArea}</p>
              </div>
            </div>
            <div className="flex items-start gap-3">
              <Phone className="h-5 w-5 text-champagne shrink-0 mt-0.5" />
              <div>
                <p className="text-xs uppercase tracking-widest text-taupe">Telephone / WhatsApp</p>
                <a href={`tel:${contact.whatsappE164}`} className="text-ivory hover:text-champagne">
                  {contact.phoneDisplay} ({contact.whatsappE164})
                </a>
              </div>
            </div>
            <div className="flex items-start gap-3">
              <Mail className="h-5 w-5 text-champagne shrink-0 mt-0.5" />
              <div>
                <p className="text-xs uppercase tracking-widest text-taupe">Email</p>
                <a href={`mailto:${contact.email}`} className="text-ivory hover:text-champagne">
                  {contact.email}
                </a>
              </div>
            </div>
          </div>

          <div className="flex flex-col gap-3">
            <a
              href={`https://wa.me/94758337924?text=${encodeURIComponent('Hello Salon FiveSeason, I have a question regarding appointments.')}`}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center justify-center gap-2 bg-botanical border border-champagne/40 py-3.5 text-xs font-semibold tracking-[0.2em] uppercase text-ivory hover:bg-champagne hover:text-obsidian transition-colors"
            >
              <MessageCircle className="h-4 w-4" />
              <span>Chat on WhatsApp</span>
            </a>
            <a
              href={`https://maps.google.com/?q=${encodeURIComponent(contact.googleMapsQuery)}`}
              target="_blank"
              rel="noopener noreferrer"
              className="border border-champagne/30 py-3.5 text-center text-xs tracking-[0.2em] uppercase text-ivory hover:border-champagne"
            >
              Open in Google Maps
            </a>
          </div>
        </div>

        <div className="lg:col-span-7 border border-champagne/20 bg-obsidian-soft p-6 sm:p-8">
          <h2 className="font-editorial text-3xl text-ivory mb-5">Send an Inquiry</h2>
          {submitted ? (
            <div className="flex items-start gap-3 border border-champagne/40 bg-botanical-deep p-5 text-sm text-ivory">
              <CheckCircle2 className="h-5 w-5 text-champagne shrink-0 mt-0.5" />
              <p>Thank you for reaching out. Our concierge team will respond via phone or WhatsApp shortly.</p>
            </div>
          ) : (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                setSubmitted(true);
              }}
              className="space-y-4"
            >
              <div className="grid gap-4 sm:grid-cols-2">
                <input
                  required
                  type="text"
                  placeholder="Your Name"
                  className="border border-champagne/30 bg-obsidian px-4 py-3 text-sm text-ivory"
                />
                <input
                  required
                  type="tel"
                  placeholder="Mobile Number (e.g. 075 833 7924)"
                  className="border border-champagne/30 bg-obsidian px-4 py-3 text-sm text-ivory"
                />
              </div>
              <input
                type="email"
                placeholder="Email (Optional)"
                className="w-full border border-champagne/30 bg-obsidian px-4 py-3 text-sm text-ivory"
              />
              <textarea
                required
                rows={4}
                placeholder="How can we assist you?"
                className="w-full border border-champagne/30 bg-obsidian px-4 py-3 text-sm text-ivory"
              />
              <button
                type="submit"
                className="bg-champagne px-8 py-3.5 text-xs font-semibold tracking-[0.22em] uppercase text-obsidian hover:bg-champagne-light"
              >
                Send Inquiry
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
