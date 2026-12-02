import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert } from 'react-native';
import { useShoppingItems } from '@/hooks/useShoppingItems';
import { useHouseholdScope } from '@/hooks/household-scope';
import { hasOpenShoppingEntry, isUnconfirmedWrite, shoppingErrorKey } from '@/lib/shopping-data';
import { offersShoppingAdd } from '@/lib/pantry-shopping';
import { useTranslation } from '@/lib/i18n';
import type { PantryItem } from '@/lib/pantry-data';
import type { StatusKey } from '@/lib/theme';

// Resolves true on the affirmative button, false on the other button or dismissal.
export function ask(title: string, message: string, addLabel: string, skipLabel: string): Promise<boolean> {
  return new Promise((resolve) => {
    Alert.alert(
      title,
      message,
      [
        { text: skipLabel, style: 'cancel', onPress: () => resolve(false) },
        { text: addLabel, onPress: () => resolve(true) },
      ],
      { cancelable: true, onDismiss: () => resolve(false) },
    );
  });
}

export function notice(title: string, message: string, okLabel: string): Promise<void> {
  return new Promise((resolve) => {
    Alert.alert(title, message, [{ text: okLabel, onPress: () => resolve() }],
      { cancelable: true, onDismiss: () => resolve() });
  });
}

// The D3 sequence shared by every screen that changes a pantry status: offer a
// shopping add after a change to low or out, add the saved item on Yes, and show
// a failure notice. It never touches pantry state. `prompting` is true while the
// dialog or its notice is unanswered (KAN-36).
export function useShoppingPrompt() {
  const { t } = useTranslation();
  const { addItem, items, loading, error, scopeCheck } = useShoppingItems();
  const { householdId } = useHouseholdScope();
  const householdRef = useRef(householdId);
  householdRef.current = householdId;
  // The list state is read through a ref so a decision sees the current list, not the render the tap happened in.
  const listRef = useRef({ items, loading, error });
  listRef.current = { items, loading, error };
  const token = useRef(0);
  const mounted = useRef(true);
  const [prompting, setPrompting] = useState(false);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; token.current++; };
  }, []);

  // Invalidating ends any open prompt's claim on `prompting`, so clear it here:
  // the obsolete offer's finally no longer owns the state.
  const invalidate = useCallback(() => { token.current++; setPrompting(false); }, []);

  // A household or identity change makes every open prompt obsolete, even if the
  // household later changes back.
  const seenHousehold = useRef(householdId);
  useEffect(() => {
    if (seenHousehold.current === householdId) return;
    seenHousehold.current = householdId;
    token.current++;
    setPrompting(false);
  }, [householdId]);

  // The synchronous decision shared by offer() and the caller's announcement: a change to low or out
  // in the current household that is not already open on the list (KAN-138). While the list is loading
  // or failed, ask as before.
  const wouldOffer = (saved: PantryItem, previous: StatusKey): boolean => {
    if (!offersShoppingAdd(previous, saved.status) || saved.household_id !== householdRef.current) return false;
    const list = listRef.current;
    return list.loading || Boolean(list.error) || !hasOpenShoppingEntry(list.items, { name: saved.name, pantryItemId: saved.id });
  };

  const offer = async (args: { saved: PantryItem; previous: StatusKey; current: () => boolean }): Promise<void> => {
    const { saved, previous, current } = args;
    if (!current() || !wouldOffer(saved, previous)) return;
    const mine = ++token.current;
    const household = householdRef.current;
    const valid = () => current() && token.current === mine && householdRef.current === household;
    setPrompting(true);
    try {
      const wanted = await ask(t('shopping_prompt_title'), saved.name, t('shopping_prompt_add'), t('shopping_prompt_skip'));
      if (!wanted || !valid()) return;
      // Once the add has started its failure must reach the user even after the screen closed or lost
      // focus (KAN-160); only a sign-out, another account or a household change silences it.
      const stillInScope = scopeCheck();
      try {
        await addItem({ name: saved.name, pantryItemId: saved.id, category: saved.category });
      } catch (shoppingError) {
        if (!stillInScope()) return;
        await notice(t(isUnconfirmedWrite(shoppingError) ? 'shopping_add_unconfirmed_title' : 'shopping_prompt_failed_title'), `${saved.name}\n${t(shoppingErrorKey(shoppingError))}`, t('common_ok'));
      }
    } finally {
      if (mounted.current && token.current === mine) setPrompting(false);
    }
  };

  return { prompting, offer, wouldOffer, invalidate };
}
