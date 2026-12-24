import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  FlatList,
  Keyboard,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { router, useFocusEffect, useNavigation, useScrollToTop } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { EmptyState } from '@/components/EmptyState';
import { ReauthDoneNotice } from '@/components/ReauthDoneNotice';
import { PantryItem } from '@/components/PantryItem';
import { CartUndoRow, useUndoAnimation } from '@/components/CartUndoRow';
import { Button } from '@/components/Button';
import { InlineError } from '@/components/InlineError';
import { FilterSheet } from '@/components/FilterSheet';
import { ActiveFilterChip, FilterButton, filterChipStyles, filterRowStyle } from '@/components/FilterControls';
import { SearchField } from '@/components/SearchField';
import { StatusSelector, type ViewRef } from '@/components/StatusSelector';
import { useItemMutation } from '@/hooks/useItemMutation';
import { useShoppingPrompt, notice } from '@/hooks/useShoppingPrompt';
import { announce } from '@/lib/accessibility';
import { useShoppingItems } from '@/hooks/useShoppingItems';
import { bulkActionPlans, cartIsActive, cartRemoval, planCartToggle, restockFailure, restockOutcome, type CartRemoval } from '@/lib/pantry-shopping';
import { isUnconfirmedWrite, shoppingErrorKey, type ShoppingItem as ShoppingItemData } from '@/lib/shopping-data';
import { filterPantryItems } from '@/lib/pantry-search';
import { CATEGORIES, categoryKey, statusKey } from '@/lib/constants';
import { PANTRY_STATUS_CONFLICT, PANTRY_STATUS_UNKNOWN, itemSaveErrorKey } from '@/lib/pantry-data';
import type { PantryItem as PantryItemData } from '@/hooks/usePantryItems';
import type { Frame } from '@/lib/status-menu';
import type { StatusKey } from '@/lib/theme';
import { usePantryItems } from '@/hooks/usePantryItems';
import { useKeyboardOverlap } from '@/hooks/useKeyboardOverlap';
import { useFabVisibility } from '@/hooks/useFabVisibility';
import { useSingleOpen } from '@/hooks/useSingleOpen';
import { useTranslation } from '@/lib/i18n';
import { colors, radii, spacing, typography } from '@/lib/theme';
import { FAB_OFFSET, FAB_SIZE, LIST_BOTTOM_CLEARANCE } from '@/lib/fab-geometry';
import { useFocusedErrorAnnouncement } from '@/hooks/useErrorAnnouncement';

// The announcement for a restock outcome that is not a failure.
const CART_ANNOUNCE_KEY = {
  added: 'pantry_added_to_shopping',
  reactivated: 'shopping_restock_reactivated',
  skipped: 'shopping_restock_skipped',
} as const;

function cartStateOf(shoppingItems: ShoppingItemData[], item: PantryItemData): 'on' | 'add' {
  return cartIsActive(item, shoppingItems) ? 'on' : 'add';
}

export default function PantryScreen() {
  // One lock for rows and add actions: a tap burst opens one screen (KAN-33, KAN-38).
  const openScreen = useSingleOpen();
  const screenRef = useRef<React.ComponentRef<typeof View>>(null);
  const keyboardOverlap = useKeyboardOverlap(screenRef);
  const { t } = useTranslation();
  const { householdId, items, loading, error, retry, setItemStatus, isUnconfirmed, refresh, refreshing, refreshError } = usePantryItems();
  const { busy, run } = useItemMutation();
  const prompt = useShoppingPrompt();
  const shopping = useShoppingItems();
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [open, setOpen] = useState<{ id: string; anchor: Frame; ref: React.RefObject<ViewRef | null> } | null>(null);
  const [query, setQuery] = useState('');
  // KAN-93 (D-G-5): Low or out, Not on the list and the category combine with the search.
  const [restock, setRestock] = useState(false);
  const [notOnList, setNotOnList] = useState(false);
  const [categoryFilter, setCategoryFilter] = useState('all');
  const shoppingItems = shopping.items;
  // The cart (and so "Not on the list") exists only while the shopping list is loaded without an error.
  const cartVisible = !loading && !shopping.loading && !shopping.error && !refreshError && !shopping.refreshError;
  const notOnListActive = notOnList && cartVisible;
  // The categories present, in CATEGORIES order. The category chips need two to be a choice; a selected category
  // that no item has any more falls back to All.
  const presentCategories = useMemo(() => {
    const present = new Set(items.map(it => categoryKey(it.category)));
    return CATEGORIES.filter(key => present.has(key));
  }, [items]);
  const categoryOptions = presentCategories.length >= 2 ? presentCategories : [];
  const activeCategory = (categoryOptions as readonly string[]).includes(categoryFilter) ? categoryFilter : 'all';
  useEffect(() => { if (activeCategory !== categoryFilter) setCategoryFilter(activeCategory); }, [activeCategory, categoryFilter]);
  const filtersActive = restock || notOnListActive || activeCategory !== 'all';
  // KAN-205: two or more filters active (the search text is not one) and no match: say that they combine.
  const activeFilterCount = (restock ? 1 : 0) + (notOnListActive ? 1 : 0) + (activeCategory !== 'all' ? 1 : 0);
  const filterNoMatchKey = activeFilterCount >= 2 ? 'pantry_filter_no_match_all' : 'pantry_search_no_match_title';
  const results = filterPantryItems(
    items,
    { query, restock, notOnList: notOnListActive, category: activeCategory },
    item => cartStateOf(shoppingItems, item) === 'on',
  );
  const trimmedQuery = query.trim();
  // KAN-214 (UX-65): the hint appears only while the Shopping tab offers its bulk button: the same planner, over all pantry items, and
  // nothing planned from a stale state (cartVisible covers the Shopping tab's stale inputs; a pantry load error returns earlier).
  const restockHint = restock && results.length > 0 && bulkActionPlans(items, shoppingItems, !cartVisible).showRestock;
  const clearFilters = () => { setRestock(false); setNotOnList(false); setCategoryFilter('all'); };
  // UX-52 (KAN-191): the category and Not on the list live in the Filters sheet; Low or out stays in the row. The button
  // is offered only while the sheet has something to choose, and the count is the filters set in the sheet.
  const [sheetOpen, setSheetOpen] = useState(false);
  const filterButton = useRef<React.ComponentRef<typeof View>>(null);
  const sheetUseful = categoryOptions.length > 0 || cartVisible;
  const sheetCount = (activeCategory !== 'all' ? 1 : 0) + (notOnListActive ? 1 : 0);
  useEffect(() => { if (!sheetUseful) setSheetOpen(false); }, [sheetUseful]);
  const openItem = open ? results.find((it) => it.id === open.id) ?? null : null;
  const { invalidate } = prompt;

  // The selector, its writes and an unanswered prompt belong to the focused list;
  // leaving it closes the selector and ends the prompt.
  // Focusing the tab also re-reads the list (throttled in the hook). The ref keeps the effect
  // from re-running, and closing the selector, whenever the hook's refresh changes identity.
  const focused = useRef(false);
  const refreshRef = useRef(refresh);
  refreshRef.current = refresh;
  useFocusEffect(useCallback(() => {
    focused.current = true;
    void refreshRef.current('focus');
    return () => {
      focused.current = false;
      setOpen(null);
      setUndo(null);
      invalidate();
    };
  }, [invalidate]));

  // The list starts at the top when the Pantry tab is entered from another tab (a tabPress while it is not focused)
  // or when the active tab is pressed (useScrollToTop). Returning from Edit/Add Item presses no tab, so it keeps
  // its position. Entering by Android back from another tab is not a tabPress and keeps the position.
  const listRef = useRef<FlatList<PantryItemData>>(null);
  const navigation = useNavigation();
  useScrollToTop(listRef);
  useEffect(() => navigation.addListener('tabPress' as never, () => {
    if (!navigation.isFocused()) listRef.current?.scrollToOffset({ offset: 0, animated: false });
  }), [navigation]);

  // A query and the filters belong to one household's list.
  useEffect(() => { setQuery(''); setRestock(false); setNotOnList(false); setCategoryFilter('all'); setSheetOpen(false); }, [householdId]);

  // An emptied pantry (not a loading one) drops its query, so a later add is not hidden by it.
  const emptied = !loading && items.length === 0;
  useEffect(() => { if (emptied) { setQuery(''); setRestock(false); setNotOnList(false); setCategoryFilter('all'); setSheetOpen(false); } }, [emptied]);

  // One count announcement once typing pauses, never one per keystroke, and once per filter change. Clearing the
  // search and every filter announces nothing.
  const resultCount = useRef(0);
  resultCount.current = results.length;
  const searching = Boolean(trimmedQuery) || restock || notOnListActive || activeCategory !== 'all';
  useEffect(() => {
    if (!searching) return;
    const timer = setTimeout(() => {
      const count = resultCount.current;
      announce(count === 0 ? t(filterNoMatchKey)
        : count === 1 ? t('pantry_search_results_one')
          : `${count} ${t('pantry_search_results_many')}`);
    }, 600);
    return () => clearTimeout(timer);
  }, [trimmedQuery, restock, notOnListActive, activeCategory, searching, filterNoMatchKey, t]);

  // The selector never outlives its item (deleted elsewhere, filtered out, household change).
  useEffect(() => {
    if (open && !openItem) setOpen(null);
  }, [open, openItem]);

  const changeStatus = (id: string, next: StatusKey) => {
    setOpen(null);
    dropUndo();
    if (!focused.current) return;
    invalidate();
    // The offer is requested inside the locked operation (not awaited), so the
    // native dialog exists before the write lock is released.
    void run(async (current) => {
      setPendingId(id);
      let result;
      try {
        result = await setItemStatus(id, next);
      } finally {
        setPendingId(null);
      }
      if (!current()) return;
      if (result.kind === 'changed' && prompt.wouldOffer(result.item, result.previous)) {
        void prompt.offer({ saved: result.item, previous: result.previous, current });
      } else {
        announce(`${result.item.name}, ${t(`status_${statusKey(result.item.status)}`)}`);
      }
    }, () => {}, (e) => {
      const code = typeof e === 'object' && e !== null && 'code' in e ? e.code : undefined;
      const unknown = code === PANTRY_STATUS_UNKNOWN;
      const message = unknown ? 'err_status_unconfirmed'
        : code === PANTRY_STATUS_CONFLICT ? 'err_status_conflict' : itemSaveErrorKey(e);
      void notice(t(unknown ? 'status_unconfirmed_title' : 'status_not_changed_title'), t(message), t('common_ok'));
    });
  };

  // The cart on each row (KAN-151): one request per item at a time; the ref guards a tap burst before the
  // state has rendered. The pantry status is never written here.
  const cartRunning = useRef(new Set<string>());
  const [cartPending, setCartPending] = useState<ReadonlySet<string>>(new Set());
  const { addItem, reopenItem, deleteItem } = shopping;
  // KAN-213: the one Undo row. `rowId` is the pantry row it sits under, `snapshot` the entry a confirmed removal took off the list; `household` and `live`
  // (the shopping scope check taken before the delete) tie it to the list it came from; `key` restarts the row's timer.
  interface CartUndo { rowId: string; snapshot: CartRemoval; household: string | null; live: () => boolean; key: number }
  const [undo, setUndo] = useState<CartUndo | null>(null);
  const [undoBusy, setUndoBusy] = useState(false);
  const undoRunning = useRef(false);
  const undoKey = useRef(0);
  const animateUndo = useUndoAnimation();
  const householdRef = useRef(householdId);
  householdRef.current = householdId;
  const undoShown = useRef(false);
  undoShown.current = undo !== null;
  const dropUndo = useCallback(() => {
    if (undoShown.current) {
      animateUndo();
    }
    setUndo(null);
  }, [animateUndo]);
  // The row belongs to one household's list: a switch drops it, even if the household later changes back.
  useEffect(() => { dropUndo(); }, [householdId, dropUndo]);
  // Typing in the search or changing a filter is another list action.
  useEffect(() => { dropUndo(); }, [trimmedQuery, restock, notOnListActive, activeCategory, dropUndo]);
  // KAN-213: a failed removal names itself a removal; Undo is an add and keeps the add titles.
  const failureNotice = (name: string, failure: unknown, removal = false) => {
    let titleKey: 'cart_remove_unconfirmed_title' | 'shopping_add_unconfirmed_title' | 'cart_remove_failed_title' | 'shopping_prompt_failed_title';
    if (isUnconfirmedWrite(failure)) {
      titleKey = removal ? 'cart_remove_unconfirmed_title' : 'shopping_add_unconfirmed_title';
    } else {
      titleKey = removal ? 'cart_remove_failed_title' : 'shopping_prompt_failed_title';
    }
    return notice(t(titleKey), `${name}\n${t(shoppingErrorKey(failure))}`, t('common_ok'));
  };
  // The hook's deleteItem re-reads the list itself after an unconfirmed outcome (KAN-127), so the cart follows the re-read.
  const writeCartPlan = async (plan: Exclude<ReturnType<typeof planCartToggle>, { kind: 'skip' }>, item: PantryItemData) => {
    if (plan.kind === 'remove') await deleteItem(plan.entry.id);
    else if (plan.kind === 'add') await addItem({ name: item.name, pantryItemId: item.id, category: item.category });
    else await reopenItem(plan.entry.id);
  };
  const addToShopping = async (item: PantryItemData) => {
    if (cartRunning.current.has(item.id)) return;
    const plan = planCartToggle(item, shoppingItems);
    // KAN-213: an open entry with this name that belongs to another item (a renamed item's entry) plans as skip.
    if (plan.kind === 'skip') {
      announce(t('shopping_restock_skipped'));
      return;
    }
    // Any other cart tap ends the Undo row.
    dropUndo();
    const household = householdId;
    const live = shopping.scopeCheck();
    cartRunning.current.add(item.id);
    setCartPending(new Set(cartRunning.current));
    const done = plan.kind === 'add' ? 'added' : 'reactivated';
    const removed = plan.kind === 'remove' ? plan.entry : null;
    let failure: unknown;
    try {
      await writeCartPlan(plan, item);
    } catch (e) {
      failure = e ?? new Error('unknown');
    } finally {
      cartRunning.current.delete(item.id);
      setCartPending(new Set(cartRunning.current));
    }
    if (removed && failure === undefined) {
      // A removal that confirms after a household switch or scope change shows no Undo row.
      if (!live() || householdRef.current !== household) return;
      animateUndo();
      setUndo({ rowId: item.id, snapshot: cartRemoval(removed), household, live, key: ++undoKey.current });
      announce(t('cart_removed_announce').replace('{name}', () => removed.name));
      return;
    }
    // KAN-213: the entry is already gone (another phone removed it); the goal is met, so no notice and nothing to undo.
    if (removed && (failure as { code?: unknown } | undefined)?.code === 'PF_SHOPPING_MISSING') return;
    const outcome = restockOutcome(done, failure);
    if (outcome === 'failed') {
      void failureNotice(item.name, failure, removed !== null);
    } else {
      announce(t(CART_ANNOUNCE_KEY[outcome]));
    }
  };

  // Undo re-creates the removed entry from its snapshot (D-3 a). A duplicate answer means it is already back; any other
  // failure keeps the row so the user can retry, and nothing claims a restore. A late answer for another household or
  // scope is dropped.
  const undoRemoval = async () => {
    const current = undo;
    if (!current || undoRunning.current) return;
    undoRunning.current = true;
    setUndoBusy(true);
    const { snapshot } = current;
    let failure: unknown;
    try {
      await addItem({ name: snapshot.name, pantryItemId: snapshot.pantryItemId, category: snapshot.category, note: snapshot.note }, { storedName: snapshot.name });
    } catch (e) {
      failure = e ?? new Error('unknown');
    } finally {
      undoRunning.current = false;
      setUndoBusy(false);
    }
    if (!current.live() || householdRef.current !== current.household) return;
    if (failure === undefined || restockFailure(failure) === 'skipped') {
      announce(t(failure === undefined ? CART_ANNOUNCE_KEY.added : CART_ANNOUNCE_KEY.skipped));
      animateUndo();
      setUndo((cur) => (cur?.key === current.key ? null : cur));
    } else {
      void failureNotice(snapshot.name, failure);
    }
  };

  // UX-03: the Add button slides away while the list scrolls down; the empty and no-match states have no list to scroll.
  const listShown = items.length > 0 && !((filtersActive || trimmedQuery) && results.length === 0);
  const fab = useFabVisibility(listShown, FAB_SIZE + FAB_OFFSET + keyboardOverlap);

  const showLoading = loading && items.length === 0;
  useFocusedErrorAnnouncement(error ? t(error) : null);

  if (error) {
    return (
      <View style={styles.centered}>
        <Text style={styles.errorText} accessibilityRole="alert">{t(error)}</Text>
        <Button label={t('common_retry')} onPress={() => { void retry(); }} />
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

  const refreshControl = <RefreshControl refreshing={refreshing} onRefresh={() => { void refresh('pull'); }} />;

  return (
    <View ref={screenRef} style={styles.container} testID="pantry-screen">
      <ReauthDoneNotice />
      <InlineError message={refreshError ? t(refreshError) : null} style={styles.refreshError} testID="pantry-refresh-error" />
      {refreshError ? <Text style={styles.refreshHint} testID="pantry-refresh-hint">{t('refresh_error_hint')}</Text> : null}
      {items.length === 0 ? (
        // Scrollable only so an empty list can be pulled to refresh; the empty state stays centred.
        <ScrollView testID="pantry-list" style={{ marginBottom: keyboardOverlap }} contentContainerStyle={styles.emptyScroll} refreshControl={refreshControl}>
          <EmptyState
            title={t('empty_pantry_title')}
            subtitle={t('empty_pantry_subtitle')}
            ctaLabel={t('empty_pantry_cta')}
            onCtaPress={() => openScreen('/add-item')}
            secondaryLabel={t('empty_pantry_shopping_cta')}
            onSecondaryPress={() => router.navigate('/(tabs)/shopping')}
          />
        </ScrollView>
      ) : (
        <>
          <SearchField value={query} onChangeText={setQuery} />
          <View style={filterRowStyle} testID="pantry-filter-row">
            <Pressable
              testID="pantry-filter-restock"
              onPress={() => setRestock(on => !on)}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: restock }}
              style={[filterChipStyles.chip, restock ? filterChipStyles.chipSelected : filterChipStyles.chipIdle]}
            >
              <Text style={[filterChipStyles.chipText, restock ? filterChipStyles.chipTextSelected : filterChipStyles.chipTextIdle]}>{t('pantry_filter_restock')}</Text>
            </Pressable>
            {sheetUseful ? (
              <FilterButton ref={filterButton} count={sheetCount} testIDPrefix="pantry-filter"
                onPress={() => { Keyboard.dismiss(); setSheetOpen(true); }} />
            ) : null}
            {activeCategory !== 'all' ? (
              <ActiveFilterChip testID="pantry-filter-active-category" label={t(`cat_${activeCategory}`)} onRemove={() => setCategoryFilter('all')} />
            ) : null}
          </View>
          <FilterSheet
            open={sheetOpen}
            title={t('pantry_filter_label')}
            onClose={() => setSheetOpen(false)}
            categories={categoryOptions}
            category={activeCategory}
            onCategoryChange={setCategoryFilter}
            showNotOnList={cartVisible}
            notOnList={notOnListActive}
            onNotOnListChange={() => setNotOnList(on => !on)}
            onClearAll={() => { setCategoryFilter('all'); setNotOnList(false); setRestock(false); }}
            returnFocusTo={filterButton}
          />
          {(filtersActive || trimmedQuery) && results.length === 0 ? (
            // Scrollable so a no-match view can be pulled to retry a load error (KAN-294).
            <ScrollView
              testID="pantry-no-match-scroll"
              style={{ marginBottom: keyboardOverlap }}
              contentContainerStyle={styles.emptyScroll}
              refreshControl={refreshControl}
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="on-drag"
            >
              {filtersActive ? (
                <View style={styles.noMatch} testID="pantry-filter-no-match">
                  <Text style={styles.noMatchTitle}>{t(filterNoMatchKey)}</Text>
                  {trimmedQuery ? <Text style={styles.noMatchQuery}>{`"${trimmedQuery}"`}</Text> : null}
                  <Button
                    label={t('filter_show_all')}
                    onPress={() => { setQuery(''); clearFilters(); }}
                    testID="pantry-filter-show-all"
                  />
                </View>
              ) : (
                <View style={styles.noMatch} testID="pantry-search-no-match">
                  <Text style={styles.noMatchTitle}>{t('pantry_search_no_match_title')}</Text>
                  <Text style={styles.noMatchQuery}>{`"${trimmedQuery}"`}</Text>
                  <Button
                    label={t('pantry_search_clear')}
                    onPress={() => setQuery('')}
                    testID="pantry-search-no-match-clear"
                  />
                </View>
              )}
            </ScrollView>
          ) : (
            <FlatList
              ref={listRef}
              testID="pantry-list"
              data={results}
              ListHeaderComponent={restockHint ? <Text style={styles.restockHint} testID="pantry-restock-hint">{t('pantry_restock_hint')}</Text> : undefined}
              refreshControl={refreshControl}
              keyExtractor={(it) => it.id}
              extraData={[pendingId, busy, open?.id, isUnconfirmed, cartVisible, cartPending, shoppingItems, undo, undoBusy]}
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="on-drag"
              renderItem={({ item }) => (
                <>
                <PantryItem
                  item={item}
                  onPress={() => { Keyboard.dismiss(); openScreen(`/edit-item/${item.id}`); }}
                  onStatusPress={(anchor, ref) => {
                    // Ignored while unfocused or while a row/add navigation is pending.
                    if (!busy && focused.current && !openScreen.isLocked()) {
                      Keyboard.dismiss();
                      setOpen({ id: item.id, anchor, ref });
                    }
                  }}
                  editDisabled={pendingId === item.id || isUnconfirmed(item.id)}
                  statusDisabled={busy}
                  statusBusy={pendingId === item.id}
                  statusExpanded={open?.id === item.id}
                  cartState={cartVisible ? cartStateOf(shoppingItems, item) : undefined}
                  cartBusy={cartPending.has(item.id)}
                  onCartPress={() => { void addToShopping(item); }}
                />
                {undo && undo.rowId === item.id && undo.household === householdId ? (
                  <CartUndoRow key={undo.key} name={undo.snapshot.name} busy={undoBusy} onUndo={() => { void undoRemoval(); }} onExpire={() => { if (!undoRunning.current) dropUndo(); }} />
                ) : null}
                </>
              )}
              onScroll={fab.onScroll}
              onLayout={fab.onLayout}
              onContentSizeChange={fab.onContentSizeChange}
              scrollEventThrottle={16}
              style={{ marginBottom: keyboardOverlap }}
              contentContainerStyle={styles.list}
            />
          )}
        </>
      )}

      {open && openItem ? (
        <StatusSelector
          anchor={open.anchor}
          itemName={openItem.name}
          current={openItem.status}
          onSelect={(next) => (next === openItem.status ? setOpen(null) : changeStatus(openItem.id, next))}
          onDismiss={() => setOpen(null)}
          returnFocusTo={open.ref}
        />
      ) : null}

      {/* Hidden: off the screen, untappable and out of the accessibility tree (never while a screen reader is on). */}
      <View style={styles.fabLayer} pointerEvents="box-none">
        <Animated.View
          testID="pantry-fab-wrap"
          style={[styles.fabSlide, { transform: [{ translateY: fab.slide }] }]}
          pointerEvents={fab.visible ? 'box-none' : 'none'}
          accessibilityElementsHidden={!fab.visible}
          importantForAccessibility={fab.visible ? 'auto' : 'no-hide-descendants'}
        >
          <Pressable
            onPress={() => { Keyboard.dismiss(); openScreen('/add-item'); }}
            style={({ pressed }) => [styles.fab, { bottom: FAB_OFFSET + keyboardOverlap }, pressed && styles.fabPressed]}
            accessibilityRole="button"
            accessibilityLabel={t('item_add_button')}
            testID="pantry-fab-add"
          >
            <Ionicons name="add" size={28} color={colors.primaryOn} />
          </Pressable>
        </Animated.View>
      </View>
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
  list: {
    padding: spacing.lg,
    paddingBottom: LIST_BOTTOM_CLEARANCE,
  },
  refreshError: { ...typography.small, color: colors.danger, paddingHorizontal: spacing.lg, paddingTop: spacing.sm },
  restockHint: { ...typography.small, color: colors.textMuted, paddingBottom: spacing.sm },
  refreshHint: { ...typography.small, color: colors.textMuted, paddingHorizontal: spacing.lg },
  emptyScroll: { flexGrow: 1 },
  noMatch: { padding: spacing.xl, alignItems: 'center', gap: spacing.md },
  noMatchTitle: { ...typography.heading, color: colors.text, textAlign: 'center' },
  noMatchQuery: { ...typography.body, color: colors.textMuted, textAlign: 'center' },
  errorText: {
    ...typography.body,
    color: colors.danger,
    textAlign: 'center',
  },
  // Fills the screen so the button can slide down out of it; clips at the screen edge and lets touches through.
  fabLayer: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, overflow: 'hidden' },
  fabSlide: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 },
  fab: {
    position: 'absolute',
    right: spacing.xl,
    bottom: FAB_OFFSET,
    width: FAB_SIZE,
    height: FAB_SIZE,
    borderRadius: radii.pill,
    backgroundColor: colors.primaryDark,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOpacity: 0.15,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 4 },
    elevation: 4,
  },
  fabPressed: { opacity: 0.9 },
});
