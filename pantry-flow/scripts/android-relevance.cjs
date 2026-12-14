'use strict';
// Which changes need the Android e2e job (CI starts it on its own for them), and whether a new head
// needs it again after a green run. Skipping a needed run is the costly mistake, so the decision fails safe.
// A changed file under pantry-flow/ is decided in this order (KAN-284):
//   1. the workflow and this classifier: relevant by design
//   2. outside pantry-flow/: not relevant
//   3. docs and the static exclusions (unit tests, component tests, pgTAP, build ledger), unless reached
//   4. an input area (app folders and files, supabase/, .maestro/, the lockfile): relevant, present or deleted
//   5. reached from the e2e and release entry points by imports: relevant
//   6. present under scripts/ or tests/ and not reached: not relevant
//   7. anything else (unknown path, deleted file): relevant
// If the scan itself fails, every changed non-doc file under pantry-flow/ is relevant.
// It requires node: modules only: the CI `changes` job runs it without npm ci.
//   git diff --name-only --no-renames <range> | node scripts/android-relevance.cjs   -> android=true|false
//   node scripts/android-relevance.cjs --since <green-sha> [--head H] [--base origin/main]
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

// git runs from a fixed absolute path, never a PATH lookup (Sonar S4036): the GitHub runners'
// /usr/bin/git, common Unix locations, and Git for Windows.
const GIT_CANDIDATES = ['/usr/bin/git', '/usr/local/bin/git', '/opt/homebrew/bin/git', String.raw`C:\Program Files\Git\cmd\git.exe`];
function gitExecutable(candidates = GIT_CANDIDATES) {
  const found = candidates.find(candidate => fs.existsSync(candidate));
  if (!found) throw new Error(`No git found at a fixed path (${candidates.join(', ')})`);
  return found;
}

const APP_ROOT = 'pantry-flow/';
const WORKFLOW = '.github/workflows/pantryflow-tests.yml';
const SELF = 'scripts/android-relevance.cjs';
// Copies of release-config.cjs's lists (that module loads @expo/config-plugins, unavailable without npm ci);
// a unit test pins them against it.
const APP_FOLDERS = ['app', 'components', 'hooks', 'lib', 'plugins', 'assets'];
const APP_FILES = ['app.json', 'package.json', 'babel.config.js', 'tsconfig.json', 'metro.config.js'];
// What the Android and release-manifest jobs start (through package.json scripts), relative to pantry-flow/.
const ENTRIES = ['scripts/run-local-db.cjs', 'scripts/e2e-fixtures.ts', 'scripts/build-e2e.cjs', 'scripts/run-e2e.cjs',
  'scripts/release-config.cjs', 'scripts/redact-startup-log.cjs'];
// Never reach the APK or the e2e run unless an import reaches them (paths relative to pantry-flow/).
const STATIC_NOT_RELEVANT = [
  /\.md$/,                           // docs anywhere
  /^tests\/[^/]+\.test\.cjs$/,       // node unit tests (top level only)
  /^tests\/helpers\.cjs$/,
  /^tests\/list-provider-contract\.cjs$/,
  /^tests\/components\//,            // Jest component tests
  /^release-builds\.json$/,          // the build ledger: not in APP_FILES or APP_FOLDERS, so it never reaches a build workspace
  /^supabase\/tests\//,              // pgTAP files run against the local database only (D2)
  /^eslint\.config\.cjs$/,           // the ESLint config drives the local Sonar check only; it never reaches the APK or the e2e run
];
const INPUT_AREAS = [...APP_FOLDERS.map(folder => `${folder}/`), 'supabase/', '.maestro/'];
const INPUT_FILES = [...APP_FILES, 'package-lock.json'];

const SCANNED = /\.(?:[cm]?js|tsx?|cts)$/;
const TYPE_FILE = /\.d\.[cm]?ts$/;
const RUNNER_ONLY = /\.(test|integration)\.[cm]?[jt]sx?$/;
const SUFFIXES = ['', '.ts', '.tsx', '.cjs', '.js', '.mjs', '/index.ts', '/index.js'];
const SPECIFIER = /(?:\brequire\(|\bimport\(|\bfrom\s+|\bimport\s+)\s*['"]([^'"]+)['"]/g;
const LITERAL = /['"`]([\w@./-]+\.(?:cjs|mjs|js|ts|tsx))['"`]/g;

// A Tree answers for one checkout of pantry-flow/; paths are relative to it.
function fsTree(root) {
  const abs = rel => path.join(root, ...rel.split('/'));
  return {
    has: rel => { try { return fs.statSync(abs(rel)).isFile(); } catch { return false; } },
    read: rel => fs.readFileSync(abs(rel), 'utf8'),
  };
}

function gitTree(commit, { cwd = process.cwd(), gitPath = gitExecutable() } = {}) {
  const git = (...args) => execFileSync(gitPath, args, { cwd, encoding: 'utf8', maxBuffer: 256 << 20, stdio: ['ignore', 'pipe', 'pipe'] });
  const names = new Set(git('ls-tree', '--full-tree', '-r', '-z', '--name-only', commit, APP_ROOT).split('\0').filter(Boolean).map(name => name.slice(APP_ROOT.length)));
  return { has: rel => names.has(rel), read: rel => git('show', `${commit}:${APP_ROOT}${rel}`) };
}

// The files the Android and release jobs can load, starting from ENTRIES.
function reachable(tree, entries = ENTRIES) {
  const seen = new Set();
  const queue = entries.filter(entry => tree.has(entry));
  const resolve = (dir, spec) => {
    for (const suffix of SUFFIXES) {
      const candidate = path.posix.normalize(path.posix.join(dir, spec + suffix));
      if (!candidate.startsWith('../') && !TYPE_FILE.test(candidate) && tree.has(candidate)) return candidate;
    }
    return null;
  };
  while (queue.length) {
    const file = queue.pop();
    if (seen.has(file)) continue;
    seen.add(file);
    if (!SCANNED.test(file) || TYPE_FILE.test(file)) continue;
    const text = tree.read(file);
    const dir = path.posix.dirname(file);
    for (const match of text.matchAll(SPECIFIER)) {
      if (!match[1].startsWith('.')) continue;
      const target = resolve(dir, match[1]);
      if (target) queue.push(target);
    }
    for (const match of text.matchAll(LITERAL)) {
      for (const base of [dir, '.']) {
        const target = resolve(base, match[1]);
        if (target && !RUNNER_ONLY.test(target)) queue.push(target);
      }
    }
  }
  return seen;
}

// The reason a pantry-flow file is relevant, or null (app-relative path; steps 3 to 7 of the header).
function decide(f, tree, reach, scanError) {
  if (scanError) return f.endsWith('.md') ? null : `scan failed: ${scanError.message}`;
  const reached = reach?.has(f) === true;
  if ((f.endsWith('.md') || STATIC_NOT_RELEVANT.some(pattern => pattern.test(f))) && !reached) return null;
  if (INPUT_FILES.includes(f) || INPUT_AREAS.some(area => f.startsWith(area))) return 'input';
  if (reached) return 'reached';
  if (/^(scripts|tests)\//.test(f) && tree.has(f)) return null;
  return tree.has(f) ? 'unplaced' : 'deleted';
}

function classify(files, tree) {
  const changed = [...new Set(files.filter(Boolean))];
  const reasons = [];
  const pending = [];
  for (const file of changed) {
    if (file === WORKFLOW) reasons.push({ file, reason: 'workflow' });
    else if (file === APP_ROOT + SELF) reasons.push({ file, reason: 'classifier' });
    else if (file.startsWith(APP_ROOT)) pending.push(file);
  }
  let reach = null;
  let scanError = null;
  if (pending.some(file => !file.endsWith('.md'))) {
    try { reach = reachable(tree); } catch (error) { scanError = error; }
  }
  for (const file of pending) {
    const reason = decide(file.slice(APP_ROOT.length), tree, reach, scanError);
    if (reason) reasons.push({ file, reason });
  }
  const order = new Map(changed.map((file, index) => [file, index]));
  reasons.sort((a, b) => order.get(a.file) - order.get(b.file));
  return { relevant: reasons.length > 0, files: reasons.map(reason => reason.file), reasons };
}

let liveTree = null;
function defaultTree() { liveTree ??= fsTree(path.join(__dirname, '..')); return liveTree; }

function isRelevant(file, tree = defaultTree()) { return classify([file], tree).relevant; }

function androidRelevant(files, tree = defaultTree()) {
  const result = classify(files, tree);
  return { relevant: result.relevant, files: result.files };
}

// After a green run on `green`: the files the branch itself changed (against where it left `base`)
// at either commit, limited to relevant ones, whose content differs between the two. Files that only
// main changed are left out: main's own Android run checks them. A file both changed counts.
// --no-renames lists the source of a move as a deletion, so a route moved out of app/ stays visible.
function rerunNeeded({ green, head = 'HEAD', base = 'origin/main', cwd = process.cwd(), makeTree = gitTree }) {
  const gitPath = gitExecutable();
  const git = (...args) => execFileSync(gitPath, args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  const own = commit => git('diff', '--name-only', '--no-renames', git('merge-base', commit, base), commit).split('\n').filter(Boolean);
  const blob = (commit, file) => { try { return git('rev-parse', `${commit}:${file}`); } catch { return null; } };
  const names = [...new Set([...own(green), ...own(head)])];
  const greenTree = makeTree(green, { cwd, gitPath });
  const headTree = makeTree(head, { cwd, gitPath });
  // One classify call per tree: reachable() runs once per tree, not once per file (about 2 s each on a git tree).
  const relevantAtGreen = new Set(classify(names, greenTree).files);
  const relevantAtHead = new Set(classify(names, headTree).files);
  const candidates = names.filter(file => relevantAtGreen.has(file) || relevantAtHead.has(file))
    .sort((a, b) => a.localeCompare(b));
  const files = candidates.filter(file => blob(green, file) !== blob(head, file));
  return { needed: files.length > 0, files };
}

module.exports = {
  androidRelevant, rerunNeeded, isRelevant, gitExecutable, GIT_CANDIDATES,
  classify, reachable, fsTree, gitTree,
  WORKFLOW, SELF, APP_FOLDERS, APP_FILES, ENTRIES, STATIC_NOT_RELEVANT,
};

if (require.main === module) {
  const args = process.argv.slice(2);
  const option = name => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
  if (option('--since')) {
    const result = rerunNeeded({ green: option('--since'), head: option('--head'), base: option('--base') });
    console.log(result.needed ? `Android run needed again: yes, the branch's own changes differ in:\n  ${result.files.join('\n  ')}` : 'Android run needed again: no');
    process.exit(0);
  }
  let input = '';
  process.stdin.on('data', chunk => { input += chunk; });
  process.stdin.on('end', () => {
    const result = classify(input.split(/\r?\n/), defaultTree());
    if (result.files.length) console.error(`Android-relevant: ${result.reasons.map(r => `${r.file} (${r.reason})`).join(', ')}`);
    process.stdout.write(`android=${result.relevant}\n`);
  });
}
