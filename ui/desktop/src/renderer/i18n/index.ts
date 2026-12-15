import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import { en } from './en';
import { ru } from './ru';
import { s24En, s24Ru } from './s24';
import { s24iEn, s24iRu } from './s24i';
import { s25En, s25Ru } from './s25';
import { s23En, s23Ru } from './s23';
import { s22aEn, s22aRu } from './s22a';
import { s22bEn, s22bRu } from './s22b';
import { s22cEn, s22cRu } from './s22c';

void i18n.use(initReactI18next).init({
  resources: {
    en: { translation: { ...en, s24: s24En, s24i: s24iEn, s25: s25En, s23: s23En, s22a: s22aEn, s22b: s22bEn, s22c: s22cEn } },
    ru: { translation: { ...ru, s24: s24Ru, s24i: s24iRu, s25: s25Ru, s23: s23Ru, s22a: s22aRu, s22b: s22bRu, s22c: s22cRu } },
  },
  lng: 'en',
  fallbackLng: 'en',
  interpolation: {
    escapeValue: false,
  },
});

export default i18n;
