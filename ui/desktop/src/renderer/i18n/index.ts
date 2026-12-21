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
import { s22dEn, s22dRu } from './s22d';
import { s28En, s28Ru } from './s28';
import { s31En, s31Ru } from './s31';

void i18n.use(initReactI18next).init({
  resources: {
    en: { translation: { ...en, s24: s24En, s24i: s24iEn, s25: s25En, s23: s23En, s22a: s22aEn, s22b: s22bEn, s22c: s22cEn, s22d: s22dEn, s28: s28En, s31: s31En } },
    ru: { translation: { ...ru, s24: s24Ru, s24i: s24iRu, s25: s25Ru, s23: s23Ru, s22a: s22aRu, s22b: s22bRu, s22c: s22cRu, s22d: s22dRu, s28: s28Ru, s31: s31Ru } },
  },
  lng: 'en',
  fallbackLng: 'en',
  interpolation: {
    escapeValue: false,
  },
});

export default i18n;
