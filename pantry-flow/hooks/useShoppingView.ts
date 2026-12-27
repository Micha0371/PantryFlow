import { useCallback, useEffect, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Sentry from '@sentry/react-native';
import { reportHandledError } from '@/lib/crash-reporting';
import { parseShoppingView, shoppingViewKey, type ShoppingView } from '@/lib/shopping-view';

// KAN-319: the remembered Shopping view. List until the stored choice has been read (and without a user);
// a read that answers after a newer choice or for an earlier account is dropped.
export function useShoppingView(userId: string | undefined): { view: ShoppingView; setView: (next: ShoppingView) => void } {
  const [view, setViewState] = useState<ShoppingView>('list');
  const currentUser = useRef(userId);
  // True once the user chose a view for the current account: an older read must not override it.
  const chosen = useRef(false);
  currentUser.current = userId;

  useEffect(() => {
    chosen.current = false;
    setViewState('list');
    if (!userId) return;
    AsyncStorage.getItem(shoppingViewKey(userId))
      .then((raw) => {
        if (currentUser.current === userId && !chosen.current) setViewState(parseShoppingView(raw));
      })
      // The default List stays, as when nothing is stored.
      .catch(() => {});
  }, [userId]);

  const setView = useCallback((next: ShoppingView) => {
    chosen.current = true;
    setViewState(next);
    const id = currentUser.current;
    if (!id) return;
    // The choice stays for this run; only keeping it over a restart failed.
    AsyncStorage.setItem(shoppingViewKey(id), next).catch((error: unknown) => reportHandledError(Sentry, 'shopping-view-write', error));
  }, []);

  return { view, setView };
}
