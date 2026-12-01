import { useState } from 'react';
import { Alert } from 'react-native';
import { usePreventRemove } from 'expo-router';
import { useTranslation } from '@/lib/i18n';

// Asks before a screen with unsaved input closes. One guard covers the hardware Back,
// the header back and the Cancel/Done button, as all of them remove the screen.
// A discard confirmed by the user re-dispatches the prevented action and never asks twice.
// The returned function lets a legitimate exit (a finished save or delete) skip the question.
export function useDiscardGuard(dirty: boolean): () => void {
  const { t } = useTranslation();
  const [leaving, setLeaving] = useState(false);
  const disablePrevention = usePreventRemove(dirty && !leaving, ({ repeat }) => {
    Alert.alert(t('item_discard_title'), t('item_discard_message'), [
      { text: t('item_keep_editing'), style: 'cancel' },
      {
        text: t('item_discard_confirm'),
        style: 'destructive',
        onPress: () => { setLeaving(true); repeat(); },
      },
    ]);
  });
  return () => { setLeaving(true); disablePrevention(); };
}
