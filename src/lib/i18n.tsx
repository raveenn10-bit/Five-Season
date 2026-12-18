import React, { createContext, useContext, useState } from 'react';
import type { LanguageCode, LocalizedText } from '@shared/types/erp-contracts';

interface I18nContextValue {
  lang: LanguageCode;
  setLang: (lang: LanguageCode) => void;
  toggleLang: () => void;
  t: (text: LocalizedText | string) => string;
}

const I18nContext = createContext<I18nContextValue | null>(null);

export const I18nProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [lang, setLang] = useState<LanguageCode>('en');

  const toggleLang = () => setLang((prev) => (prev === 'en' ? 'si' : 'en'));

  const t = (text: LocalizedText | string) => {
    if (typeof text === 'string') return text;
    return text[lang] || text.en;
  };

  return (
    <I18nContext.Provider value={{ lang, setLang, toggleLang, t }}>
      <div className={lang === 'si' ? 'font-sinhala' : ''}>{children}</div>
    </I18nContext.Provider>
  );
};

export function useI18n() {
  const ctx = useContext(I18nContext);
  if (!ctx) throw new Error('useI18n must be used inside I18nProvider');
  return ctx;
}
