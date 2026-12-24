import { isMissingPantryItem, isSessionWaitTimeout, isUncodedFailure, isUnconfirmedWrite, PANTRY_STATUS_CONFLICT, PANTRY_STATUS_UNKNOWN, type PantryItem, type StatusWriteResult } from './pantry-data';
import { normalizedName, shoppingErrorKey, splitShoppingItems, type ShoppingItem } from './shopping-data';
import { STATUSES } from './constants';

// A pantry save offers a shopping add only when the status changed to low or out. No offer after a status
// this build does not know (KAN-338).
export function offersShoppingAdd(previous: string, next: string): boolean {
  return (STATUSES as readonly string[]).includes(previous) && next !== previous && (next === 'low' || next === 'out');
}

// KAN-203: true if server timestamp `a` is strictly later than `b`, to the microsecond. PostgREST sends 0 to 6
// fraction digits and a +00:00 offset; Hermes may truncate Date.parse to milliseconds, so the whole seconds are
// parsed as a date and the fraction (padded to 6 digits) is compared as an integer. A stamp that cannot be read
// counts as later, so an unreadable value never hides an offer for good.
const SERVER_TIME = /^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}:\d{2}:\d{2})(?:\.(\d+))?(Z|[+-]\d{2}(?::?\d{2})?)?)?$/;
function serverTimeParts(value: string): { seconds: number; micros: number } | null {
  const m = SERVER_TIME.exec(value);
  if (!m) return null;
  const offset = m[4] === undefined || m[4] === 'Z' ? 'Z' : m[4].replace(/^([+-]\d{2}):?(\d{2})?$/, (_all, h: string, mm?: string) => `${h}:${mm ?? '00'}`);
  const seconds = Date.parse(`${m[1]}T${m[2] ?? '00:00:00'}${offset}`);
  return Number.isNaN(seconds) ? null : { seconds, micros: Number((m[3] ?? '').padEnd(6, '0').slice(0, 6)) };
}
export function serverTimeAfter(a: string, b: string): boolean {
  const x = serverTimeParts(a);
  const y = serverTimeParts(b);
  if (!x || !y) return true;
  return x.seconds !== y.seconds ? x.seconds > y.seconds : x.micros > y.micros;
}

// A just-ticked entry whose pantry item has not changed since (updated_at is set by the database on every pantry
// update, completed_at when the tick lands) is bought and waits for "Mark bought items as In Stock" (KAN-203).
export function waitsForInStock(item: PantryItem, entry: ShoppingItem): boolean {
  return entry.is_checked && entry.completed_at !== null && !serverTimeAfter(item.updated_at, entry.completed_at);
}

export interface RestockPlan { add: PantryItem[]; reactivate: ShoppingItem[]; skip: PantryItem[] }

export type SingleRestock = { kind: 'add' } | { kind: 'reactivate'; entry: ShoppingItem } | { kind: 'skip' };

// Names and completed entries already used by earlier items of one run, so two items never take the same entry.
export interface RestockClaims { claimed: Set<string>; chosen: Set<string> }

// What planSingleRestock looks up in the shopping list, built in one pass so a whole run sorts the completed entries
// and normalizes each name only once (KAN-339). Each completed group keeps splitShoppingItems' order.
interface CompletedEntry { entry: ShoppingItem; name: string }
interface RestockIndex {
  openLinks: Set<string>; openNames: Set<string>;
  byLink: Map<string, CompletedEntry[]>; byName: Map<string, CompletedEntry[]>;
}

function addTo(groups: Map<string, CompletedEntry[]>, key: string, value: CompletedEntry): void {
  const group = groups.get(key);
  if (group) group.push(value);
  else groups.set(key, [value]);
}

function restockIndex(shopping: ShoppingItem[]): RestockIndex {
  const index: RestockIndex = { openLinks: new Set(), openNames: new Set(), byLink: new Map(), byName: new Map() };
  const { open, completed } = splitShoppingItems(shopping);
  for (const entry of open) {
    if (entry.pantry_item_id) index.openLinks.add(entry.pantry_item_id);
    index.openNames.add(normalizedName(entry.name));
  }
  for (const entry of completed) {
    const found = { entry, name: normalizedName(entry.name) };
    if (entry.pantry_item_id) addTo(index.byLink, entry.pantry_item_id, found);
    addTo(index.byName, found.name, found);
  }
  return index;
}

// The entries one item can match, by link or by name: a lookup without a run's index sorts only these, not the
// whole history (the pantry list asks once per row).
function matchingEntries(item: PantryItem, shopping: ShoppingItem[]): ShoppingItem[] {
  const name = normalizedName(item.name);
  return shopping.filter(e => e.pantry_item_id === item.id || normalizedName(e.name) === name);
}

// The rule for one pantry item, whatever its status (KAN-146, KAN-151). An open entry with the same link or
// normalized name means skip. Otherwise a completed entry (same link preferred, else same name) is put back, at
// most one per name because the open-name index refuses a second; else a new entry is added. `claims` carries a
// whole run (planRestock); a single tap needs none. `index` is planRestock's, built from the same `shopping`;
// without it, one is built for this item's matching entries only.
export function planSingleRestock(
  item: PantryItem,
  shopping: ShoppingItem[],
  claims?: RestockClaims,
  index: RestockIndex = restockIndex(matchingEntries(item, shopping)),
): SingleRestock {
  const { claimed, chosen } = claims ?? { claimed: new Set<string>(), chosen: new Set<string>() };
  const name = normalizedName(item.name);
  if (claimed.has(name) || index.openLinks.has(item.id) || index.openNames.has(name)) return { kind: 'skip' };
  // A linked entry may carry an old name that an earlier item of the run has claimed.
  const found = index.byLink.get(item.id)?.find(c => !chosen.has(c.entry.id) && (c.name === name || !claimed.has(c.name)))
    // Same name as the item, which is not claimed, so only `chosen` can rule an entry out.
    ?? index.byName.get(name)?.find(c => !chosen.has(c.entry.id));
  claimed.add(name);
  if (!found) return { kind: 'add' };
  chosen.add(found.entry.id);
  claimed.add(found.name);
  return { kind: 'reactivate', entry: found.entry };
}

export type CartToggle = { kind: 'remove'; entry: ShoppingItem } | SingleRestock;

// What a tap on the row's cart does (KAN-213): an open entry is removed, the linked one first, else an unlinked one
// with the same normalized name (D-1 b). Anything else is planSingleRestock, so a completed-only entry is reopened
// and never removed (D-2 a). Bulk planRestock is unchanged.
export function planCartToggle(item: PantryItem, shopping: ShoppingItem[]): CartToggle {
  const open = shopping.filter(e => !e.is_checked);
  const name = normalizedName(item.name);
  const entry = open.find(e => e.pantry_item_id === item.id) ?? open.find(e => e.pantry_item_id === null && normalizedName(e.name) === name);
  return entry ? { kind: 'remove', entry } : planSingleRestock(item, shopping);
}

// The displayed cart is active exactly when a tap would remove, so display and toggle cannot drift (KAN-213).
export function cartIsActive(item: PantryItem, shopping: ShoppingItem[]): boolean {
  return planCartToggle(item, shopping).kind === 'remove';
}

// What the Undo row needs to re-create a removed entry (KAN-213 D-3 a).
export interface CartRemoval { itemId: string; name: string; pantryItemId: string | null; category: string | null; note: string | null }
export function cartRemoval(entry: ShoppingItem): CartRemoval {
  return { itemId: entry.id, name: entry.name, pantryItemId: entry.pantry_item_id, category: entry.category, note: entry.note };
}

// What "add all Low and Out items" would do (KAN-146), in pantry order: planSingleRestock per item. An item with
// an unknown status is left alone (KAN-338). An item whose
// completed entry waits for In Stock is in no bucket (KAN-203); the cart (planSingleRestock) is an explicit request.
export function planRestock(pantry: PantryItem[], shopping: ShoppingItem[]): RestockPlan {
  const plan: RestockPlan = { add: [], reactivate: [], skip: [] };
  const claims: RestockClaims = { claimed: new Set(), chosen: new Set() };
  const index = restockIndex(shopping);
  for (const item of pantry) {
    if (item.status !== 'low' && item.status !== 'out') continue;
    const one = planSingleRestock(item, shopping, claims, index);
    if (one.kind === 'add') plan.add.push(item);
    else if (one.kind === 'reactivate') { if (!waitsForInStock(item, one.entry)) plan.reactivate.push(one.entry); }
    else plan.skip.push(item);
  }
  return plan;
}

export type RestockOutcome = 'added' | 'reactivated' | 'skipped' | 'failed';

// Classifies one restock write. A duplicate answer (another device got there first) is skipped; any other
// failure, including a write whose answer was lost, is failed and never shown as a success.
export function restockOutcome(done: 'added' | 'reactivated', error?: unknown): RestockOutcome {
  if (error === undefined) return done;
  return restockFailure(error);
}

// Classifies a caught error, whatever it is: a caught `undefined` is a failure, never a success.
export function restockFailure(error: unknown): 'skipped' | 'failed' {
  return shoppingErrorKey(error) === 'err_duplicate_shopping_item' ? 'skipped' : 'failed';
}

// At most this many names are listed under a result line; the rest is counted (KAN-172).
export const RESULT_NAMES_MAX = 5;

// "Label: n" per group, then a line with its first names in run order and, past the limit, the `more` text with
// `{count}` replaced by the rest. Groups without names are left out.
export function summaryLines(groups: ReadonlyArray<readonly [label: string, names: readonly string[]]>, more: string): string {
  const lines: string[] = [];
  for (const [label, names] of groups) {
    if (names.length === 0) continue;
    const rest = names.length - RESULT_NAMES_MAX;
    const shown = names.slice(0, RESULT_NAMES_MAX).join(', ');
    lines.push(`${label}: ${names.length}`, rest > 0 ? `${shown} ${more.replace('{count}', String(rest))}` : shown);
  }
  return lines.join('\n');
}

// The pantry items to mark In Stock for the completed, linked shopping entries (KAN-150): the linked items that are
// Low or Out, each once, in pantry order. Unlinked entries, open entries, items already In Stock and links to
// items that are no longer in the loaded pantry list add nothing, and neither does an unknown status (KAN-338).
export function planMarkInStock(pantry: PantryItem[], shopping: ShoppingItem[]): { mark: PantryItem[] } {
  const bought = new Set<string>();
  // Only membership counts, so the completed entries are read unsorted (KAN-339).
  for (const entry of shopping) {
    if (entry.is_checked && entry.pantry_item_id) bought.add(entry.pantry_item_id);
  }
  return { mark: pantry.filter(item => (item.status === 'low' || item.status === 'out') && bought.has(item.id)) };
}

export type MarkOutcome = 'done' | 'already' | 'missing' | 'failed';

function doneOutcome(result: StatusWriteResult | undefined): MarkOutcome {
  if (result === undefined) return 'failed';
  return result.kind === 'already' ? 'already' : 'done';
}

// Classifies one In Stock write through the pantry provider's status write. Found In Stock already (an answer
// or a conflict that landed there) is already; not found, deleted or no longer in the loaded list is missing;
// anything else, including an unconfirmed write, is failed and never shown as a success.
export function markOutcome(result: StatusWriteResult | undefined, error?: unknown): MarkOutcome {
  if (error === undefined) return doneOutcome(result);
  if (isMissingPantryItem(error)) return 'missing';
  const code = typeof error === 'object' && error !== null && 'code' in error ? error.code : undefined;
  if (code === PANTRY_STATUS_CONFLICT) {
    const current = (error as { current?: PantryItem }).current;
    return current?.status === 'in_stock' ? 'already' : 'failed';
  }
  // The provider reports an id missing from its loaded list as an uncoded 'Invalid pantry item'.
  return code === undefined && error instanceof Error && error.message === 'Invalid pantry item' ? 'missing' : 'failed';
}

// A failed write whose answer was lost may have committed: the run ends there and the rest stays for a retry.
export function endsMarkRun(error: unknown): boolean {
  const code = typeof error === 'object' && error !== null && 'code' in error ? error.code : undefined;
  return markOutcome(undefined, error) === 'failed'
    && (isUncodedFailure(error) || isUnconfirmedWrite(error) || code === PANTRY_STATUS_UNKNOWN || isSessionWaitTimeout(error));
}

// The bulk-action plans of the shopping screen. Only from two loaded lists: with `stale` set (loading, or a failed
// load or re-read) nothing is planned, so no restock button and nothing to mark.
export function bulkActionPlans(pantry: PantryItem[], shopping: ShoppingItem[], stale: boolean): {
  restockPlan: RestockPlan | null; showRestock: boolean; itemsToMark: PantryItem[];
} {
  if (stale) return { restockPlan: null, showRestock: false, itemsToMark: [] };
  const restockPlan = planRestock(pantry, shopping);
  return {
    restockPlan,
    showRestock: restockPlan.add.length + restockPlan.reactivate.length > 0,
    itemsToMark: planMarkInStock(pantry, shopping).mark,
  };
}
