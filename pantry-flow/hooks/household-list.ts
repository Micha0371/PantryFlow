import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/database.types';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/lib/auth';
import { useHouseholdScope } from './household-scope';

// Read side shared by PantryProvider and ShoppingProvider: one list for the
// current household, where the newest read wins and a read or write that
// started under another user or household cannot populate this one.
// Each provider keeps its own writes and uses the guards returned here.
// Focus and foreground refreshes skip a read that finished within this window.
export const REFRESH_THROTTLE_MS = 30_000;
export type RefreshReason = 'pull' | 'focus' | 'foreground';

export function useHouseholdList<T extends { id: string; household_id: string }>(
  load: (client: SupabaseClient<Database>, householdId: string) => Promise<T[]>, loadError: string,
) {
  const { user } = useAuth();
  const { householdId, loading: householdLoading, error: householdError, refreshHousehold } = useHouseholdScope();
  const [items, setItems] = useState<T[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadedScope, setLoadedScope] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Counts accepted full reads; a provider uses it to reconcile its own state.
  const [loadCount, setLoadCount] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshError, setRefreshError] = useState<string | null>(null);
  const generation = useRef(0);
  // KAN-340: after an unknown write outcome a re-read is owed until one lands or shows its failure
  // without being superseded. `newestRead` is the generation the latest read started under.
  const owedReread = useRef(false);
  const newestRead = useRef(0);
  // Reads in flight (any kind) and the last accepted read, for the refresh rules.
  const readsRunning = useRef(0);
  const lastRead = useRef<{ scope: string; at: number } | null>(null);
  // Refreshing reads in flight (pull, focus, foreground and forced re-reads), so one finishing
  // cannot clear the indicator while another still runs.
  const refreshReads = useRef(0);
  // The scope of the last accepted full read, readable from a write that began earlier.
  const loadedScopeRef = useRef<string | null>(null);
  const mounted = useRef(true);
  const pendingItems = useRef(new Set<string>());
  // The provider is keyed by user identity. This ref also protects a household
  // change before effect cleanup and async operations after unmount.
  const scope = `${user?.id ?? ''}:${householdId ?? ''}`;
  const currentScope = useRef(scope);
  currentScope.current = scope;
  const isCurrent = (started: string) => mounted.current && currentScope.current === started;

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; generation.current++; };
  }, []);

  const fetchItems = useCallback(async () => {
    const request = ++generation.current;
    if (!householdId || !user) {
      setItems([]); setError(null); setLoading(false); return;
    }
    setLoading(true); setError(null);
    readsRunning.current++;
    newestRead.current = request;
    try {
      const result = await load(supabase, householdId);
      if (isCurrent(scope) && request === generation.current) {
        owedReread.current = false;
        setItems(result); setLoadedScope(scope); loadedScopeRef.current = scope; setLoadCount(count => count + 1);
        setRefreshError(null); lastRead.current = { scope, at: Date.now() };
      }
    } catch {
      if (isCurrent(scope) && request === generation.current) { owedReread.current = false; setError(loadError); }
    } finally {
      readsRunning.current--;
      if (isCurrent(scope) && request === generation.current) setLoading(false);
    }
  }, [householdId, user?.id, load, loadError]);

  // One re-read that keeps the rows and shows as `refreshing`: `loading` is untouched and a failure
  // shows as `refreshError`. Shared by refresh and by the re-read after an unconfirmed write.
  const readRefreshing = useCallback(async () => {
    if (!householdId || !user) return;
    const request = ++generation.current;
    readsRunning.current++; refreshReads.current++;
    newestRead.current = request;
    setRefreshing(true);
    try {
      const result = await load(supabase, householdId);
      if (isCurrent(scope) && request === generation.current) {
        owedReread.current = false;
        setItems(result); setLoadCount(count => count + 1);
        // A read that failed earlier left a full-screen error; a good read supersedes it.
        setError(null); setRefreshError(null); lastRead.current = { scope, at: Date.now() };
      }
    } catch {
      if (isCurrent(scope) && request === generation.current) { owedReread.current = false; setRefreshError(loadError); }
    } finally {
      readsRunning.current--; refreshReads.current--;
      // This read may have superseded a full read, which then never clears `loading`; as the newest
      // read it settles that state (no read is newer, so nothing else is loading).
      if (isCurrent(scope) && request === generation.current) setLoading(false);
      if (mounted.current) setRefreshing(refreshReads.current > 0);
    }
  }, [householdId, user?.id, load, loadError, scope]);

  // Pull, tab focus and return to the app re-read without blanking the list. Skipped while a read
  // runs (single flight) or a write is pending; focus and foreground also skip a recent read.
  const refresh = useCallback(async (reason: RefreshReason) => {
    if (!householdId || !user || readsRunning.current > 0 || pendingItems.current.size > 0) return;
    if (loadedScope !== scope) return;
    const last = lastRead.current;
    // A failed refresh (KAN-206) retries on the next foreground even inside the window.
    if (!refreshError && reason !== 'pull' && last?.scope === scope && Date.now() - last.at < REFRESH_THROTTLE_MS) return;
    await readRefreshing();
  }, [householdId, user?.id, loadedScope, scope, readRefreshing, refreshError]);

  // The forced re-read after a write. One whose outcome could not be confirmed (KAN-132), or one
  // forced while such a re-read is still owed (KAN-340), keeps the rows of a loaded list and shows
  // as refreshing, a failure showing as `refreshError`; any other (a record gone with nothing owed,
  // a list that never loaded) does the full read. It supersedes any read in flight and ignores the
  // refresh guards.
  const rereadAfterWrite = useCallback((unconfirmed: boolean) => {
    if (unconfirmed) owedReread.current = true;
    return (unconfirmed || owedReread.current) && loadedScopeRef.current === scope ? readRefreshing() : fetchItems();
  }, [scope, readRefreshing, fetchItems]);
  // KAN-340: called when a write ends. A write that superseded the owed re-read starts it again;
  // nothing happens while the newest read is still the one that can pay the debt.
  const settleOwedReread = () => {
    if (owedReread.current && isCurrent(scope) && newestRead.current !== generation.current) void rereadAfterWrite(true);
  };

  useEffect(() => {
    setItems([]); setRefreshError(null);
    void fetchItems();
    // KAN-340: the debt belongs to the scope; the next scope loads everything anyway.
    return () => { generation.current++; owedReread.current = false; };
  }, [fetchItems]);

  const retry = householdError || !householdId ? refreshHousehold : fetchItems;

  // Returning to the app recovers a failed load (KAN-206): a failed full read retries in full (refresh
  // refuses an unloaded scope), anything else is a foreground refresh. A read, write or household
  // lookup in flight wins; an unloaded scope without an error is still loading and waits.
  const foreground = useRef<() => void>(() => {});
  foreground.current = () => {
    // A household lookup in flight or a signed-out app starts nothing: a retry would restart the lookup.
    if (!user || householdLoading || readsRunning.current > 0 || pendingItems.current.size > 0) return;
    if (loadedScopeRef.current !== scope) {
      if (error || householdError) {
        void retry();
      }
      return;
    }
    void refresh('foreground');
  };
  useEffect(() => {
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active') foreground.current();
    });
    return () => subscription.remove();
  }, []);
  // Hide the previous household synchronously, before effects run.
  const visibleItems = householdId ? items.filter(it => it.household_id === householdId) : [];
  return {
    user, householdId, scope, isCurrent, loadedScope, loadCount, generation, pendingItems,
    setItems, setLoading, setError, visibleItems, settleOwedReread,
    // The read-side part of each provider's context value.
    view: {
      householdId, items: visibleItems,
      loading: householdLoading || loading || (!!householdId && loadedScope !== scope && !error),
      // A failed household lookup reads as this list's load failure; Try again re-runs the lookup.
      error: (householdError === 'household_unavailable' ? loadError : householdError) ?? error, fetchItems, retry,
      refresh, refreshing, refreshError, rereadAfterWrite,
      getItem: (id: string) => visibleItems.find(it => it.id === id) ?? null,
    },
  };
}
