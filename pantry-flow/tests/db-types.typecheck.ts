// Type-only checks for KAN-346. `npm run typecheck` compiles this file; nothing runs it.
// Each @ts-expect-error covers the next line only, so every failing call stays on one line.
// If the client loses its Database type, the directives turn into "Unused '@ts-expect-error'" errors.
import { supabase } from '@/lib/supabase';
import type { Tables } from '@/lib/database.types';
import type { PantryItem } from '@/lib/pantry-data';
import type { ShoppingItem } from '@/lib/shopping-data';

type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends (<T>() => T extends B ? 1 : 2) ? true : false;

export async function typedClientCases() {
  // @ts-expect-error unknown table
  await supabase.from('pantry_itemz');
  // @ts-expect-error unknown column in insert
  await supabase.from('pantry_items').insert({ household_id: 'h', name: 'x', nam: 'x' });
  // @ts-expect-error unknown column in update
  await supabase.from('pantry_items').update({ nam: 'x' });
  // @ts-expect-error unknown column in a filter
  await supabase.from('pantry_items').select('*').eq('nam', 'x');
  // @ts-expect-error wrong value type
  await supabase.from('pantry_items').update({ name: 5 });
  // @ts-expect-error unknown function
  await supabase.rpc('pf_no_such_function', {});
  const { data } = await supabase.from('pantry_household_members').select('householdid').maybeSingle();
  // @ts-expect-error unknown field on a typed result
  const wrongField: string | undefined = data?.householdid;
  // KAN-338: status stays a plain string, so an unknown future value compiles.
  await supabase.from('pantry_items').update({ status: 'some_future_status' });
  return wrongField;
}

// Type pins (D4): the hand-written row types and the generated ones stay mutually assignable.
export const pins = {
  pantryItemToRow: true as Equal<PantryItem extends Tables<'pantry_items'> ? true : false, true>,
  rowToPantryItem: true as Equal<Tables<'pantry_items'> extends PantryItem ? true : false, true>,
  shoppingItemToRow: true as Equal<ShoppingItem extends Tables<'pantry_shopping_items'> ? true : false, true>,
  rowToShoppingItem: true as Equal<Tables<'pantry_shopping_items'> extends ShoppingItem ? true : false, true>,
  statusIsString: true as Equal<Tables<'pantry_items'>['status'], string>,
};
