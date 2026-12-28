import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, AppState, Keyboard, TextInput, RefreshControl, ScrollView, SectionList, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { EmptyState } from '@/components/EmptyState';
import { ShoppingItem } from '@/components/ShoppingItem';
import { ShoppingTile } from '@/components/ShoppingTile';
import { ShoppingViewSwitch } from '@/components/ShoppingViewSwitch';
import { Button } from '@/components/Button';
import { ActiveFilterChip, FilterButton, filterRowStyle } from '@/components/FilterControls';
import { FilterSheet } from '@/components/FilterSheet';
import { Input } from '@/components/Input';
import { InlineError } from '@/components/InlineError';
import { StillSavingHint } from '@/components/StillSavingHint';
import { useStillSaving } from '@/hooks/useStillSaving';
import { usePantryItems, type PantryItem } from '@/hooks/usePantryItems';
import { useShoppingItems } from '@/hooks/useShoppingItems';
import { useShoppingView } from '@/hooks/useShoppingView';
import { useAuth } from '@/lib/auth';
import { useSingleOpen } from '@/hooks/useSingleOpen';
import { useRestoredName } from '@/hooks/useRestoredName';
import { useFocusedErrorAnnouncement } from '@/hooks/useErrorAnnouncement';
import { useTranslation } from '@/lib/i18n';
import { bulkActionPlans, endsMarkRun, markOutcome, planRestock, restockFailure, restockOutcome, summaryLines, type MarkOutcome, type RestockOutcome } from '@/lib/pantry-shopping';
import { SHOPPING_NAME_MAX, isSessionWaitTimeout, isUncodedFailure, isUnconfirmedWrite, shoppingErrorKey, splitShoppingItems, type ShoppingItem as ShoppingItemData } from '@/lib/shopping-data';
import { colors, spacing, typography } from '@/lib/theme';
import { useFormError } from '@/hooks/useFormError';
import { announce } from '@/lib/accessibility';
import { CATEGORIES } from '@/lib/constants';
import { shoppingCategoryOf } from '@/lib/shopping-category';

type ToggleFailure = { itemId: string; name: string; updatedAt: string; key: string };
// KAN-319: in Tiles each section holds one group that wraps its entries.
type TileGroup = { id: string; items: ShoppingItemData[] };

const ADD_FIELD_MIN_WIDTH = 160;
const SETTLE_MS = 1500;

export default function ShoppingScreen() {
  const { householdId } = useShoppingItems();
  // Local drafts, locks and feedback belong to one household visit. Remounting
  // also makes pending callbacks from an earlier visit fail the mounted guard,
  // including when the household changes away and then back to the same ID.
  return <HouseholdShoppingScreen key={householdId ?? 'guest'} />;
}

function HouseholdShoppingScreen() {
  const { t } = useTranslation();
  // The field's minimum width grows with the font, so the button wraps under it before the placeholder is cut.
  const { fontScale } = useWindowDimensions();
  const openEditor = useSingleOpen();
  const { user } = useAuth();
  const { view, setView } = useShoppingView(user?.id);
  const { householdId, items, loading, error, retry, addItem, completeItem, reopenItem, deleteItem, clearCompleted, reopenCompleted, refresh, refreshing, refreshError } = useShoppingItems();
  const { items: pantryItems, loading: pantryLoading, error: pantryError, refreshError: pantryRefreshError, setItemStatus, refresh: refreshPantry, retry: retryPantry } = usePantryItems();
  const [name, setName] = useState('');
  // The field's latest text, readable when a pending add settles (KAN-37, KAN-202).
  const fieldText = useRef('');
  const [busy, setBusy] = useState(false);
  const addStillSaving = useStillSaving(busy);
  const { error: addError, failures: addFailures, setError: setAddError } = useFormError();
  // A toggle failure belongs to one item: it names the item and is hidden once that item
  // is removed or changed by a later successful write (updated_at is server-set). A
  // missing-item failure stays until the next action, because the row is already gone.
  const [actionError, setActionError] = useState<ToggleFailure | null>(null);
  // The bulk-action failure clears wherever the item failure does, and with the completed section.
  const [bulkError, setBulkError] = useState<string | null>(null);
  // Screen-local lock (not useItemMutation): the tab stays mounted, so a success must
  // clear the field regardless of focus. The ref blocks a second synchronous submit.
  const lock = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  // KAN-149: the add field keeps focus after an add on purpose, but Android restores that focus on
  // return from the background and the keyboard then covers the tab bar. Only `background` closes
  // it: `inactive` also covers system dialogs, where closing the keyboard would be wrong. The text stays.
  const addInput = useRef<React.ComponentRef<typeof TextInput>>(null);
  const { selection: restoredSelection, restore: selectRestored, typeOver, end: endRestored, inputProps: restoredInputProps } = useRestoredName();
  useEffect(() => {
    const subscription = AppState.addEventListener('change', state => {
      if (state !== 'background') return;
      Keyboard.dismiss();
      addInput.current?.blur();
    });
    return () => subscription.remove();
  }, []);

  // Focusing the tab re-reads the list (throttled in the hook).
  const refreshRef = useRef(refresh);
  refreshRef.current = refresh;
  // KAN-157: the pantry is re-read with it, so the pantry buttons come back without a visit to the Pantry tab.
  // A pantry whose first load failed has nothing to refresh yet; its retry is the same existing read.
  const pantryRead = useRef<(reason: 'pull' | 'focus') => void>(() => {});
  pantryRead.current = reason => { void (pantryError ? retryPantry() : refreshPantry(reason)); };
  // KAN-203: ticked rows hold still in Open for SETTLE_MS, then move to Completed together. The set is flushed (the
  // rows move at once) when a bulk action starts, the category filter changes or the tab loses focus.
  const [settling, setSettling] = useState<ReadonlySet<string>>(() => new Set());
  const settlingRef = useRef(new Set<string>());
  const settleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const ticking = useRef(0);
  const clearSettleTimer = useCallback(() => {
    if (settleTimer.current !== null) clearTimeout(settleTimer.current);
    settleTimer.current = null;
  }, []);
  const flushSettling = useCallback(() => {
    clearSettleTimer();
    if (settlingRef.current.size === 0) return;
    settlingRef.current = new Set();
    if (mounted.current) setSettling(new Set());
  }, [clearSettleTimer]);
  // The wait restarts whenever a tick write settles and runs only while no tick is pending.
  const armSettleTimer = useCallback(() => {
    clearSettleTimer();
    if (ticking.current > 0 || settlingRef.current.size === 0) return;
    settleTimer.current = setTimeout(flushSettling, SETTLE_MS);
  }, [clearSettleTimer, flushSettling]);
  useEffect(() => clearSettleTimer, [clearSettleTimer]);
  // KAN-319 F1: the tile the user just toggled, and the state it moves with; it takes TalkBack focus where it lands.
  const [focusRequest, setFocusRequest] = useState<{ id: string; checked: boolean } | null>(null);
  // Leaving the settle early (blur, filter, bulk run) is not the user following that tile, so the request goes too.
  const stopSettling = useCallback(() => { setFocusRequest(null); flushSettling(); }, [flushSettling]);
  useFocusEffect(useCallback(() => {
    void refreshRef.current('focus'); pantryRead.current('focus');
    return stopSettling;
  }, [stopSettling]));

  // KAN-153: the category filter. A selected category that no entry has any more, or a list with fewer
  // than two categories, filters nothing and shows no row. The screen is remounted per household, so a
  // household change starts at All.
  const [categoryFilter, setCategoryFilter] = useState('all');
  const changeFilter = useCallback((key: string) => { stopSettling(); setCategoryFilter(key); }, [stopSettling]);
  const pantryById = useMemo(() => new Map(pantryItems.map(it => [it.id, it])), [pantryItems]);
  const presentCategories = useMemo(() => {
    const present = new Set(items.map(it => shoppingCategoryOf(it, pantryById)));
    return CATEGORIES.filter(key => present.has(key));
  }, [items, pantryById]);
  const showFilter = presentCategories.length >= 2;
  // KAN-319: below the large-font range (KAN-45) the view switch shares the Filters row, to leave the list its height.
  const switchInFilterRow = showFilter && fontScale < 1.3;
  // KAN-195: the categories live in a Filters sheet like the pantry's; it closes when the choice goes away (D-5).
  const [sheetOpen, setSheetOpen] = useState(false);
  const filterButton = useRef<React.ComponentRef<typeof View>>(null);
  useEffect(() => { if (!showFilter) setSheetOpen(false); }, [showFilter]);
  const activeFilter = showFilter && presentCategories.includes(categoryFilter as typeof CATEGORIES[number]) ? categoryFilter : 'all';
  useEffect(() => { if (activeFilter !== categoryFilter) setCategoryFilter(activeFilter); }, [activeFilter, categoryFilter]);
  const visibleItems = useMemo(
    () => activeFilter === 'all' ? items : items.filter(it => shoppingCategoryOf(it, pantryById) === activeFilter),
    [activeFilter, items, pantryById],
  );
  // One count announcement per change of the filter, never per render; a reset to All counts as a change.
  const visibleCount = useRef(0);
  visibleCount.current = visibleItems.length;
  const announcedFilter = useRef(activeFilter);
  useEffect(() => {
    if (announcedFilter.current === activeFilter) return;
    announcedFilter.current = activeFilter;
    // A reset that hides the row (the list emptied or fell to one category) is not a filter result to speak.
    if (!showFilter) return;
    const count = visibleCount.current;
    announce(count === 1 ? t('pantry_search_results_one') : `${count} ${t('pantry_search_results_many')}`);
  }, [activeFilter, showFilter, t]);

  // KAN-202: the field clears on submit and one add runs at a time. An Enter during an add is held (queued) and
  // sent once that add succeeded, in order; a failure stops the queue. A held name leaves the field at once, so the
  // next typing never merges with it. The category is the filter active at the Enter, held with the name.
  type Held = { text: string; filter: string };
  const queued = useRef<Held[]>([]);
  const submitRef = useRef<(held?: Held) => Promise<void>>(async () => {});
  const submit = useCallback(async (held?: Held) => {
    if (!householdId) return;
    const submitted = held?.text ?? fieldText.current;
    if (!submitted.trim()) return; // KAN-208: an empty add is a no-op; a held name is never empty
    if (lock.current) {
      if (held === undefined && submitted.trim() !== '') {
        queued.current.push({ text: submitted, filter: activeFilter });
        fieldText.current = '';
        setName('');
      }
      return;
    }
    lock.current = true;
    setBusy(true);
    setAddError(null);
    if (held === undefined) { fieldText.current = ''; endRestored(); setName(''); }
    let succeeded = false;
    try {
      // D-G-3: under a category filter a free add gets that category; unfiltered it stays plain.
      const filter = held?.filter ?? activeFilter;
      await addItem(filter === 'all' ? { name: submitted } : { name: submitted, category: filter });
      succeeded = true;
      if (mounted.current) { setActionError(null); setBulkError(null); }
    } catch (e) {
      const restoreName = () => {
        fieldText.current = submitted;
        setName(submitted);
        selectRestored(submitted);
      };
      const message = t(shoppingErrorKey(e));
      const unsent = queued.current.splice(0).map(q => q.text);
      if (mounted.current) {
        if (unsent.length > 0) {
          // Nothing more is sent: the error lists the failed name and every unsent one, the failed name returns to an empty field.
          if (fieldText.current === '') restoreName();
          setAddError(`${[submitted, ...unsent].map(n => n.trim()).join(', ')}: ${message}`);
        } else if (fieldText.current === '') {
          // Nothing typed since: the name goes back into the field and the error is the plain message.
          restoreName();
          setAddError(message);
        } else {
          // After typing on, name the item so the error is not read as about the new text.
          setAddError(`${submitted.trim()}: ${message}`);
        }
      }
    } finally {
      lock.current = false;
      if (mounted.current) setBusy(false);
    }
    if (succeeded && mounted.current && queued.current.length > 0) await submitRef.current(queued.current.shift());
    else queued.current = [];
  }, [activeFilter, addItem, endRestored, householdId, selectRestored, t]);
  submitRef.current = submit;

  // Per-item lock: the ref stops a second synchronous tap before the provider is called;
  // the mirrored state drives each row's pending prop.
  const toggling = useRef(new Set<string>());
  const [pendingIds, setPendingIds] = useState<ReadonlySet<string>>(() => new Set());
  const toggle = useCallback(async (item: ShoppingItemData) => {
    if (toggling.current.has(item.id)) return;
    toggling.current.add(item.id);
    setActionError(null);
    setBulkError(null);
    setPendingIds(new Set(toggling.current));
    // KAN-203: only ticking an open entry settles; unticking a settling one holds the wait until its reopen answered.
    const ticks = !item.is_checked;
    // Unticking a row that is still settling holds the wait like a tick, so the row never goes to Completed and back.
    const reopensSettling = !ticks && settlingRef.current.has(item.id);
    if (reopensSettling) { ticking.current += 1; clearSettleTimer(); }
    if (ticks) {
      ticking.current += 1;
      clearSettleTimer();
      settlingRef.current = new Set(settlingRef.current).add(item.id);
      setSettling(new Set(settlingRef.current));
    }
    try {
      await (item.is_checked ? reopenItem(item.id) : completeItem(item.id));
      if (reopensSettling && settlingRef.current.delete(item.id) && mounted.current) setSettling(new Set(settlingRef.current));
    } catch (e) {
      if (ticks && settlingRef.current.delete(item.id) && mounted.current) setSettling(new Set(settlingRef.current));
      if (mounted.current) {
        setActionError({ itemId: item.id, name: item.name, updatedAt: item.updated_at, key: shoppingErrorKey(e) });
        // The tile did not move, so a later change from elsewhere must not take TalkBack focus (KAN-319 F1).
        setFocusRequest(request => (request?.id === item.id ? null : request));
      }
    } finally {
      toggling.current.delete(item.id);
      if (mounted.current) setPendingIds(new Set(toggling.current));
      if (ticks || reopensSettling) { ticking.current -= 1; if (mounted.current) armSettleTimer(); }
    }
  }, [armSettleTimer, clearSettleTimer, completeItem, reopenItem]);

  // Remove (KAN-175). It shares the toggle's per-entry lock, so a delete and a toggle of one entry never overlap and a
  // tap burst sends one request; removingIds marks the entry whose delete runs. The row is then pending too.
  const [removingIds, setRemovingIds] = useState<ReadonlySet<string>>(() => new Set());
  const removing = useRef(new Set<string>());
  const runRemove = useCallback(async (item: ShoppingItemData) => {
    if (toggling.current.has(item.id)) return;
    toggling.current.add(item.id);
    removing.current.add(item.id);
    setActionError(null);
    setBulkError(null);
    setPendingIds(new Set(toggling.current));
    setRemovingIds(new Set(removing.current));
    try {
      await deleteItem(item.id);
    } catch (e) {
      // A coded failure is a confirmed rejection; an unclear outcome arrives as err_change_unconfirmed (KAN-127).
      if (mounted.current) {
        setActionError({ itemId: item.id, name: item.name, updatedAt: item.updated_at, key: shoppingErrorKey(e) });
      }
    } finally {
      toggling.current.delete(item.id);
      removing.current.delete(item.id);
      if (mounted.current) { setPendingIds(new Set(toggling.current)); setRemovingIds(new Set(removing.current)); }
    }
  }, [deleteItem]);
  // Entries whose remove confirmation is open: a second tap meanwhile opens no second dialog.
  const asking = useRef(new Set<string>());
  const askRemove = useCallback((item: ShoppingItemData) => {
    if (toggling.current.has(item.id) || asking.current.has(item.id)) return;
    asking.current.add(item.id);
    const release = () => { asking.current.delete(item.id); };
    Alert.alert(
      t('shopping_remove_confirm_title'),
      t('shopping_remove_confirm_message'),
      [
        { text: t('common_cancel'), style: 'cancel', onPress: release },
        { text: t('shopping_remove'), style: 'destructive', onPress: () => { release(); void runRemove(item); } },
      ],
      { cancelable: true, onDismiss: release },
    );
  }, [runRemove, t]);

  // Bulk actions (KAN-136, KAN-146, KAN-150). One of the four runs at a time (put all back, clear completed, restock,
  // mark in stock): the ref guards a tap burst, the state disables all four buttons meanwhile.
  const [bulkBusy, setBulkBusy] = useState(false);
  const bulkStillSaving = useStillSaving(bulkBusy);
  const bulking = useRef(false);
  const runBulk = useCallback(async (work: () => Promise<void>, failureKey: (key: string) => string) => {
    if (bulking.current) return;
    bulking.current = true;
    stopSettling();
    setBulkBusy(true);
    setBulkError(null);
    try {
      await work();
    } catch (e) {
      if (mounted.current) setBulkError(failureKey(shoppingErrorKey(e)));
    } finally {
      bulking.current = false;
      if (mounted.current) setBulkBusy(false);
    }
  }, [stopSettling]);
  const confirmClear = useCallback(() => {
    if (bulking.current) return;
    Alert.alert(
      t('shopping_clear_completed_title'),
      t('shopping_clear_completed_message'),
      [
        { text: t('common_cancel'), style: 'cancel' },
        {
          text: t('shopping_clear_completed_confirm'),
          style: 'destructive',
          // The unclear-outcome message says to check the list; any other failure is the clear message.
          onPress: () => { void runBulk(clearCompleted, key => key === 'err_change_unconfirmed' ? key : 'err_shopping_clear_completed'); },
        },
      ],
      { cancelable: true }, // KAN-204: Back is Cancel
    );
  }, [clearCompleted, runBulk, t]);
  const reopenAll = useCallback(() => {
    void runBulk(reopenCompleted, () => 'err_shopping_reopen_completed');
  }, [reopenCompleted, runBulk]);

  // Add all Low and Out pantry items (KAN-146). One run at a time; the plan is made when the button is tapped.
  const [restockBusy, setRestockBusy] = useState(false);
  const runRestock = useCallback(async (plan: ReturnType<typeof planRestock>) => {
    if (bulking.current) return;
    bulking.current = true;
    stopSettling();
    setBulkBusy(true);
    setRestockBusy(true);
    // Item names per outcome, in run order (KAN-172); the pre-skipped ones come first.
    const names: Record<RestockOutcome, string[]> = { added: [], reactivated: [], skipped: plan.skip.map(it => it.name), failed: [] };
    // A write whose answer was lost ends the run, as in reopenCompleted: the remaining entries stay for a retry.
    let unclear = false;
    const write = async (done: 'added' | 'reactivated', name: string, work: () => Promise<unknown>) => {
      if (unclear) return;
      try { await work(); names[restockOutcome(done)].push(name); } catch (e) {
        names[restockFailure(e)].push(name);
        unclear = isUnconfirmedWrite(e) || isUncodedFailure(e) || isSessionWaitTimeout(e);
      }
    };
    try {
      for (const item of plan.add) await write('added', item.name, () => addItem({ name: item.name, pantryItemId: item.id, category: item.category }));
      for (const entry of plan.reactivate) await write('reactivated', entry.name, () => reopenItem(entry.id));
    } finally {
      bulking.current = false;
      if (mounted.current) { setBulkBusy(false); setRestockBusy(false); }
    }
    if (!mounted.current) return;
    const message = summaryLines([
      [t('shopping_restock_added'), names.added], [t('shopping_restock_reactivated'), names.reactivated],
      [t('shopping_restock_skipped'), names.skipped], [t('shopping_result_check'), names.failed],
    ], t('result_names_more'));
    Alert.alert(names.failed.length > 0 ? t('err_shopping_add_from_pantry') : t('shopping_restock_result_title'), message,
      [{ text: t('common_done') }], { cancelable: true }); // KAN-204: Back is Done
  }, [addItem, reopenItem, stopSettling, t]);
  const askRestock = useCallback(() => {
    if (bulking.current) return;
    const plan = planRestock(pantryItems, items);
    const names = [...plan.add, ...plan.reactivate].map(it => it.name);
    if (names.length === 0) return;
    Alert.alert(t('shopping_add_from_pantry_title'), names.join(', '), [
      { text: t('common_cancel'), style: 'cancel' },
      { text: t('shopping_prompt_add'), onPress: () => { void runRestock(plan); } },
    ], { cancelable: true }); // KAN-204: Back is Cancel
  }, [items, pantryItems, runRestock, t]);

  // Mark the pantry items of bought entries In Stock (KAN-150), through the pantry's own status write. One run at
  // a time; the entries stay completed. The button stays while any bought, linked item is still Low or Out.
  const [markBusy, setMarkBusy] = useState(false);
  const runMark = useCallback(async (mark: PantryItem[]) => {
    if (bulking.current) return;
    bulking.current = true;
    stopSettling();
    setBulkBusy(true);
    setMarkBusy(true);
    const names: Record<MarkOutcome, string[]> = { done: [], already: [], missing: [], failed: [] };
    // The completed entries shown now: the result dialog's Clear completed removes exactly these (KAN-176).
    const shownCompleted = items.filter(it => it.is_checked).map(it => it.id);
    let ended = false;
    try {
      for (const item of mark) {
        try {
          names[markOutcome(await setItemStatus(item.id, 'in_stock'))].push(item.name);
        } catch (e) {
          names[markOutcome(undefined, e)].push(item.name);
          // A write whose answer was lost ends the run, as in the restock: the remaining items stay for a retry.
          if (endsMarkRun(e)) { ended = true; break; }
        }
      }
    } finally {
      bulking.current = false;
      if (mounted.current) { setBulkBusy(false); setMarkBusy(false); }
    }
    if (!mounted.current) return;
    const message = summaryLines([
      [t('shopping_mark_in_stock_done'), names.done], [t('shopping_mark_in_stock_already'), names.already],
      [t('shopping_mark_in_stock_missing'), names.missing], [t('shopping_result_check'), names.failed],
    ], t('result_names_more'));
    const clean = names.failed.length === 0 && !ended && shownCompleted.length > 0;
    Alert.alert(names.failed.length > 0 ? t('err_shopping_mark_in_stock') : t('shopping_mark_in_stock_result_title'), message,
      clean ? [
        { text: t('common_done') },
        { text: t('shopping_clear_completed'), onPress: () => { void runBulk(() => clearCompleted(shownCompleted), key => key === 'err_change_unconfirmed' ? key : 'err_shopping_clear_completed'); } },
      ] : [{ text: t('common_done') }], { cancelable: true }); // KAN-204: Back is Done
  }, [clearCompleted, items, runBulk, setItemStatus, stopSettling, t]);
  const askMark = useCallback((mark: PantryItem[]) => {
    if (bulking.current || mark.length === 0) return;
    Alert.alert(t('shopping_mark_in_stock_title'), mark.map(it => it.name).join(', '), [
      { text: t('common_cancel'), style: 'cancel' },
      { text: t('shopping_mark_in_stock_confirm'), onPress: () => { void runMark(mark); } },
    ], { cancelable: true }); // KAN-204: Back is Cancel
  }, [runMark, t]);

  // Only from two loaded lists: nothing is planned from a stale or failed state, which includes a failed re-read.
  // Planned only when a list or that state changes, not on every render (KAN-339).
  const stale = Boolean(loading || pantryLoading || pantryError || refreshError || pantryRefreshError);
  const { showRestock, itemsToMark } = useMemo(() => bulkActionPlans(pantryItems, items, stale), [pantryItems, items, stale]);

  const changeView = useCallback((next: typeof view) => { setFocusRequest(null); setView(next); }, [setView]);

  const showLoading = loading && items.length === 0;
  useFocusedErrorAnnouncement(error ? t(error) : null);

  if (error) {
    return (
      <View style={styles.centered}>
        <Text style={styles.errorText} accessibilityRole="alert">{t(error)}</Text>
        <Button label={t('common_retry')} onPress={() => { void retry(); }} testID="shopping-retry" />
      </View>
    );
  }

  if (showLoading) {
    return (
      <View style={styles.centered}>
        <ActivityIndicator color={colors.primary} />
      </View>
    );
  }

  const { open, completed } = splitShoppingItems(visibleItems, settling);
  const failedItem = actionError ? items.find(it => it.id === actionError.itemId) : undefined;
  const visibleActionError = actionError && (actionError.key === 'err_shopping_missing'
    || failedItem?.updated_at === actionError.updatedAt) ? actionError : null;
  const sections: { key: string; title: string; data: (ShoppingItemData | TileGroup)[] }[] = [
    { key: 'open', title: t('shopping_section_open'), data: open },
    { key: 'completed', title: t('shopping_section_completed'), data: completed },
  ].filter(section => section.data.length > 0)
    .map(section => view === 'tiles' ? { ...section, data: [{ id: `tiles-${section.key}`, items: section.data }] } : section);

  const refreshControl = <RefreshControl refreshing={refreshing} onRefresh={() => { void refresh('pull'); pantryRead.current('pull'); }} />;

  const addBar = (
    <View style={styles.addBar}>
      <View style={[styles.addField, { minWidth: ADD_FIELD_MIN_WIDTH * fontScale }]}>
        <Input
          ref={addInput}
          testID="shopping-add-input"
          value={name}
          selection={restoredSelection}
          {...restoredInputProps}
          // The tab stays mounted, so an add error must not outlive the text it was about.
          onChangeText={(typed) => {
            const text = typeOver(typed);
            fieldText.current = text;
            setName(text);
            setAddError(null);
          }}
          placeholder={t('shopping_add_placeholder')}
          accessibilityLabel={t('shopping_add_label')}
          maxLength={SHOPPING_NAME_MAX}
          // Same unit as maxLength (UTF-16 units), shown from 100 characters (KAN-208).
          hint={name.length >= 100 ? `${Math.min(name.length, SHOPPING_NAME_MAX)}/${SHOPPING_NAME_MAX}` : undefined}
          hintTestID="shopping-add-count"
          error={addError}
          announceKey={addFailures}
          returnKeyType="done"
          submitBehavior="submit"
          onSubmitEditing={() => { void submit(); }}
        />
      </View>
      <Button
        label={t('shopping_add_button')}
        onPress={() => { void submit(); }}
        loading={busy}
        disabled={!householdId || name.trim() === ''}
        compact
        testID="shopping-add-submit"
        style={styles.addButton}
      />
    </View>
  );
  // Under the add bar, not inside its row, so the field and button keep their width.
  const addHint = (
    <View style={styles.addHint}>
      <StillSavingHint visible={addStillSaving} testID="shopping-add-still-saving" />
    </View>
  );
  // One hint for the bulk actions, in one place at a time so it is announced once. A restock (started from Add from
  // pantry at the top) or a list with nothing completed shows it under that button; the other runs (mark, clear, put
  // back) show it in the completed header, beside the buttons that started them.
  const hintUnderRestock = restockBusy || completed.length === 0;
  const bulkHint = <StillSavingHint visible={bulkStillSaving} testID="shopping-bulk-still-saving" />;

  return (
    <View style={styles.container} testID="shopping-screen">
      {addBar}
      {addHint}
      <InlineError
        message={visibleActionError ? `${visibleActionError.name}: ${t(visibleActionError.key)}` : null}
        style={styles.actionError}
        testID="shopping-action-error"
      />
      <InlineError message={bulkError && completed.length > 0 ? t(bulkError) : null} style={styles.actionError} testID="shopping-bulk-error" />
      <InlineError message={refreshError ? t(refreshError) : null} style={styles.actionError} testID="shopping-refresh-error" />
      {refreshError ? <Text style={styles.refreshHint} testID="shopping-refresh-hint">{t('refresh_error_hint')}</Text> : null}
      <InlineError message={pantryError || pantryRefreshError ? t('shopping_pantry_unavailable') : null} style={styles.actionError} testID="shopping-pantry-unavailable" />
      {showRestock ? (
        <Button
          label={t('shopping_add_from_pantry')}
          variant="secondary"
          onPress={askRestock}
          disabled={bulkBusy}
          loading={restockBusy}
          testID="shopping-add-from-pantry"
          style={styles.restockButton}
        />
      ) : null}
      {hintUnderRestock ? <View style={styles.addHint}>{bulkHint}</View> : null}
      {showFilter ? (
        <>
          <View style={filterRowStyle} testID="shopping-filter-row">
            <FilterButton ref={filterButton} count={activeFilter === 'all' ? 0 : 1} testIDPrefix="shopping-filter"
              onPress={() => { Keyboard.dismiss(); setSheetOpen(true); }} />
            {activeFilter !== 'all' ? (
              <ActiveFilterChip testID="shopping-filter-active-category" label={t(`cat_${activeFilter}`)} onRemove={() => changeFilter('all')} />
            ) : null}
            {switchInFilterRow ? <ShoppingViewSwitch value={view} onChange={changeView} compact /> : null}
          </View>
          <FilterSheet
            open={sheetOpen}
            title={t('shopping_filter_title')}
            testIDPrefix="shopping-filter"
            onClose={() => setSheetOpen(false)}
            categories={presentCategories}
            category={activeFilter}
            onCategoryChange={changeFilter}
            showNotOnList={false}
            onClearAll={() => changeFilter('all')}
            returnFocusTo={filterButton}
          />
        </>
      ) : null}
      {items.length > 0 && !switchInFilterRow ? (
        <View style={styles.viewSwitch}>
          <ShoppingViewSwitch value={view} onChange={changeView} />
        </View>
      ) : null}
      {items.length === 0 ? (
        // Scrollable only so an empty list can be pulled to refresh; the empty state stays centred.
        <ScrollView testID="shopping-list" contentContainerStyle={styles.emptyScroll} refreshControl={refreshControl}>
          <EmptyState title={t('shopping_empty_title')} subtitle={t('shopping_empty_subtitle')} />
        </ScrollView>
      ) : (
        <SectionList
          // A switch starts the new view at the top: the two views have different heights, so a kept offset would land elsewhere.
          key={view}
          testID="shopping-list"
          refreshControl={refreshControl}
          sections={sections}
          keyExtractor={(it) => it.id}
          renderItem={({ item }) => 'items' in item ? (
            <View style={styles.tiles} testID={`shopping-${item.id}`}>
              {item.items.map(entry => (
                <ShoppingTile
                  key={entry.id}
                  item={entry}
                  // Unticking a tile that is still settling never moves it, so it asks for nothing.
                  onToggle={() => { setFocusRequest(settling.has(entry.id) ? null : { id: entry.id, checked: !entry.is_checked }); void toggle(entry); }}
                  pending={pendingIds.has(entry.id)}
                  focusOnMount={focusRequest?.id === entry.id && focusRequest.checked === entry.is_checked}
                  onFocused={() => setFocusRequest(null)}
                />
              ))}
            </View>
          ) : (
            <ShoppingItem
              item={item}
              onToggle={() => { void toggle(item); }}
              onPress={() => { Keyboard.dismiss(); openEditor(`/shopping-item/${item.id}`); }}
              pending={pendingIds.has(item.id)}
              onRemove={() => askRemove(item)}
              removeBusy={removingIds.has(item.id)}
            />
          )}
          extraData={[pendingIds, settling, removingIds, bulkBusy, bulkStillSaving, markBusy, restockBusy, itemsToMark, activeFilter, view, focusRequest]}
          renderSectionHeader={({ section }) => section.key === 'completed' ? (
            <View style={styles.completedHeader} testID="shopping-section-completed-header">
              <Text style={styles.sectionHeader} accessibilityRole="header" testID="shopping-section-completed">{section.title}</Text>
              {activeFilter === 'all' ? (
              <View style={styles.bulkActions}>
                {itemsToMark.length > 0 ? (
                  <Button
                    label={t('shopping_mark_in_stock')}
                    variant="secondary"
                    onPress={() => askMark(itemsToMark)}
                    disabled={bulkBusy}
                    loading={markBusy}
                    testID="shopping-mark-in-stock"
                    style={styles.bulkButton}
                  />
                ) : null}
                <Button
                  label={t('shopping_reopen_completed')}
                  variant="secondary"
                  onPress={reopenAll}
                  disabled={bulkBusy}
                  testID="shopping-reopen-completed"
                  style={styles.bulkButton}
                />
                <Button
                  label={t('shopping_clear_completed')}
                  variant="secondary"
                  onPress={confirmClear}
                  disabled={bulkBusy}
                  testID="shopping-clear-completed"
                  style={styles.bulkButton}
                />
              </View>
              ) : null}
              {hintUnderRestock ? null : bulkHint}
            </View>
          ) : (
            <Text style={styles.sectionHeader} accessibilityRole="header" testID={`shopping-section-${section.key}`}>
              {section.title}
            </Text>
          )}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={styles.list}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg },
  centered: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.bg,
    padding: spacing.xl,
  },
  addBar: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', alignItems: 'flex-start', gap: spacing.sm, padding: spacing.lg, paddingBottom: 0 },
  // flex only: the minimum width is ADD_FIELD_MIN_WIDTH * fontScale, set inline, so the button wraps under the field once it no longer fits.
  addField: { flex: 1 },
  addHint: { paddingHorizontal: spacing.lg },
  addButton: { minWidth: 72 },
  list: { padding: spacing.lg, paddingBottom: spacing.xxl },
  viewSwitch: { paddingHorizontal: spacing.lg, paddingTop: spacing.sm },
  tiles: { flexDirection: 'row', flexWrap: 'wrap' },
  emptyScroll: { flexGrow: 1 },
  restockButton: { marginHorizontal: spacing.lg, marginTop: spacing.sm },
  completedHeader: { backgroundColor: colors.bg },
  bulkActions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, paddingBottom: spacing.sm },
  bulkButton: { flexGrow: 1, flexBasis: 140 },
  sectionHeader: {
    ...typography.small,
    color: colors.textMuted,
    backgroundColor: colors.bg,
    paddingVertical: spacing.sm,
    textTransform: 'uppercase',
  },
  refreshHint: { ...typography.small, color: colors.textMuted, paddingHorizontal: spacing.lg },
  actionError: {
    ...typography.small,
    color: colors.danger,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
  },
  errorText: {
    ...typography.body,
    color: colors.danger,
    textAlign: 'center',
  },
});
