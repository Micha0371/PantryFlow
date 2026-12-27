// KAN-319: the Shopping tab's remembered view (List or Tiles), kept per account on this device only.
// The key starts with 'pf.', so the account-deletion cleanup removes it with the other PantryFlow keys.
export type ShoppingView = 'list' | 'tiles';

export const shoppingViewKey = (userId: string): string => `pf.shopping.view.${userId}`;

// Anything but the exact stored value 'tiles' (nothing, an old or damaged value) is the default List.
export const parseShoppingView = (raw: string | null): ShoppingView => (raw === 'tiles' ? 'tiles' : 'list');
