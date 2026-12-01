import type { PantryItem } from './pantry-data';
import { hasOpenShoppingEntry, normalizedName, shoppingErrorKey, splitShoppingItems, type ShoppingItem } from './shopping-data';
import type { StatusKey } from './theme';

// A pantry save offers a shopping add only when the status changed to low or out.
export function offersShoppingAdd(previous: StatusKey, next: StatusKey): boolean {
  return next !== previous && (next === 'low' || next === 'out');
}

export interface RestockPlan { add: PantryItem[]; reactivate: ShoppingItem[]; skip: PantryItem[] }

// What "add all Low and Out items" would do (KAN-146), in pantry order. An open entry with the same link or
// normalized name means skip. Otherwise a completed entry (same link preferred, else same name) is put back,
// at most one per name because the open-name index refuses a second; else a new entry is added.
export function planRestock(pantry: PantryItem[], shopping: ShoppingItem[]): RestockPlan {
  const plan: RestockPlan = { add: [], reactivate: [], skip: [] };
  const claimed = new Set<string>();
  const chosen = new Set<string>();
  const completed = splitShoppingItems(shopping).completed;
  for (const item of pantry) {
    if (item.status === 'in_stock') continue;
    const name = normalizedName(item.name);
    if (claimed.has(name) || hasOpenShoppingEntry(shopping, { name: item.name, pantryItemId: item.id })) {
      plan.skip.push(item);
      continue;
    }
    const free = (c: ShoppingItem) => !chosen.has(c.id) && (normalizedName(c.name) === name || !claimed.has(normalizedName(c.name)));
    const entry = completed.find(c => free(c) && c.pantry_item_id === item.id)
      ?? completed.find(c => free(c) && normalizedName(c.name) === name);
    claimed.add(name);
    if (entry) {
      chosen.add(entry.id);
      claimed.add(normalizedName(entry.name));
      plan.reactivate.push(entry);
    } else {
      plan.add.push(item);
    }
  }
  return plan;
}

export type RestockOutcome = 'added' | 'reactivated' | 'skipped' | 'failed';

// Classifies one restock write. A duplicate answer (another device got there first) is skipped; any other
// failure, including a write whose answer was lost, is failed and never shown as a success.
export function restockOutcome(done: 'added' | 'reactivated', error?: unknown): RestockOutcome {
  if (error === undefined) return done;
  return shoppingErrorKey(error) === 'err_duplicate_shopping_item' ? 'skipped' : 'failed';
}

// "Label: n" per line, leaving out the lines with a zero count.
export function summaryLines(lines: ReadonlyArray<readonly [string, number]>): string {
  return lines.filter(([, count]) => count > 0).map(([label, count]) => `${label}: ${count}`).join('\n');
}
