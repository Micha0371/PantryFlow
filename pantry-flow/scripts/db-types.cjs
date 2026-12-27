'use strict';
const path = require('node:path');
const fs = require('node:fs');
const { spawnSync } = require('node:child_process');
const defaultRoot = path.resolve(__dirname, '..');

// CLI 3 targets the local stack by default; never add a hosted flag (--remote, --linked, --db-url).
const GEN_ARGS = Object.freeze(['gen', 'types', 'typescript', '--schema', 'public']);
const TYPES_PATH = 'lib/database.types.ts';

const lf = text => text.replace(/\r\n/g, '\n');

// stderr is piped and dropped: it may carry connection details. The reason is a fixed phrase, never child output.
function generate({ spawn = spawnSync, root = defaultRoot } = {}) {
  const cli = path.join(root, 'node_modules/supabase/dist/supabase.js');
  const result = spawn(process.execPath, [cli, ...GEN_ARGS], { cwd: root, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] });
  if (result.error) return { ok: false, reason: 'the Supabase CLI could not be started' };
  if (result.status !== 0) return { ok: false, reason: 'type generation failed; is the local stack running (npm run db:start)?' };
  const text = typeof result.stdout === 'string' ? result.stdout : '';
  if (!text.includes('export type Database')) return { ok: false, reason: 'the generated output holds no Database type' };
  return { ok: true, text };
}

function compareTypes(committed, generated) {
  const a = lf(committed).split('\n');
  const b = lf(generated).split('\n');
  const length = Math.max(a.length, b.length);
  for (let i = 0; i < length; i += 1) {
    if (a[i] !== b[i]) return { match: false, firstDiffLine: i + 1 };
  }
  return { match: true, firstDiffLine: null };
}

function main(argv, { spawn, root = defaultRoot, log = console.error } = {}) {
  const command = argv[0];
  if (!['write', 'check'].includes(command) || argv.length !== 1) {
    log('Expected write or check');
    return 2;
  }
  const generated = generate({ spawn, root });
  if (!generated.ok) {
    log(`could not check the database types: ${generated.reason}`);
    return 2;
  }
  const file = path.join(root, TYPES_PATH);
  if (command === 'write') {
    fs.writeFileSync(file, generated.text, 'utf8');
    return 0;
  }
  let committed;
  try { committed = fs.readFileSync(file, 'utf8'); } catch {
    log('could not check the database types: lib/database.types.ts is missing; run npm run db:types');
    return 2;
  }
  const { match, firstDiffLine } = compareTypes(committed, generated.text);
  if (match) return 0;
  log(`database types differ from the schema at line ${firstDiffLine}; run npm run db:types and commit lib/database.types.ts`);
  return 1;
}

module.exports = { GEN_ARGS, TYPES_PATH, generate, compareTypes, main };
if (require.main === module) {
  try { process.exitCode = main(process.argv.slice(2)); } catch {
    // An exception may carry process/environment details; never print it.
    console.error('could not check the database types: unexpected error');
    process.exitCode = 2;
  }
}
