import type { StatusKey } from './theme';

// Language-agnostic internal keys. Display is derived via t(`cat_${key}`) / t(`loc_${key}`).
export const CATEGORIES = [
  'dairy',
  'meat_deli',
  'protein',
  'produce',
  'bakery',
  'grains',
  'canned',
  'frozen',
  'ready_meals',
  'beverages',
  'snacks',
  'condiments',
  'cleaning',
  'personal',
  'other',
] as const;

export const LOCATIONS = [
  'fridge',
  'freezer',
  'pantry',
  'counter',
  'cabinet',
  'other',
] as const;

export const STATUSES = ['in_stock', 'low', 'out'] as const;

export const DEFAULT_CATEGORY = 'other';
export const DEFAULT_LOCATION = 'pantry';
export const DEFAULT_STATUS = 'in_stock';

// A newer app version may store a category or location this build does not know (KAN-158).
// Such a value displays as Other; the stored value itself is never rewritten by a read.
export const categoryKey = (value: string): string =>
  (CATEGORIES as readonly string[]).includes(value) ? value : 'other';
export const locationKey = (value: string): string =>
  (LOCATIONS as readonly string[]).includes(value) ? value : 'other';
// A status has no "other": an unknown one displays as Unknown (KAN-338).
export const statusKey = (value: string): StatusKey | 'unknown' =>
  (STATUSES as readonly string[]).includes(value) ? value as StatusKey : 'unknown';
