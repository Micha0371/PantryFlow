const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { selectForRestore } = require('../scripts/restore-selection.cjs');
const restore = require('../scripts/rehearsal/restore.cjs');
const lib = require('../scripts/rehearsal/lib.cjs');

const T = Date.UTC(2026, 11, 19, 12, 0, 0);
const HOUR = 3600 * 1000;
const ids = Object.fromEntries(restore.CASES.map((entry, index) => [entry.label, `00000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`]));

test('the case table has the eight cases of the brief, each with a label and a state', () => {
  assert.deepEqual(restore.CASES.map(entry => entry.label), ['v02-a', 'v02-b', 'v02-c', 'v02-d', 'v02b', 'v02c-1', 'v02c-2', 'v02c-3']);
  for (const entry of restore.CASES) assert.ok(['plain', 'pending'].includes(entry.state), entry.label);
  assert.deepEqual(restore.CASES.filter(entry => entry.deleteAfter).map(entry => entry.label), ['v02-c', 'v02-d', 'v02b']);
});

test('case ledger: synthetic records at the chosen offsets from T', () => {
  const records = restore.caseLedger(T, ids);
  const of = label => records.filter(record => record.user === ids[label]).map(record => [record.kind, record.at - T]);
  assert.deepEqual(of('v02-a'), []);
  assert.deepEqual(of('v02-b'), [['intent', -HOUR]]);
  assert.deepEqual(of('v02-c'), [['intent', -HOUR], ['committed', 5 * 60000]]);
  assert.deepEqual(of('v02-d'), [['intent', -HOUR], ['committed', 5 * 60000], ['account_deleted', 6 * 60000]]);
  assert.deepEqual(of('v02b'), [['intent', -48 * HOUR], ['committed', 5 * 60000]]);
  assert.deepEqual(of('v02c-1'), [['intent', -31 * HOUR], ['committed', -30 * HOUR], ['account_deleted', -2 * HOUR]]);
  assert.deepEqual(of('v02c-2'), [['intent', -5 * HOUR], ['not_committed', -4 * HOUR], ['intent', -HOUR]]);
  assert.deepEqual(of('v02c-3'), [['intent', -5 * HOUR], ['not_committed', -4 * HOUR]]);
});

test('case ledger: generations are per user, the second intent of v02c-2 is a different generation', () => {
  const records = restore.caseLedger(T, ids);
  const mine = records.filter(record => record.user === ids['v02c-2']);
  const intents = mine.filter(record => record.kind === 'intent').map(record => record.request);
  assert.equal(new Set(intents).size, 2);
  assert.equal(mine.find(record => record.kind === 'not_committed').request, intents[0]);
  const withRequests = restore.caseLedger(T, ids, { 'v02-b': { g1: 'req-b' } });
  assert.equal(withRequests.find(record => record.user === ids['v02-b']).request, 'req-b');
});

test('selection over the case ledger equals the expected sets of the table (exact)', () => {
  const got = selectForRestore(restore.caseLedger(T, ids), T);
  const expected = restore.expectedSets(ids);
  assert.deepEqual(got, expected);
  const labelsOf = list => list.map(id => Object.keys(ids).find(label => ids[label] === id)).sort();
  assert.deepEqual(labelsOf(got.deleted), ['v02-c', 'v02-d', 'v02b', 'v02c-1']);
  assert.deepEqual(labelsOf(got.unresolved), ['v02-b', 'v02c-2']);
  assert.equal(got.selected.length, 6);
});

test('the expected sets are not a copy of the ledger: a changed record changes the selection', () => {
  const records = restore.caseLedger(T, ids).filter(record => !(record.user === ids.v02b && record.kind === 'committed'));
  assert.notDeepEqual(selectForRestore(records, T), restore.expectedSets(ids));
  const later = selectForRestore(restore.caseLedger(T, ids), T + 30 * HOUR);
  assert.notDeepEqual(later.deleted, restore.expectedSets(ids).deleted);
});

const dir = path.join(__dirname, '../scripts/rehearsal');
const containment = fs.readFileSync(path.join(dir, 'containment.sql'), 'utf8').split('\n').filter(line => !line.startsWith('--')).join('\n');

test('containment SQL: ends every session, token and code, bans the selection, pauses admission; the transaction comes from psql', () => {
  assert.doesNotMatch(containment, /\bBEGIN\b|\bCOMMIT\b/u, 'psql --single-transaction supplies the transaction');
  for (const table of ['auth.sessions', 'auth.refresh_tokens', 'auth.one_time_tokens']) assert.match(containment, new RegExp(`DELETE FROM ${table.replace('.', '\\.')} WHERE true;`, 'u'));
  assert.match(containment, /UPDATE auth\.users SET banned_until = now\(\) \+ interval '100 years' WHERE id = ANY\(:'selected'::uuid\[\]\);/u);
  assert.doesNotMatch(containment, /infinity/u);
  assert.match(containment, /UPDATE public\.account_deletion_admission SET paused = true WHERE id = 1;/u);
  assert.ok(containment.indexOf('auth.sessions') < containment.indexOf('banned_until') && containment.indexOf('banned_until') < containment.indexOf('paused = true'));
});

const checkFile = fs.readFileSync(path.join(dir, 'containment-check.sql'), 'utf8').split('\n').filter(line => !line.startsWith('--')).join('\n');

test('containment-check SQL is one read-only SELECT whose columns are the ones the harness parses', () => {
  assert.match(checkFile, /^\s*SELECT\b/u);
  assert.equal((checkFile.match(/;/gu) ?? []).length, 1);
  assert.doesNotMatch(checkFile, /\b(INSERT|UPDATE|DELETE|TRUNCATE|DROP|ALTER|CREATE|BEGIN|COMMIT)\b/iu);
  const columns = [...checkFile.matchAll(/\bAS (\w+)[,;]$/gmu)].map(match => match[1]);
  assert.deepEqual(columns, ['sessions', 'refresh_tokens', 'one_time_tokens', 'flow_state', 'oauth_authorizations', 'selected_total', 'selected_present', 'selected_banned', 'paused', 'selected_missing']);
});

const goodRow = '0|0|0|0|0|6|6|6|t|';

test('containment check row: parsed by position, accepted only when every count is 0, all present users are banned and paused', () => {
  const row = restore.parseContainmentCheck(goodRow);
  assert.deepEqual(restore.containmentCheckProblems(row), []);
  assert.deepEqual(restore.parseContainmentCheck('0|0|0|0|0|2|1|1|t|11111111-1111-4111-8111-111111111111').selected_missing, ['11111111-1111-4111-8111-111111111111']);
  assert.throws(() => restore.parseContainmentCheck('0|0|0'), /unexpected shape/u);
  const bad = text => restore.containmentCheckProblems(restore.parseContainmentCheck(text));
  assert.deepEqual(bad('1|0|0|0|0|6|6|6|t|'), ['sessions is not 0']);
  assert.deepEqual(bad('0|0|0|1|0|6|6|6|t|'), ['flow_state is not 0']);
  assert.deepEqual(bad('0|0|0|0|0|6|6|5|t|'), ['a selected user that exists is not banned']);
  assert.deepEqual(bad('0|0|0|0|0|6|6|6|f|'), ['admission is not paused']);
  assert.ok(bad('0|0|0|0|0|2|1|1|t|11111111-1111-4111-8111-111111111111').some(problem => /missing from auth\.users/u.test(problem)));
  assert.ok(bad('0|0|0|0|0|9|6|6|t|').some(problem => /do not add up/u.test(problem)));
  assert.ok(bad('0|0|0|0|0|6|6|6||').some(problem => /not paused/u.test(problem)));
});

test('the harness never falls back to another database role: restore and containment run as postgres only', () => {
  const source = fs.readFileSync(path.join(dir, 'restore.cjs'), 'utf8');
  const code = source.split('\n').filter(line => !line.trim().startsWith('//')).join('\n');
  assert.doesNotMatch(code, /supabase_admin/u);
  assert.match(code, /restoreAs\(h, 'postgres'/u);
  assert.match(code, /role: 'postgres', args: \['--single-transaction'\]/u);
});

test('isTreeClean: clean only for an empty porcelain output, never for a failed git call', () => {
  const { isTreeClean } = require('../scripts/rehearse-migrations.cjs');
  assert.equal(isTreeClean(''), true);
  assert.equal(isTreeClean(' M pantry-flow/scripts/a.cjs'), false);
  assert.equal(isTreeClean('?? new.txt'), false);
  assert.equal(isTreeClean('unknown'), false);
});

test('the evidence form of the ledger holds labels, generations and times but no id or request text', () => {
  const records = restore.caseLedger(T, ids, { 'v02-b': { g1: '99999999-aaaa-4bbb-8ccc-dddddddddddd' } });
  const labelled = restore.labelledLedger(records, ids);
  const text = JSON.stringify(labelled);
  assert.doesNotMatch(text, /[0-9a-f]{8}-[0-9a-f]{4}-/u);
  assert.equal(labelled.length, records.length);
  assert.deepEqual(labelled.filter(entry => entry.user === 'v02c-2').map(entry => [entry.kind, entry.generation]), [['intent', 'g1'], ['not_committed', 'g1'], ['intent', 'g2']]);
  assert.deepEqual(labelled.find(entry => entry.kind === 'account_deleted' && entry.user === 'v02-d'), { user: 'v02-d', kind: 'account_deleted', generation: null, at: T + 6 * 60000 });
});

test('selected ids become a psql array literal and only valid UUIDs pass', () => {
  assert.equal(restore.arrayLiteral([]), '{}');
  assert.equal(restore.arrayLiteral([ids['v02-b'], ids['v02-c']]), `{${ids['v02-b']},${ids['v02-c']}}`);
  assert.throws(() => restore.arrayLiteral(["x'; DROP TABLE a;--"]), /UUID/u);
});

const fp = (rows, count = Object.keys(rows).length) => ({ count, fingerprint: 'x', rows });

test('restored rows: equal except the changed (kept) and removed rows; extras and silent changes are problems', () => {
  const atT = { 'public.profiles': fp({ a: 'h1', b: 'h2', c: 'h3' }), 'auth.users': fp({ a: 'u1', b: 'u2', c: 'u3' }) };
  const onB = { 'public.profiles': fp({ a: 'h1', c: 'h3' }), 'auth.users': fp({ a: 'u1', b: 'CHANGED' }) };
  const ok = restore.compareRestored(atT, onB, { changed: { 'auth.users': ['b'] }, removed: { 'public.profiles': ['b'], 'auth.users': ['c'] } });
  assert.deepEqual(ok, { problems: [], compared: 3 });
  assert.ok(restore.compareRestored(atT, onB, {}).problems.length > 0);
  const extra = { ...onB, 'public.profiles': fp({ a: 'h1', c: 'h3', z: 'h9' }) };
  assert.deepEqual(restore.compareRestored(atT, extra, { removed: { 'public.profiles': ['b'] }, changed: { 'auth.users': ['b'] } }).problems.map(entry => entry.table), ['public.profiles', 'auth.users']);
  const silent = { ...onB, 'public.profiles': fp({ a: 'DIFFERENT', c: 'h3' }) };
  assert.ok(restore.compareRestored(atT, silent, { changed: { 'auth.users': ['b'] }, removed: { 'public.profiles': ['b'], 'auth.users': ['c'] } }).problems.length > 0);
  const stillThere = { 'public.profiles': fp({ a: 'h1', b: 'h2', c: 'h3' }), 'auth.users': fp({ a: 'u1', b: 'x' }) };
  assert.ok(restore.compareRestored(atT, stillThere, { changed: { 'auth.users': ['b'] }, removed: { 'public.profiles': ['b'], 'auth.users': ['c'] } }).problems.length > 0);
});

test('restored rows: a missing table on B is a problem, comparing nothing is not a pass', () => {
  assert.ok(restore.compareRestored({ 'public.profiles': fp({ a: 'h' }) }, {}, {}).problems.length > 0);
  assert.throws(() => restore.compareRestored({}, {}, {}), /nothing/u);
});

test('pgTAP output summary', () => {
  assert.deepEqual(restore.parsePgTap('x\nAll tests successful.\nFiles=10, Tests=214,  9 wallclock secs\nResult: PASS\n'), { files: 10, tests: 214, pass: true });
  assert.deepEqual(restore.parsePgTap('Files=2, Tests=5\nResult: FAIL\n'), { files: 2, tests: 5, pass: false });
  assert.equal(restore.parsePgTap('nothing useful'), null);
});

test('pgTAP failure lines name the failing file and test and carry no ids', () => {
  const text = ['x.test.sql .. ok', 'tests/a.sql .. Failed 2/9 subtests', 'not ok 4 - anon has no SELECT on 11111111-2222-3333-4444-555555555555', '# Failed test 4: "x"', 'ok 5 - fine'].join('\n');
  assert.deepEqual(restore.failedTestLines(text), ['tests/a.sql .. Failed 2/9 subtests', 'not ok 4 - anon has no SELECT on <uuid>', '# Failed test 4: "x"']);
  assert.deepEqual(restore.failedTestLines('ok 1\nAll tests successful.'), []);
});

test('restore: a read of the migration ledger and cron job states yields the written recovery steps', () => {
  assert.deepEqual(restore.recoverySteps({ ledgerVersions: ['00001'], cronJob: false }), ['migration-ledger', 'cron-job']);
  const all = ['00001', '00002', '00003', '00004', '00005', '00006', '00007', '00008'];
  assert.deepEqual(restore.recoverySteps({ ledgerVersions: all, cronJob: true }), []);
  assert.deepEqual(restore.recoverySteps({ ledgerVersions: null, cronJob: true }), ['migration-ledger']);
});

test('the dump stream is roles, schema, the replica setting, then data, in that order', () => {
  const stream = restore.restoreStream({ roles: 'R;\n', schema: 'S;\n', data: 'D;\n' });
  assert.equal(stream, 'R;\nS;\nSET session_replication_role = replica;\nD;\n');
});

test('data dump tables are read from COPY blocks and collisions are truncated before the load', () => {
  const dump = 'COPY "public"."account_deletion_admission" ("id", "paused") FROM stdin;\n1\tt\n\\.\n\nCOPY "auth"."users" ("id") FROM stdin;\n\\.\nCOPY "public"."account_deletion_admission" ("id") FROM stdin;\n';
  assert.deepEqual(restore.copyTables(dump), ['public.account_deletion_admission', 'auth.users']);
  const stream = restore.dataOnlyStream({ data: 'D;', truncate: ['public.account_deletion_admission'] });
  assert.equal(stream, 'SET session_replication_role = replica;\nTRUNCATE "public"."account_deletion_admission";\nD;\n');
  assert.equal(restore.dataOnlyStream({ data: 'D;\n' }), 'SET session_replication_role = replica;\nD;\n');
  assert.throws(() => restore.quoteTable('a.b"; DROP'), /table name/u);
});

test('sign-in predicate: needs HTTP 200 and both tokens', () => {
  assert.equal(restore.signedIn({ status: 200, json: { access_token: 'a', refresh_token: 'r' } }), true);
  for (const bad of [null, { status: 400, json: { access_token: 'a', refresh_token: 'r' } }, { status: 200, json: { access_token: 'a' } }, { status: 200, json: null }, { status: 500, json: {} }]) assert.equal(restore.signedIn(bad), false);
});

test('exactly the two case users in no set are signed in on B', () => {
  assert.deepEqual(restore.CASES.filter(entry => entry.expect === null).map(entry => entry.label), ['v02-a', 'v02c-3']);
});

test('the restore module holds no forbidden text', () => {
  const text = fs.readFileSync(path.join(dir, 'restore.cjs'), 'utf8');
  assert.ok(lib.USAGE.includes('--restore') && lib.USAGE.includes('--all'));
  assert.doesNotMatch(text, /console\.log\(.*(token|key)/iu);
});
