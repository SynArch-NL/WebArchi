// The i18n structure of the web app: i18next with the English catalogue of `@webarchi/texts`
// (decision G, ADR-0013).

import { en } from '@webarchi/texts';
import i18next from 'i18next';
import { initReactI18next } from 'react-i18next';

declare module 'i18next' {
  interface CustomTypeOptions {
    defaultNS: 'translation';
    resources: { translation: typeof en };
  }
}

/** Starts i18next once; components then use `useTranslation`. */
export function startI18n(): typeof i18next {
  if (!i18next.isInitialized) {
    void i18next.use(initReactI18next).init({
      lng: 'en',
      fallbackLng: 'en',
      resources: { en: { translation: en } },
      interpolation: { escapeValue: false },
      initAsync: false,
    });
  }
  return i18next;
}
