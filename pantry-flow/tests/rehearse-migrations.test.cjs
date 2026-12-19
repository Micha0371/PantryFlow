const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const rehearse = require('../scripts/rehearse-migrations.cjs');
const lib = require('../scripts/rehearsal/lib.cjs');

const {
  rehearsalConfig, assertRehearsalStatus, compareSnapshots, parseArgs, comparePreservation, fingerprintSql,
  parseFingerprintOutput, evidenceRows, sqlstateOf, scrubMessage, HOSTED_ALLOWLIST,
} = rehearse;
const repoConfig = fs.readFileSync(path.join(__dirname, '../supabase/config.toml'), 'utf8');
const scriptsDir = path.join(__dirname, '../scripts');

test('config rewrite: new project id, every port moved, auth settings kept', () => {
  const out = rehearsalConfig(repoConfig);
  assert.match(out, /^project_id = "pantryflow-kan67"/mu);
  assert.doesNotMatch(out, /543\d\d/u);
  for (const port of ['55421', '55422', '55420', '55424']) assert.match(out, new RegExp(`= ${port}\\b`, 'u'));
  assert.match(out, /minimum_password_length = 15/u);
  assert.match(out, /enable_confirmations = true/u);
  assert.match(out, /site_url = "http:\/\/127\.0\.0\.1:3000"/u);
  assert.doesNotMatch(out, /pantryflow-tests/u);
});

test('config rewrite: refuses a config without a project id or with an unmapped 543xx port', () => {
  assert.throws(() => rehearsalConfig('[api]\nport = 54321\n'), /project_id/u);
  assert.throws(() => rehearsalConfig('project_id = "x"\n[studio]\nport = 54323\n'), /54323/u);
});

test('config rewrite is idempotent on its own output', () => {
  const once = rehearsalConfig(repoConfig);
  assert.equal(rehearsalConfig(once), once);
});

const goodStatus = { API_URL: 'http://127.0.0.1:55421', DB_URL: 'postgresql://postgres:postgres@127.0.0.1:55422/postgres', SECRET_KEY: 'sb_secret_x' };

test('status assertion accepts only the rehearsal stack', () => {
  assert.equal(assertRehearsalStatus(goodStatus), goodStatus);
  assert.throws(() => assertRehearsalStatus({ ...goodStatus, API_URL: 'http://127.0.0.1:54321' }), /rehearsal/u);
  assert.throws(() => assertRehearsalStatus({ ...goodStatus, API_URL: 'https://abcdefgh.supabase.co' }), /rehearsal/u);
  assert.throws(() => assertRehearsalStatus({ ...goodStatus, DB_URL: 'postgresql://postgres:postgres@127.0.0.1:54322/postgres' }), /DB_URL/u);
  assert.throws(() => assertRehearsalStatus(null), /object/u);
  assert.throws(() => assertRehearsalStatus({ API_URL: goodStatus.API_URL }), /service key/u);
});

test('status assertion never echoes a key', () => {
  try { assertRehearsalStatus({ ...goodStatus, API_URL: 'http://127.0.0.1:54321' }); } catch (error) { assert.doesNotMatch(error.message, /sb_secret/u); }
});

const catalog = (extra = {}) => ({ server_version: '17.0', routines: [{ name: 'a', arguments: '', definition: 'x' }], event_triggers: null, ...extra });

test('snapshot comparison: equal documents and the hosted allowlist', () => {
  assert.deepEqual(compareSnapshots(catalog(), catalog()), { equal: true, differing: [] });
  assert.deepEqual(HOSTED_ALLOWLIST.routines, [{ name: 'rls_auto_enable', arguments: '' }]);
  const hosted = catalog({
    routines: [{ name: 'a', arguments: '', definition: 'x' }, { name: 'rls_auto_enable', arguments: '', definition: 'h' }],
    event_triggers: [{ name: 'ensure_rls', event: 'ddl_command_end' }],
  });
  assert.equal(compareSnapshots(catalog(), hosted).equal, true);
  assert.equal(compareSnapshots(hosted, catalog()).equal, true);
});

test('snapshot comparison: another extra routine or event trigger is drift, reported by key only', () => {
  const extra = catalog({ routines: [{ name: 'a', arguments: '', definition: 'x' }, { name: 'sneaky', arguments: 'p integer', definition: 'SECRET-BODY' }] });
  const result = compareSnapshots(catalog(), extra);
  assert.equal(result.equal, false);
  assert.deepEqual(result.differing, ['routines[sneaky(p integer)]']);
  assert.doesNotMatch(JSON.stringify(result), /SECRET-BODY/u);
  assert.equal(compareSnapshots(catalog(), catalog({ event_triggers: [{ name: 'other_trigger' }] })).equal, false);
  const sameNameOtherArgs = catalog({ routines: [{ name: 'a', arguments: '', definition: 'x' }, { name: 'rls_auto_enable', arguments: 'x integer', definition: 'h' }] });
  assert.equal(compareSnapshots(catalog(), sameNameOtherArgs).equal, false);
});

test('snapshot comparison: a changed definition names its key, not its value', () => {
  const changed = catalog({ routines: [{ name: 'a', arguments: '', definition: 'CHANGED-TEXT' }] });
  const result = compareSnapshots(catalog(), changed);
  assert.deepEqual(result.differing, ['routines[a()].definition']);
});

test('snapshot comparison ignores key order', () => {
  assert.equal(compareSnapshots({ a: 1, b: [{ name: 'x', v: 1, w: 2 }] }, { b: [{ w: 2, name: 'x', v: 1 }], a: 1 }).equal, true);
});

test('argument parsing: exactly one of --reference, --upgrade, --restore or --all', () => {
  assert.deepEqual(parseArgs(['--reference']), { mode: 'reference' });
  assert.deepEqual(parseArgs(['--upgrade']), { mode: 'upgrade' });
  assert.deepEqual(parseArgs(['--restore']), { mode: 'restore', restoreMethod: 'data-only' });
  assert.deepEqual(parseArgs(['--all']), { mode: 'all', restoreMethod: 'data-only' });
  assert.deepEqual(parseArgs(['--all', '--restore-method', 'full-dump']), { mode: 'all', restoreMethod: 'full-dump' });
  assert.deepEqual(parseArgs(['--restore', '--restore-method', 'data-only']), { mode: 'restore', restoreMethod: 'data-only' });
  for (const bad of [[], ['--upgrade', '--reference'], ['--all', '--restore'], ['upgrade'], ['--reference', 'x'], ['--restore=1'], ['--restore', '--restore-method'], ['--restore', '--restore-method', 'other'], ['--upgrade', '--restore-method', 'full-dump'], ['--restore', 'full-dump']]) {
    assert.throws(() => parseArgs(bad), /usage/u);
  }
});

test('status parsing: a malformed document gives a fixed message without any input text', () => {
  const fake = 'sb_secret_FAKEKEY1234567890';
  for (const bad of [`{"SECRET_KEY":"${fake}",`, `noise {"SECRET_KEY": ${fake}}`, `{"a":"${fake}" "b":1}`, '', 'no json at all']) {
    let message = null;
    try { lib.parseStatusJson(bad); } catch (error) { message = error.message; }
    assert.equal(message, 'supabase status output is not valid JSON');
    assert.doesNotMatch(message, /FAKEKEY|sb_secret/u);
  }
  assert.deepEqual(lib.parseStatusJson('log line\n{"API_URL":"x"}'), { API_URL: 'x' });
});

test('every negative case records the sha256 of its before and after texts', () => {
  assert.equal(lib.sha256Text('abc'), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  const record = lib.textHashes({ catalogRaw: 'c1', inventoryRaw: 'i1', ledger: ['00001'] }, { catalogRaw: 'c1', inventoryRaw: 'i1', ledger: ['00001'] });
  assert.deepEqual(Object.keys(record).sort(), ['catalog_after', 'catalog_before', 'inventory_after', 'inventory_before', 'ledger_after', 'ledger_before']);
  assert.equal(record.catalog_before, record.catalog_after);
  assert.notEqual(record.catalog_before, record.inventory_before);
});

test('the script is guarded by require.main and exports the Task C helpers', () => {
  for (const name of ['rehearsalConfig', 'assertRehearsalStatus', 'compareSnapshots', 'startStack', 'stopStack', 'stackStatus', 'runSql', 'snapshot', 'createUser', 'runUpgrade']) {
    assert.equal(typeof rehearse[name], 'function', name);
  }
  assert.match(fs.readFileSync(path.join(scriptsDir, 'rehearse-migrations.cjs'), 'utf8'), /require\.main === module/u);
});

test('forbidden texts never appear in the script, its helpers or its SQL', () => {
  const forbidden = [['--rem', 'ote'], ['--link', 'ed'], ['db ', 'push'], ['config ', 'push'], ['--y', 'es'], ['db ', 'reset'], ['--allow-', 'reset'], ['pantryflow-', 'tests']].map(parts => parts.join(''));
  const files = ['rehearse-migrations.cjs', ...fs.readdirSync(path.join(scriptsDir, 'rehearsal')).map(name => `rehearsal/${name}`)];
  assert.ok(files.length >= 3);
  for (const file of files) {
    const text = fs.readFileSync(path.join(scriptsDir, file), 'utf8');
    for (const word of forbidden) assert.ok(!text.includes(word), `${file} contains ${word}`);
  }
});

const template = fs.readFileSync(path.join(scriptsDir, 'rehearsal/fingerprint.sql'), 'utf8');

test('fingerprint SQL: tables and columns join from the step that adds them', () => {
  const at = step => fingerprintSql(template, step);
  assert.match(at(0), /auth\.users/u);
  assert.doesNotMatch(at(0), /public\.profiles/u);
  assert.match(at(1), /public\.pantry_items/u);
  assert.doesNotMatch(at(3), /pantry_shopping_items/u);
  assert.doesNotMatch(at(5), /pantry_shopping_items.*\bnote\b/su);
  assert.match(at(5), /pantry_shopping_items/u);
  assert.doesNotMatch(at(5), /\(note\)::text/u);
  assert.match(at(6), /\(note\)::text/u);
  assert.doesNotMatch(at(6), /account_deletion_requests/u);
  assert.match(at(8), /account_deletion_requests/u);
  assert.doesNotMatch(at(8), /__\w+__/u);
  assert.match(at(2), /\(banned_until IS NULL\)\)::text/u);
});

test('fingerprint output parsing and evidence form carries no keys', () => {
  const tables = parseFingerprintOutput('auth.users\t{"count":2,"fingerprint":"ab","rows":{"id-1":"h1","id-2":"h2"}}\n\n');
  assert.deepEqual(Object.keys(tables), ['auth.users']);
  const evidence = evidenceRows(tables);
  assert.deepEqual(evidence, { 'auth.users': { count: 2, fingerprint: 'ab' } });
  assert.doesNotMatch(JSON.stringify(evidence), /id-1/u);
});

const rows = obj => ({ t: { rows: obj } });

test('preservation: equal rows pass; extra rows in after are fine', () => {
  assert.deepEqual(comparePreservation(rows({ a: '1', b: '2' }), rows({ a: '1', b: '2', c: '3' })), []);
});

test('preservation: a changed or missing row is reported by table and count, never by key', () => {
  const problems = comparePreservation(rows({ a: '1', b: '2', c: '3' }), rows({ a: '1', b: 'x' }));
  assert.deepEqual(problems, [{ table: 't', missing: 1, changed: 1 }]);
  assert.doesNotMatch(JSON.stringify(problems), /"[abc]"/u);
});

test('preservation: intended rows may change or disappear; others may not', () => {
  assert.deepEqual(comparePreservation(rows({ a: '1', b: '2' }), rows({ a: 'x' }), { t: ['a', 'b'] }), []);
  assert.deepEqual(comparePreservation(rows({ a: '1', b: '2' }), rows({ a: 'x' }), { t: ['b'] }), [{ table: 't', missing: 0, changed: 1 }]);
  assert.deepEqual(comparePreservation({ t: { rows: { a: '1' } } }, {}), [{ table: 't', missing: 1, changed: 0 }]);
});

test('SQLSTATE and message extraction from CLI and psql text', () => {
  assert.equal(sqlstateOf('ERROR: check constraint "profiles_language_valid" of relation "profiles" is violated by some row (SQLSTATE 23514)'), '23514');
  assert.equal(sqlstateOf('ERROR:  23505: Existing household items have duplicate'), '23505');
  assert.equal(sqlstateOf('nothing here'), null);
  const message = scrubMessage('At statement 3\nERROR: user a@b.example id 11111111-1111-4111-8111-111111111111 failed (SQLSTATE 23514)');
  assert.doesNotMatch(message, /a@b\.example|1111/u);
  assert.match(message, /SQLSTATE 23514/u);
  const wrapped = String.raw`{"target":{"port":55422},"error":{"message":"ERROR: check constraint \"c\" is violated (SQLSTATE 23514)"}}`;
  assert.equal(scrubMessage(wrapped), 'ERROR: check constraint "c" is violated (SQLSTATE 23514)');
});

test('SQL sections, UUID literals and key lines', () => {
  const text = 'head\n-- @@ a\nSELECT 1;\n-- @@ b second\nSELECT 2;\n';
  assert.equal(lib.sqlSection(text, 'a'), 'SELECT 1;\n');
  assert.equal(lib.sqlSection(text, 'b'), 'SELECT 2;\n');
  assert.throws(() => lib.sqlSection(text, 'c'), /no SQL section/u);
  const seed = fs.readFileSync(path.join(scriptsDir, 'rehearsal/seed.sql'), 'utf8');
  for (const name of ['00001', '00002', '00003', '00004', '00006', '00007-pending']) assert.match(lib.sqlSection(seed, name), /\S/u);
  assert.equal(lib.uuidLiteral('ABCDEFAB-1111-4111-8111-111111111111'), 'abcdefab-1111-4111-8111-111111111111');
  assert.throws(() => lib.uuidLiteral("x'; DROP TABLE y; --"), /UUID/u);
  assert.deepEqual(lib.parseKeyLines('t1\tk1\nt1\tk2\n\nt2\tk3\n'), { t1: ['k1', 'k2'], t2: ['k3'] });
});

test('stop decision: a failed last stop or a remaining container is a problem', () => {
  assert.equal(lib.stopProblem([0], []), null);
  assert.equal(lib.stopProblem([1, 0], []), null);
  assert.match(lib.stopProblem([1, 1], []), /stop failed/u);
  assert.match(lib.stopProblem([], []), /stop failed/u);
  assert.match(lib.stopProblem([0], ['supabase_db_pantryflow-kan67']), /remain/u);
  assert.doesNotMatch(lib.stopProblem([0], ['supabase_db_pantryflow-kan67']), /supabase_db/u);
  assert.equal(typeof rehearse.remainingContainers, 'function');
});

test('the attribution case is seeded: a deleted member leaves authored rows with NULL', () => {
  const seed = fs.readFileSync(path.join(scriptsDir, 'rehearsal/seed.sql'), 'utf8');
  assert.match(lib.sqlSection(seed, '00004-u9'), /'member'/u);
  assert.match(lib.sqlSection(seed, '00004-u9-check'), /created_by IS NULL/u);
  assert.match(fs.readFileSync(path.join(scriptsDir, 'rehearse-migrations.cjs'), 'utf8'), /A4-U9/u);
});

test('stop retry: a failing stop is tried once more, never a third time', () => {
  const run = results => { const calls = []; const statuses = lib.stopAttempts(() => { calls.push(1); return results[calls.length - 1]; }); return { statuses, calls: calls.length }; };
  assert.deepEqual(run([0]), { statuses: [0], calls: 1 });
  assert.deepEqual(run([1, 0]), { statuses: [1, 0], calls: 2 });
  assert.deepEqual(run([1, 1, 0]), { statuses: [1, 1], calls: 2 });
  assert.equal(lib.stopProblem(run([1, 0]).statuses, []), null);
  assert.match(lib.stopProblem(run([1, 1]).statuses, []), /stop failed/u);
});

test('stop in a finally: the original error survives a failing stop', () => {
  const original = new Error('migration refused');
  const reported = [];
  const failingStop = () => { throw new Error('stop failed'); };
  assert.doesNotThrow(() => lib.settleStop(original, failingStop, error => reported.push(error.message)));
  assert.deepEqual(reported, ['stop failed']);
  const run = () => { let failure = null; try { throw original; } catch (error) { failure = error; throw error; } finally { lib.settleStop(failure, failingStop, () => {}); } };
  assert.throws(run, error => error === original);
});

test('stop in a finally: without an error in flight the stop failure throws, and a good stop is silent', () => {
  const stopError = new Error('stop failed');
  assert.throws(() => lib.settleStop(null, () => { throw stopError; }, () => assert.fail('must not report')), error => error === stopError);
  let stopped = 0;
  lib.settleStop(null, () => { stopped += 1; }, () => assert.fail('must not report'));
  lib.settleStop(new Error('x'), () => { stopped += 1; }, () => assert.fail('must not report'));
  assert.equal(stopped, 2);
});
