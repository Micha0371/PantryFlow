const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

// KAN-74: the living behavioral matrix (docs/testing/coverage-matrix.md) must not drift from the harness.
// 1. Every harness file it names in backticks exists. 2. Every behavioral harness file is named in it.
// Reads files only: no network, no database, no shared state.
const root = path.join(__dirname, '..');
const matrixFile = path.join(root, '..', 'docs', 'testing', 'coverage-matrix.md');

// Directories searched for a bare basename, and the directories whose files must be named (see `behavioralFiles`).
const searchDirs = ['tests', 'tests/components', 'tests/integration', 'supabase/tests/database', '.maestro', 'scripts'];

// A harness reference: a backtick span holding one path-like token that ends in a harness extension.
// `.test.cjs|tsx|ts|sql`, `.integration.ts`, any `.maestro/**/*.yaml`, `scripts/**/*.cjs|ts`, and any `.verification/**` file. Spans with spaces, wildcards or
// placeholders are not references (they are prose or globs).
const refPattern = /`([A-Za-z0-9_./-]+\.(?:test\.(?:cjs|tsx|ts|sql)|integration\.ts)|[A-Za-z0-9_./-]*\.maestro\/[A-Za-z0-9_./-]+\.yaml|scripts\/[A-Za-z0-9_./-]+\.(?:cjs|ts)|[A-Za-z0-9_./-]*\.verification\/[A-Za-z0-9_./-]+\.(?:yaml|ts|cjs|sql))`/g;

// A `.verification/` reference is local, git-ignored evidence. It is allowed only on a line that says so with this phrase.
const IGNORED_EVIDENCE = 'ignored local evidence';

// Tooling tests: they check the harness, CI or developer tooling, not app behavior, so the matrix need not name them.
// Keep it small: a test of app behavior belongs in a matrix row instead.
const toolingAllowlist = new Map(Object.entries({
  "beta-checklist-status.test.cjs": "checks a release document header against its own table",
  "check-hosted-deletion.test.cjs": "drives the hosted deletion check script against a fake fetch",
  "check-ledger-replay.test.cjs": "tests the ledger replay check script",
  "coverage-matrix-refs.test.cjs": "this guard checks the matrix itself, not app behavior",
  "coverage-report.test.cjs": "tests the coverage report tooling",
  "deletion-edge-local.test.cjs": "tests the local Edge runner env file and log redaction, not Edge behavior",
  "deletion-fence-tooling.test.cjs": "tests the deletion fence check script, not a product behavior",
  "deletion-race-mutants.test.cjs": "tests the race mutant checker",
  "deletion-race-tools.test.cjs": "tests the race test helpers",
  "dense-statements.test.cjs": "a source-style lint of the deletion and recovery files",
  "e2e-emulator-state.test.cjs": "tests the e2e emulator state helper",
  "e2e-ledger-sink.test.cjs": "tests the e2e ledger sink",
  "e2e-logcat.test.cjs": "tests the e2e logcat check",
  "e2e-runner-preflight.test.cjs": "tests the e2e runner preflight",
  "e2e-scrub.test.cjs": "tests the e2e evidence scrubber",
  "executables.test.cjs": "tests the executable lookup used by scripts",
  "helpers-loader.test.cjs": "tests the test helper loader",
  "hosted-validation-build.test.cjs": "tests the manual email-validation build script",
  "jest-config.test.cjs": "tests the jest configuration (an empty run must fail)",
  "phone-fault-proxy.test.cjs": "tests the phone fault proxy of the e2e tooling",
  "run-tests-alone.test.cjs": "tests the run-each-test-alone runner",
  "sonar-check.test.cjs": "tests the Sonar check script",
  "test-independence-check.test.cjs": "tests the independence lint",
  "test-inventory.test.cjs": "tests the test inventory script",
  "test-relevance.test.cjs": "tests the relevance script that decides which CI jobs run",
  "test-runners.test.cjs": "tests the node test runners",
  "usability-harness.test.cjs": "tests the usability simulation harness",
  "test-users.integration.ts": "tests the integration test-user create and cleanup helper",
}));

function references(text) {
  const found = [];
  text.split('\n').forEach((line, i) => {
    for (const m of line.matchAll(refPattern)) found.push({ ref: m[1], line: i + 1, text: line });
  });
  return found;
}

function exists(ref, base) {
  // A bare name is searched in the harness directories. A path is read from pantry-flow, from tests/ (`components/x`,
  // `integration/x`) or from the repository root (`pantry-flow/x`).
  const candidates = ref.includes('/') ? [ref, `tests/${ref}`, `../${ref}`] : searchDirs.map(d => `${d}/${ref}`);
  return candidates.some(c => fs.existsSync(path.join(base, c)));
}

function danglingReferences(text, base = root) {
  const problems = [];
  for (const { ref, line, text: lineText } of references(text)) {
    if (ref.includes('.verification/')) {
      if (!lineText.includes(IGNORED_EVIDENCE)) problems.push(`line ${line}: ${ref} is under .verification/ but the line lacks "${IGNORED_EVIDENCE}"`);
    } else if (!exists(ref, base)) problems.push(`line ${line}: ${ref} does not exist`);
  }
  return problems;
}

function list(dir, suffix, base) {
  const abs = path.join(base, dir);
  if (!fs.existsSync(abs)) return [];
  return fs.readdirSync(abs, { withFileTypes: true }).filter(e => e.isFile() && e.name.endsWith(suffix)).map(e => e.name);
}

function behavioralFiles(base = root) {
  return [
    ...list('tests', '.test.cjs', base), ...list('tests/components', '.test.tsx', base),
    ...list('tests/integration', '.integration.ts', base), ...list('supabase/tests/database', '.test.sql', base),
    ...list('.maestro', '.yaml', base),
  ].filter(name => !toolingAllowlist.has(name));
}

// The whole basename, not preceded or followed by a character that can belong to a file name (so `auth.test.cjs` does not match
// inside `native-auth-crypto.test.cjs`). A directory prefix such as `tests/` is fine: `/` is not a name character here.
function isNamed(name, text) {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(?<![A-Za-z0-9_.-])${escaped}(?![A-Za-z0-9_-])`).test(text);
}

function unnamedFiles(text, base = root) {
  return behavioralFiles(base).filter(name => !isNamed(name, text));
}

const matrix = () => fs.readFileSync(matrixFile, 'utf8');

test('the matrix names no harness file that does not exist', () => {
  const problems = danglingReferences(matrix());
  assert.deepEqual(problems, [], `dangling references in docs/testing/coverage-matrix.md:\n${problems.join('\n')}`);
});

test('every behavioral harness file is named in the matrix', () => {
  const missing = unnamedFiles(matrix());
  assert.deepEqual(missing, [], `harness files the matrix does not name (name them in the row that covers them, or add a tooling-allowlist entry with a reason):\n${missing.join('\n')}`);
});

test('every tooling allowlist entry names an existing file and gives a reason', () => {
  for (const [name, reason] of toolingAllowlist) {
    assert.ok(reason.length > 15, `${name} needs a reason`);
    assert.ok(behavioralFilesAll().includes(name), `${name} is allowlisted but does not exist; remove the entry`);
  }
});

function behavioralFilesAll() {
  return [...list('tests', '.test.cjs', root), ...list('tests/components', '.test.tsx', root), ...list('tests/integration', '.integration.ts', root),
    ...list('supabase/tests/database', '.test.sql', root), ...list('.maestro', '.yaml', root)];
}

module.exports = { danglingReferences, unnamedFiles, toolingAllowlist };
