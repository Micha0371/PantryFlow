const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

// KAN-74: the living behavioral matrix (docs/testing/coverage-matrix.md) must not drift from the harness.
// What is checked, exactly:
// 1. Every harness reference exists, with the exact letter case (CI runs on Linux). A reference is a backticked path-like token (see
//    `refPattern`) or a bare, unbackticked token ending in `.test.cjs|tsx|ts|sql`, `.integration.ts`, or a `.maestro/**/*.yaml` path.
//    Bare tokens inside http(s) URLs and inside `.verification/` paths are skipped; a backticked `.verification/` path needs the
//    marker phrase on its line. Backticked spans with spaces, wildcards or placeholders are prose, not references.
// 2. Every behavioral harness file (`*.test.cjs|tsx|ts|sql`, `*.integration.ts`, `.maestro/*.yaml`, in the directories of
//    `candidateFiles`) is named in the matrix, unless it is in the tooling allowlist with a reason.
// Not checked: that row IDs are unique (A11Y-STATUS-01 is already used twice on main), and that a named file covers the row it is in.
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
  "check-scheduled-run.test.cjs": "tests the check script for the weekly scheduled CI run, against a fake fetch",
  "coverage-matrix-refs.test.cjs": "this guard checks the matrix itself, not app behavior",
  "coverage-report.test.cjs": "tests the coverage report tooling",
  "db-types.test.cjs": "tests the database types generator and drift check script (KAN-346)",
  "deletion-edge-local.test.cjs": "tests the local Edge runner env file and log redaction, not Edge behavior",
  "deletion-fence-tooling.test.cjs": "tests the deletion fence check script, not a product behavior",
  "deletion-race-mutants.test.cjs": "tests the race mutant checker",
  "deletion-race-tools.test.cjs": "tests the race test helpers",
  "dense-statements.test.cjs": "a source-style lint of the deletion and recovery files",
  "e2e-emulator-state.test.cjs": "tests the e2e emulator state helper",
  "e2e-install.test.cjs": "tests the e2e runner's install decision for a device run (KAN-123)",
  "e2e-ledger-sink.test.cjs": "tests the e2e ledger sink",
  "e2e-logcat.test.cjs": "tests the e2e logcat check",
  "e2e-runner-preflight.test.cjs": "tests the e2e runner preflight",
  "e2e-scrub.test.cjs": "tests the e2e evidence scrubber",
  "executables.test.cjs": "tests the executable lookup used by scripts",
  "helpers-loader.test.cjs": "tests the test helper loader",
  "hosted-validation-build.test.cjs": "tests the manual email-validation build script",
  "jest-config.test.cjs": "tests the jest configuration (an empty run must fail)",
  "lint-hooks.test.cjs": "tests the React Hooks lint rules and their suppressions file",
  "phone-fault-proxy.test.cjs": "tests the phone fault proxy of the e2e tooling",
  "pr-description.test.cjs": "tests the PR description check and its workflow wiring",
  "run-tests-alone.test.cjs": "tests the run-each-test-alone runner",
  "scheduled-alert.test.cjs": "tests the scheduled-run alert wiring in the CI workflow",
  "sonar-check.test.cjs": "tests the Sonar check script",
  "test-independence-check.test.cjs": "tests the independence lint",
  "test-inventory.test.cjs": "tests the test inventory script",
  "test-relevance.test.cjs": "tests the relevance script that decides which CI jobs run",
  "test-runners.test.cjs": "tests the node test runners",
  "usability-harness.test.cjs": "tests the usability simulation harness",
  "test-users.integration.ts": "tests the integration test-user create and cleanup helper",
}));

// A bare token: not preceded or followed by a name character (same boundaries as `isNamed`), not part of a glob or placeholder.
const bareTest = /(?<![A-Za-z0-9_.\/*<>{}$-])((?:[A-Za-z0-9_.-]+\/)*[A-Za-z0-9_-]+\.(?:test\.(?:cjs|tsx|ts|sql)|integration\.ts))(?![A-Za-z0-9_-])/g;
const bareMaestro = /(?<![A-Za-z0-9_.\/*<>{}$-])((?:[A-Za-z0-9_-]+\/)*\.maestro\/[A-Za-z0-9_.\/-]*[A-Za-z0-9_-]\.yaml)(?![A-Za-z0-9_-])/g;

// Blank out what must not be scanned for bare tokens: URLs (links to old commits) and backtick spans (handled by `refPattern`).
function unscanned(line) {
  return line.replace(/https?:\/\/[^\s)>\]]+/g, m => ' '.repeat(m.length)).replace(/`[^`]*`/g, m => ' '.repeat(m.length));
}

function references(text) {
  const found = [];
  text.split('\n').forEach((line, i) => {
    for (const m of line.matchAll(refPattern)) found.push({ ref: m[1], line: i + 1, text: line });
    const bare = unscanned(line);
    for (const re of [bareTest, bareMaestro]) {
      for (const m of bare.matchAll(re)) if (!m[1].includes('.verification/')) found.push({ ref: m[1], line: i + 1, text: line });
    }
  });
  return found;
}

function exists(ref, base) {
  // A bare name is searched in the harness directories. A path is read from pantry-flow, from tests/ (`components/x`,
  // `integration/x`) or from the repository root (`pantry-flow/x`).
  const candidates = ref.includes('/') ? [ref, `tests/${ref}`, `../${ref}`] : searchDirs.map(d => `${d}/${ref}`);
  return candidates.some(c => existsExactCase(path.join(base, c)));
}

// `fs.existsSync` ignores letter case on Windows and macOS, CI (Linux) does not: compare every segment below the
// repository root with its directory listing.
const repoRoot = path.resolve(root, '..');
function existsExactCase(abs) {
  const full = path.resolve(abs);
  if (!fs.existsSync(full)) return false;
  const rel = path.relative(repoRoot, full);
  if (rel.startsWith('..') || path.isAbsolute(rel)) return fs.readdirSync(path.dirname(full)).includes(path.basename(full));
  let dir = repoRoot;
  for (const segment of rel.split(path.sep)) {
    if (!fs.readdirSync(dir).includes(segment)) return false;
    dir = path.join(dir, segment);
  }
  return true;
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

// Every harness file of the behavioral kinds, before the tooling allowlist is applied.
function candidateFiles(base = root) {
  return [
    ...list('tests', '.test.cjs', base), ...list('tests', '.test.ts', base),
    ...list('tests/components', '.test.tsx', base), ...list('tests/components', '.test.ts', base),
    ...list('tests/integration', '.integration.ts', base), ...list('tests/integration', '.test.ts', base),
    ...list('supabase/tests/database', '.test.sql', base),
    ...list('.maestro', '.yaml', base),
  ];
}

function behavioralFiles(base = root) {
  return candidateFiles(base).filter(name => !toolingAllowlist.has(name));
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
    assert.ok(candidateFiles(root).includes(name), `${name} is allowlisted but does not exist; remove the entry`);
  }
});

module.exports = { danglingReferences, unnamedFiles, toolingAllowlist, references };
