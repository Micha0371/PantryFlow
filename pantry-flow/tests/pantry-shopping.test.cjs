const { test } = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./helpers.cjs');

const { offersShoppingAdd } = load('lib/pantry-shopping.ts');

test('offersShoppingAdd prompts only on a change to low or out', () => {
  for (const [a, b] of [['in_stock', 'low'], ['in_stock', 'out'], ['low', 'out'], ['out', 'low']]) {
    assert.equal(offersShoppingAdd(a, b), true, `${a} -> ${b}`);
  }
  for (const [a, b] of [['low', 'low'], ['out', 'out'], ['low', 'in_stock'], ['out', 'in_stock'], ['in_stock', 'in_stock']]) {
    assert.equal(offersShoppingAdd(a, b), false, `${a} -> ${b}`);
  }
});

// ---- planRestock / restock result (KAN-146) ----
const { planRestock, planSingleRestock, restockOutcome, restockFailure, summaryLines } = load('lib/pantry-shopping.ts');

const pantry = (id, name, status = 'low', over = {}) => ({ id, household_id: 'h', name, status, category: 'other', location: 'pantry', created_by: 'u', created_at: '2026-01-01', updated_at: '2026-01-01', ...over });
const entry = (id, name, over = {}) => ({ id, household_id: 'h', pantry_item_id: null, name, is_checked: false, completed_at: null, created_by: 'u', created_at: '2026-01-01', updated_at: '2026-01-01', ...over });
const completed = (id, name, over = {}) => entry(id, name, { is_checked: true, completed_at: '2026-01-02', ...over });
const ids = list => list.map(x => x.id);
// KAN-203: a pantry item changed after the tick (completed fixtures tick on 01-02 to 01-05), so its completed entry is put back.
const changed = (id, name, status = 'low') => pantry(id, name, status, { updated_at: '2026-01-06' });

test('planRestock adds, reactivates and skips in the three outcomes', () => {
  const plan = planRestock(
    [pantry('p1', 'Milk'), changed('p2', 'Eggs', 'out'), pantry('p3', 'Rice')],
    [entry('s1', 'rice'), completed('s2', 'Eggs')]);
  assert.deepEqual(ids(plan.add), ['p1']);
  assert.deepEqual(ids(plan.reactivate), ['s2']);
  assert.deepEqual(ids(plan.skip), ['p3']);
});

test('planRestock skips on an open entry by link or by trimmed, case-insensitive name', () => {
  const plan = planRestock([pantry('p1', 'Milk'), pantry('p2', 'Oat Milk')],
    [entry('s1', 'Whole milk', { pantry_item_id: 'p1' }), entry('s2', '  oat MILK ')]);
  assert.deepEqual(ids(plan.skip), ['p1', 'p2']);
  assert.deepEqual([plan.add.length, plan.reactivate.length], [0, 0]);
});

test('planRestock lets an open entry win over a completed one with the same name', () => {
  const plan = planRestock([pantry('p1', 'Milk')], [completed('c', 'Milk'), entry('o', 'milk')]);
  assert.deepEqual([plan.add.length, plan.reactivate.length, ids(plan.skip)], [0, 0, ['p1']]);
});

test('planRestock prefers the completed entry with the same link over one with the same name', () => {
  const plan = planRestock([changed('p1', 'Milk')],
    [completed('byName', 'Milk', { completed_at: '2026-01-05' }), completed('byLink', 'Old name', { pantry_item_id: 'p1' })]);
  assert.deepEqual(ids(plan.reactivate), ['byLink']);
  const named = planRestock([changed('p1', 'Milk')], [completed('byName', 'milk ')]);
  assert.deepEqual(ids(named.reactivate), ['byName']);
});

test('planRestock reactivates at most one completed entry per name and never reuses one', () => {
  const plan = planRestock([changed('p1', 'Milk'), changed('p2', 'MILK')],
    [completed('c1', 'Milk', { completed_at: '2026-01-03' }), completed('c2', 'milk', { completed_at: '2026-01-02' })]);
  assert.deepEqual(ids(plan.reactivate), ['c1']);
  assert.deepEqual(ids(plan.skip), ['p2']);
  const two = planRestock([changed('p1', 'Milk'), changed('p2', 'Eggs')], [completed('c1', 'Milk'), completed('c2', 'Eggs')]);
  assert.deepEqual(ids(two.reactivate), ['c1', 'c2']);
});

test('planRestock never reopens one entry twice after a rename, and still adds the renamed item (KAN-334)', () => {
  // Entry "Milk" is linked to p2, which was renamed to "Oat milk" since; p1 is a new "Milk".
  const plan = planRestock([changed('p1', 'Milk'), changed('p2', 'Oat milk')], [completed('c', 'Milk', { pantry_item_id: 'p2' })]);
  assert.deepEqual(ids(plan.reactivate), ['c']);
  assert.deepEqual(ids(plan.add), ['p2']);
});

test('planRestock leaves out a completed entry whose pantry item has not changed since the tick', () => {
  const plan = planRestock([pantry('p1', 'Milk')], [completed('c', 'Milk', { pantry_item_id: 'p1' })]);
  assert.deepEqual([plan.add.length, plan.reactivate.length, plan.skip.length], [0, 0, 0]);
});

test('planRestock reactivates it once the pantry item changed after the tick', () => {
  const plan = planRestock([changed('p1', 'Milk')], [completed('c', 'Milk', { pantry_item_id: 'p1' })]);
  assert.deepEqual(ids(plan.reactivate), ['c']);
});

test('planSingleRestock still reactivates without a later change', () => {
  assert.equal(planSingleRestock(pantry('p1', 'Milk'), [completed('c', 'Milk')]).kind, 'reactivate');
});

test('serverTimeAfter orders different fraction lengths and missing fractions by microsecond', () => {
  const { serverTimeAfter } = load('lib/pantry-shopping.ts');
  assert.equal(serverTimeAfter('2026-12-04T10:00:00.5+00:00', '2026-12-04T10:00:00.45+00:00'), true);
  assert.equal(serverTimeAfter('2026-12-04T10:00:00+00:00', '2026-12-04T10:00:00.000001+00:00'), false);
  assert.equal(serverTimeAfter('2026-12-04T10:00:00.123456+00:00', '2026-12-04T10:00:00.123455+00:00'), true);
  assert.equal(serverTimeAfter('2026-12-04T10:00:00.5+00:00', '2026-12-04T10:00:00.500000+00:00'), false);
  assert.equal(serverTimeAfter('2026-12-04T10:00:01+00:00', '2026-12-04T10:00:00.999999+00:00'), true);
});

// Documents the fail-open: a stamp that cannot be read counts as later, so the restock offer shows instead of hiding for good.
test('serverTimeAfter treats an unreadable stamp as later on either side, and the offer then shows', () => {
  const { serverTimeAfter, waitsForInStock } = load('lib/pantry-shopping.ts');
  const good = '2026-12-04T10:00:00+00:00';
  for (const bad of [undefined, '', 'garbage', '2026-13-45T99:99:99+00:00']) {
    assert.equal(serverTimeAfter(bad, good), true, `a=${String(bad)}`);
    assert.equal(serverTimeAfter(good, bad), true, `b=${String(bad)}`);
  }
  const entry = { is_checked: true, completed_at: good };
  assert.equal(waitsForInStock({ updated_at: 'garbage' }, entry), false);
  assert.equal(waitsForInStock({ updated_at: good }, { ...entry, completed_at: '' }), false);
});

test('planRestock ignores In Stock items and keeps the pantry order', () => {
  const plan = planRestock([pantry('p1', 'Zucchini', 'out'), pantry('p2', 'Salt', 'in_stock'), pantry('p3', 'Apples'), pantry('p4', 'Bread')], []);
  assert.deepEqual(ids(plan.add), ['p1', 'p3', 'p4']);
});

test('planRestock matches a completed entry whose pantry link is gone by name', () => {
  const plan = planRestock([changed('p1', 'Milk')], [completed('c', 'Milk', { pantry_item_id: null })]);
  assert.deepEqual(ids(plan.reactivate), ['c']);
});

test('restockOutcome: success, duplicate is skipped, any other failure and an unconfirmed write fail', () => {
  const { unconfirmedWrite } = load('lib/write-outcome.ts');
  assert.equal(restockOutcome('added'), 'added');
  assert.equal(restockOutcome('reactivated'), 'reactivated');
  assert.equal(restockOutcome('added', Object.assign(new Error('dup'), { code: '23505' })), 'skipped');
  assert.equal(restockOutcome('reactivated', Object.assign(new Error('dup'), { code: '23505' })), 'skipped');
  assert.equal(restockOutcome('added', new Error('x')), 'failed');
  assert.equal(restockOutcome('added', Object.assign(new Error('x'), { code: '42501' })), 'failed');
  assert.equal(restockOutcome('reactivated', unconfirmedWrite(new Error('abort'))), 'failed');
});

test('restockFailure: a caught undefined is a failure, never a success', () => {
  assert.equal(restockFailure(undefined), 'failed');
  assert.equal(restockFailure(Object.assign(new Error('dup'), { code: '23505' })), 'skipped');
});

test('summaryLines renders "Label: n" and the names under it, leaving out groups without names (KAN-172)', () => {
  const more = 'and {count} more';
  assert.equal(summaryLines([['Added', ['Milk', 'Eggs']], ['Back', []], ['Skipped', ['Bread']]], more), 'Added: 2\nMilk, Eggs\nSkipped: 1\nBread');
  assert.equal(summaryLines([['Added', []]], more), '');
});

test('summaryLines lists five names and counts the rest; six names give "and 1 more" (KAN-172)', () => {
  const more = 'and {count} more';
  assert.equal(summaryLines([['A', ['1', '2', '3', '4', '5']]], more), 'A: 5\n1, 2, 3, 4, 5');
  assert.equal(summaryLines([['A', ['1', '2', '3', '4', '5', '6']]], more), 'A: 6\n1, 2, 3, 4, 5 and 1 more');
  assert.equal(summaryLines([['A', ['1', '2', '3', '4', '5', '6', '7']]], 'und {count} weitere'), 'A: 7\n1, 2, 3, 4, 5 und 2 weitere');
});

// ---- planMarkInStock / markOutcome (KAN-150) ----
const { planMarkInStock, markOutcome, endsMarkRun } = load('lib/pantry-shopping.ts');
const linked = (id, pantryId, over = {}) => completed(id, id, { pantry_item_id: pantryId, ...over });

test('planMarkInStock marks the linked pantry items of completed entries that are Low or Out', () => {
  const plan = planMarkInStock([pantry('p1', 'Milk'), pantry('p2', 'Eggs', 'out')], [linked('a', 'p1'), linked('b', 'p2')]);
  assert.deepEqual(ids(plan.mark), ['p1', 'p2']);
});

test('planMarkInStock ignores open, unlinked, In Stock and missing-pantry entries', () => {
  const plan = planMarkInStock(
    [pantry('p1', 'Milk'), pantry('p2', 'Salt', 'in_stock'), pantry('p3', 'Rice'), pantry('p4', 'Oil')],
    [entry('open', 'Milk', { pantry_item_id: 'p1' }), linked('stock', 'p2'), linked('gone', 'p9'), completed('free', 'Rice'), linked('ok', 'p4')]);
  assert.deepEqual(ids(plan.mark), ['p4']);
});

test('planMarkInStock gives one mark per pantry item, in pantry order', () => {
  const plan = planMarkInStock([pantry('p1', 'Zucchini'), pantry('p2', 'Apples', 'out'), pantry('p3', 'Bread')],
    [linked('x', 'p2'), linked('y', 'p1'), linked('z', 'p2'), linked('w', 'p1')]);
  assert.deepEqual(ids(plan.mark), ['p1', 'p2']);
});

test('planMarkInStock with nothing to mark returns an empty list', () => {
  assert.deepEqual(planMarkInStock([], []).mark, []);
  assert.deepEqual(planMarkInStock([pantry('p1', 'Milk')], []).mark, []);
});

test('markOutcome: a caught undefined or any falsy caught value is failed, never a success (KAN-150)', () => {
  for (const caught of [undefined, null, 0, '', false]) {
    assert.equal(markOutcome(undefined, caught), 'failed', String(caught));
  }
  assert.equal(endsMarkRun(undefined), true);
});

test('endsMarkRun: a timed-out session wait ends the run (KAN-161)', () => {
  const timeout = Object.assign(new Error('The session wait timed out before the write.'), { code: 'PF_SESSION_WAIT_TIMEOUT' });
  assert.equal(endsMarkRun(timeout), true);
  assert.equal(endsMarkRun(Object.assign(new Error('rls'), { code: '42501' })), false);
});

test('markOutcome: changed is done, already is already', () => {
  assert.equal(markOutcome({ kind: 'changed', item: pantry('p1', 'Milk', 'in_stock'), previous: 'low' }), 'done');
  assert.equal(markOutcome({ kind: 'already', item: pantry('p1', 'Milk', 'in_stock') }), 'already');
});

test('markOutcome: not found or deleted is missing', () => {
  assert.equal(markOutcome(undefined, Object.assign(new Error('gone'), { code: 'PF_PANTRY_MISSING' })), 'missing');
  assert.equal(markOutcome(undefined, Object.assign(new Error('gone'), { code: 'PGRST116' })), 'missing');
  assert.equal(markOutcome(undefined, new Error('Invalid pantry item')), 'missing');
});

test('markOutcome: a conflict that landed on In Stock is already, any other conflict fails', () => {
  const conflict = status => Object.assign(new Error('c'), { code: 'PF_PANTRY_STATUS_CONFLICT', current: pantry('p1', 'Milk', status) });
  assert.equal(markOutcome(undefined, conflict('in_stock')), 'already');
  assert.equal(markOutcome(undefined, conflict('out')), 'failed');
});

test('markOutcome: an unconfirmed or any other failure is failed', () => {
  assert.equal(markOutcome(undefined, Object.assign(new Error('u'), { code: 'PF_PANTRY_STATUS_UNKNOWN' })), 'failed');
  assert.equal(markOutcome(undefined, new Error('boom')), 'failed');
  assert.equal(markOutcome(undefined, Object.assign(new Error('rls'), { code: '42501' })), 'failed');
  assert.equal(markOutcome(undefined, undefined), 'failed');
});

// ---- planSingleRestock (KAN-151) ----
test('planSingleRestock skips an item with an open entry by link or by normalized name', () => {
  assert.deepEqual(planSingleRestock(pantry('p1', 'Milk'), [entry('s1', 'Whole milk', { pantry_item_id: 'p1' })]), { kind: 'skip' });
  assert.deepEqual(planSingleRestock(pantry('p1', 'Milk'), [entry('s1', '  MILK ')]), { kind: 'skip' });
});

test('planSingleRestock lets an open entry win over a completed one with the same name', () => {
  assert.deepEqual(planSingleRestock(pantry('p1', 'Milk'), [completed('c', 'Milk'), entry('o', 'milk')]), { kind: 'skip' });
});

test('planSingleRestock reactivates the completed entry with the same link before one with the same name', () => {
  const plan = planSingleRestock(pantry('p1', 'Milk'), [completed('byName', 'Milk'), completed('byLink', 'Old milk', { pantry_item_id: 'p1' })]);
  assert.equal(plan.kind, 'reactivate');
  assert.equal(plan.entry.id, 'byLink');
  const byName = planSingleRestock(pantry('p1', 'Milk'), [completed('byName', ' milk')]);
  assert.equal(byName.entry.id, 'byName');
});

test('planSingleRestock adds when nothing matches', () => {
  assert.deepEqual(planSingleRestock(pantry('p1', 'Milk'), [entry('s1', 'Eggs'), completed('c', 'Rice')]), { kind: 'add' });
  assert.deepEqual(planSingleRestock(pantry('p1', 'Milk'), []), { kind: 'add' });
});

test('planSingleRestock plans an In Stock item like a Low or Out one', () => {
  for (const status of ['low', 'out', 'in_stock']) {
    assert.deepEqual(planSingleRestock(pantry('p1', 'Milk', status), []), { kind: 'add' }, status);
    assert.equal(planSingleRestock(pantry('p1', 'Milk', status), [completed('c', 'Milk')]).kind, 'reactivate', status);
    assert.deepEqual(planSingleRestock(pantry('p1', 'Milk', status), [entry('o', 'Milk')]), { kind: 'skip' }, status);
  }
});

test('planRestock still leaves In Stock items out, whatever planSingleRestock says', () => {
  const plan = planRestock([pantry('p1', 'Milk', 'in_stock')], []);
  assert.deepEqual([plan.add.length, plan.reactivate.length, plan.skip.length], [0, 0, 0]);
});

// ---- bulkActionPlans ----
const { bulkActionPlans } = load('lib/pantry-shopping.ts');

test('bulkActionPlans plans nothing while stale', () => {
  const plans = bulkActionPlans([pantry('p1', 'Milk')], [], true);
  assert.deepEqual(plans, { restockPlan: null, showRestock: false, itemsToMark: [] });
});

test('bulkActionPlans offers the restock and the mark list from two loaded lists', () => {
  const bought = entry('s1', 'Milk', { pantry_item_id: 'p1', is_checked: true, completed_at: '2026-01-02' });
  const plans = bulkActionPlans([changed('p1', 'Milk'), pantry('p2', 'Rice', 'in_stock')], [bought], false);
  assert.equal(plans.showRestock, true);
  assert.deepEqual(plans.restockPlan.reactivate.map(e => e.id), ['s1']);
  assert.deepEqual(plans.itemsToMark.map(i => i.id), ['p1']);
  assert.equal(bulkActionPlans([pantry('p2', 'Rice', 'in_stock')], [], false).showRestock, false);
});

// ---- planCartToggle (KAN-213) ----
const { planCartToggle } = load('lib/pantry-shopping.ts');

test('planCartToggle removes the open entry linked to the item (KAN-213)', () => {
  const linked = entry('s1', 'Milk', { pantry_item_id: 'p1' });
  assert.deepEqual(planCartToggle(pantry('p1', 'Milk'), [linked]), { kind: 'remove', entry: linked });
});

test('planCartToggle removes an unlinked open entry with the same normalized name (KAN-213 D-1b)', () => {
  const byName = entry('s1', '  MILK ');
  assert.deepEqual(planCartToggle(pantry('p1', 'Milk'), [byName]), { kind: 'remove', entry: byName });
});

test('planCartToggle prefers the linked entry over a name match (KAN-213)', () => {
  const byName = entry('s0', 'Milk');
  const linked = entry('s1', 'Milk drink', { pantry_item_id: 'p1' });
  assert.equal(planCartToggle(pantry('p1', 'Milk'), [byName, linked]).entry.id, 's1');
});

test('planCartToggle ignores a same-name entry linked to another item and plans skip (KAN-213 owner fix)', () => {
  const other = entry('s1', 'Milk', { pantry_item_id: 'p1' });
  assert.deepEqual(planCartToggle(pantry('p2', 'Milk'), [other]), { kind: 'skip' });
});

test('planCartToggle rename regression: A renamed, B created with the original name (KAN-213 owner fix)', () => {
  const aEntry = entry('s1', 'Milk', { pantry_item_id: 'pA' });
  const a = pantry('pA', 'Oat milk');
  const b = pantry('pB', 'Milk');
  assert.deepEqual(planCartToggle(a, [aEntry]), { kind: 'remove', entry: aEntry });
  assert.notEqual(planCartToggle(b, [aEntry]).kind, 'remove');
  assert.deepEqual(planCartToggle(b, [aEntry]), { kind: 'skip' });
});

test('planCartToggle never removes a completed entry: it reopens it (KAN-213 D-2a)', () => {
  const done = completed('c1', 'Milk', { pantry_item_id: 'p1' });
  assert.deepEqual(planCartToggle(pantry('p1', 'Milk'), [done]), { kind: 'reactivate', entry: done });
});

test('planCartToggle adds when nothing matches, and otherwise equals planSingleRestock (KAN-213)', () => {
  assert.deepEqual(planCartToggle(pantry('p1', 'Milk'), [entry('s1', 'Eggs')]), { kind: 'add' });
  const cases = [[], [completed('c1', 'Milk')], [entry('s1', 'Eggs')]];
  for (const shopping of cases) {
    assert.deepEqual(planCartToggle(pantry('p1', 'Milk'), shopping), planSingleRestock(pantry('p1', 'Milk'), shopping));
  }
});

test('bulk planRestock still skips an item with an open entry instead of removing it (KAN-213)', () => {
  const plan = planRestock([pantry('p1', 'Milk')], [entry('s1', 'Milk', { pantry_item_id: 'p1' })]);
  assert.deepEqual([ids(plan.add), ids(plan.reactivate), ids(plan.skip)], [[], [], ['p1']]);
});

test('cartRemoval keeps what an Undo needs to re-create the entry (KAN-213 D-3a)', () => {
  const { cartRemoval } = load('lib/pantry-shopping.ts');
  assert.deepEqual(cartRemoval(entry('s1', 'Milk', { pantry_item_id: 'p1', category: 'dairy', note: '2 l' })),
    { itemId: 's1', name: 'Milk', pantryItemId: 'p1', category: 'dairy', note: '2 l' });
});

// ---- KAN-339: the indexed planner gives the same results as the planner it replaced ----
const { normalizedName, splitShoppingItems, hasOpenShoppingEntry } = load('lib/shopping-data.ts');
const { waitsForInStock } = load('lib/pantry-shopping.ts');

// Oracle: planSingleRestock, planRestock and planMarkInStock as on main 93e7b27, copied with the types removed.
function oldPlanSingleRestock(item, shopping, claims) {
  const { claimed, chosen } = claims ?? { claimed: new Set(), chosen: new Set() };
  const name = normalizedName(item.name);
  if (claimed.has(name) || hasOpenShoppingEntry(shopping, { name: item.name, pantryItemId: item.id })) return { kind: 'skip' };
  const free = c => !chosen.has(c.id) && (normalizedName(c.name) === name || !claimed.has(normalizedName(c.name)));
  const completed = splitShoppingItems(shopping).completed;
  const entry = completed.find(c => free(c) && c.pantry_item_id === item.id)
    ?? completed.find(c => free(c) && normalizedName(c.name) === name);
  claimed.add(name);
  if (!entry) return { kind: 'add' };
  chosen.add(entry.id);
  claimed.add(normalizedName(entry.name));
  return { kind: 'reactivate', entry };
}
function oldPlanRestock(pantry, shopping) {
  const plan = { add: [], reactivate: [], skip: [] };
  const claims = { claimed: new Set(), chosen: new Set() };
  for (const item of pantry) {
    if (item.status === 'in_stock') continue;
    const one = oldPlanSingleRestock(item, shopping, claims);
    if (one.kind === 'add') plan.add.push(item);
    else if (one.kind === 'reactivate') { if (!waitsForInStock(item, one.entry)) plan.reactivate.push(one.entry); }
    else plan.skip.push(item);
  }
  return plan;
}
function oldPlanMarkInStock(pantry, shopping) {
  const bought = new Set();
  for (const entry of splitShoppingItems(shopping).completed) {
    if (entry.pantry_item_id) bought.add(entry.pantry_item_id);
  }
  return { mark: pantry.filter(item => item.status !== 'in_stock' && bought.has(item.id)) };
}

// mulberry32: a small seeded generator, so every run plans the same lists.
function randomFrom(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Few names, so case and space variants, renamed linked entries, open duplicates and several completed entries per
// name meet often. The stamps give ties and ticks before and after the pantry change (KAN-203).
function generatedLists(seed) {
  const random = randomFrom(seed);
  const pick = list => list[Math.floor(random() * list.length)];
  const count = max => Math.floor(random() * (max + 1));
  const names = ['Milk', 'Oat milk', 'Eggs', 'Rice', 'Bread', 'Salt', 'Butter'].slice(0, 2 + count(5));
  const variant = name => pick([name, name, name.toUpperCase(), name.toLowerCase(), `  ${name} `, `${name}  `]);
  const stamps = ['2026-01-02T00:00:00+00:00', '2026-01-03T00:00:00+00:00', '2026-01-03T00:00:00.000001+00:00', '2026-01-04T00:00:00+00:00'];
  const items = Array.from({ length: count(12) }, (_, i) => pantry(`p${i}`, variant(pick(names)),
    pick(['low', 'low', 'out', 'out', 'in_stock']), { updated_at: pick(stamps) }));
  const completedShare = pick([0.5, 0.8, 0.95]);
  const shopping = Array.from({ length: count(30) }, (_, i) => {
    const linkKind = random();
    const link = linkKind < 0.4 || (linkKind < 0.9 && items.length === 0) ? null : linkKind < 0.9 ? pick(items) : { id: 'gone' };
    // A linked entry keeps the item's name or, as after a rename, has another one.
    const name = link?.name && random() < 0.6 ? variant(link.name.trim()) : variant(pick(names));
    const over = { pantry_item_id: link?.id ?? null };
    const id = `s${Math.floor(random() * 1000)}-${i}`;
    return random() < completedShare ? completed(id, name, { ...over, completed_at: pick(stamps) }) : entry(id, name, over);
  });
  // Claims as a caller of planSingleRestock may hand them in: names and entries already used, independently.
  const claims = () => ({
    claimed: new Set(names.filter((_, i) => (seed + i) % 5 === 0).map(normalizedName)),
    chosen: new Set(shopping.filter((_, i) => (seed + i) % 3 === 0).map(e => e.id)),
  });
  return { items, shopping, claims };
}

const planIds = plan => ({ add: ids(plan.add), reactivate: ids(plan.reactivate), skip: ids(plan.skip) });
const singleIds = one => [one.kind, one.entry?.id ?? null];
const CASES = 600;

test('planRestock and bulkActionPlans match the unindexed planner on generated lists (KAN-339)', () => {
  const seen = { add: 0, reactivate: 0, skip: 0, mark: 0, waiting: 0 };
  for (let seed = 1; seed <= CASES; seed++) {
    const { items, shopping } = generatedLists(seed);
    const expected = planIds(oldPlanRestock(items, shopping));
    const mark = ids(oldPlanMarkInStock(items, shopping).mark);
    assert.deepEqual(planIds(planRestock(items, shopping)), expected, `planRestock, seed ${seed}`);
    const bulk = bulkActionPlans(items, shopping, false);
    assert.deepEqual(
      { restock: planIds(bulk.restockPlan), show: bulk.showRestock, mark: ids(bulk.itemsToMark) },
      { restock: expected, show: expected.add.length + expected.reactivate.length > 0, mark }, `bulkActionPlans, seed ${seed}`);
    for (const key of ['add', 'reactivate', 'skip']) seen[key] += expected[key].length;
    seen.mark += mark.length;
    const planned = expected.add.length + expected.reactivate.length + expected.skip.length;
    seen.waiting += items.filter(item => item.status !== 'in_stock').length - planned;
  }
  // The generator must reach every outcome, or the comparison proves little.
  for (const [key, n] of Object.entries(seen)) assert.ok(n > 100, `${key}: ${n}`);
});

test('planSingleRestock matches the unindexed rule with no claims, a run\'s claims and given claims (KAN-339)', () => {
  for (let seed = 1; seed <= CASES; seed++) {
    const { items, shopping, claims } = generatedLists(seed);
    const runs = [
      [{ claimed: new Set(), chosen: new Set() }, { claimed: new Set(), chosen: new Set() }],
      [claims(), claims()],
    ];
    for (const item of items) {
      assert.deepEqual(singleIds(planSingleRestock(item, shopping)), singleIds(oldPlanSingleRestock(item, shopping)), `single ${item.id}, seed ${seed}`);
      for (const [now, before] of runs) {
        assert.deepEqual(singleIds(planSingleRestock(item, shopping, now)), singleIds(oldPlanSingleRestock(item, shopping, before)), `claims ${item.id}, seed ${seed}`);
        assert.deepEqual(now, before, `claims after ${item.id}, seed ${seed}`);
      }
    }
  }
});
