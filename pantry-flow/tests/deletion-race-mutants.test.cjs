const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { MUTANTS, validateArguments, mutantDefinition, functionDefinition, requireDetected } = require('../scripts/check-deletion-race-mutants.cjs');

const migration = fs.readFileSync(path.join(__dirname, '..', 'supabase/migrations/00007_account_deletion.sql'), 'utf8');
const raceSource = fs.readFileSync(path.join(__dirname, 'integration/deletion-races.integration.ts'), 'utf8');
const byName = name => MUTANTS.find(mutant => mutant.name === name);
const count = (text, part) => text.split(part).length - 1;

// Fixtures: real `tsx --test --test-reporter=tap` output (node 26) of a throwaway file with one failing `deepEqual` of
// [status, code] (the mutated delete answered 200 'deleted'), captured once, one test per run, with local paths and
// durations removed. WRAPPED is the same failure thrown through the race file's bothOrders wrapper (order 1);
// EXPECTEDDELETED is an order-2 failure whose EXPECTED side is 200 'deleted' (the late write was refused wrongly);
// PLAIN is a plain Error (awaitBlocked's message); PASSING is a passing test. Capture command, per test:
//   node node_modules/tsx/dist/cli.mjs --test --test-reporter=tap --test-concurrency=1 "--test-name-pattern=^<title>" f.ts
const DIRECT_TAP = [
  'TAP version 13',
  '# Subtest: D07a: direct',
  'not ok 1 - D07a: direct',
  '  ---',
  "  type: 'test'",
  "  location: '<path>:2:1244'",
  "  failureType: 'testCodeFailure'",
  '  error: |-',
  '    Expected values to be strictly deep-equal:',
  '    + actual - expected',
  '    ',
  '      [',
  '    +   200,',
  "    +   'deleted'",
  '    -   409,',
  "    -   'extra_members'",
  '      ]',
  '    ',
  "  code: 'ERR_ASSERTION'",
  "  name: 'AssertionError'",
  '  expected:',
  '    0: 409',
  "    1: 'extra_members'",
  '  actual:',
  '    0: 200',
  "    1: 'deleted'",
  "  operator: 'deepStrictEqual'",
  '  stack: |-',
  '    TestContext.<anonymous> (<path>:9:37)',
  '    Test.runInAsyncScope (node:async_hooks:226:14)',
  '    Test.run (node:internal/test_runner/test:1402:25)',
  '    Test.start (node:internal/test_runner/test:1262:17)',
  '    startSubtestAfterBootstrap (node:internal/test_runner/harness:387:17)',
  '  ...',
  '1..1',
  '# tests 1',
  '# suites 0',
  '# pass 0',
  '# fail 1',
  '# cancelled 0',
  '# skipped 0',
  '# todo 0',
].join('\n');

const WRAPPED_TAP = [
  'TAP version 13',
  '# Subtest: D08 second household, both orders: wrapped',
  'not ok 1 - D08 second household, both orders: wrapped',
  '  ---',
  "  type: 'test'",
  "  location: '<path>:2:1376'",
  "  failureType: 'testCodeFailure'",
  '  error: |-',
  '    second household, order 1: Expected values to be strictly deep-equal:',
  '    + actual - expected',
  '    ',
  '      [',
  '    +   200,',
  "    +   'deleted'",
  '    -   409,',
  "    -   'multiple_households'",
  '      ]',
  '    ',
  "  code: 'ERR_TEST_FAILURE'",
  '  stack: |-',
  '    bothOrders (<path>:5:54)',
  '    async Test.run (node:internal/test_runner/test:1409:7)',
  '    async startSubtestAfterBootstrap (node:internal/test_runner/harness:387:3)',
  '  ...',
  '1..1',
  '# tests 1',
  '# suites 0',
  '# pass 0',
  '# fail 1',
  '# cancelled 0',
  '# skipped 0',
  '# todo 0',
].join('\n');

const EXPECTEDDELETED_TAP = [
  'TAP version 13',
  '# Subtest: D08 second household, both orders: expected deleted',
  'not ok 1 - D08 second household, both orders: expected deleted',
  '  ---',
  "  type: 'test'",
  "  location: '<path>:2:1593'",
  "  failureType: 'testCodeFailure'",
  '  error: |-',
  '    second household, order 2: Expected values to be strictly deep-equal:',
  '    + actual - expected',
  '    ',
  '      [',
  '    +   409,',
  "    +   'multiple_households'",
  '    -   200,',
  "    -   'deleted'",
  '      ]',
  '    ',
  "  code: 'ERR_TEST_FAILURE'",
  '  stack: |-',
  '    bothOrders (<path>:5:54)',
  '    async Test.run (node:internal/test_runner/test:1409:7)',
  '    async startSubtestAfterBootstrap (node:internal/test_runner/harness:387:3)',
  '  ...',
  '1..1',
  '# tests 1',
  '# suites 0',
  '# pass 0',
  '# fail 1',
  '# cancelled 0',
  '# skipped 0',
  '# todo 0',
].join('\n');

const PLAIN_TAP = [
  'TAP version 13',
  '# Subtest: D22b: plain',
  'not ok 1 - D22b: plain',
  '  ---',
  "  type: 'test'",
  "  location: '<path>:2:1819'",
  "  failureType: 'testCodeFailure'",
  "  error: 'pf_deletion_admit returned without an observed block'",
  "  code: 'ERR_TEST_FAILURE'",
  '  stack: |-',
  '    TestContext.<anonymous> (<path>:16:35)',
  '    Test.runInAsyncScope (node:async_hooks:226:14)',
  '    Test.run (node:internal/test_runner/test:1402:25)',
  '    Test.start (node:internal/test_runner/test:1262:17)',
  '    startSubtestAfterBootstrap (node:internal/test_runner/harness:387:17)',
  '  ...',
  '1..1',
  '# tests 1',
  '# suites 0',
  '# pass 0',
  '# fail 1',
  '# cancelled 0',
  '# skipped 0',
  '# todo 0',
].join('\n');

const PASSING_TAP = [
  'TAP version 13',
  '# Subtest: D07c: passes',
  'ok 1 - D07c: passes',
  '  ---',
  "  type: 'test'",
  '  ...',
  '1..1',
  '# tests 1',
  '# suites 0',
  '# pass 1',
  '# fail 0',
  '# cancelled 0',
  '# skipped 0',
  '# todo 0',
].join('\n');

// Retitles a fixture so one real capture serves every detector (the TAP shape does not depend on the title).
const retitle = (tap, title) => tap.replace(/(# Subtest: |not ok 1 - )[^\n]*/g, (_, lead) => lead + title);
// The child result as spawnSync returns it; output is CRLF here to cover Windows, the LF case is tested separately.
const run = (tap, status = 1) => ({ status, signal: null, stdout: tap.replace(/\n/g, '\r\n'), stderr: '' });

test('the mutant check refuses to run without --allow-reset', () => {
  assert.equal(validateArguments(['--allow-reset'], {}), true);
  for (const args of [[], ['--allow-reset', '--allow-reset'], ['--remote'], ['--allow-reset', '--url', 'https://remote.invalid'], ['--mutant']]) {
    assert.throws(() => validateArguments(args, {}), /--allow-reset/);
  }
  for (const env of [{ DOCKER_HOST: 'tcp://remote.invalid' }, { DOCKER_CONTEXT: 'other' }, { PANTRY_E2E_LOCK_FILE: 'separate.lock' }]) {
    assert.throws(() => validateArguments(['--allow-reset'], env));
  }
});

test('each mutant removes exactly one lock from exactly one function', () => {
  for (const mutant of MUTANTS) {
    const original = functionDefinition(migration, mutant.fn);
    const mutated = mutantDefinition(migration, mutant);
    assert.match(original, new RegExp(`^CREATE OR REPLACE FUNCTION ${mutant.fn.replace('.', '\\.')}\\(`));
    assert.equal(count(original, 'CREATE'), 1, `${mutant.name}: one statement`);
    assert.doesNotMatch(original, /^\s*(BEGIN|COMMIT);\s*$/m);
    assert.ok(original.endsWith('END $$;'));
    // line-ending agnostic: only the find text is replaced, whatever the file's line endings are
    assert.equal(mutated, original.split(mutant.find).join(mutant.replace));
    assert.notEqual(mutated, original);
    assert.equal(mutated.length, original.length - mutant.find.length + mutant.replace.length);
    assert.equal(count(mutated, mutant.find), 0);
    assert.equal(count(mutated, mutant.replace), 1);
    // what is removed is the lock clause and nothing else
    assert.match(mutant.find.replace(mutant.replace.replace(/;$/, ''), ''), /^ FOR (UPDATE|SHARE);$/);
  }
});

test('a mutant whose target text is missing or duplicated is an error', () => {
  const fake = { name: 'fake', fn: 'private.f', find: 'LOCK ME;', replace: 'LET GO;' };
  const wrap = body => `BEGIN;\nCREATE FUNCTION private.f() RETURNS void AS $$\nBEGIN\n${body}\nEND $$;\nCREATE FUNCTION private.g() RETURNS void AS $$\nBEGIN\n  NULL;\nEND $$;\nCOMMIT;\n`;
  assert.equal(mutantDefinition(wrap(' LOCK ME;'), fake).includes('LET GO;'), true);
  assert.throws(() => mutantDefinition(wrap(' NOTHING;'), fake), /exactly once/);
  assert.throws(() => mutantDefinition(wrap(' LOCK ME; LOCK ME;'), fake), /exactly once/);
  // the same text once in the function and once elsewhere in the migration is also refused
  assert.throws(() => mutantDefinition(wrap(' LOCK ME;').replace('NULL;', 'LOCK ME;'), fake), /exactly once/);
  assert.throws(() => mutantDefinition(wrap(' LOCK ME;'), { ...fake, fn: 'private.missing' }), /exactly one definition/);
  assert.throws(() => mutantDefinition(migration, { ...byName('barrier-share'), find: 'WHERE id=1 FOR SHARE; NOT THERE' }), /exactly once/);
});

test('a passing run under a mutant is a failure of the check', () => {
  for (const mutant of MUTANTS) {
    assert.throws(() => requireDetected(run(PASSING_TAP, 0), mutant), /not detected/);
  }
  // a pattern that matches nothing exits 0 with no test at all: fails closed
  const empty = ['TAP version 13', '1..0', '# tests 0', '# suites 0', '# pass 0', '# fail 0', '# cancelled 0', '# skipped 0', '# todo 0'].join('\n');
  assert.throws(() => requireDetected(run(empty, 0), byName('barrier-share')), /not detected/);
  // a non-zero exit whose output shows no failed test is no detection either
  assert.throws(() => requireDetected(run(empty, 1), byName('barrier-share')), /exactly one failed test/);
});

test('a failure of another test does not count as detection', () => {
  // right shape, wrong test: another title, or a detector's own title under another mutant
  assert.throws(() => requireDetected(run(retitle(PLAIN_TAP, 'D20.2: something else')), byName('barrier-share')), /not the detector/);
  assert.throws(() => requireDetected(run(retitle(DIRECT_TAP, 'D07b: another test')), byName('households-lock')), /not the detector/);
  assert.throws(() => requireDetected(run(DIRECT_TAP), byName('members-lock')), /not the detector/);
  assert.throws(() => requireDetected(run(PLAIN_TAP), byName('households-lock')), /not the detector/);
  // two failures (the detector and another test): not exactly one
  const two = DIRECT_TAP.replace('# fail 1', '# fail 2').replace('1..1', '1..2');
  assert.throws(() => requireDetected(run(two), byName('households-lock')), /exactly one failed test/);
  // the detector failing while another test passes
  assert.throws(() => requireDetected(run(DIRECT_TAP.replace('# pass 0', '# pass 1')), byName('households-lock')), /exactly one failed test/);
});

test('the four mutants name four different locks', () => {
  assert.deepEqual(MUTANTS.map(mutant => mutant.name), ['households-lock', 'user-row-lock', 'barrier-share', 'members-lock']);
  assert.deepEqual(MUTANTS.map(mutant => mutant.detector), ['D07a', 'D08 second household', 'D22b', 'D07c']);
  assert.deepEqual(MUTANTS.map(mutant => mutant.pattern), ['^D07a:', '^D08 second household', '^D22b:', '^D07c:']);
  assert.equal(new Set(MUTANTS.map(mutant => mutant.find)).size, 4);
  assert.equal(new Set(MUTANTS.map(mutant => mutant.name)).size, 4);
  for (const mutant of MUTANTS) assert.equal(count(migration, mutant.find), 1, `${mutant.name}: the target text occurs once in 00007`);
  assert.deepEqual(MUTANTS.map(mutant => mutant.fn), ['private.delete_own_account', 'private.delete_own_account', 'private.deletion_barrier', 'private.delete_own_account']);
  for (const mutant of MUTANTS) assert.equal(mutant.signature.startsWith(`${mutant.fn}(`), true);
});

test('each detector pattern matches exactly one race test', () => {
  // A pattern that matches nothing would run no test and fail closed in CI; this catches a rename earlier.
  const titles = [...raceSource.matchAll(/^test\((?:'([^'\n]*)'|"([^"\n]*)"|`([^`\n]*)`),/gm)].map(match => match[1] ?? match[2] ?? match[3]);
  assert.ok(titles.length >= 20, `found ${titles.length} race tests`);
  for (const mutant of MUTANTS) {
    assert.equal(titles.filter(title => new RegExp(mutant.pattern).test(title)).length, 1, `${mutant.name}: ${mutant.pattern}`);
  }
});

test('a detection needs the exact failure shape, with CRLF or LF output', () => {
  const cases = [['households-lock', retitle(DIRECT_TAP, 'D07a: a title')], ['members-lock', retitle(DIRECT_TAP, 'D07c: a title')],
    ['user-row-lock', WRAPPED_TAP], ['barrier-share', PLAIN_TAP]];
  for (const [name, tap] of cases) {
    for (const text of [tap, tap.replace(/\n/g, '\r\n')]) {
      assert.deepEqual(requireDetected({ status: 1, signal: null, stdout: text, stderr: '' }, byName(name)), { fail: 1, cancelled: 0, pass: 0 });
    }
  }
});

test('a killed child or a cancelled run is not detection', () => {
  const mutant = byName('households-lock');
  const tap = retitle(DIRECT_TAP, 'D07a: a title');
  assert.throws(() => requireDetected({ status: null, signal: 'SIGKILL', stdout: tap, stderr: '' }, mutant), /killed/);
  assert.throws(() => requireDetected({ status: null, stdout: tap, stderr: '' }, mutant), /killed/);
  assert.throws(() => requireDetected({ status: 1, error: new Error('ETIMEDOUT'), stdout: tap, stderr: '' }, mutant), /killed/);
  assert.throws(() => requireDetected(run(tap.replace('# cancelled 0', '# cancelled 1')), mutant), /exactly one failed test/);
  assert.throws(() => requireDetected(run(tap.replace('# fail 1', '# fail 0').replace('# cancelled 0', '# cancelled 1')), mutant), /exactly one failed test/);
});

test('a plain Error failure of the detector counts when its evidence is present', () => {
  const mutant = byName('barrier-share');
  assert.deepEqual(requireDetected(run(retitle(PLAIN_TAP, 'D22b: an admission that reaches the barrier')), mutant), { fail: 1, cancelled: 0, pass: 0 });
  // no ERR_ASSERTION is demanded, and the same plain failure with other text is not evidence
  assert.equal(PLAIN_TAP.includes('ERR_ASSERTION'), false);
  assert.throws(() => requireDetected(run(retitle(PLAIN_TAP, 'D22b: x').replace('returned without an observed block', 'timed out')), mutant), /evidence missing/);
  // a broken stack (any other assertion failure of the detector) is not four detections
  assert.throws(() => requireDetected(run(retitle(DIRECT_TAP, 'D22b: x')), mutant), /evidence missing/);
});

test('an order-2 failure whose expected side is 200 deleted is not evidence', () => {
  const mutant = byName('user-row-lock');
  assert.match(EXPECTEDDELETED_TAP, /^\s*-\s+200,$/m);
  assert.throws(() => requireDetected(run(EXPECTEDDELETED_TAP), mutant), /evidence missing/);
  // while the same failure with 200 'deleted' on the actual side is
  assert.deepEqual(requireDetected(run(WRAPPED_TAP), mutant), { fail: 1, cancelled: 0, pass: 0 });
  // each of the two reply lines is needed on its own
  assert.throws(() => requireDetected(run(WRAPPED_TAP.replace("    +   'deleted'", "        'deleted'")), mutant), /evidence missing/);
  assert.throws(() => requireDetected(run(WRAPPED_TAP.replace('    +   200,', '        200,')), mutant), /evidence missing/);
});

// ---- control flow of run() and main(), driven with fakes (no database, no process, no lock) ----
const { run: runCheck, runDetector, main } = require('../scripts/check-deletion-race-mutants.cjs');

const DETECTED = {
  '^D07a:': retitle(DIRECT_TAP, 'D07a: a title'),
  '^D08 second household': WRAPPED_TAP,
  '^D22b:': PLAIN_TAP,
  '^D07c:': retitle(DIRECT_TAP, 'D07c: a title'),
};
const patternOf = args => args.find(arg => arg.startsWith('--test-name-pattern=')).slice('--test-name-pattern='.length);
const detectedResult = args => ({ status: 1, signal: null, stdout: DETECTED[patternOf(args)], stderr: '' });

// A fake database: one definition per function, 'orig' until a statement replaces it with other text. Every effect is logged.
function rig({ spawn, failRestore = false, admission = 't' } = {}) {
  const events = [];
  const state = {};
  const control = { failRestore };
  const signatureOf = fn => MUTANTS.find(mutant => mutant.fn === fn).signature;
  const sql = input => {
    const target = /oid='([^']+)'::regprocedure/.exec(input);
    if (input.includes('ROLLBACK;')) return state[target[1]] ?? 'orig'; // the dry run reproduces the installed snapshot
    if (target) { events.push('snapshot'); return state[target[1]] ?? 'orig'; }
    if (input.includes('paused FROM')) { events.push('paused'); return admission; }
    const fn = /CREATE OR REPLACE FUNCTION ([\w.]+)\(/.exec(input)[1];
    const original = input.includes(functionDefinition(migration, fn));
    if (original && control.failRestore) throw new Error('database refused');
    events.push(`${original ? 'restore' : 'install'}:${fn}`);
    state[signatureOf(fn)] = original ? 'orig' : `mutated:${input.length}`;
    return '';
  };
  const spawnFake = spawn ? (exe, args, options) => { events.push(`spawn:${patternOf(args)}`); return spawn(exe, args, options); }
    : (exe, args) => { events.push(`spawn:${patternOf(args)}`); return detectedResult(args); };
  const errors = [];
  const logs = [];
  const exits = [];
  const listeners = new Map();
  const signals = { once: (name, fn) => listeners.set(name, fn), removeListener: (name, fn) => { if (listeners.get(name) === fn) listeners.delete(name); } };
  const deps = {
    sql, validateStack: () => events.push('validate'), spawn: spawnFake, log: line => logs.push(line), error: line => errors.push(line),
    startEdge: () => ({ stop: () => events.push('edge.stop') }), signals, exit: code => exits.push(code),
    withLock: (work, env) => { events.push('lock'); return work({ ...env, PANTRY_E2E_RUNNER_PID: '4242' }); },
  };
  return { deps, events, errors, logs, exits, listeners, state, control };
}
const installs = events => events.filter(event => event.startsWith('install:'));

test('a restore runs after every mutant, in order, and the final check follows the Edge stop', () => {
  const { deps, events, logs } = rig();
  assert.deepEqual(runCheck({ PANTRY_E2E_RUNNER_PID: '4242' }, deps), []);
  const flow = events.filter(event => /^(install|restore|spawn|edge)/.test(event));
  assert.deepEqual(flow, MUTANTS.flatMap(mutant => [`install:${mutant.fn}`, `spawn:${mutant.pattern}`, `restore:${mutant.fn}`]).concat('edge.stop'));
  // two snapshot reads (one per function) and the admission read after the stop are the final check
  assert.deepEqual(events.slice(events.indexOf('edge.stop') + 1), ['snapshot', 'snapshot', 'paused']);
  assert.ok(logs.some(line => line.startsWith('final check:')));
  assert.equal(logs.filter(line => line.startsWith('mutant ') && line.includes('detected by')).length, 4);
});

test('a killed child aborts the loop: no further mutant, restore and final check run, the exit is non-zero', () => {
  let calls = 0;
  const { deps, events, errors, state } = rig({
    spawn: (exe, args) => { calls += 1; return calls === 2 ? { status: null, signal: 'SIGKILL', stdout: '', stderr: '' } : detectedResult(args); },
  });
  assert.equal(main(['--allow-reset'], {}, deps), 1);
  assert.equal(installs(events).length, 2, 'the third mutant is never installed');
  assert.equal(events.filter(event => event.startsWith('spawn:')).length, 2);
  assert.deepEqual(events.filter(event => /^(install|restore|edge)/.test(event)),
    [`install:${MUTANTS[0].fn}`, `restore:${MUTANTS[0].fn}`, `install:${MUTANTS[1].fn}`, `restore:${MUTANTS[1].fn}`, 'edge.stop']);
  assert.ok(events.slice(events.indexOf('edge.stop')).includes('paused'), 'the final check ran');
  assert.deepEqual(Object.values(state), ['orig'], 'the one touched function is back to the original');
  assert.ok(errors.some(line => /killed/.test(line)));
  assert.ok(errors.includes('After a killed run with a mutant applied, restore the stack with: npm run db:reset'));
  // a spawn error (the timeout path) is treated the same way
  const second = rig({ spawn: () => ({ status: 1, error: new Error('ETIMEDOUT'), signal: 'SIGKILL', stdout: '', stderr: '' }) });
  assert.equal(main(['--allow-reset'], {}, second.deps), 1);
  assert.equal(installs(second.events).length, 1);
});

test('a failed restore is reported, stops the loop and makes the exit non-zero', () => {
  const { deps, events, errors } = rig({ failRestore: true });
  assert.equal(main(['--allow-reset'], {}, deps), 1);
  assert.ok(errors.some(line => /restore failed/.test(line)));
  assert.equal(installs(events).length, 1, 'no second mutant after a failed restore');
  assert.ok(events.includes('edge.stop'));
});

test('the run lock is taken before the target is validated, and bad arguments take neither', () => {
  const { deps, events } = rig();
  assert.equal(main(['--allow-reset'], {}, deps), 0);
  assert.equal(events.indexOf('lock'), 0);
  assert.ok(events.indexOf('validate') > events.indexOf('lock'));
  const refused = rig();
  assert.throws(() => main([], {}, refused.deps), /--allow-reset/);
  assert.deepEqual(refused.events, []);
});

test('the child test process gets the runner pid, one test at a time, a 90 s timeout and SIGKILL', () => {
  const seen = [];
  const { deps } = rig({ spawn: (exe, args, options) => { seen.push({ exe, args, options }); return detectedResult(args); } });
  assert.equal(main(['--allow-reset'], {}, deps), 0);
  assert.equal(seen.length, 4);
  for (const [index, { exe, args, options }] of seen.entries()) {
    assert.equal(exe, process.execPath);
    assert.equal(options.env.PANTRY_E2E_RUNNER_PID, '4242');
    assert.equal(options.timeout, 90000);
    assert.equal(options.killSignal, 'SIGKILL');
    assert.ok(args.includes('--test-concurrency=1') && args.includes('--test-reporter=tap'));
    assert.ok(args.includes(`--test-name-pattern=${MUTANTS[index].pattern}`));
    assert.equal(args.at(-1), 'tests/integration/deletion-races.integration.ts');
  }
  let captured;
  runDetector(MUTANTS[0], { A: '1' }, (exe, args, options) => { captured = options; return {}; });
  assert.deepEqual([captured.timeout, captured.killSignal, captured.env.A], [90000, 'SIGKILL', '1']);
});

test('an interrupt while a mutant is installed restores the originals before exiting', () => {
  let fired = false;
  const rigged = rig({
    spawn: (exe, args) => { if (!fired) { fired = true; rigged.listeners.get('SIGINT')(); } return detectedResult(args); }, // the signal arrives mid-run
  });
  let atExit;
  rigged.deps.exit = code => { rigged.exits.push(code); atExit ??= rigged.events.filter(event => /^(install|restore)/.test(event)); };
  runCheck({}, rigged.deps);
  assert.equal(rigged.exits[0], 130);
  assert.deepEqual(atExit, [`install:${MUTANTS[0].fn}`, `restore:${MUTANTS[0].fn}`], 'the handler restored before exiting');
  assert.equal(rigged.listeners.size, 0, 'the handlers are removed when the run ends');
});

test('an interrupt whose restore fails names the recovery command and exits non-zero', () => {
  let fired = false;
  const rigged = rig({
    spawn: (exe, args) => { if (!fired) { fired = true; rigged.control.failRestore = true; rigged.listeners.get('SIGTERM')(); } return detectedResult(args); },
  });
  runCheck({}, rigged.deps);
  assert.equal(rigged.exits[0], 1);
  assert.ok(rigged.errors.includes('After a killed run with a mutant applied, restore the stack with: npm run db:reset'));
});
