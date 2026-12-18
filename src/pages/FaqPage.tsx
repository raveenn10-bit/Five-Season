import React from 'react';
import { useQuery } from '@tanstack/react-query';
import * as Accordion from '@radix-ui/react-accordion';
import { ChevronDown } from 'lucide-react';
import { erpApi } from '@/lib/api/client';
import { useI18n } from '@/lib/i18n';

export const FaqPage: React.FC = () => {
  const { t } = useI18n();
  const { data: content } = useQuery({ queryKey: ['content'], queryFn: erpApi.getPublicContent });

  return (
    <div className="mx-auto max-w-4xl px-6 pt-32 pb-28">
      <div className="space-y-4 border-b border-champagne/20 pb-8">
        <p className="editorial-kicker">Guest Assistance</p>
        <h1 className="font-editorial text-5xl text-ivory">Frequently Asked Questions</h1>
      </div>

      <Accordion.Root type="single" collapsible className="mt-8 divide-y divide-champagne/15 border-b border-champagne/15">
        {(content?.faqs ?? []).map((faq) => (
          <Accordion.Item key={faq.id} value={faq.id}>
            <Accordion.Header>
              <Accordion.Trigger className="group flex w-full items-center justify-between py-5 text-left text-base text-ivory hover:text-champagne">
                <span>{t(faq.question)}</span>
                <ChevronDown className="h-4 w-4 text-champagne transition-transform duration-300 group-data-[state=open]:rotate-180" />
              </Accordion.Trigger>
            </Accordion.Header>
            <Accordion.Content className="pb-5 text-sm leading-relaxed text-ivory/75">
              {t(faq.answer)}
            </Accordion.Content>
          </Accordion.Item>
        ))}
      </Accordion.Root>
    </div>
  );
};
