import React from 'react';
import { Link, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, ArrowRight, Check, Clock } from 'lucide-react';
import { erpApi } from '@/lib/api/client';
import { useI18n } from '@/lib/i18n';

export const ServiceDetailPage: React.FC = () => {
  const { slug = '' } = useParams();
  const { t } = useI18n();
  const { data: services = [] } = useQuery({ queryKey: ['services'], queryFn: erpApi.getServices });
  const service = services.find((s) => s.slug === slug);

  if (!service) {
    return (
      <div className="mx-auto max-w-3xl px-6 pt-36 pb-24 text-center space-y-4">
        <h1 className="font-editorial text-4xl text-ivory">Service Not Found</h1>
        <Link to="/services" className="text-xs tracking-widest uppercase text-champagne hover:underline">
          ← Return to Services
        </Link>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-6xl px-6 pt-32 pb-28 lg:px-10">
      <Link to="/services" className="inline-flex items-center gap-2 text-xs tracking-widest uppercase text-taupe hover:text-champagne mb-8">
        <ArrowLeft className="h-3.5 w-3.5" />
        <span>All Services</span>
      </Link>

      <div className="grid gap-12 lg:grid-cols-12 items-start">
        <div className="lg:col-span-5 relative border border-champagne/20 bg-obsidian-soft">
          <img
            src={service.imageUrl}
            alt={t(service.name)}
            className="aspect-[4/5] w-full object-cover"
          />
          {service.imageIsConceptual && (
            <span className="absolute bottom-3 left-3 bg-obsidian/85 px-3 py-1 text-[10px] tracking-widest uppercase text-champagne">
              Conceptual Editorial Imagery
            </span>
          )}
        </div>

        <div className="lg:col-span-7 space-y-6">
          <p className="editorial-kicker">{service.category}</p>
          <h1 className="font-editorial text-5xl text-ivory">{t(service.name)}</h1>
          <p className="text-base leading-relaxed text-ivory/80">{t(service.description)}</p>

          <div className="grid grid-cols-2 gap-4 border-y border-champagne/20 py-5">
            <div>
              <p className="text-[11px] uppercase tracking-widest text-taupe">Duration</p>
              <p className="mt-1 flex items-center gap-2 font-editorial text-2xl text-ivory">
                <Clock className="h-4 w-4 text-champagne" />
                {service.baseDurationMinutes} min
              </p>
            </div>
            <div>
              <p className="text-[11px] uppercase tracking-widest text-taupe">Rate (ERP Managed)</p>
              <p className="mt-1 font-editorial text-2xl text-champagne">{service.priceLabel}</p>
            </div>
          </div>

          <div className="space-y-3">
            <h2 className="editorial-kicker">What the Ritual Includes</h2>
            <ul className="space-y-2.5">
              {service.ritualSteps.map((step) => (
                <li key={step} className="flex items-start gap-3 text-sm text-ivory/80">
                  <Check className="h-4 w-4 text-champagne shrink-0 mt-0.5" />
                  <span>{step}</span>
                </li>
              ))}
            </ul>
          </div>

          <div className="pt-4">
            <Link
              to={`/book?service=${service.id}`}
              className="inline-flex items-center gap-2 bg-champagne px-8 py-4 text-xs font-semibold tracking-[0.22em] uppercase text-obsidian hover:bg-champagne-light"
            >
              <span>Book This Service</span>
              <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
};
