import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withTestUsers, type TestUser } from './local-stack';
import { fetchAllItems, type PantryItem } from '../../lib/pantry-data';
import { planRestock, restockOutcome, serverTimeAfter, type RestockOutcome } from '../../lib/pantry-shopping';
import { fetchAllShoppingItems, insertShoppingItem, setShoppingItemChecked, type ShoppingItem } from '../../lib/shopping-data';

type User = TestUser;

async function addPantry(user: User, name: string, status = 'low') {
  const result = await user.client.from('pantry_items').insert({
    household_id: user.household, created_by: user.id, name, status,
  }).select().single();
  assert.equal(result.error, null);
  return result.data as PantryItem;
}

// A pantry status write, as the pantry screen makes it; the database sets updated_at (KAN-203).
async function setPantryStatus(user: User, id: string, status: string) {
  const result = await user.client.from('pantry_items').update({ status }).eq('id', id);
  assert.equal(result.error, null);
}

const planOf = async (user: User) => planRestock(
  await fetchAllItems(user.client, user.household), await fetchAllShoppingItems(user.client, user.household));

// The same writes the screen makes, with the same outcome classification.
async function apply(user: User, plan: ReturnType<typeof planRestock>): Promise<RestockOutcome[]> {
  const added = plan.add.map(async (item): Promise<RestockOutcome> => {
    try {
      await insertShoppingItem(user.client, user.household, user.id, { name: item.name, pantryItemId: item.id });
      return restockOutcome('added');
    } catch (error) { return restockOutcome('added', error); }
  });
  const reactivated = plan.reactivate.map(async (entry): Promise<RestockOutcome> => {
    try {
      await setShoppingItemChecked(user.client, user.household, entry.id, false);
      return restockOutcome('reactivated');
    } catch (error) { return restockOutcome('reactivated', error); }
  });
  // The plan holds distinct names and entries, so the writes are independent; the outcomes keep plan order.
  return Promise.all([...added, ...reactivated]);
}

const open = (items: ShoppingItem[]) => items.filter(item => !item.is_checked);

test('restock adds a low item, reactivates a completed one and skips an open one', () => withTestUsers(1, 'restock-basic', async ([a]) => {
  const milk = await addPantry(a, 'Milk');
  const eggs = await addPantry(a, 'Eggs', 'out');
  await addPantry(a, 'Rice');
  await addPantry(a, 'Salt', 'in_stock');
  await insertShoppingItem(a.client, a.household, a.id, { name: 'rice' });
  const oldEggs = await insertShoppingItem(a.client, a.household, a.id, { name: 'Eggs', pantryItemId: eggs.id });
  await setShoppingItemChecked(a.client, a.household, oldEggs.id, true);
  // KAN-203: a completed entry is put back only once its pantry item changed after the tick.
  await setPantryStatus(a, eggs.id, 'out');

  const plan = await planOf(a);
  assert.deepEqual(plan.add.map(i => i.id), [milk.id]);
  assert.deepEqual(plan.reactivate.map(i => i.id), [oldEggs.id]);
  assert.equal(plan.skip.length, 1);
  assert.deepEqual(await apply(a, plan), ['added', 'reactivated']);
  assert.deepEqual(open(await fetchAllShoppingItems(a.client, a.household)).map(i => i.name).sort((x, y) => x.localeCompare(y)), ['Eggs', 'Milk', 'rice']);
}));

test('a ticked entry is offered again only after a pantry status write (KAN-203)', () => withTestUsers(1, 'restock-ticked', async ([a]) => {
  const milk = await addPantry(a, 'Milk');
  const entry = await insertShoppingItem(a.client, a.household, a.id, { name: 'Milk', pantryItemId: milk.id });
  await setShoppingItemChecked(a.client, a.household, entry.id, true);

  const before = await planOf(a);
  assert.deepEqual([before.add.length, before.reactivate.length, before.skip.length], [0, 0, 0], 'just bought: no offer, not even as skipped');

  await setPantryStatus(a, milk.id, 'out');
  const ticked = (await fetchAllShoppingItems(a.client, a.household)).find(i => i.id === entry.id);
  const changed = (await fetchAllItems(a.client, a.household)).find(i => i.id === milk.id);
  assert.ok(ticked?.completed_at && changed);
  assert.equal(serverTimeAfter(changed.updated_at, ticked.completed_at), true, 'real server timestamps order the write after the tick');
  const after = await planOf(a);
  assert.deepEqual(after.reactivate.map(i => i.id), [entry.id]);
  assert.deepEqual(await apply(a, after), ['reactivated']);
}));

test('a second client adding the same name between plan and write leaves one open row, counted as skipped', () => withTestUsers(1, 'restock-race', async ([a]) => {
  await addPantry(a, 'Milk');
  const plan = await planOf(a);
  assert.equal(plan.add.length, 1);
  await insertShoppingItem(a.client, a.household, a.id, { name: 'MILK' });
  assert.deepEqual(await apply(a, plan), ['skipped']);
  const milk = (await fetchAllShoppingItems(a.client, a.household)).filter(i => i.name.toLowerCase() === 'milk');
  assert.equal(open(milk).length, 1);
  assert.equal(milk.length, 1);
}));

test('an existing unlinked open entry with the same name is skipped and no second row appears', () => withTestUsers(1, 'restock-unlinked', async ([a]) => {
  await addPantry(a, 'Oat milk');
  const manual = await insertShoppingItem(a.client, a.household, a.id, { name: '  oat MILK ' });
  const plan = await planOf(a);
  assert.deepEqual([plan.add.length, plan.reactivate.length, plan.skip.length], [0, 0, 1]);
  assert.deepEqual(await apply(a, plan), []);
  assert.deepEqual((await fetchAllShoppingItems(a.client, a.household)).map(i => i.id), [manual.id]);
}));

test('a completed entry whose pantry item was deleted still matches by name', () => withTestUsers(1, 'restock-orphan', async ([a]) => {
  const old = await addPantry(a, 'Butter', 'in_stock');
  const entry = await insertShoppingItem(a.client, a.household, a.id, { name: 'Butter', pantryItemId: old.id });
  await setShoppingItemChecked(a.client, a.household, entry.id, true);
  const removed = await a.client.from('pantry_items').delete().eq('id', old.id);
  assert.equal(removed.error, null);
  const orphan = (await fetchAllShoppingItems(a.client, a.household)).find(i => i.id === entry.id);
  assert.equal(orphan?.pantry_item_id, null);

  await addPantry(a, 'butter', 'low');
  const plan = await planOf(a);
  assert.deepEqual(plan.reactivate.map(i => i.id), [entry.id]);
  assert.deepEqual(await apply(a, plan), ['reactivated']);
  const after = (await fetchAllShoppingItems(a.client, a.household)).find(i => i.id === entry.id);
  assert.equal(after?.is_checked, false);
}));

test('restock never reads or changes another household\'s rows', () => withTestUsers(2, 'restock-iso', async ([a, b]) => {
  await addPantry(a, 'Milk');
  await addPantry(b, 'Milk');
  await addPantry(b, 'Flour', 'out');
  const bDone = await insertShoppingItem(b.client, b.household, b.id, { name: 'Milk' });
  await setShoppingItemChecked(b.client, b.household, bDone.id, true);
  const bBefore = await fetchAllShoppingItems(b.client, b.household);

  const plan = await planOf(a);
  assert.deepEqual(plan.add.map(i => i.name), ['Milk']);
  assert.equal(plan.reactivate.length, 0);
  assert.deepEqual(await apply(a, plan), ['added']);

  assert.deepEqual(await fetchAllShoppingItems(b.client, b.household), bBefore);
  assert.deepEqual((await fetchAllShoppingItems(a.client, a.household)).map(i => i.household_id), [a.household]);
  assert.equal((await fetchAllItems(a.client, a.household)).some(i => i.name === 'Flour'), false);
}));
