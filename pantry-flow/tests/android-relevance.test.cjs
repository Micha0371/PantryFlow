const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const {
  androidRelevant, rerunNeeded, gitExecutable, GIT_CANDIDATES, classify, reachable, fsTree, gitTree, ENTRIES, APP_FOLDERS, APP_FILES,
} = require('../scripts/android-relevance.cjs');

// What starts the Android e2e job on its own, and when a new head needs it again. A miss here
// skips a run that was needed, so the default for anything unknown under pantry-flow/ is "relevant".

test('app code, e2e flows and harness, native config, database and the workflow are Android-relevant', () => {
  for (const file of [
    'pantry-flow/app/(tabs)/index.tsx', 'pantry-flow/components/Button.tsx', 'pantry-flow/hooks/usePantryItems.tsx',
    'pantry-flow/lib/auth-timeout.ts', 'pantry-flow/plugins/with-backup-exclusion.cjs', 'pantry-flow/app.json',
    'pantry-flow/package.json', 'pantry-flow/package-lock.json', 'pantry-flow/babel.config.js',
    'pantry-flow/.maestro/slice-1-1.yaml', 'pantry-flow/.maestro/helpers/wait-write.js',
    'pantry-flow/scripts/e2e-proxy.cjs', 'pantry-flow/scripts/build-e2e.cjs', 'pantry-flow/scripts/run-local-db.cjs',
    'pantry-flow/tests/integration/local-stack.ts', 'pantry-flow/supabase/migrations/20261101_x.sql',
    'pantry-flow/supabase/config.toml', '.github/workflows/pantryflow-tests.yml',
    'pantry-flow/something-new/file.ts',
  ]) assert.equal(androidRelevant([file]).relevant, true, file);
});

test('docs, Jira tooling, other workflows, unit and component tests are not Android-relevant', () => {
  for (const file of [
    'docs/testing/coverage-matrix.md', 'tools/jira/jira.py', '.github/workflows/jira-tooling.yml',
    '.github/pull_request_template.md', 'README.md', 'pantry-flow/README.md', 'pantry-flow/docs/notes.md',
    'pantry-flow/tests/data-timeout.test.cjs', 'pantry-flow/tests/helpers.cjs',
    'pantry-flow/tests/list-provider-contract.cjs', 'pantry-flow/tests/components/Button.test.tsx',
  ]) assert.equal(androidRelevant([file]).relevant, false, file);
});

test('one relevant file among irrelevant ones makes the change relevant, and the reasons name it', () => {
  const result = androidRelevant(['docs/a.md', 'pantry-flow/tests/x.test.cjs', 'pantry-flow/lib/pantry-data.ts', '']);
  assert.equal(result.relevant, true);
  assert.deepEqual(result.files, ['pantry-flow/lib/pantry-data.ts']);
  assert.deepEqual(androidRelevant([]), { relevant: false, files: [] });
});

test('a test file outside tests/ or a nested unit test path is still relevant', () => {
  assert.equal(androidRelevant(['pantry-flow/scripts/x.test.cjs']).relevant, true);
  // Only local-stack, confirmation-mail and deletion-teardown reach the e2e run, so behavior.integration.ts is not relevant (KAN-284).
  assert.equal(androidRelevant(['pantry-flow/tests/integration/behavior.integration.ts']).relevant, false);
  assert.equal(androidRelevant(['pantry-flow/tests/integration/x.test.cjs']).relevant, true);
  // The ESLint config only drives the local Sonar check; it never reaches the APK or the e2e run (KAN-284).
  assert.equal(androidRelevant(['pantry-flow/eslint.config.cjs']).relevant, false);
});

test('the CLI reads changed files on stdin and prints the GitHub output line', () => {
  const script = path.join(__dirname, '../scripts/android-relevance.cjs');
  const run = input => execFileSync(process.execPath, [script], { input, encoding: 'utf8', stdio: ['pipe', 'pipe', 'ignore'] });
  assert.equal(run('docs/a.md\npantry-flow/lib/x.ts\n'), 'android=true\n');
  assert.equal(run('docs/a.md\n'), 'android=false\n');
  assert.equal(run(''), 'android=false\n');
});

// Rule 3: after a green Android run on commit G, a new head H needs a run again only when the PR's
// own Android-relevant changes differ. Commits merged in from main are checked by main's own run.
function repo() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-relevance-'));
  const git = (...args) => execFileSync('git', args, { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  git('init', '-q', '-b', 'main');
  git('config', 'user.email', 'test@example.com'); git('config', 'user.name', 'test'); git('config', 'commit.gpgsign', 'false');
  const write = (file, text) => { fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true }); fs.writeFileSync(path.join(dir, file), text); };
  const commit = (files, message) => { for (const [file, text] of Object.entries(files)) write(file, text); git('add', '-A'); git('commit', '-q', '-m', message); return git('rev-parse', 'HEAD'); };
  commit({ 'pantry-flow/lib/a.ts': 'a1', 'pantry-flow/lib/b.ts': 'b1', 'docs/d.md': 'd1' }, 'base');
  return { dir, git, commit, cleanup: () => fs.rmSync(dir, { recursive: true, force: true }) };
}

test('merging main into a green branch needs no new run when the branch\'s own relevant changes are unchanged', () => {
  const r = repo();
  try {
    r.git('checkout', '-q', '-b', 'feature');
    const green = r.commit({ 'pantry-flow/lib/a.ts': 'a2' }, 'feature change');
    r.git('checkout', '-q', 'main');
    r.commit({ 'pantry-flow/lib/b.ts': 'b2' }, 'main moves on');
    r.git('checkout', '-q', 'feature');
    r.git('merge', '-q', '--no-edit', 'main');
    const result = rerunNeeded({ green, head: 'HEAD', base: 'main', cwd: r.dir });
    assert.deepEqual(result, { needed: false, files: [] });
  } finally { r.cleanup(); }
});

test('a new relevant change on the branch after the green run needs a new run and names the file', () => {
  const r = repo();
  try {
    r.git('checkout', '-q', '-b', 'feature');
    const green = r.commit({ 'pantry-flow/lib/a.ts': 'a2' }, 'feature change');
    r.commit({ 'pantry-flow/lib/b.ts': 'b3' }, 'another app change');
    assert.deepEqual(rerunNeeded({ green, head: 'HEAD', base: 'main', cwd: r.dir }), { needed: true, files: ['pantry-flow/lib/b.ts'] });
  } finally { r.cleanup(); }
});

test('a docs-only change after the green run needs no new run; reverting a relevant change does', () => {
  const r = repo();
  try {
    r.git('checkout', '-q', '-b', 'feature');
    const green = r.commit({ 'pantry-flow/lib/a.ts': 'a2' }, 'feature change');
    r.commit({ 'docs/d.md': 'd2' }, 'docs');
    assert.deepEqual(rerunNeeded({ green, head: 'HEAD', base: 'main', cwd: r.dir }), { needed: false, files: [] });
    r.commit({ 'pantry-flow/lib/a.ts': 'a1' }, 'revert the feature change');
    assert.deepEqual(rerunNeeded({ green, head: 'HEAD', base: 'main', cwd: r.dir }), { needed: true, files: ['pantry-flow/lib/a.ts'] });
  } finally { r.cleanup(); }
});

test('when main changed a file the branch also changed, the merged result needs a new run', () => {
  const r = repo();
  try {
    r.git('checkout', '-q', '-b', 'feature');
    r.commit({ 'pantry-flow/lib/a.ts': 'a2\nshared\n' }, 'feature change');
    const green = r.git('rev-parse', 'HEAD');
    r.git('checkout', '-q', 'main');
    r.commit({ 'pantry-flow/lib/a.ts': 'a1\nshared\nmain line\n', 'pantry-flow/lib/b.ts': 'b2' }, 'main touches a.ts too');
    r.git('checkout', '-q', 'feature');
    try { r.git('merge', '-q', '--no-edit', 'main'); } catch {
      r.commit({ 'pantry-flow/lib/a.ts': 'a2\nshared\nmain line\n' }, 'resolve');
    }
    assert.deepEqual(rerunNeeded({ green, head: 'HEAD', base: 'main', cwd: r.dir }), { needed: true, files: ['pantry-flow/lib/a.ts'] });
  } finally { r.cleanup(); }
});

// Sonar S4036: git runs from a fixed absolute path, never a PATH lookup.
test('git runs from a fixed absolute path that exists, never from a PATH lookup', () => {
  assert.ok(GIT_CANDIDATES.length > 0 && GIT_CANDIDATES.every(candidate => path.isAbsolute(candidate) || path.win32.isAbsolute(candidate)), 'only absolute candidates');
  const git = gitExecutable();
  assert.ok(GIT_CANDIDATES.includes(git), git);
  assert.ok(fs.existsSync(git), git);
  assert.throws(() => gitExecutable(['/nonexistent/git']), /No git found at a fixed path/);
});

// The build ledger records which code a release build used. It is not in APP_FILES or APP_FOLDERS
// (release-config.cjs), so it never reaches a build workspace and cannot change the APK.
test('the build ledger is not Android-relevant, but only that exact file', () => {
  assert.equal(androidRelevant(['pantry-flow/release-builds.json']).relevant, false);
  assert.equal(androidRelevant(['pantry-flow/scripts/release-builds.json']).relevant, true);
  assert.equal(androidRelevant(['pantry-flow/lib/release-builds.json']).relevant, true);
  const beside = androidRelevant(['pantry-flow/release-builds.json', 'pantry-flow/app.json']);
  assert.equal(beside.relevant, true);
  assert.deepEqual(beside.files, ['pantry-flow/app.json']);
});

// KAN-284: relevance by reachability from the e2e and release entry points.
function memTree(files) {
  return { has: rel => Object.hasOwn(files, rel), read: rel => { if (!Object.hasOwn(files, rel)) throw new Error(`missing ${rel}`); return files[rel]; } };
}

test('the race tooling and race integration tests are not Android-relevant', () => {
  for (const file of [
    'pantry-flow/scripts/deletion-race-tools.cjs', 'pantry-flow/scripts/deletion-race-tools.d.cts',
    'pantry-flow/tests/integration/deletion-harness.ts', 'pantry-flow/tests/integration/deletion-races.integration.ts',
    'pantry-flow/scripts/send-ledger-message.cjs',
  ]) assert.equal(androidRelevant([file]).relevant, false, file);
});

test('a file the e2e runner newly imports flips to relevant', () => {
  const before = memTree({ 'scripts/run-e2e.cjs': 'console.log(1)', 'scripts/x.cjs': 'x' });
  const after = memTree({ 'scripts/run-e2e.cjs': "require('./x.cjs')", 'scripts/x.cjs': 'x' });
  assert.equal(classify(['pantry-flow/scripts/x.cjs'], before).relevant, false);
  const result = classify(['pantry-flow/scripts/x.cjs'], after);
  assert.equal(result.relevant, true);
  assert.deepEqual(result.reasons, [{ file: 'pantry-flow/scripts/x.cjs', reason: 'reached' }]);
});

test('an unknown path and a deleted unplaced file are relevant', () => {
  const tree = memTree({ 'scripts/run-e2e.cjs': '', 'ops/new.sql': 'x' });
  const result = classify(['pantry-flow/ops/new.sql', 'pantry-flow/scripts/gone.cjs'], tree);
  assert.deepEqual(result.reasons, [
    { file: 'pantry-flow/ops/new.sql', reason: 'unplaced' }, { file: 'pantry-flow/scripts/gone.cjs', reason: 'deleted' },
  ]);
});

test('a deleted app file counts as an input', () => {
  const result = classify(['pantry-flow/app/old-route.tsx'], memTree({ 'scripts/run-e2e.cjs': '' }));
  assert.deepEqual(result.reasons, [{ file: 'pantry-flow/app/old-route.tsx', reason: 'input' }]);
});

test('pgTAP files are not relevant (D2)', () => {
  assert.equal(androidRelevant(['pantry-flow/supabase/tests/database/x.test.sql']).relevant, false);
  assert.equal(androidRelevant(['pantry-flow/supabase/migrations/x.sql']).relevant, true);
});

test('the classifier and the workflow are relevant by design', () => {
  assert.equal(androidRelevant(['pantry-flow/scripts/android-relevance.cjs']).relevant, true);
  assert.equal(androidRelevant(['.github/workflows/pantryflow-tests.yml']).relevant, true);
});

test('a scan error makes every changed pantry-flow file relevant', () => {
  const tree = { has: rel => rel === 'scripts/run-e2e.cjs', read: () => { throw new Error('boom'); } };
  const result = classify(['pantry-flow/scripts/a.cjs', 'docs/x.md', 'pantry-flow/README.md'], tree);
  assert.deepEqual(result.files, ['pantry-flow/scripts/a.cjs']);
  assert.match(result.reasons[0].reason, /^scan failed/);
});

test('cycles terminate and resolution skips type files', () => {
  const tree = memTree({
    'scripts/run-e2e.cjs': "require('./a.cjs'); require('./b'); require('./dir');",
    'scripts/a.cjs': "require('./run-e2e.cjs')", 'scripts/b.cjs': '', 'scripts/b.d.cts': '', 'scripts/dir/index.ts': '',
  });
  const set = reachable(tree);
  for (const f of ['scripts/a.cjs', 'scripts/b.cjs', 'scripts/dir/index.ts']) assert.ok(set.has(f), f);
  assert.equal(set.has('scripts/b.d.cts'), false);
});

test('string-named test files are not followed, statically required ones are', () => {
  const files = { 'tests/integration/x.integration.ts': '', 'tests/y.test.cjs': '' };
  const named = reachable(memTree({ ...files, 'scripts/run-e2e.cjs': "const f = 'tests/integration/x.integration.ts';" }));
  assert.equal(named.has('tests/integration/x.integration.ts'), false);
  const required = reachable(memTree({ ...files, 'scripts/run-e2e.cjs': "require('../tests/y.test.cjs')" }));
  assert.equal(required.has('tests/y.test.cjs'), true);
});

test('the CLI treats CRLF input like LF', () => {
  const script = path.join(__dirname, '../scripts/android-relevance.cjs');
  const out = execFileSync(process.execPath, [script], { input: 'docs/a.md\r\npantry-flow/lib/x.ts\r\n', encoding: 'utf8', stdio: ['pipe', 'pipe', 'ignore'] });
  assert.equal(out, 'android=true\n');
});

test('a file moved out of an input area after the green run is relevant (--no-renames)', () => {
  const r = repo();
  try {
    r.git('checkout', '-q', '-b', 'feature');
    const green = r.commit({ 'pantry-flow/app/r.tsx': 'route' }, 'add route');
    fs.mkdirSync(path.join(r.dir, 'pantry-flow/scripts'), { recursive: true });
    r.git('mv', 'pantry-flow/app/r.tsx', 'pantry-flow/scripts/r.tsx');
    r.git('add', '-A'); r.git('commit', '-q', '-m', 'move route');
    const result = rerunNeeded({ green, head: 'HEAD', base: 'main', cwd: r.dir });
    assert.equal(result.needed, true);
    assert.ok(result.files.includes('pantry-flow/app/r.tsx'), result.files.join());
  } finally { r.cleanup(); }
});

test('--since works from the pantry-flow/ working directory: unreached scripts are skipped, reached ones read through git show', () => {
  const r = repo();
  try {
    r.git('checkout', '-q', '-b', 'feature');
    const green = r.commit({
      'pantry-flow/scripts/run-e2e.cjs': "require('./x.cjs')", 'pantry-flow/scripts/x.cjs': 'x1', 'pantry-flow/scripts/y.cjs': 'y1',
    }, 'green');
    const cwd = path.join(r.dir, 'pantry-flow');
    r.commit({ 'pantry-flow/scripts/y.cjs': 'y2' }, 'unreached change');
    assert.deepEqual(rerunNeeded({ green, head: 'HEAD', base: 'main', cwd }), { needed: false, files: [] });
    r.commit({ 'pantry-flow/scripts/x.cjs': 'x2' }, 'reached change');
    assert.deepEqual(rerunNeeded({ green, head: 'HEAD', base: 'main', cwd }), { needed: true, files: ['pantry-flow/scripts/x.cjs'] });
  } finally { r.cleanup(); }
});

// Guards (KAN-284): the entry list, the workflow and release-config must not drift apart silently.
const pantryFlowRoot = path.join(__dirname, '..');
const workflowText = () => fs.readFileSync(path.join(pantryFlowRoot, '..', '.github/workflows/pantryflow-tests.yml'), 'utf8').replaceAll('\r\n', '\n');
function jobBlock(workflow, name) {
  const start = workflow.indexOf(`\n  ${name}:\n`);
  assert.ok(start >= 0, `the ${name} job exists`);
  const rest = workflow.slice(start + 1);
  const next = rest.slice(1).search(/^ {2}[a-z][\w-]*:$/m);
  return next >= 0 ? rest.slice(0, next + 1) : rest;
}
const INPUT_AREAS = [...APP_FOLDERS.map(folder => `${folder}/`), 'supabase/', '.maestro/'];
const INPUT_FILES = [...APP_FILES, 'package-lock.json'];
const inInputArea = rel => INPUT_FILES.includes(rel) || INPUT_AREAS.some(area => rel.startsWith(area));
// A token names a file when it exists under pantry-flow/, either as written (working-directory: pantry-flow)
// or after stripping a leading pantry-flow/ (a step run from the repo root). Returns app-relative paths.
const fileTokens = text => text.split(/\s+/)
  .map(token => token.replace(/^["']+|["']+$/g, '').replace(/[;)]+$/, '').replace(/^["']+|["']+$/g, ''))
  .filter(token => token && !token.startsWith('/') && !token.includes('..'))
  .map(token => (token.startsWith('pantry-flow/') ? [token, token.slice('pantry-flow/'.length)] : [token]).find(rel => {
    try { return fs.statSync(path.join(pantryFlowRoot, rel)).isFile(); } catch { return false; }
  }))
  .filter(Boolean);

// The files a job starts, directly or through npm scripts, and those not covered by ENTRIES or an input area.
function startedFiles(job, block, scripts) {
  const texts = [block];
  for (const name of [...block.matchAll(/npm run ([\w:.-]+)/g)].map(match => match[1])) {
    assert.ok(scripts[name], `${job}: npm run ${name} resolves in package.json`);
    const resolved = scripts[name];
    if (fileTokens(resolved).length === 0) assert.match(resolved, /^supabase /, `${job}: npm run ${name} starts a file or supabase`);
    texts.push(resolved);
  }
  const tokens = fileTokens(texts.join('\n'));
  return { tokens, uncovered: tokens.filter(token => !ENTRIES.includes(token) && !inInputArea(token)) };
}

test('every script the Android and release-manifest jobs start is a classifier entry', () => {
  const workflow = workflowText();
  const scripts = JSON.parse(fs.readFileSync(path.join(pantryFlowRoot, 'package.json'), 'utf8')).scripts;
  const collected = new Set();
  for (const job of ['android', 'release-manifest']) {
    const { tokens, uncovered } = startedFiles(job, jobBlock(workflow, job), scripts);
    for (const token of tokens) collected.add(token);
    assert.deepEqual(uncovered, [], `${job} starts files that are neither a classifier entry nor in an input area`);
  }
  assert.ok(collected.size > 0, 'the jobs start at least one file');
  for (const required of ['scripts/run-e2e.cjs', 'scripts/release-config.cjs']) assert.ok(collected.has(required), `collected ${required} among: ${[...collected].sort().join(' ')}`);
});

test('the guard flags a pantry-flow/-prefixed script that is not an entry (a step run from the repo root)', () => {
  assert.ok(fs.existsSync(path.join(pantryFlowRoot, 'scripts/send-ledger-message.cjs')));
  assert.ok(!ENTRIES.includes('scripts/send-ledger-message.cjs'));
  const job = '    working-directory: .\n    steps:\n      - run: node pantry-flow/scripts/send-ledger-message.cjs\n';
  assert.deepEqual(startedFiles('fixture', job, {}).uncovered, ['scripts/send-ledger-message.cjs']);
  const covered = '      - run: node pantry-flow/scripts/run-e2e.cjs\n';
  assert.deepEqual(startedFiles('fixture', covered, {}).uncovered, []);
});

test('rerunNeeded computes reachability once per tree, however many files changed', () => {
  const r = repo();
  try {
    r.git('checkout', '-q', '-b', 'feature');
    const green = r.commit({
      'pantry-flow/scripts/run-e2e.cjs': "require('./x.cjs')", 'pantry-flow/scripts/x.cjs': 'x1',
      'pantry-flow/scripts/u1.cjs': '1', 'pantry-flow/scripts/u2.cjs': '1', 'pantry-flow/scripts/u3.cjs': '1',
    }, 'green');
    r.commit({
      'pantry-flow/scripts/x.cjs': 'x2', 'pantry-flow/scripts/u1.cjs': '2', 'pantry-flow/scripts/u2.cjs': '2', 'pantry-flow/scripts/u3.cjs': '2',
    }, 'change several');
    const reads = new Map();
    const makeTree = (commit, options) => {
      const tree = gitTree(commit, options);
      return { has: tree.has, read: rel => { reads.set(`${commit}:${rel}`, (reads.get(`${commit}:${rel}`) ?? 0) + 1); return tree.read(rel); } };
    };
    const result = rerunNeeded({ green, head: 'HEAD', base: 'main', cwd: r.dir, makeTree });
    assert.deepEqual(result, { needed: true, files: ['pantry-flow/scripts/x.cjs'] });
    assert.ok(reads.size > 0);
    for (const [key, count] of reads) assert.equal(count, 1, `${key} read ${count} times`);
  } finally { r.cleanup(); }
});

test('the changes job diffs without rename detection', () => {
  const block = jobBlock(workflowText(), 'changes');
  assert.ok(block.includes('git diff --name-only --no-renames "$range" | node pantry-flow/scripts/android-relevance.cjs'));
});

test("the classifier's app lists match release-config", () => {
  const config = require('../scripts/release-config.cjs');
  assert.deepEqual(APP_FOLDERS, config.APP_FOLDERS);
  assert.deepEqual(APP_FILES, config.APP_FILES);
});

test('the classifier needs nothing outside node:', () => {
  const source = fs.readFileSync(path.join(pantryFlowRoot, 'scripts/android-relevance.cjs'), 'utf8');
  const specs = [...source.matchAll(/\brequire\(\s*['"]([^'"]+)['"]\s*\)/g)].map(match => match[1]);
  assert.ok(specs.length > 0);
  for (const spec of specs) assert.ok(spec.startsWith('node:'), `require('${spec}') is not a node: module`);
});

test('live closure smoke test', () => {
  const reached = reachable(fsTree(pantryFlowRoot));
  for (const file of ['scripts/run-e2e.cjs', 'tests/integration/local-stack.ts', 'scripts/e2e-ledger-sink.cjs']) assert.ok(reached.has(file), file);
  assert.ok(!reached.has('scripts/deletion-race-tools.cjs'));
});
