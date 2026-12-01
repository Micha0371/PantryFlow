import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withTestUsers, type TestUser } from './local-stack';
import { fetchAllItems, writeItemStatus, type PantryItem } from '../../lib/pantry-data';
import { markOutcome, planMarkInStock, type MarkOutcome } from '../../lib/pantry-shopping';
import { fetchAllShoppingItems, insertShoppingItem, setShoppingItemChecked } from '../../lib/shopping-data';

type User = TestUser;

async function addPantry(user: User, name: string, status = 'low') {
  const result = await user.client.from('pantry_items').insert({
    household_id: user.household, created_by: user.id, name, status,
  }).select().single();
  assert.equal(result.error, null);
  return result.data as PantryItem;
}

// The write the pantry provider's setItemStatus makes, with the screen's outcome classification.
async function markInStock(user: User, item: PantryItem, household = user.household): Promise<MarkOutcome> {
  try {
    return markOutcome(await writeItemStatus(user.client, household, item.id, item.status, 'in_stock'));
  } catch (error) { return markOutcome(undefined, error); }
}

const statusOf = async (user: User, id: string) =>
  (await user.client.from('pantry_items').select('status').eq('id', id).maybeSingle()).data?.status;

test('a bought, linked item goes In Stock and the shopping entry stays completed', () => withTestUsers(1, 'mark-basic', async ([a]) => {
  const milk = await addPantry(a, 'Milk');
  const eggs = await addPantry(a, 'Eggs', 'out');
  const salt = await addPantry(a, 'Salt', 'in_stock');
  const rice = await addPantry(a, 'Rice');
  await Promise.all([milk, eggs, salt].map(async item => {
    const entry = await insertShoppingItem(a.client, a.household, a.id, { name: item.name, pantryItemId: item.id });
    await setShoppingItemChecked(a.client, a.household, entry.id, true);
  }));
  await insertShoppingItem(a.client, a.household, a.id, { name: 'Rice', pantryItemId: rice.id });
  const shoppingBefore = await fetchAllShoppingItems(a.client, a.household);

  const { mark } = planMarkInStock(await fetchAllItems(a.client, a.household), shoppingBefore);
  assert.deepEqual(mark.map(i => i.name), ['Eggs', 'Milk']);
  assert.deepEqual(await Promise.all(mark.map(item => markInStock(a, item))), ['done', 'done']);

  assert.deepEqual([await statusOf(a, milk.id), await statusOf(a, eggs.id), await statusOf(a, rice.id)], ['in_stock', 'in_stock', 'low']);
  assert.deepEqual(await fetchAllShoppingItems(a.client, a.household), shoppingBefore);
  assert.deepEqual(planMarkInStock(await fetchAllItems(a.client, a.household), shoppingBefore).mark, []);
}));

test('an item changed to In Stock elsewhere is already; a deleted one is missing and no row appears', () => withTestUsers(1, 'mark-race', async ([a]) => {
  const milk = await addPantry(a, 'Milk');
  const eggs = await addPantry(a, 'Eggs', 'out');
  // The plan was made from these cached rows; then the database changed.
  const changed = await a.client.from('pantry_items').update({ status: 'in_stock' }).eq('id', milk.id);
  assert.equal(changed.error, null);
  const removed = await a.client.from('pantry_items').delete().eq('id', eggs.id);
  assert.equal(removed.error, null);

  assert.equal(await markInStock(a, milk), 'already');
  assert.equal(await markInStock(a, eggs), 'missing');
  assert.deepEqual((await fetchAllItems(a.client, a.household)).map(i => [i.name, i.status]), [['Milk', 'in_stock']]);
}));

test('a stale cached status is retried against the database status and still ends In Stock', () => withTestUsers(1, 'mark-conflict', async ([a]) => {
  const milk = await addPantry(a, 'Milk', 'low');
  const out = await a.client.from('pantry_items').update({ status: 'out' }).eq('id', milk.id);
  assert.equal(out.error, null);
  // The cached status (low) is stale: the write re-reads and retries against the database status (out).
  assert.equal(await markInStock(a, milk), 'done');
  assert.equal(await statusOf(a, milk.id), 'in_stock');
}));

test('the status write changes only the caller\'s household: another household\'s linked id is missing and untouched', () => withTestUsers(2, 'mark-iso', async ([a, b]) => {
  const bMilk = await addPantry(b, 'Milk');
  const aMilk = await addPantry(a, 'Milk');

  assert.equal(await markInStock(a, bMilk), 'missing');
  assert.equal(await statusOf(b, bMilk.id), 'low');
  // A's session with B's household id: the client-side household filter matches, so only RLS can refuse it.
  assert.equal(await markInStock(a, bMilk, b.household), 'missing');
  assert.equal(await statusOf(b, bMilk.id), 'low');
  assert.equal(await markInStock(a, aMilk), 'done');
  assert.equal(await statusOf(a, aMilk.id), 'in_stock');
  assert.equal(await statusOf(b, bMilk.id), 'low');
  assert.deepEqual((await fetchAllItems(a.client, a.household)).map(i => i.household_id), [a.household]);
  assert.equal((await fetchAllItems(b.client, b.household)).length, 1);
}));
