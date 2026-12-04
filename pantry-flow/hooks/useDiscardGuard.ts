import { useEffect, useRef, useState } from 'react';
import { Alert } from 'react-native';
import { usePreventRemove } from 'expo-router';
import { useTranslation } from '@/lib/i18n';

// Asks before a screen with unsaved input closes. One guard covers the hardware Back,
// the header back and the Cancel/Done button, as all of them remove the screen.
// A discard confirmed by the user re-dispatches the prevented action and never asks twice.
// The returned function lets a legitimate exit (a finished save or delete) skip the question.
// It returns true while a question is still open: the caller then must not close the
// screen itself, because the answer decides (Discard leaves, Keep editing stays).
export function useDiscardGuard(dirty: boolean): () => boolean {
  const { t } = useTranslation();
  const [leaving, setLeaving] = useState(false);
  const asking = useRef(false);
  const mounted = useRef(true);
  // Staying on the screen ends the exit: new edits must be asked about again.
  const stay = () => { asking.current = false; if (mounted.current) setLeaving(false); };
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  const disablePrevention = usePreventRemove(dirty && !leaving, ({ repeat }) => {
    asking.current = true;
    Alert.alert(t('item_discard_title'), t('item_discard_message'), [
      { text: t('item_keep_editing'), style: 'cancel', onPress: stay },
      {
        text: t('item_discard_confirm'),
        style: 'destructive',
        onPress: () => {
          asking.current = false;
          // A screen that has closed meanwhile has nothing left to leave.
          if (!mounted.current) return;
          setLeaving(true);
          repeat();
        },
      },
    ], { cancelable: true, onDismiss: stay }); // KAN-204: Back is Keep editing
  });
  return () => { setLeaving(true); disablePrevention(); return asking.current; };
}
