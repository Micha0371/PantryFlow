import { useCallback, useState } from 'react';
import { Linking } from 'react-native';
import { useTranslation } from '@/lib/i18n';
import { legalUrl, type LegalPage } from '@/lib/legal-links';

// Opens a public legal page in the browser, in the app language. `failed` is true after an open
// that was refused, until the next attempt (shown as err_open_link). Shared by Settings and the auth screens.
export function useOpenLegalPage() {
  const { locale } = useTranslation();
  const [failed, setFailed] = useState(false);

  const open = useCallback(async (page: LegalPage) => {
    setFailed(false);
    try {
      await Linking.openURL(legalUrl(page, locale));
    } catch {
      setFailed(true);
    }
  }, [locale]);

  return { open, failed };
}
