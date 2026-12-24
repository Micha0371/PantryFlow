import React, { createContext, useContext, useRef, ReactNode } from 'react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/lib/auth';
import { dataScopeKey } from '@/lib/credential-gate';
import {
  assertUniqueOpenName, deleteCompletedShoppingItems, deleteShoppingItem, fetchAllShoppingItems, insertShoppingItem, isSessionWaitTimeout, isUncodedFailure, renameShoppingItem, updateShoppingDetails,
  reopenCandidates, setShoppingItemChecked, shoppingErrorKey, unconfirmedWrite, validateShoppingName, validateShoppingNote, ShoppingItem, NewShoppingItemInput, ShoppingDetails,
} from '@/lib/shopping-data';
import { useHouseholdList } from './household-list';

export type { ShoppingItem, NewShoppingItemInput } from '@/lib/shopping-data';

function useShoppingState() {
  const { user, householdId, scope, isCurrent, loadedScope, generation, pendingItems, setItems, setLoading, setError,
    visibleItems, settleOwedReread, view } = useHouseholdList<ShoppingItem>(fetchAllShoppingItems, 'err_load_shopping');
  const { rereadAfterWrite } = view;

  // Invalidate pending reads before each mutation, so an older snapshot cannot
  // overwrite its result. All screens observe this same state instance.
  // While the list is not loaded for this scope the discarded read is re-run
  // after the write settles, and a load error stays visible, so a write before
  // the first load never leaves a partial list or a permanent spinner.
  const beginMutation = () => {
    if (!householdId || !user || !isCurrent(scope)) throw new Error('No active household');
    const unloaded = loadedScope !== scope;
    generation.current++; setLoading(false);
    if (!unloaded) setError(null);
    return unloaded;
  };
  // Also re-read when a write failed because the record is missing, so other
  // changes are picked up. The caller still gets the original error.
  // A re-read after an unconfirmed outcome shows as refreshing (KAN-132); the flag is set where
  // the unknown outcome is detected and consumed by the re-read in the same write's finally.
  const unknownOutcome = useRef(false);
  const rereadIfUnloaded = (unloaded: boolean) => {
    const unconfirmedRead = unknownOutcome.current;
    unknownOutcome.current = false;
    if (unloaded && isCurrent(scope)) void rereadAfterWrite(unconfirmedRead);
    // KAN-340: this write may have superseded the re-read an earlier unknown outcome still owes.
    settleOwedReread();
  };
  // A missing record is gone for this household, so drop it at once. A later
  // write may discard the re-read; the row must not depend on it to disappear.
  const dropIfMissing = (id: string, error: unknown) => {
    if (shoppingErrorKey(error) !== 'err_shopping_missing') return false;
    if (isCurrent(scope)) setItems(prev => prev.filter(it => it.id !== id));
    return true;
  };
  // A write that ended without a database answer may have committed (KAN-127): it keeps the
  // cached rows, forces a re-read and rejects with an unknown outcome, never as a failure.
  const outcomeOf = (error: unknown) => {
    if (!isUncodedFailure(error)) return error;
    unknownOutcome.current = true;
    return unconfirmedWrite(error);
  };
  const beginItemMutation = (id: string) => {
    if (pendingItems.current.has(id)) throw new Error('Shopping item change is already pending');
    const unloaded = beginMutation();
    pendingItems.current.add(id);
    return unloaded;
  };
  const applyResult = (update: (prev: ShoppingItem[]) => ShoppingItem[]) => {
    if (isCurrent(scope)) { generation.current++; setLoading(false); setItems(update); }
  };
  // Runs one write for an existing item under the per-item lock and replaces
  // the item with the parsed result the data module returns.
  const changeItem = async (id: string, write: () => Promise<ShoppingItem>) => {
    let reread = beginItemMutation(id);
    try {
      const item = await write();
      applyResult(prev => prev.map(it => it.id === id ? item : it));
      return item;
    } catch (error) {
      if (dropIfMissing(id, error) || isUncodedFailure(error)) reread = true;
      throw outcomeOf(error);
    } finally {
      pendingItems.current.delete(id);
      rereadIfUnloaded(reread);
    }
  };

  // `storedName` re-creates a removed entry (Undo) under the name it had, which may exceed the limit (KAN-338).
  // Only that exact name passes; any other name is still held to the limit.
  const addItem = async (input: NewShoppingItemInput, { storedName }: { storedName?: string } = {}) => {
    const name = validateShoppingName(input.name, storedName);
    assertUniqueOpenName(visibleItems, name);
    let reread = beginMutation();
    try {
      const item = await insertShoppingItem(supabase, householdId!, user!.id, { ...input, name }, storedName);
      // A refresh may already hold this row; replace it instead of adding a copy.
      applyResult(prev => [item, ...prev.filter(it => it.id !== item.id)]);
      return item;
    } catch (error) {
      if (isUncodedFailure(error)) reread = true;
      throw outcomeOf(error);
    } finally {
      rereadIfUnloaded(reread);
    }
  };
  const renameItem = async (id: string, name: string) => {
    const validated = validateShoppingName(name);
    const existing = visibleItems.find(it => it.id === id);
    if (existing && !existing.is_checked) assertUniqueOpenName(visibleItems, validated, id);
    return changeItem(id, () => renameShoppingItem(supabase, householdId!, id, validated));
  };
  const updateDetails = async (id: string, details: ShoppingDetails) => {
    const existing = visibleItems.find(it => it.id === id);
    const name = validateShoppingName(details.name, existing?.name);
    validateShoppingNote(details.note);
    if (existing && !existing.is_checked) assertUniqueOpenName(visibleItems, name, id);
    return changeItem(id, () => updateShoppingDetails(supabase, householdId!, id, { ...details, name }, existing?.name));
  };
  const completeItem = (id: string) =>
    changeItem(id, () => setShoppingItemChecked(supabase, householdId!, id, true));
  const reopenItem = async (id: string) => {
    const existing = visibleItems.find(it => it.id === id);
    if (existing) assertUniqueOpenName(visibleItems, existing.name, id);
    return changeItem(id, () => setShoppingItemChecked(supabase, householdId!, id, false));
  };
  const deleteItem = async (id: string) => {
    let reread = beginItemMutation(id);
    try {
      await deleteShoppingItem(supabase, householdId!, id);
      applyResult(prev => prev.filter(it => it.id !== id));
    } catch (error) {
      if (dropIfMissing(id, error) || isUncodedFailure(error)) reread = true;
      throw outcomeOf(error);
    } finally {
      pendingItems.current.delete(id);
      rereadIfUnloaded(reread);
    }
  };
  // Bulk actions (KAN-136) hold every affected id pending for their whole duration, so no refresh
  // can start in between and overwrite a partial result.
  const beginBulkMutation = (ids: string[]) => {
    if (ids.some(id => pendingItems.current.has(id))) throw new Error('Shopping item change is already pending');
    const unloaded = beginMutation();
    for (const id of ids) pendingItems.current.add(id);
    return unloaded;
  };
  // With ids, only those entries are cleared, and only while they are still completed; without, all completed ones.
  const clearCompleted = async (only?: string[]) => {
    const ids = visibleItems.filter(it => it.is_checked && (!only || only.includes(it.id))).map(it => it.id);
    if (ids.length === 0) return;
    let reread = beginBulkMutation(ids);
    try {
      const deleted = await deleteCompletedShoppingItems(supabase, householdId!, ids);
      // Fewer rows deleted than shown: another device changed them, so read the list again.
      if (deleted.length !== ids.length || ids.some(id => !deleted.includes(id))) reread = true;
      applyResult(prev => prev.filter(it => !deleted.includes(it.id)));
    } catch (error) {
      if (isUncodedFailure(error)) reread = true;
      throw outcomeOf(error);
    } finally {
      for (const id of ids) pendingItems.current.delete(id);
      rereadIfUnloaded(reread);
    }
  };
  // A checker bound to the scope at call time: false after a household or identity change, even if
  // the scope later returns to the same value, and once the provider unmounts.
  const epoch = useRef({ scope });
  if (epoch.current.scope !== scope) epoch.current = { scope };
  const scopeCheck = () => { const started = epoch.current; return () => epoch.current === started && isCurrent(started.scope); };
  // Reopens the entries reopenCandidates picks, one after another. A failed entry does not stop the
  // others; the first failure is thrown afterwards, except that an unclear outcome wins (KAN-199).
  const reopenCompleted = async () => {
    const ids = reopenCandidates(visibleItems).map(it => it.id);
    if (ids.length === 0) return;
    let reread = beginBulkMutation(ids);
    let failure: { error: unknown } | null = null;
    let unclear: { error: unknown } | null = null;
    const current = scopeCheck();
    try {
      for (const id of ids) {
        // KAN-199: no write once the scope ended (sign-out, account or household change).
        if (!current()) break;
        try {
          const item = await setShoppingItemChecked(supabase, householdId!, id, false);
          applyResult(prev => prev.map(it => it.id === id ? item : it));
        } catch (error) {
          // Any failed entry may mean the list changed elsewhere; an unclear one also ends the run, so a
          // stalled connection does not cost a timeout per remaining entry.
          dropIfMissing(id, error);
          // A timed-out session wait sent nothing, so it also needs no re-read, and it ends the run too.
          if (!isSessionWaitTimeout(error)) reread = true;
          failure ??= { error };
          if (isUncodedFailure(error)) { unknownOutcome.current = true; unclear = { error }; break; }
          if (isSessionWaitTimeout(error)) break;
        }
      }
    } finally {
      for (const id of ids) pendingItems.current.delete(id);
      rereadIfUnloaded(reread);
    }
    if (unclear) throw unconfirmedWrite(unclear.error);
    if (failure) throw failure.error;
  };
  return { ...view, scopeCheck, addItem, renameItem, updateDetails, completeItem, reopenItem, deleteItem, clearCompleted, reopenCompleted };
}

const ShoppingContext = createContext<ReturnType<typeof useShoppingState> | undefined>(undefined);
export function ShoppingProvider({ children }: { children: ReactNode }) {
  const { user, recoverySession } = useAuth();
  return <ScopedShoppingProvider key={dataScopeKey(user, recoverySession)}>{children}</ScopedShoppingProvider>;
}
function ScopedShoppingProvider({ children }: { children: ReactNode }) {
  const value = useShoppingState();
  return <ShoppingContext.Provider value={value}>{children}</ShoppingContext.Provider>;
}
export function useShoppingItems() {
  const value = useContext(ShoppingContext);
  if (!value) throw new Error('useShoppingItems must be used within ShoppingProvider');
  return value;
}
