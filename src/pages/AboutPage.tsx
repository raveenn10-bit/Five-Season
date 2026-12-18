import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';

export const AboutPage: React.FC = () => (
  <div className="mx-auto max-w-6xl px-6 pt-32 pb-28 lg:px-10 space-y-20">
    <div className="grid gap-12 lg:grid-cols-12 items-center">
      <div className="lg:col-span-6 space-y-6">
        <p className="editorial-kicker">The Fifth Element</p>
        <h1 className="font-editorial text-5xl sm:text-6xl text-ivory leading-tight">
          Beyond Beauty. Beyond Seasons.
        </h1>
        <p className="text-base leading-relaxed text-ivory/80">
          Founded by Sachindra Sathsara in Kuruduwatta, Akmeemana, Galle, Salon FiveSeason brings architectural discipline and calm hospitality to modern hair, beard grooming, coloring, and botanical care.
        </p>
        <p className="text-sm leading-relaxed text-ivory/70">
          Our creative direction—The Fifth Element—bridges timeless craftsmanship with intelligent digital scheduling engineered by Harsh Apex Digital Solutions, ensuring every visit begins smoothly before you even step into the studio.
        </p>
        <Link
          to="/book"
          className="inline-flex items-center gap-2 bg-champagne px-7 py-3.5 text-xs font-semibold tracking-[0.2em] uppercase text-obsidian"
        >
          <span>Reserve Your Visit</span>
          <ArrowRight className="h-4 w-4" />
        </Link>
      </div>
      <div className="lg:col-span-6 relative border border-champagne/25">
        <img
          src="/images/interior/atelier-sanctuary-concept.webp"
          alt="Conceptual Five Seasons interior"
          className="aspect-[16/10] w-full object-cover"
        />
        <span className="absolute bottom-3 left-3 bg-obsidian/85 px-3 py-1 text-[10px] tracking-widest uppercase text-champagne">
          Conceptual Interior Architecture
        </span>
      </div>
    </div>

    <div className="grid gap-6 md:grid-cols-3 border-t border-champagne/20 pt-14">
      {[
        ['Precision Craft', 'Clean fades, natural texture, and tailored proportions built around your individuality.'],
        ['Transparent Scheduling', 'Live ERP availability, staff-specific rates, and server-side 5-minute slot locks.'],
        ['Authentic Integrity', 'Zero fabricated reviews or misleading claims—every business detail is managed live through our ERP.'],
      ].map(([title, copy]) => (
        <div key={title} className="border border-champagne/15 bg-obsidian-soft p-6 space-y-2">
          <h2 className="font-editorial text-3xl text-champagne">{title}</h2>
          <p className="text-sm leading-relaxed text-ivory/75">{copy}</p>
        </div>
      ))}
    </div>
  </div>
);
