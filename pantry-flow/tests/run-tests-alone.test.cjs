const test = require('node:test');
const assert = require('node:assert/strict');
const { escapeName, topLevelNames, matchedName, runNode, checkFile, childFailure } = require('../scripts/run-tests-alone.cjs');

// Captured from `node --test --test-reporter=junit` on a file with a leaf test, a test with a
// subtest, a describe block and XML-escaped characters. Nested testcases sit inside a testsuite.
const SAMPLE = `<?xml version="1.0" encoding="utf-8"?>
<testsuites>
\t<testsuite name="top (a) [x]" time="0.001203" disabled="0" errors="0" tests="1" failures="0" skipped="0" timestamp="2026-11-23T02:11:26.686Z" hostname="host">
\t\t<testcase name="sub" time="0.000498" classname="top (a) [x]" file="s.test.cjs"/>
\t</testsuite>
\t<testcase name="plain" time="0.000089" classname="test" file="s.test.cjs"/>
\t<testcase name="a &amp; b &lt;c&gt; &quot;q&quot;" time="0.000089" classname="test" file="s.test.cjs">
\t\t<failure type="testCodeFailure" message="boom">stack</failure>
\t</testcase>
\t<testsuite name="suite" time="0.000315" disabled="0" errors="0" tests="1" failures="0" skipped="0" timestamp="2026-11-23T02:11:26.690Z" hostname="host">
\t\t<testcase name="in suite" time="0.000094" classname="suite" file="s.test.cjs"/>
\t</testsuite>
\t<!-- tests 5 -->
\t<!-- suites 2 -->
\t<!-- pass 5 -->
</testsuites>`;

test('topLevelNames returns top-level tests and suites, not nested ones', () => {
  assert.deepEqual(topLevelNames(SAMPLE), ['top (a) [x]', 'plain', 'a & b <c> "q"', 'suite']);
});

test('topLevelNames rejects repeated selectable names rather than hiding them', () => {
  const xml = '<testsuites><testcase name="x" time="1"/><testcase name="x" time="1"/></testsuites>';
  assert.throws(() => topLevelNames(xml), /Duplicate selectable top-level test names:.*x/);
});

test('matchedName is true only when a top-level entry carries the name', () => {
  assert.equal(matchedName(SAMPLE, 'plain'), true);
  assert.equal(matchedName(SAMPLE, 'suite'), true);
  assert.equal(matchedName(SAMPLE, 'sub'), false);
});

test('matchedName treats the file-only shape of an unmatched pattern as no match', () => {
  // node 26 reports the file itself as one passing test when --test-name-pattern matches nothing.
  const miss = [
    '<testsuites>',
    '\t<testcase name="s.test.cjs" time="0.1" classname="test" file="s.test.cjs"/>',
    '\t<!-- tests 1 -->',
    '\t<!-- pass 1 -->',
    '</testsuites>',
  ].join('\n');
  assert.equal(matchedName(miss, 'x'), false);
});

test('escapeName makes names with regex characters match only themselves', () => {
  const names = ['f(x) [a] a.b a+b a?b $5 "q" \'s\' ^x|y {1} \\d \\ *'];
  names.push('a.b', 'a+b', 'a?b', 'plain', '(');
  for (const name of names) {
    const re = new RegExp(`^${escapeName(name)}$`);
    assert.ok(re.test(name), `${name} matches itself`);
  }
  assert.ok(!new RegExp(`^${escapeName('a.b')}$`).test('axb'));
  assert.ok(!new RegExp(`^${escapeName('a+b')}$`).test('aab'));
  assert.ok(!new RegExp(`^${escapeName('a?b')}$`).test('b'));
  assert.ok(!new RegExp(`^${escapeName('[ab]')}$`).test('a'));
  assert.ok(!new RegExp(`^${escapeName('(x)')}$`).test('x'));
  assert.ok(!new RegExp(`^${escapeName('cost $')}$`).test('cost'));
});


function fixture(t, source) {
  const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-isolation-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'fixture.test.cjs');
  fs.writeFileSync(file, source);
  return file;
}
const boundedRun = args => runNode(args, { processTimeoutMs: 10000 });

test('dependent same-title tests that pass together are rejected before false isolation claims', t => {
  const file = fixture(t, `const test = require('node:test');
const assert = require('node:assert/strict');
let value = false;
test('same name', () => { value = true; });
test('same name', () => assert.equal(value, true));
`);
  assert.equal(boundedRun([file]).status, 0, 'the pair really passes together');
  const result = checkFile(file, boundedRun);
  assert.equal(result.runs, 0);
  assert.equal(result.failures.length, 1);
  assert.match(result.failures[0], /Duplicate selectable top-level test names:.*same name/);
});

test('the isolated runner detects a distinctly named test that depends on an earlier test', t => {
  const file = fixture(t, `const test = require('node:test');
const assert = require('node:assert/strict');
let value = false;
test('seed state', () => { value = true; });
test('depends on seed', () => assert.equal(value, true));
`);
  assert.equal(boundedRun([file]).status, 0, 'whole-file success alone is insufficient');
  const result = checkFile(file, boundedRun);
  assert.equal(result.runs, 2);
  assert.equal(result.failures.length, 1);
  assert.match(result.failures[0], /depends on seed/);
  assert.match(result.failures[0], /false/);
});

test('the independent process watchdog stops live handles even if a test deadline never fires', t => {
  const file = fixture(t, "setInterval(() => {}, 1000);\n");
  const child = runNode([file], { processTimeoutMs: 1000 });
  assert.equal(child.error?.code, 'ETIMEDOUT');
  assert.equal(child.status, null);
  assert.equal(childFailure(child), 'Child process watchdog expired');
});

test('the watchdog kills a test that ignores SIGTERM', t => {
  const file = fixture(t, "process.on('SIGTERM', () => {}); setInterval(() => {}, 1000);\n");
  const child = runNode([file], { processTimeoutMs: 1000 });
  assert.equal(child.error?.code, 'ETIMEDOUT');
  assert.equal(child.status, null);
  assert.equal(childFailure(child), 'Child process watchdog expired');
  if (process.platform !== 'win32') assert.equal(child.signal, 'SIGKILL');
});

test('watchdog expiry, process crash and signal termination are distinct diagnostics', () => {
  assert.equal(childFailure({ error: { code: 'ETIMEDOUT' }, signal: 'SIGTERM' }), 'Child process watchdog expired');
  assert.equal(childFailure({ error: { code: 'ENOENT' } }), 'Child process could not start: ENOENT');
  assert.equal(childFailure({ signal: 'SIGKILL' }), 'Child process terminated by signal SIGKILL');
  assert.equal(childFailure({ status: 1, signal: null }), null, 'a normal test assertion failure is not an infrastructure timeout');
});


test('whole-file discovery receives a separate budget without relaxing selected-case defaults', () => {
  const calls = [];
  const result = checkFile('fake.test.cjs', (args, options) => {
    calls.push({ args, options });
    return { status: 0, stdout: SAMPLE };
  });
  assert.equal(result.failures.length, 0);
  assert.equal(calls[0].options.processTimeoutMs, 300000);
  assert.equal(calls.length, 5);
  for (const call of calls.slice(1)) {
    assert.equal(call.options, undefined, 'selected cases retain runNode default watchdog');
    assert.ok(call.args.includes('--test-name-pattern'));
  }
});
