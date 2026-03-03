import { LOCALE_EN } from './en.js';
import { LOCALE_KO } from './ko.js';

export type Locale = 'ko' | 'en';
export type TranslationKey = keyof typeof LOCALE_KO;
type LocaleDictionary = Record<TranslationKey, string>;

const LOCALES: Record<Locale, LocaleDictionary> = {
  ko: LOCALE_KO,
  en: LOCALE_EN,
};

let currentLocale: Locale = navigator.language?.toLowerCase().startsWith('ko') ? 'ko' : 'en';

export function t(key: TranslationKey): string {
  const localePack = LOCALES[currentLocale];
  return localePack[key] ?? key;
}

export function setLocale(locale: Locale): void {
  currentLocale = locale;
}

export function getLocale(): Locale {
  return currentLocale;
}
