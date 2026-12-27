import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/database.types';
import { awaitSession, awaitSessionBeforeWrite } from './auth-timeout';
import { fetchAllPages } from './pagination';
import { WRITE_UNCONFIRMED } from './write-outcome';

export { WRITE_UNCONFIRMED, isUncodedFailure, isUnconfirmedWrite, unconfirmedWrite } from './write-outcome';
export { isSessionWaitTimeout } from './auth-timeout';

export interface ShoppingItem {
  id: string;
  household_id: string;
  pantry_item_id: string | null;
  name: string;
  is_checked: boolean;
  category: string | null;
  note: string | null;
  completed_at: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface NewShoppingItemInput {
  name: string; pantryItemId?: string | null; category?: string | null; note?: string | null;
}
export interface ShoppingDetails { name: string; category: string | null; note: string | null }

export type ShoppingErrorKey =
  | 'err_duplicate_shopping_item' | 'err_shopping_permission' | 'err_shopping_missing'
  | 'err_shopping_invalid' | 'err_shopping_link_missing' | 'err_save_shopping' | 'err_change_unconfirmed';

export const SHOPPING_NAME_MAX = 120;
export const SHOPPING_NOTE_MAX = 80;

const TABLE = 'pantry_shopping_items';

function coded(message: string, code: string) {
  return Object.assign(new Error(message), { code });
}

// `storedName` is the name the entry already has (or had, when a removed entry is re-created): unchanged, it may
// be longer than the limit, as a newer app version may have written it (KAN-338).
export function validateShoppingName(name: string, storedName?: string): string {
  const trimmed = name.trim();
  if (!trimmed || (Array.from(trimmed).length > SHOPPING_NAME_MAX && trimmed !== storedName)) {
    throw coded('Invalid shopping item name', 'PF_INVALID_SHOPPING');
  }
  return trimmed;
}

// A blank note means no note. An older server answer has no note at all.
export function validateShoppingNote(note: string | null | undefined): string | null {
  const trimmed = (note ?? '').trim();
  if (!trimmed) return null;
  if (Array.from(trimmed).length > SHOPPING_NOTE_MAX) {
    throw coded('Invalid shopping item note', 'PF_INVALID_SHOPPING');
  }
  return trimmed;
}

export function normalizedName(name: string) {
  return name.trim().toLowerCase();
}

// True when the list already has an open entry for this pantry item, by link or by name (KAN-138).
export function hasOpenShoppingEntry(items: ShoppingItem[], entry: { name: string; pantryItemId: string }): boolean {
  const normalized = normalizedName(entry.name);
  return items.some(item => !item.is_checked &&
    (item.pantry_item_id === entry.pantryItemId || normalizedName(item.name) === normalized));
}

export function assertUniqueOpenName(items: ShoppingItem[], name: string, excludeId?: string): void {
  const normalized = normalizedName(name);
  if (items.some(item => !item.is_checked && item.id !== excludeId &&
      normalizedName(item.name) === normalized)) {
    throw coded('Duplicate shopping item', '23505');
  }
}

export function parseShoppingItem(value: unknown): ShoppingItem {
  if (!value || typeof value !== 'object') throw new Error('Invalid shopping item response');
  const row = value as Record<string, unknown>;
  for (const key of ['id', 'household_id', 'name', 'created_at', 'updated_at']) {
    if (typeof row[key] !== 'string') throw new Error('Invalid shopping item response');
  }
  for (const key of ['pantry_item_id', 'created_by', 'completed_at']) {
    if (row[key] !== null && typeof row[key] !== 'string') throw new Error('Invalid shopping item response');
  }
  // category and note are missing in an answer from a server without migration 00006; unknown categories are kept.
  const parsed: Record<string, unknown> = { ...row, category: row.category ?? null, note: row.note ?? null };
  for (const key of ['category', 'note']) {
    if (parsed[key] !== null && typeof parsed[key] !== 'string') throw new Error('Invalid shopping item response');
  }
  if (typeof row.is_checked !== 'boolean' || row.is_checked !== (row.completed_at !== null)) {
    throw new Error('Invalid shopping item state');
  }
  // A name longer than SHOPPING_NAME_MAX is read as stored: a newer app version may allow it (KAN-338).
  // Blank and untrimmed names are still refused; a new or changed name keeps the limit.
  const name = row.name as string;
  if (!name || name.trim() !== name) {
    throw new Error('Invalid shopping item name');
  }
  return parsed as unknown as ShoppingItem;
}

// The name message is shown only for a name the client or the name check
// rejected. A rejected pantry link (23503) has its own message; other invalid
// requests (23502, 22P02, other checks) fall back to the generic save error.
export function shoppingErrorKey(error: unknown): ShoppingErrorKey {
  const fields = error !== null && typeof error === 'object' ? error as { code?: unknown; message?: unknown } : {};
  switch (fields.code) {
    case '23505': return 'err_duplicate_shopping_item';
    case '42501': return 'err_shopping_permission';
    case 'PGRST116': case 'PF_SHOPPING_MISSING': return 'err_shopping_missing';
    case 'PF_INVALID_SHOPPING': return 'err_shopping_invalid';
    case '23514':
      return typeof fields.message === 'string' && fields.message.includes('"shopping_name_valid"')
        ? 'err_shopping_invalid' : 'err_save_shopping';
    case '23503': return 'err_shopping_link_missing';
    case WRITE_UNCONFIRMED: return 'err_change_unconfirmed';
    default: return 'err_save_shopping';
  }
}

// The wait for the session is bounded once, before the first page (KAN-137); each page keeps its own request timeout.
export async function fetchAllShoppingItems(client: SupabaseClient<Database>, householdId: string) {
  await awaitSession(client);
  return fetchAllPages(
    (from, to) => client.from(TABLE)
      .select('*', { count: 'exact' }).eq('household_id', householdId)
      .order('created_at', { ascending: false }).order('id', { ascending: false })
      .range(from, to),
    parseShoppingItem,
  );
}

export async function insertShoppingItem(
  client: SupabaseClient<Database>, householdId: string, userId: string, input: NewShoppingItemInput, storedName?: string,
): Promise<ShoppingItem> {
  const name = validateShoppingName(input.name, storedName);
  const details: { category?: string | null; note?: string | null } = {};
  if (input.category !== undefined) details.category = input.category;
  if (input.note !== undefined) details.note = validateShoppingNote(input.note);
  await awaitSessionBeforeWrite(client);
  const { data, error } = await client.from(TABLE).insert({
    household_id: householdId, name, pantry_item_id: input.pantryItemId ?? null, created_by: userId, ...details,
  }).select().single();
  if (error) throw error;
  return parseShoppingItem(data);
}

async function updateShoppingItem(
  client: SupabaseClient<Database>, householdId: string, id: string, patch: { name: string } | { is_checked: boolean } | ShoppingDetails,
): Promise<ShoppingItem> {
  await awaitSessionBeforeWrite(client);
  const { data, error } = await client.from(TABLE).update(patch)
    .eq('id', id).eq('household_id', householdId).select().single();
  if (error) throw error;
  return parseShoppingItem(data);
}

export async function renameShoppingItem(client: SupabaseClient<Database>, householdId: string, id: string, name: string) {
  return updateShoppingItem(client, householdId, id, { name: validateShoppingName(name) });
}

// One update for name, category and note together, so a partial save cannot happen.
export async function updateShoppingDetails(
  client: SupabaseClient<Database>, householdId: string, id: string, details: ShoppingDetails, storedName?: string,
) {
  return updateShoppingItem(client, householdId, id, {
    name: validateShoppingName(details.name, storedName), category: details.category, note: validateShoppingNote(details.note),
  });
}

export async function setShoppingItemChecked(
  client: SupabaseClient<Database>, householdId: string, id: string, checked: boolean,
) {
  return updateShoppingItem(client, householdId, id, { is_checked: checked });
}

export async function deleteShoppingItem(
  client: SupabaseClient<Database>, householdId: string, id: string,
): Promise<void> {
  await awaitSessionBeforeWrite(client);
  const { data, error } = await client.from(TABLE).delete()
    .eq('id', id).eq('household_id', householdId).select('id');
  if (error) throw error;
  if (!data || data.length === 0) throw coded('Shopping item not found', 'PF_SHOPPING_MISSING');
}

// Deletes the given completed entries of the household and returns the deleted ids (KAN-136). Only the
// ids the user saw: an entry completed elsewhere in the meantime is not in `ids` and stays.
export async function deleteCompletedShoppingItems(client: SupabaseClient<Database>, householdId: string, ids: string[]): Promise<string[]> {
  await awaitSessionBeforeWrite(client);
  const { data, error } = await client.from(TABLE).delete()
    .eq('household_id', householdId).eq('is_checked', true).in('id', ids).select('id');
  if (error) throw error;
  return (data ?? []).map((row: { id: string }) => row.id);
}

// The completed entries "Put all back on the list" reopens (KAN-136), in the completed section's order.
// An entry is skipped when an open entry has the same normalized name or pantry link. At most one
// completed entry per name or link is kept, because the open-name index refuses a second.
export function reopenCandidates(items: ShoppingItem[]): ShoppingItem[] {
  const names = new Set<string>();
  const links = new Set<string>();
  for (const item of items) {
    if (item.is_checked) continue;
    names.add(normalizedName(item.name));
    if (item.pantry_item_id) links.add(item.pantry_item_id);
  }
  const picked: ShoppingItem[] = [];
  for (const item of splitShoppingItems(items).completed) {
    const name = normalizedName(item.name);
    if (names.has(name) || (item.pantry_item_id && links.has(item.pantry_item_id))) continue;
    names.add(name);
    if (item.pantry_item_id) links.add(item.pantry_item_id);
    picked.push(item);
  }
  return picked;
}

// Open items keep the fetched (newest-created first) order; completed items
// are ordered newest completion first, ties broken by id descending. A checked entry in `settling` (just ticked,
// KAN-203) stays in open at its position until the screen lets it move.
export function splitShoppingItems(items: ShoppingItem[], settling?: ReadonlySet<string>): { open: ShoppingItem[]; completed: ShoppingItem[] } {
  const stays = (item: ShoppingItem) => !item.is_checked || settling?.has(item.id) === true;
  const open = items.filter(stays);
  const completed = items.filter(item => !stays(item)).sort((a, b) => {
    const at = a.completed_at ?? '';
    const bt = b.completed_at ?? '';
    if (at !== bt) return at < bt ? 1 : -1;
    if (a.id === b.id) return 0;
    return a.id < b.id ? 1 : -1;
  });
  return { open, completed };
}
