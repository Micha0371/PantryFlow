const { test } = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./helpers.cjs');
const { PAGE_SIZE } = load('lib/pagination.ts');

// KAN-332 (PERF-02): the performance seed runs against an in-memory stand-in for the local stack. The stand-in
// records every insert and answers the seed's own read-back counts from what was inserted, so the counts below are
// what the seed wrote, not what it claims.
function world({ refuse = false, insertError = null, skewCount = false } = {}) {
  const calls = [];
  const tables = { pantry_items: [], pantry_shopping_items: [] };
  const client = owner => ({
    from: table => ({
      insert: async rows => {
        calls.push(`insert ${owner} ${table} ${rows.length}`);
        if (insertError) return { error: insertError };
        tables[table].push(...rows);
        return { error: null };
      },
      select: (_columns, options) => {
        assert.deepEqual(options, { count: 'exact', head: true });
        const filters = [];
        const query = {
          eq: (column, value) => { filters.push([column, value]); return query; },
          then: (resolve, reject) => Promise.resolve().then(() => {
            const rows = tables[table].filter(row => filters.every(([column, value]) => row[column] === value));
            return { count: rows.length + (skewCount ? 1 : 0), error: null };
          }).then(resolve, reject),
        };
        return query;
      },
    }),
  });
  const accounts = ['alice', 'bob'].map(name => ({ id: `${name}-id`, household: `${name}-household`, client: client(name) }));
  const mod = load('scripts/perf-fixtures.ts', {
    '../tests/integration/local-stack': {
      localStack: () => {
        calls.push('localStack');
        if (refuse) throw new Error('Refusing any non-local or unexpected Supabase stack');
        return { admin: 'admin-client' };
      },
      fixtures: async () => { calls.push('fixtures'); return accounts; },
      cleanup: async admin => { calls.push(`cleanup ${admin}`); },
    },
  });
  const rowsOf = (table, household, filter = () => true) => tables[table].filter(row => row.household_id === household && filter(row));
  return { mod, calls, tables, rowsOf };
}

const expected = {
  'p20': { inStock: 0, low: 10, out: 10, open: 0, completed: 20 },
  'p150-s199': { inStock: 50, low: 50, out: 50, open: 199, completed: 0 },
  'p150-s201': { inStock: 50, low: 50, out: 50, open: 201, completed: 0 },
  'p150-h1000': { inStock: 50, low: 50, out: 50, open: 0, completed: 1000 },
};

for (const [name, want] of Object.entries(expected)) {
  test(`seed:${name} writes exactly the stated rows for the two reserved accounts`, async () => {
    const { mod, calls, rowsOf } = world();
    await mod.runCommand(`seed:${name}`);
    assert.deepEqual(calls.slice(0, 2), ['localStack', 'fixtures'], 'the local stack and fresh reserved accounts come first');
    assert.ok(!calls.some(call => call.startsWith('cleanup')), 'a successful seed keeps its rows');
    const status = value => row => row.status === value;
    const got = {
      inStock: rowsOf('pantry_items', 'alice-household', status('in_stock')).length,
      low: rowsOf('pantry_items', 'alice-household', status('low')).length,
      out: rowsOf('pantry_items', 'alice-household', status('out')).length,
      open: rowsOf('pantry_shopping_items', 'alice-household', row => row.is_checked === false).length,
      completed: rowsOf('pantry_shopping_items', 'alice-household', row => row.is_checked === true).length,
    };
    assert.deepEqual(got, want);
    assert.equal(rowsOf('pantry_items', 'bob-household').length, 20, 'Bob gets the 20-item household for the account switch');
    assert.equal(rowsOf('pantry_shopping_items', 'bob-household').length, 0);
    const shopping = rowsOf('pantry_shopping_items', 'alice-household');
    const pantryNames = new Set(rowsOf('pantry_items', 'alice-household').map(row => row.name));
    assert.ok(shopping.every(row => row.pantry_item_id === null && !pantryNames.has(row.name)), 'shopping rows are free and match no pantry item');
    assert.equal(new Set(shopping.map(row => row.name)).size, shopping.length, 'shopping names are unique');
    assert.equal(pantryNames.size, got.inStock + got.low + got.out, 'pantry names are unique');
    for (const table of ['pantry_items', 'pantry_shopping_items']) {
      for (const owner of ['alice', 'bob']) {
        assert.ok(rowsOf(table, `${owner}-household`).every(row => row.created_by === `${owner}-id`), 'each row is written by its own household member');
      }
    }
  });
}

test('the two shopping sets sit either side of the app\'s page size', () => {
  assert.ok(expected['p150-s199'].open < PAGE_SIZE && expected['p150-s201'].open > PAGE_SIZE,
    `199 and 201 must straddle PAGE_SIZE (${PAGE_SIZE}), or the pagination measurement shows nothing`);
});

test('a refused stack stops the seed before any account or row is touched', async () => {
  const { mod, calls } = world({ refuse: true });
  await assert.rejects(mod.runCommand('seed:p20'), /Refusing any non-local/);
  assert.deepEqual(calls, ['localStack']);
});

test('an unknown set or command is refused before the stack is reached', async () => {
  for (const command of ['seed:p999', 'seed:', 'cleanup', undefined, 'seed:constructor']) {
    const { mod, calls } = world();
    await assert.rejects(mod.runCommand(command), /Expected seed:<set>/);
    assert.deepEqual(calls, [], `${command} must not reach the stack`);
  }
});

test('a failed insert removes the reserved accounts again', async () => {
  const { mod, calls } = world({ insertError: { message: 'insert refused' } });
  await assert.rejects(mod.runCommand('seed:p20'), /insert into pantry_items failed/);
  assert.equal(calls.at(-1), 'cleanup admin-client');
});

test('a read-back count that differs from the set fails the seed and cleans up', async () => {
  const { mod, calls } = world({ skewCount: true });
  await assert.rejects(mod.runCommand('seed:p150-h1000'), /in-stock pantry rows/);
  assert.equal(calls.at(-1), 'cleanup admin-client');
});

test('inserts go in batches of at most 250 rows', async () => {
  const { mod, calls } = world();
  await mod.runCommand('seed:p150-h1000');
  const sizes = calls.filter(call => call.startsWith('insert')).map(call => Number(call.split(' ').at(-1)));
  assert.ok(sizes.every(size => size > 0 && size <= 250), `batch sizes ${sizes.join(', ')}`);
  assert.equal(sizes.reduce((sum, size) => sum + size, 0), 150 + 1000 + 20);
});
