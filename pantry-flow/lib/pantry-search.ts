import { categoryKey } from './constants';
import { normalizedItemName } from './pantry-data';

export function filterItemsByName<T extends { name: string }>(items: readonly T[], query: string): readonly T[] {
  const needle = normalizedItemName(query);
  if (!needle) return items;
  return items.filter(item => normalizedItemName(item.name).includes(needle));
}

export interface PantryFilters {
  query: string;
  restock: boolean;
  notOnList: boolean;
  category: string;
}

// KAN-93 (D-G-5): the pantry list's search and filters. Every condition combines with AND; the order is kept.
// `onList` is asked only when `notOnList` is set.
export function filterPantryItems<T extends { name: string; status: string; category: string; id: string }>(
  items: readonly T[],
  f: PantryFilters,
  onList: (item: T) => boolean,
): readonly T[] {
  const byName = filterItemsByName(items, f.query);
  if (!f.restock && !f.notOnList && f.category === 'all') return byName;
  return byName.filter(item =>
    (!f.restock || item.status === 'low' || item.status === 'out')
    && (!f.notOnList || !onList(item))
    && (f.category === 'all' || categoryKey(item.category) === f.category));
}
