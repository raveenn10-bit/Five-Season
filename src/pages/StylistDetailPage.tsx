import React from 'react';
import { Link, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, ArrowRight } from 'lucide-react';
import { erpApi } from '@/lib/api/client';
import { useI18n } from '@/lib/i18n';

export const StylistDetailPage: React.FC = () => {
  const { slug = '' } = useParams();
  const { t } = useI18n();
  const { data: stylists = [] } = useQuery({ queryKey: ['stylists'], queryFn: erpApi.getStylists });
  const { data: services = [] } = useQuery({ queryKey: ['services'], queryFn: erpApi.getServices });

  const stylist = stylists.find((s) => s.slug === slug);
  if (!stylist) {
    return (
      <div className="mx-auto max-w-3xl px-6 pt-36 pb-24 text-center space-y-4">
        <h1 className="font-editorial text-4xl text-ivory">Stylist Profile Not Found</h1>
        <Link to="/team" className="text-xs tracking-widest uppercase text-champagne">← Meet the Team</Link>
      </div>
    );
  }

  const assignedServices = services.filter((s) => stylist.serviceIds.includes(s.id));

  return (
    <div className="mx-auto max-w-6xl px-6 pt-32 pb-28 lg:px-10">
      <Link to="/team" className="inline-flex items-center gap-2 text-xs tracking-widest uppercase text-taupe hover:text-champagne mb-8">
        <ArrowLeft className="h-3.5 w-3.5" />
        <span>All Specialists</span>
      </Link>

      <div className="grid gap-12 lg:grid-cols-12 items-start">
        <div className="lg:col-span-5 relative border border-champagne/20">
          <img src={stylist.avatarUrl} alt={stylist.name} className="aspect-[4/5] w-full object-cover" />
          <span className="absolute bottom-3 left-3 bg-obsidian/85 px-3 py-1 text-[10px] tracking-widest uppercase text-champagne">
            Conceptual Editorial Portrait
          </span>
        </div>
        <div className="lg:col-span-7 space-y-6">
          <p className="editorial-kicker">{t(stylist.role)}</p>
          <h1 className="font-editorial text-5xl text-ivory">{stylist.name}</h1>
          <p className="text-base leading-relaxed text-ivory/80">{t(stylist.bio)}</p>

          <div>
            <h2 className="editorial-kicker mb-3">Specialties</h2>
            <div className="flex flex-wrap gap-2">
              {stylist.specialties.map((sp) => (
                <span key={sp} className="border border-champagne/25 px-3 py-1.5 text-xs text-ivory/85">
                  {sp}
                </span>
              ))}
            </div>
          </div>

          <div className="space-y-3 pt-2">
            <h2 className="editorial-kicker">Bookable Services</h2>
            <div className="divide-y divide-champagne/15 border-y border-champagne/15">
              {assignedServices.map((svc) => (
                <div key={svc.id} className="py-3 flex items-center justify-between">
                  <div>
                    <p className="text-sm text-ivory">{t(svc.name)}</p>
                    <p className="text-xs text-taupe">{svc.baseDurationMinutes} min · {svc.priceLabel}</p>
                  </div>
                  <Link
                    to={`/book?service=${svc.id}&stylist=${stylist.id}`}
                    className="text-xs tracking-widest uppercase text-champagne hover:underline"
                  >
                    Reserve →
                  </Link>
                </div>
              ))}
            </div>
          </div>

          <Link
            to={`/book?stylist=${stylist.id}`}
            className="inline-flex items-center gap-2 bg-champagne px-8 py-4 text-xs font-semibold tracking-[0.22em] uppercase text-obsidian hover:bg-champagne-light"
          >
            <span>Book with {stylist.name}</span>
            <ArrowRight className="h-4 w-4" />
          </Link>
        </div>
      </div>
    </div>
  );
};
