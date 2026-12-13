export interface PluralForms {
  one: string;
  few?: string;
  many?: string;
  other?: string;
}

/** Returns the localized plural form for Russian (one/few/many) and English (one/other). */
export function pluralRuEn(count: number, language: string, forms: PluralForms): string {
  const n = Math.abs(Math.trunc(count));
  if (language.startsWith('ru')) {
    const mod10 = n % 10;
    const mod100 = n % 100;
    if (mod10 === 1 && mod100 !== 11) return forms.one;
    if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) {
      return forms.few ?? forms.many ?? forms.other ?? forms.one;
    }
    return forms.many ?? forms.other ?? forms.few ?? forms.one;
  }
  return n === 1 ? forms.one : (forms.other ?? forms.many ?? forms.one);
}
