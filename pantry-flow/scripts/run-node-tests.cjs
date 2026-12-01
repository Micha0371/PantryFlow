'use strict';
// Runs tests/*.test.cjs in random order. Extra node options are passed on, for example
// `npm test -- --test-concurrency=2` on a machine with little memory.
const { spawnSync } = require('node:child_process');
const path = require('node:path');
const { nodeTestFiles } = require('./test-files.cjs');
const { NODE_TEST_TIMEOUT_MS } = require('./test-timeouts.cjs');

function nodeTestArgs(files, extra) {
  return ['--test', '--test-randomize', `--test-timeout=${NODE_TEST_TIMEOUT_MS}`, ...extra, ...files];
}

function main() {
  const root = path.join(__dirname, '..');
  const files = nodeTestFiles(path.join(root, 'tests')).map(f => path.join('tests', f));
  const run = spawnSync(process.execPath, nodeTestArgs(files, process.argv.slice(2)), { cwd: root, stdio: 'inherit' });
  if (run.error) throw run.error;
  process.exitCode = run.status ?? 1;
}

module.exports = { nodeTestArgs };
if (require.main === module) {
  try { main(); } catch (error) { console.error(error.message); process.exitCode = 1; }
}
