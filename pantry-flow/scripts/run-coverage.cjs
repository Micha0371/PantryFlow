'use strict';
// npm run test:coverage: runs the node suite under c8 and the Jest suite with coverage, then lists the lines
// that neither layer executed. No threshold, by design (KAN-283); percentages are not test effectiveness.
// Exit code is non-zero only for a failed test or a failed self-check (empty or incomplete report).
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { NODE_GLOBS, JEST_GLOBS, scopeFiles } = require('./coverage-scope.cjs');

function toKey(file, root) {
  let key = file.trim().replaceAll('\\', '/');
  const base = path.resolve(root).replaceAll('\\', '/');
  if (key.toLowerCase().startsWith(`${base.toLowerCase()}/`)) key = key.slice(base.length + 1);
  return key;
}

function entryFor(map, key) {
  if (!map.has(key)) map.set(key, { lines: new Map(), branches: new Map() });
  return map.get(key);
}

function addBranch(entry, parts) {
  const line = Number(parts[0]);
  const slot = entry.branches.get(line) ?? { total: 0, missed: 0 };
  slot.total += 1;
  if (parts[3] === '-' || Number(parts[3]) === 0) slot.missed += 1;
  entry.branches.set(line, slot);
}

function addDa(entry, parts) {
  const line = Number(parts[0]);
  entry.lines.set(line, (entry.lines.get(line) ?? 0) + Number(parts[1]));
}

function parseLcov(text, root) {
  const result = new Map();
  let entry = null;
  for (const raw of text.split(/\r?\n/)) {
    if (raw.startsWith('SF:')) entry = entryFor(result, toKey(raw.slice(3), root));
    else if (raw === 'end_of_record') entry = null;
    else if (entry && raw.startsWith('DA:')) addDa(entry, raw.slice(3).split(','));
    else if (entry && raw.startsWith('BRDA:')) addBranch(entry, raw.slice(5).split(','));
  }
  return result;
}

function missedLines(nodeEntry, jestEntry) {
  const lines = [];
  for (const [line, count] of nodeEntry.lines) {
    if (count === 0 && (!jestEntry || jestEntry.lines.get(line) === 0)) lines.push(line);
  }
  return lines;
}

function branchMissedByBoth(line, slot, jestEntry) {
  if (slot.missed === 0) return false;
  if (!jestEntry) return true;
  if (jestEntry.lines.get(line) === 0) return true;
  return (jestEntry.branches.get(line)?.missed ?? 0) > 0;
}

function missedBranchLines(nodeEntry, jestEntry) {
  const lines = [];
  for (const [line, slot] of nodeEntry.branches) {
    if (branchMissedByBoth(line, slot, jestEntry)) lines.push(line);
  }
  return lines;
}

function missedByBoth(node, jest) {
  const rows = [];
  for (const file of [...node.keys()].sort((a, b) => a.localeCompare(b))) {
    const jestEntry = jest.get(file);
    const lines = missedLines(node.get(file), jestEntry).sort((a, b) => a - b);
    const branchLines = missedBranchLines(node.get(file), jestEntry).sort((a, b) => a - b);
    if (lines.length > 0 || branchLines.length > 0) rows.push({ file, lines, branchLines });
  }
  return rows;
}

function ranges(numbers) {
  const parts = [];
  let i = 0;
  while (i < numbers.length) {
    let end = i;
    while (numbers[end + 1] === numbers[end] + 1) end++;
    parts.push(end > i ? `${numbers[i]}-${numbers[end]}` : String(numbers[i]));
    i = end + 1;
  }
  return parts.join(',');
}

function formatMissed(rows) {
  const header = [
    '# Lines and branches that neither the node layer nor the Jest layer executed.',
    '# This is a list of code no test ran. It does not measure whether the tests that ran check anything,',
    '# and it does not cover native code, Edge Function runtime behaviour or files outside the measured globs.',
  ];
  const body = rows.map(r => `${r.file} | lines ${ranges(r.lines)} | branch lines ${ranges(r.branchLines)}`);
  return `${[...header, ...body].join('\n')}\n`;
}

function selfCheck(layer, coverage, expected) {
  const problems = [];
  for (const file of expected) {
    if (!coverage.has(file)) problems.push(`${layer}: ${file} is missing from the report`);
  }
  const wanted = new Set(expected);
  for (const file of coverage.keys()) {
    if (!wanted.has(file)) problems.push(`${layer}: ${file} is in the report but not expected`);
  }
  const executed = [...coverage.values()].some(e => [...e.lines.values()].some(count => count > 0));
  if (!executed) problems.push(`${layer}: no measured file has an executed line`);
  return problems;
}

function c8Args(extra) {
  const args = [require.resolve('c8/bin/c8.js'), '--all', '--src', '.'];
  for (const glob of NODE_GLOBS) args.push('--include', glob);
  args.push(
    '--extension', '.ts', '--extension', '.tsx', '--exclude-after-remap',
    '--reporter', 'text-summary', '--reporter', 'html', '--reporter', 'lcovonly',
    '--report-dir', 'coverage/node', '--temp-directory', 'coverage/.tmp',
    process.execPath, 'scripts/run-node-tests.cjs', ...extra,
  );
  return args;
}

function jestArgs() {
  return [
    require.resolve('jest/bin/jest'), '--runInBand', '--randomize', '--showSeed', '--coverage',
    ...JEST_GLOBS.map(glob => `--collectCoverageFrom=${glob}`),
    '--coverageDirectory=coverage/jest',
    '--coverageReporters=text-summary', '--coverageReporters=html', '--coverageReporters=lcovonly',
  ];
}

function exitCode(layerStatuses, problems) {
  return layerStatuses.some(status => status !== 0) || problems.length > 0 ? 1 : 0;
}

function readLayer(layer, root, dir, expected, problems) {
  const file = path.join(root, 'coverage', dir, 'lcov.info');
  if (!fs.existsSync(file)) {
    problems.push(`${layer}: no lcov.info written`);
    return new Map();
  }
  const coverage = parseLcov(fs.readFileSync(file, 'utf8'), root);
  problems.push(...selfCheck(layer, coverage, expected));
  return coverage;
}

function runLayer(root, args) {
  const run = spawnSync(process.execPath, args, { cwd: root, stdio: 'inherit' });
  if (run.error) throw run.error;
  return run.status ?? 1;
}

function main() {
  const root = path.join(__dirname, '..');
  const coverageDir = path.join(root, 'coverage');
  fs.rmSync(coverageDir, { recursive: true, force: true });
  const statuses = [runLayer(root, c8Args(process.argv.slice(2))), runLayer(root, jestArgs())];
  const problems = [];
  const node = readLayer('node', root, 'node', scopeFiles(root, NODE_GLOBS), problems);
  const jest = readLayer('jest', root, 'jest', scopeFiles(root, JEST_GLOBS), problems);
  const missedFile = path.join(coverageDir, 'missed-by-both.txt');
  fs.mkdirSync(coverageDir, { recursive: true });
  fs.writeFileSync(missedFile, formatMissed(missedByBoth(node, jest)));
  fs.rmSync(path.join(coverageDir, '.tmp'), { recursive: true, force: true });
  console.log(`\nReports: ${path.join(coverageDir, 'node', 'index.html')}, ${path.join(coverageDir, 'jest', 'index.html')}`);
  console.log(`Missed by both layers: ${missedFile}`);
  for (const problem of problems) console.error(`PROBLEM: ${problem}`);
  process.exitCode = exitCode(statuses, problems);
}

module.exports = { parseLcov, missedByBoth, formatMissed, selfCheck, c8Args, jestArgs, exitCode };
if (require.main === module) {
  try { main(); } catch (error) { console.error(error.message); process.exitCode = 1; }
}
