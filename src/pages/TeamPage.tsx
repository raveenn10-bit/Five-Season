import React from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight } from 'lucide-react';
import { erpApi } from '@/lib/api/client';
import { useI18n } from '@/lib/i18n';

export const TeamPage: React.FC = () => {
  const { t } = useI18n();
  const { data: stylists = [] } = useQuery({ queryKey: ['stylists'], queryFn: erpApi.getStylists });

  return (
    <div className="mx-auto max-w-7xl px-6 pt-32 pb-28 lg:px-10">
      <div className="max-w-3xl space-y-4 border-b border-champagne/20 pb-10">
        <p className="editorial-kicker">Meet the Team</p>
        <h1 className="font-editorial text-5xl sm:text-6xl text-ivory">Artisans of Five Seasons</h1>
        <p className="text-sm leading-relaxed text-ivory/75">
          Founded by Sachindra Sathsara in Akmeemana, Galle. Additional specialist slots below reflect live ERP-configurable team profiles without fabricating staff identities.
        </p>
      </div>

      <div className="mt-12 grid gap-10 md:grid-cols-3">
        {stylists.map((st) => (
          <article key={st.id} className="border border-champagne/15 bg-obsidian-soft flex flex-col">
            <div className="relative aspect-[4/5] overflow-hidden">
              <img src={st.avatarUrl} alt={st.name} loading="lazy" className="h-full w-full object-cover" />
              <span className="absolute bottom-3 left-3 bg-obsidian/85 px-2.5 py-1 text-[10px] tracking-widest uppercase text-champagne">
                {st.isVerifiedFounder ? 'Founder · Conceptual Portrait' : 'ERP Demo Slot · Conceptual'}
              </span>
            </div>
            <div className="p-6 flex-1 flex flex-col justify-between space-y-4">
              <div>
                <p className="text-[11px] tracking-widest uppercase text-taupe">{t(st.role)}</p>
                <h2 className="mt-1 font-editorial text-3xl text-ivory">{st.name}</h2>
                <p className="mt-2 text-sm text-ivory/70">{t(st.bio)}</p>
              </div>
              <div className="flex items-center justify-between border-t border-champagne/15 pt-4">
                <Link to={`/team/${st.slug}`} className="text-xs tracking-widest uppercase text-ivory/80 hover:text-champagne">
                  Profile
                </Link>
                <Link
                  to={`/book?stylist=${st.id}`}
                  className="inline-flex items-center gap-1 text-xs tracking-widest uppercase text-champagne hover:text-champagne-light"
                >
                  <span>Book</span>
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
