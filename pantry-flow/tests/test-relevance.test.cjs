const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { classifyScope, isDocs, WORKFLOW, SELF } = require('../scripts/test-relevance.cjs');

// KAN-288: what lets a PR skip database, isolated and market-research. A wrong 'false' skips a required
// check silently (GitHub counts a skipped job as passing), so anything not on the docs allowlist runs.

const pantryFlowRoot = path.join(__dirname, '..');
const script = path.join(pantryFlowRoot, 'scripts/test-relevance.cjs');
const run = input => execFileSync(process.execPath, [script], { input, encoding: 'utf8', stdio: ['pipe', 'pipe', 'ignore'] });

test('code, SQL, tests, workflow, lockfile, tools and pantry-flow Markdown run the tests', () => {
  for (const f of ['pantry-flow/app/(tabs)/index.tsx', 'pantry-flow/lib/pantry-data.ts', 'pantry-flow/tests/components/Button.test.tsx',
    'pantry-flow/tests/integration/cart.integration.ts', 'pantry-flow/supabase/tests/database/x.test.sql',
    'pantry-flow/supabase/migrations/00007_account_deletion.sql', 'pantry-flow/package-lock.json', 'pantry-flow/package.json',
    '.github/workflows/pantryflow-tests.yml', '.github/workflows/jira-tooling.yml', 'tools/jira/jira.py', '.sonarcloud.properties',
    'pantry-flow/README.md', 'newfolder/x.txt', 'pantry-flow/scripts/test-relevance.cjs', 'NOTES.MD'])
    assert.equal(classifyScope([f]).tests, true, f);
});

test('docs-only changes skip the tests', () => {
  for (const f of ['docs/planning/x.md', 'docs/metrics/ticket-effort.csv', 'docs/market-research/validate.py',
    'docs/market-research/registers/x.json', 'README.md', 'AGENTS.md', '.github/pull_request_template.md'])
    assert.equal(classifyScope([f]).tests, false, f);
  assert.equal(classifyScope(['docs/a.md', 'README.md', 'docs/metrics/ticket-effort.csv']).tests, false);
});

test('one non-docs path among docs runs the tests and is named', () => {
  assert.deepEqual(classifyScope(['docs/a.md', 'pantry-flow/lib/x.ts', 'README.md']), { tests: true, marketResearch: false, reasons: ['pantry-flow/lib/x.ts'] });
});

test('near-miss paths are not docs', () => {
  for (const f of ['pantry-flow/docs/x.md', 'docs', 'NOTES.MD', 'notes.md.bak']) assert.equal(isDocs(f), false, f);
});

test('a code file moved into docs/ runs the tests (--no-renames lists the old path)', () => {
  assert.equal(classifyScope(['pantry-flow/lib/a.ts', 'docs/a.ts']).tests, true);
});

test('empty or blank input runs everything', () => {
  for (const input of [[], [''], ['', '  ', '\r']]) assert.deepEqual(classifyScope(input), { tests: true, marketResearch: true, reasons: ['no changed files'] });
});

test('market-research runs for its registers, the workflow and the classifier only', () => {
  for (const f of ['docs/market-research/validate.py', WORKFLOW, SELF])
    assert.equal(classifyScope([f]).marketResearch, true, f);
  for (const f of ['docs/planning/x.md', 'pantry-flow/lib/x.ts', 'README.md']) assert.equal(classifyScope([f]).marketResearch, false, f);
});

test('the CLI prints both output lines, with LF or CRLF input', () => {
  assert.equal(run('docs/a.md\n'), 'tests=false\nmarket_research=false\n');
  assert.equal(run('docs/a.md\r\npantry-flow/lib/x.ts\r\n'), 'tests=true\nmarket_research=false\n');
  assert.equal(run('docs/market-research/x.md\n'), 'tests=false\nmarket_research=true\n');
  assert.equal(run(''), 'tests=true\nmarket_research=true\n');
});

function moduleSpecifiers(source) {
  const patterns = [
    /\brequire\(\s*['"`]([^'"`]+)['"`]\s*\)/g,
    /\bimport\s*\(\s*['"`]([^'"`]+)['"`]\s*\)/g,
    /\bimport\s+[^'"`;]*?\bfrom\s*['"`]([^'"`]+)['"`]/g,
    /\bimport\s+['"`]([^'"`]+)['"`]/g,
  ];
  return patterns.flatMap(pattern => [...source.matchAll(pattern)].map(match => match[1]));
}

test('the specifier scan finds require and import forms', () => {
  assert.deepEqual(moduleSpecifiers("require('lodash')"), ['lodash']);
  assert.deepEqual(moduleSpecifiers("import y from 'pkg'"), ['pkg']);
  assert.deepEqual(moduleSpecifiers('require(`x`)'), ['x']);
});

test('the classifier needs nothing outside node:', () => {
  for (const spec of moduleSpecifiers(fs.readFileSync(script, 'utf8'))) assert.ok(spec.startsWith('node:'), `'${spec}' is not a node: module`);
});

// Guards (KAN-288): the workflow wiring, the files the database job reads, and the jobs the skip must not hide.
const { reachable, fsTree } = require('../scripts/android-relevance.cjs');
const { workflowText, jobBlock, startedTokens } = require('./workflow-jobs.cjs');

const SKIP_WHY = "a skipped job counts as passing a required check, so only an explicit 'false' may skip it, and a failed changes job must still run it";
const condition = output => `if: >-\n      !cancelled() && (github.event_name != 'pull_request' || needs.changes.outputs.${output} != 'false')`;

test('the changes job decides the test scope for pull requests only', () => {
  const block = jobBlock(workflowText(), 'changes');
  assert.ok(block.includes('tests: ${{ steps.scope.outputs.tests }}'), 'tests output');
  assert.ok(block.includes('market_research: ${{ steps.scope.outputs.market_research }}'), 'market_research output');
  assert.ok(block.includes('git diff --name-only --no-renames "$PR_BASE...HEAD" | node pantry-flow/scripts/test-relevance.cjs >> "$GITHUB_OUTPUT"'));
  const branch = block.match(/if \[ "\$EVENT" != "pull_request" \]; then\n([\s\S]*?)\n\s*fi\n/);
  assert.ok(branch, 'an if [ "$EVENT" != "pull_request" ] branch');
  assert.ok(branch[1].includes(String.raw`printf 'tests=true\nmarket_research=true\n' >> "$GITHUB_OUTPUT"`), 'non-PR events run everything');
  assert.ok(block.includes('git diff --name-only --no-renames "$range" | node pantry-flow/scripts/android-relevance.cjs >> "$GITHUB_OUTPUT"'), 'the decide step is unchanged');
});

test('database and isolated skip only on an explicit docs-only decision', () => {
  for (const job of ['database', 'isolated']) {
    const block = jobBlock(workflowText(), job);
    assert.ok(block.includes('needs: [changes]'), `${job} needs changes`);
    assert.ok(block.includes(condition('tests')), `${job}: ${SKIP_WHY}`);
  }
});

test('market-research skips only on an explicit docs-only decision', () => {
  const block = jobBlock(workflowText(), 'market-research');
  assert.ok(block.includes('needs: [changes]'), 'market-research needs changes');
  assert.ok(block.includes(condition('market_research')), `market-research: ${SKIP_WHY}`);
});

test('fast and windows-tooling always run, and the workflow has no path filter', () => {
  const workflow = workflowText();
  for (const job of ['fast', 'windows-tooling']) assert.doesNotMatch(jobBlock(workflow, job), /^ {4}if:/m, `${job} has no condition`);
  assert.doesNotMatch(workflow, /^\s*paths(-ignore)?:/m, 'a workflow-level path filter would skip required checks');
});

// A skip of isolated must not hide files fast never runs: both discover the same node test files.
test('isolated runs the same node test files as fast', () => {
  for (const name of ['run-tests-alone.cjs', 'run-node-tests.cjs']) {
    const source = fs.readFileSync(path.join(pantryFlowRoot, 'scripts', name), 'utf8');
    assert.ok(source.includes("require('./test-files.cjs')"), `${name} uses test-files.cjs`);
    assert.match(source, /nodeTestFiles\(/, `${name} calls nodeTestFiles`);
    assert.match(source, /path\.join\([^)]*'tests'\)/, `${name} scans the tests folder`);
  }
});

const DATABASE_ENTRIES = ['scripts/run-local-db.cjs', 'scripts/check-deletion-fence.cjs', 'scripts/check-deletion-race-mutants.cjs',
  'scripts/check-rls-mutations.cjs', 'scripts/run-edge-local.cjs', 'scripts/redact-startup-log.cjs', 'scripts/e2e-fixtures.ts'];
const SOURCE_FILE = /\.(cjs|js|mjs|ts|tsx)$/;

test('every script the database job starts is a database entry', () => {
  const scripts = JSON.parse(fs.readFileSync(path.join(pantryFlowRoot, 'package.json'), 'utf8')).scripts;
  // Artifact and log paths the block names (database-tests.log) only count when they carry a source extension.
  const started = startedTokens('database', jobBlock(workflowText(), 'database'), scripts).filter(token => SOURCE_FILE.test(token));
  assert.ok(started.length > 0, 'the job starts at least one script');
  assert.deepEqual(started.filter(token => !DATABASE_ENTRIES.includes(token)), [], 'database starts scripts the docs scan does not cover; add them to DATABASE_ENTRIES');
  for (const entry of DATABASE_ENTRIES) assert.ok(fs.statSync(path.join(pantryFlowRoot, entry)).isFile(), `${entry} exists`);
  const collected = new Set(startedTokens('database', jobBlock(workflowText(), 'database'), scripts));
  for (const entry of DATABASE_ENTRIES) assert.ok(collected.has(entry), `${entry} is collected from the database job`);
});

// What a file reads from the docs allowlist (docs/, Markdown). The database job runs while a docs-only PR skips it,
// so it must read none of it.
function docsReferences(text) {
  const patterns = [
    /(['"`])\.?\.?\/?(?:\.\.\/)*docs\/[^'"`\s]*\1/g,
    /(['"])docs\1/g,
    /\breadFile(?:Sync)?\([^\n]*\.md\b[^\n]*/g,
  ];
  return patterns.flatMap(pattern => [...text.matchAll(pattern)].map(match => match[0]));
}

test('docsReferences flags docs reads and ignores usage text', () => {
  assert.ok(docsReferences("path.join(root, '..', 'docs', 'x.md')").length > 0);
  assert.ok(docsReferences("'../docs/testing/x.md'").length > 0);
  assert.ok(docsReferences("readFileSync(path.join(root, 'README.md'))").length > 0);
  assert.deepEqual(docsReferences("'usage: node scripts/check-deletion-race-mutants.cjs --allow-reset (see docs/testing/README.md)'"), []);
});

// Dot folders (.temp, .branches) and node_modules hold no code the database job runs.
function filesUnder(dir, extensions) {
  const found = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith('.') || entry.name === 'node_modules') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) found.push(...filesUnder(full, extensions));
    else if (extensions.test(entry.name)) found.push(full);
  }
  return found;
}

test('the database job reads nothing on the docs allowlist', () => {
  const reached = [...reachable(fsTree(pantryFlowRoot), DATABASE_ENTRIES)].map(rel => path.join(pantryFlowRoot, rel));
  assert.ok(reached.length > DATABASE_ENTRIES.length, 'the scan follows imports beyond the entries');
  const files = new Set([...reached, ...['tests/integration', 'supabase'].flatMap(dir => filesUnder(path.join(pantryFlowRoot, dir), /\.(ts|cjs|js|sql|toml)$/))]);
  const offenders = [];
  for (const file of files) {
    const hits = docsReferences(fs.readFileSync(file, 'utf8'));
    if (hits.length > 0) offenders.push(`${path.relative(pantryFlowRoot, file)}: ${hits.join(' | ')}`);
  }
  assert.deepEqual(offenders, [], 'the database job must not read docs, because a docs-only PR skips it');
});
