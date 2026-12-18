import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, Clock } from 'lucide-react';
import type { ServiceCategory } from '@shared/types/erp-contracts';
import { erpApi } from '@/lib/api/client';
import { useI18n } from '@/lib/i18n';

const CATEGORIES: Array<{ id: 'all' | ServiceCategory; label: string }> = [
  { id: 'all', label: 'All Rituals' },
  { id: 'haircut', label: 'Haircuts' },
  { id: 'grooming', label: 'Grooming' },
  { id: 'styling', label: 'Styling' },
  { id: 'coloring', label: 'Coloring' },
  { id: 'skincare', label: 'Skincare' },
  { id: 'nails', label: 'Nails' },
];

export const ServicesPage: React.FC = () => {
  const { t } = useI18n();
  const [activeCategory, setActiveCategory] = useState<'all' | ServiceCategory>('all');
  const { data: services = [] } = useQuery({ queryKey: ['services'], queryFn: erpApi.getServices });

  const filtered =
    activeCategory === 'all' ? services : services.filter((s) => s.category === activeCategory);

  return (
    <div className="mx-auto max-w-7xl px-6 pt-32 pb-28 lg:px-10">
      <div className="max-w-3xl space-y-4 border-b border-champagne/20 pb-10">
        <p className="editorial-kicker">The Ritual Menu</p>
        <h1 className="font-editorial text-5xl sm:text-6xl text-ivory">Services &amp; Treatments</h1>
        <p className="text-sm leading-relaxed text-ivory/75">
          Every service duration, buffer, and staff-specific price is synchronized live from the FIVE SEASONS ERP.
        </p>
      </div>

      <div className="mt-8 flex flex-wrap gap-2" role="tablist" aria-label="Filter services by category">
        {CATEGORIES.map((cat) => (
          <button
            key={cat.id}
            type="button"
            role="tab"
            aria-selected={activeCategory === cat.id}
            onClick={() => setActiveCategory(cat.id)}
            className={`border px-4 py-2 text-xs tracking-[0.18em] uppercase transition-colors ${
              activeCategory === cat.id
                ? 'border-champagne bg-champagne text-obsidian font-semibold'
                : 'border-champagne/25 text-ivory/80 hover:border-champagne'
            }`}
          >
            {cat.label}
          </button>
        ))}
      </div>

      <div className="mt-12 grid gap-10 md:grid-cols-2 lg:grid-cols-3">
        {filtered.map((svc) => (
          <article key={svc.id} className="group border border-champagne/15 bg-obsidian-soft flex flex-col">
            <Link to={`/services/${svc.slug}`} className="relative aspect-[4/5] overflow-hidden block">
              <img
                src={svc.imageUrl}
                alt={t(svc.name)}
                loading="lazy"
                className="h-full w-full object-cover transition-transform duration-700 group-hover:scale-105"
              />
              {svc.imageIsConceptual && (
                <span className="absolute bottom-3 left-3 bg-obsidian/80 px-2.5 py-1 text-[10px] tracking-widest uppercase text-champagne">
                  Conceptual
                </span>
              )}
            </Link>
            <div className="p-6 flex-1 flex flex-col justify-between space-y-5">
              <div>
                <p className="text-[11px] tracking-[0.2em] uppercase text-taupe flex items-center gap-2">
                  <span>{svc.category}</span>
                  <span>·</span>
                  <span className="inline-flex items-center gap-1">
                    <Clock className="h-3 w-3" /> {svc.baseDurationMinutes} min
                  </span>
                </p>
                <h2 className="mt-2 font-editorial text-3xl text-ivory">
                  <Link to={`/services/${svc.slug}`} className="hover:text-champagne">
                    {t(svc.name)}
                  </Link>
                </h2>
                <p className="mt-2 text-sm text-ivory/70">{t(svc.shortDescription)}</p>
              </div>
              <div className="flex items-center justify-between border-t border-champagne/15 pt-4">
                <span className="text-sm font-medium text-champagne">{svc.priceLabel}</span>
                <Link
                  to={`/book?service=${svc.id}`}
                  className="inline-flex items-center gap-1.5 text-xs tracking-widest uppercase text-ivory hover:text-champagne"
                >
                  <span>Reserve</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>
            </div>
          </article>
        ))}
      </div>
    </div>
  );
};
