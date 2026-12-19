const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

// KAN-65: the exposed-surface guard (supabase/tests/database/exposed_surface.test.sql) must cover exactly the
// schemas PostgREST exposes, so adding a schema to config.toml [api] schemas fails here until the guard follows.
const root = path.join(__dirname, '..');

function apiSchemas(toml) {
  const api = /^\[api\]\s*$([\s\S]*?)(?=^\[|(?![\s\S]))/m.exec(toml);
  const line = api && /^\s*schemas\s*=\s*\[([^\]]*)\]/m.exec(api[1]);
  assert.ok(line, 'config.toml has an [api] schemas list');
  return line[1].split(',').map(s => s.trim().replace(/^"|"$/g, '')).filter(Boolean);
}

function guardSchemas(sql) {
  const marker = /^-- exposed-schemas: (.+)$/m.exec(sql);
  assert.ok(marker, 'the SQL guard has an "-- exposed-schemas:" marker line');
  const listed = marker[1].split(',').map(s => s.trim());
  const used = /string_to_array\('([^']*)',\s*','\)\) AS name/.exec(sql);
  assert.ok(used, 'the SQL guard builds its schema list with string_to_array');
  assert.deepEqual(used[1].split(','), listed, 'the marker line and the SQL list are the same list');
  return listed;
}

function sameSchemas(toml, sql) {
  return JSON.stringify([...apiSchemas(toml)].sort()) === JSON.stringify([...guardSchemas(sql)].sort());
}

const toml = fs.readFileSync(path.join(root, 'supabase/config.toml'), 'utf8');
const sql = fs.readFileSync(path.join(root, 'supabase/tests/database/exposed_surface.test.sql'), 'utf8');

test('the guard covers exactly the schemas of config.toml [api] schemas', () => {
  assert.ok(apiSchemas(toml).length > 0);
  assert.equal(sameSchemas(toml, sql), true);
});

test('the comparison fails when an API schema is added or removed, or the SQL list drifts from its marker', () => {
  assert.equal(sameSchemas(toml.replace(/(\[api\][\s\S]*?schemas\s*=\s*\[)/, '$1"extra", '), sql), false);
  assert.throws(() => sameSchemas(toml, sql.replace('-- exposed-schemas: public,graphql_public', '-- exposed-schemas: public')));
  assert.throws(() => sameSchemas(toml, sql.replace("string_to_array('public,graphql_public'", "string_to_array('public'")));
});
