import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { en } from './en';
import { ar } from './ar';

export type Locale = 'ar' | 'en';
export type Direction = 'rtl' | 'ltr';

const LOCALE_STORAGE_KEY = 'storefront_locale';

function detectInitialLocale(): Locale {
  if (typeof window !== 'undefined') {
    const path = window.location.pathname;
    if (path === '/ar' || path.startsWith('/ar/')) return 'ar';
    if (path === '/en' || path.startsWith('/en/')) return 'en';
    const stored = window.localStorage.getItem(LOCALE_STORAGE_KEY);
    if (stored === 'ar' || stored === 'en') return stored;
  }
  return 'en';
}

interface I18nContextValue {
  locale: Locale;
  dir: Direction;
  t: typeof en | typeof ar;
  setLocale: (next: Locale) => void;
  toggleLocale: () => void;
  localize: (enVal: string | null | undefined, arVal: string | null | undefined) => string;
  formatPrice: (amountMinor: number, currency?: string) => string;
  localePrefix: string;
}

const I18nContext = createContext<I18nContextValue | null>(null);

export function I18nProvider({ children }: { children: React.ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>(detectInitialLocale);

  const dir: Direction = locale === 'ar' ? 'rtl' : 'ltr';

  useEffect(() => {
    document.documentElement.lang = locale;
    document.documentElement.dir = dir;
    window.localStorage.setItem(LOCALE_STORAGE_KEY, locale);
  }, [locale, dir]);

  const setLocale = useCallback((next: Locale) => {
    setLocaleState(next);
  }, []);

  const toggleLocale = useCallback(() => {
    setLocaleState((prev) => (prev === 'ar' ? 'en' : 'ar'));
  }, []);

  const localize = useCallback(
    (enVal: string | null | undefined, arVal: string | null | undefined) => {
      if (locale === 'ar') {
        return arVal || enVal || '';
      }
      return enVal || arVal || '';
    },
    [locale]
  );

  const formatPrice = useCallback(
    (amountMinor: number, currency = 'USD') => {
      const major = amountMinor / 100;
      try {
        return new Intl.NumberFormat(locale === 'ar' ? 'ar-YE' : 'en-US', {
          style: 'currency',
          currency,
          minimumFractionDigits: 2,
          maximumFractionDigits: 2,
        }).format(major);
      } catch {
        return `${major.toFixed(2)} ${currency}`;
      }
    },
    [locale]
  );

  const value = useMemo<I18nContextValue>(
    () => ({
      locale,
      dir,
      t: locale === 'ar' ? ar : en,
      setLocale,
      toggleLocale,
      localize,
      formatPrice,
      localePrefix: locale === 'ar' ? '/ar' : '/en',
    }),
    [locale, dir, setLocale, toggleLocale, localize, formatPrice]
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nContextValue {
  const ctx = useContext(I18nContext);
  if (!ctx) {
    throw new Error('useI18n must be used within I18nProvider');
  }
  return ctx;
}
