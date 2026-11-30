import type { Locale } from '@/lib/language';

// The public legal pages (B5): householdkit.app, one page per language (owner decisions
// 2026-11-30). Google Play requires the app to link the privacy policy and a deletion path.
export const LEGAL_SITE = 'https://householdkit.app';

export type LegalPage = 'privacy' | 'deleteAccount';

const PATHS: Record<LegalPage, Record<Locale, string>> = {
  privacy: { en: '/pantryflow/privacy', de: '/pantryflow/datenschutz' },
  deleteAccount: { en: '/pantryflow/delete-account', de: '/pantryflow/konto-loeschen' },
};

export function legalUrl(page: LegalPage, locale: Locale): string {
  return LEGAL_SITE + PATHS[page][locale];
}
