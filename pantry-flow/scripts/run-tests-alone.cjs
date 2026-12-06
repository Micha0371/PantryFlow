'use strict';
// Every selectable top-level test runs in a separate process. Duplicate titles are rejected:
// selecting either by name would otherwise execute both and conceal dependencies between them.
const { spawnSync } = require('node:child_process');
const path = require('node:path');
const { nodeTestFiles } = require('./test-files.cjs');
const { NODE_TEST_TIMEOUT_MS } = require('./test-timeouts.cjs');
const CHILD_PROCESS_TIMEOUT_MS = NODE_TEST_TIMEOUT_MS + 5000;
// Discovery executes the whole file, so allow a separate bounded aggregate budget.
const DISCOVERY_PROCESS_TIMEOUT_MS = 5 * NODE_TEST_TIMEOUT_MS;
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

function unescapeXml(text) {
  return text.replace(/&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g, (_, e) => {
    if (e[0] !== '#') return ENTITIES[e];
    return String.fromCodePoint(e[1] === 'x' ? Number.parseInt(e.slice(2), 16) : Number.parseInt(e.slice(1), 10));
  });
}
function escapeName(name) {
  return name.replace(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`);
}
function uniqueNames(names) {
  const seen = new Set(), duplicates = new Set();
  for (const name of names) {
    if (seen.has(name)) duplicates.add(name);
    seen.add(name);
  }
  if (duplicates.size) throw new Error('Duplicate selectable top-level test names: ' + [...duplicates].map(name => JSON.stringify(name)).join(', '));
  return names;
}
// Direct children of <testsuites> only. Nested testcases belong to their suite's selection.
function topLevelNames(junitXml) {
  const tag = /<(\/?)(testsuite|testcase)\b((?:[^>"]|"[^"]*")*?)(\/?)>/g;
  const names = [];
  let depth = 0;
  let match;
  while ((match = tag.exec(junitXml))) {
    const [, closing, , attrs, selfClosing] = match;
    if (closing) { depth--; continue; }
    if (depth === 0) {
      const name = /^\s*name="([^"]*)"/.exec(attrs);
      if (name) names.push(unescapeXml(name[1]));
    }
    if (!selfClosing) depth++;
  }
  return uniqueNames(names);
}
function matchedName(junitXml, name) {
  return topLevelNames(junitXml).includes(name);
}
function childFailure(child) {
  if (child.error?.code === 'ETIMEDOUT') return 'Child process watchdog expired';
  if (child.error) return 'Child process could not start: ' + child.error.code;
  if (child.signal) return 'Child process terminated by signal ' + child.signal;
  return null;
}
function detail(child) {
  const xml = child.stdout || '';
  const texts = [...xml.matchAll(/<failure\b[^>]*>([\s\S]*?)<\/failure>/g)].map(m => unescapeXml(m[1]));
  const raw = texts.length ? texts.join('\n') : `${xml}\n${child.stderr || ''}`;
  const lines = raw.split(/\r?\n/).filter(l => l.trim() !== '');
  const diagnostic = childFailure(child);
  return [diagnostic, ...lines.slice(-40)].filter(Boolean).map(l => `      ${l}`).join('\n');
}
function runNode(args, { processTimeoutMs = CHILD_PROCESS_TIMEOUT_MS } = {}) {
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  // This launcher already provides process isolation. Avoid a second worker process, so the
  // outer watchdog terminates the actual test process rather than leaving a grandchild alive.
  return spawnSync(process.execPath, ['--test', '--experimental-test-isolation=none', `--test-timeout=${NODE_TEST_TIMEOUT_MS}`, ...args], {
    encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, timeout: processTimeoutMs, killSignal: 'SIGKILL', env,
  });
}
function checkFile(file, run = runNode) {
  const failures = [];
  const listing = run(['--test-reporter=junit', file], { processTimeoutMs: DISCOVERY_PROCESS_TIMEOUT_MS });
  if (listing.status !== 0 || childFailure(listing)) {
    return { runs: 0, failures: [`${file} :: (whole file fails before running tests alone)\n${detail(listing)}`] };
  }
  let names;
  try { names = topLevelNames(listing.stdout).filter(name => name !== file); }
  catch (error) { return { runs: 0, failures: [`${file} :: ${error.message}`] }; }
  if (names.length === 0) failures.push(`${file} :: (no top-level tests found)`);
  for (const name of names) {
    const alone = run(['--test-reporter=junit', '--test-name-pattern', `^${escapeName(name)}$`, file]);
    if (alone.status !== 0 || childFailure(alone)) failures.push(`${file} :: ${name}\n${detail(alone)}`);
    else if (!matchedName(alone.stdout, name)) failures.push(`${file} :: ${name} (matched no test)`);
  }
  return { runs: names.length, failures };
}
function main() {
  const dir = path.join(__dirname, '..', 'tests');
  const files = nodeTestFiles(dir);
  const failures = [];
  let runs = 0;
  for (const file of files) {
    const result = checkFile(path.join('tests', file));
    failures.push(...result.failures);
    runs += result.runs;
  }
  console.log(`test:isolated ran ${runs} top-level tests alone across ${files.length} files`);
  if (failures.length) {
    console.error('Failed when run alone:');
    for (const failure of failures) console.error(`  ${failure}`);
    process.exitCode = 1;
  }
}
if (require.main === module) {
  try { main(); } catch (error) { console.error(error.message); process.exitCode = 1; }
}
module.exports = { escapeName, topLevelNames, matchedName, runNode, checkFile, childFailure };
