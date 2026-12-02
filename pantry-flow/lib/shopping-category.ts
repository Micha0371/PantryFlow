import { categoryKey } from './constants';
import type { ShoppingItem } from './shopping-data';

// KAN-153 (D-G-2): a linked entry follows its pantry item while that item is loaded; otherwise
// (free entry, or the item not loaded) the copy stored on the entry. Unknown values show as 'other'.
export function shoppingCategoryOf(
  entry: Pick<ShoppingItem, 'pantry_item_id' | 'category'>,
  pantryById: ReadonlyMap<string, { category: string }>,
): string {
  const pantry = entry.pantry_item_id ? pantryById.get(entry.pantry_item_id) : undefined;
  return categoryKey(pantry ? pantry.category : entry.category ?? 'other');
}
