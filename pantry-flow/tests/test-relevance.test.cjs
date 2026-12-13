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
