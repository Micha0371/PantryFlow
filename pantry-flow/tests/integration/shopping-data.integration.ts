import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withTestUsers } from './local-stack';
import {
  fetchAllShoppingItems, insertShoppingItem, renameShoppingItem, updateShoppingDetails, setShoppingItemChecked,
  deleteShoppingItem, deleteCompletedShoppingItems, shoppingErrorKey,
} from '../../lib/shopping-data';

const byId = (a: string, b: string) => a.localeCompare(b);

async function rejection(work: Promise<unknown>): Promise<unknown> {
  try { await work; } catch (error) { return error; }
  assert.fail('expected the operation to be rejected');
}

test('ordinary members persist and read back all six operations', () => withTestUsers(1, 'shop-ops', async ([a]) => {
  const manual = await insertShoppingItem(a.client, a.household, a.id, { name: '  Oat milk  ' });
  assert.equal(manual.name, 'Oat milk');
  assert.equal(manual.pantry_item_id, null);
  assert.equal(manual.is_checked, false);

  const pantry = await a.client.from('pantry_items').insert({
    household_id: a.household, created_by: a.id, name: 'Rice',
  }).select().single();
  assert.equal(pantry.error, null);
  const linked = await insertShoppingItem(a.client, a.household, a.id, {
    name: 'Rice', pantryItemId: pantry.data!.id,
  });
  assert.equal(linked.pantry_item_id, pantry.data!.id);

  const all = await fetchAllShoppingItems(a.client, a.household);
  assert.deepEqual(all.map(item => item.id).sort(byId), [manual.id, linked.id].sort(byId));

  const renamed = await renameShoppingItem(a.client, a.household, manual.id, 'Soy milk');
  assert.equal(renamed.name, 'Soy milk');

  const checked = await setShoppingItemChecked(a.client, a.household, manual.id, true);
  assert.equal(checked.is_checked, true);
  assert.ok(checked.completed_at);

  const reopened = await setShoppingItemChecked(a.client, a.household, manual.id, false);
  assert.equal(reopened.is_checked, false);
  assert.equal(reopened.completed_at, null);

  await deleteShoppingItem(a.client, a.household, manual.id);
  const after = await fetchAllShoppingItems(a.client, a.household);
  assert.deepEqual(after.map(item => item.id), [linked.id]);
}));

test('database rejections map to contract keys when client checks are bypassed', () => withTestUsers(2, 'shop-rej', async ([a, b]) => {
  const bread = await insertShoppingItem(a.client, a.household, a.id, { name: 'Bread' });
  const foreign = await insertShoppingItem(b.client, b.household, b.id, { name: 'Foreign item' });

  // Duplicate open name (client-side checks are not involved in insertShoppingItem).
  assert.equal(shoppingErrorKey(await rejection(
    insertShoppingItem(a.client, a.household, a.id, { name: ' bread ' }))), 'err_duplicate_shopping_item');

  // Foreign-household insert.
  assert.equal(shoppingErrorKey(await rejection(
    insertShoppingItem(a.client, b.household, a.id, { name: 'Intruder' }))), 'err_shopping_permission');

  // Cross-household pantry link.
  const bPantry = await b.client.from('pantry_items').insert({
    household_id: b.household, created_by: b.id, name: 'B pantry',
  }).select().single();
  assert.equal(bPantry.error, null);
  assert.equal(shoppingErrorKey(await rejection(
    insertShoppingItem(a.client, a.household, a.id, { name: 'Linked abroad', pantryItemId: bPantry.data!.id }))),
  'err_shopping_link_missing');

  // 121-character name through the raw client, bypassing validateShoppingName.
  const overlong = await a.client.from('pantry_shopping_items').insert({
    household_id: a.household, created_by: a.id, name: 'x'.repeat(121),
  }).select().single();
  assert.ok(overlong.error);
  assert.equal(shoppingErrorKey(overlong.error), 'err_shopping_invalid');

  // Rename / delete of another household's id.
  assert.equal(shoppingErrorKey(await rejection(
    renameShoppingItem(a.client, a.household, foreign.id, 'Hijacked'))), 'err_shopping_missing');
  assert.equal(shoppingErrorKey(await rejection(
    deleteShoppingItem(a.client, a.household, foreign.id))), 'err_shopping_missing');

  // The foreign row is untouched and our own row survived.
  const bItems = await fetchAllShoppingItems(b.client, b.household);
  assert.ok(bItems.some(item => item.id === foreign.id && item.name === 'Foreign item'));
  assert.ok((await fetchAllShoppingItems(a.client, a.household)).some(item => item.id === bread.id));
}));

test('completed names may repeat and reopen into an open duplicate fails', () => withTestUsers(1, 'shop-dup', async ([a]) => {
  const first = await insertShoppingItem(a.client, a.household, a.id, { name: 'Eggs' });
  await setShoppingItemChecked(a.client, a.household, first.id, true);
  const second = await insertShoppingItem(a.client, a.household, a.id, { name: 'Eggs' });
  assert.equal(second.is_checked, false);
  await setShoppingItemChecked(a.client, a.household, second.id, true);
  const third = await insertShoppingItem(a.client, a.household, a.id, { name: 'eggs' });
  assert.equal(third.is_checked, false);

  assert.equal(shoppingErrorKey(await rejection(
    setShoppingItemChecked(a.client, a.household, first.id, false))), 'err_duplicate_shopping_item');
  const reread = (await fetchAllShoppingItems(a.client, a.household)).find(item => item.id === first.id);
  assert.equal(reread?.is_checked, true);
  assert.ok(reread?.completed_at);
}));

test('clearing completed deletes only the caller household completed rows (KAN-136)', () => withTestUsers(2, 'shop-clear', async ([a, b]) => {
  const make = async (u: typeof a, name: string, checked: boolean) => {
    const item = await insertShoppingItem(u.client, u.household, u.id, { name });
    return checked ? setShoppingItemChecked(u.client, u.household, item.id, true) : item;
  };
  const aDone1 = await make(a, 'A done one', true);
  const aDone2 = await make(a, 'A done two', true);
  const aOpen = await make(a, 'A open', false);
  // Completed after the user saw the list (elsewhere): not in the ids, so it must survive.
  const aLate = await make(a, 'A done later', true);
  const bDone = await make(b, 'B done', true);
  const bOpen = await make(b, 'B open', false);

  const deleted = await deleteCompletedShoppingItems(a.client, a.household, [aDone1.id, aDone2.id]);
  assert.deepEqual([...deleted].sort(byId), [aDone1.id, aDone2.id].sort(byId));

  assert.deepEqual((await fetchAllShoppingItems(a.client, a.household)).map(i => i.id).sort(byId), [aOpen.id, aLate.id].sort(byId));
  assert.deepEqual((await fetchAllShoppingItems(b.client, b.household)).map(i => i.id).sort(byId), [bDone.id, bOpen.id].sort(byId));

  // Naming another household deletes nothing there, under RLS.
  assert.deepEqual(await deleteCompletedShoppingItems(a.client, b.household, [bDone.id]), []);
  assert.equal((await fetchAllShoppingItems(b.client, b.household)).length, 2);
  // Ids that are open or already gone are a quiet no-op.
  assert.deepEqual(await deleteCompletedShoppingItems(a.client, a.household, [aOpen.id, aDone1.id]), []);
  assert.deepEqual(await deleteCompletedShoppingItems(a.client, a.household, [aLate.id]), [aLate.id]);
}));

test('category and note are written and read back per household, and a name-only update keeps both', () => withTestUsers(2, 'shop-details', async ([a, b]) => {
  const created = await insertShoppingItem(a.client, a.household, a.id, {
    name: 'Rye bread', category: 'bakery', note: '  sliced  ',
  });
  assert.equal(created.category, 'bakery');
  assert.equal(created.note, 'sliced');
  const plain = await insertShoppingItem(a.client, a.household, a.id, { name: 'Plain' });
  assert.equal(plain.category, null);
  assert.equal(plain.note, null);

  const read = await fetchAllShoppingItems(a.client, a.household);
  const stored = read.find(item => item.id === created.id)!;
  assert.deepEqual([stored.category, stored.note], ['bakery', 'sliced']);

  // Review Focus 1: an update that sends only the name leaves category and note alone.
  const renamed = await renameShoppingItem(a.client, a.household, created.id, 'Dark rye bread');
  assert.equal(renamed.name, 'Dark rye bread');
  assert.deepEqual([renamed.category, renamed.note], ['bakery', 'sliced']);

  const changed = await updateShoppingDetails(a.client, a.household, created.id, {
    name: 'Dark rye bread', category: 'meat_deli', note: null,
  });
  assert.deepEqual([changed.category, changed.note], ['meat_deli', null]);

  const own = await insertShoppingItem(b.client, b.household, b.id, { name: 'Rye bread', category: 'grains', note: 'b note' });
  const fromB = await fetchAllShoppingItems(b.client, b.household);
  assert.deepEqual(fromB.map(item => [item.id, item.category, item.note]), [[own.id, 'grains', 'b note']]);
  const fromA = await fetchAllShoppingItems(a.client, a.household);
  assert.ok(!fromA.some(item => item.id === own.id));

  assert.equal(shoppingErrorKey(await rejection(updateShoppingDetails(b.client, b.household, created.id, {
    name: 'Hijacked', category: null, note: 'x',
  }))), 'err_shopping_missing');
  assert.deepEqual((await fetchAllShoppingItems(a.client, a.household)).find(item => item.id === created.id)!.note, null);
}));
