import React from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight } from 'lucide-react';
import { erpApi } from '@/lib/api/client';
import { useI18n } from '@/lib/i18n';

export const OffersPage: React.FC = () => {
  const { t } = useI18n();
  const { data: content } = useQuery({ queryKey: ['content'], queryFn: erpApi.getPublicContent });

  return (
    <div className="mx-auto max-w-6xl px-6 pt-32 pb-28 lg:px-10 space-y-12">
      <div className="max-w-3xl space-y-4 border-b border-champagne/20 pb-8">
        <p className="editorial-kicker">Curated Suites</p>
        <h1 className="font-editorial text-5xl sm:text-6xl text-ivory">Offers &amp; Packages</h1>
        <p className="text-sm text-ivory/75">
          Seasonal grooming and beauty suites editable directly from the FIVE SEASONS ERP website management module.
        </p>
      </div>

      <div className="grid gap-10 md:grid-cols-2">
        {(content?.offers ?? []).map((offer) => (
          <article key={offer.id} className="border border-champagne/25 bg-obsidian-soft flex flex-col">
            <div className="relative aspect-[4/3] overflow-hidden">
              <img src={offer.imageUrl} alt={t(offer.title)} loading="lazy" className="h-full w-full object-cover" />
              <span className="absolute top-3 left-3 bg-obsidian/85 px-3 py-1 text-[10px] tracking-widest uppercase text-champagne">
                {offer.badge}
              </span>
            </div>
            <div className="p-6 sm:p-8 flex-1 flex flex-col justify-between space-y-5">
              <div>
                <h2 className="font-editorial text-3xl text-ivory">{t(offer.title)}</h2>
                <p className="mt-2 text-sm text-ivory/75">{t(offer.subtitle)}</p>
                <p className="mt-3 text-xs text-taupe">{offer.validNote}</p>
              </div>
              <Link
                to={`/book?service=${offer.serviceIds[0] ?? ''}`}
                className="inline-flex items-center justify-center gap-2 bg-champagne py-3.5 text-xs font-semibold tracking-[0.2em] uppercase text-obsidian hover:bg-champagne-light"
              >
                <span>Reserve This Suite</span>
                <ArrowRight className="h-4 w-4" />
              </Link>
            </div>
          </article>
        ))}
      </div>
    </div>
  );
};
