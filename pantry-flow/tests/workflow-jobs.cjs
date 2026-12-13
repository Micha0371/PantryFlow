// Shared by the workflow guard tests: read the CI workflow, cut out one job, and list the files a job starts.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const pantryFlowRoot = path.join(__dirname, '..');

const workflowText = () => fs.readFileSync(path.join(pantryFlowRoot, '..', '.github/workflows/pantryflow-tests.yml'), 'utf8').replaceAll('\r\n', '\n');

function jobBlock(workflow, name) {
  const start = workflow.indexOf(`\n  ${name}:\n`);
  assert.ok(start >= 0, `the ${name} job exists`);
  const rest = workflow.slice(start + 1);
  const next = rest.slice(1).search(/^ {2}[a-z][\w-]*:$/m);
  return next >= 0 ? rest.slice(0, next + 1) : rest;
}

// A token names a file when it exists under pantry-flow/, either as written (working-directory: pantry-flow)
// or after stripping a leading pantry-flow/ (a step run from the repo root). Returns app-relative paths.
const fileTokens = text => text.split(/\s+/)
  .map(token => token.replace(/^["']+|["']+$/g, '').replace(/[;)]+$/, '').replace(/^["']+|["']+$/g, ''))
  .filter(token => token && !token.startsWith('/') && !token.includes('..'))
  .map(token => (token.startsWith('pantry-flow/') ? [token, token.slice('pantry-flow/'.length)] : [token]).find(rel => {
    try { return fs.statSync(path.join(pantryFlowRoot, rel)).isFile(); } catch { return false; }
  }))
  .filter(Boolean);

// The files a job starts, directly or through the npm scripts it calls.
function startedTokens(job, block, scripts) {
  const texts = [block];
  for (const name of [...block.matchAll(/npm run ([\w:.-]+)/g)].map(match => match[1])) {
    assert.ok(scripts[name], `${job}: npm run ${name} resolves in package.json`);
    const resolved = scripts[name];
    if (fileTokens(resolved).length === 0) assert.match(resolved, /^supabase /, `${job}: npm run ${name} starts a file or supabase`);
    texts.push(resolved);
  }
  return fileTokens(texts.join('\n'));
}

module.exports = { pantryFlowRoot, workflowText, jobBlock, fileTokens, startedTokens };
