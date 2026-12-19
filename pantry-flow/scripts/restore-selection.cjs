'use strict';
// Which user accounts a restored database copy must have their deletion re-applied or keep blocked (deletion spec section 7
// "Restore procedure", step 2). Pure logic over ledger records as kept by scripts/e2e-ledger-sink.cjs
// ({ at, key, kind, user, request }), plus a small operator CLI. No network, no database, no credentials.
//   node scripts/restore-selection.cjs --ledger <file.jsonl> --recovery-point <ISO 8601 with offset or Z>
const fs = require('node:fs');

const DAY_MS = 24 * 3600 * 1000;
const KINDS = new Set(['intent', 'committed', 'not_committed', 'account_deleted']);
const USAGE = 'usage: restore-selection.cjs --ledger <file.jsonl> --recovery-point <ISO 8601 with offset or Z>';

function validate(record, index) {
  const ok = record !== null && typeof record === 'object'
    && KINDS.has(record.kind)
    && typeof record.user === 'string'
    && Number.isFinite(record.at)
    && (record.kind === 'account_deleted' || (typeof record.request === 'string' && record.request !== ''));
  if (!ok) throw new TypeError(`invalid ledger record ${index}`);
}

const sortedList = set => [...set].sort();

// Pure: { deleted, unresolved, selected } (sorted user ids) for the ledger `records` and the restore's recovery point (ms).
function selectForRestore(records, recoveryPointMs) {
  if (!Array.isArray(records)) throw new TypeError('records must be an array');
  if (typeof recoveryPointMs !== 'number' || !Number.isFinite(recoveryPointMs)) throw new TypeError('recoveryPointMs must be a finite number');
  const windowStart = recoveryPointMs - DAY_MS;
  const deleted = new Set();
  const accountDeleted = new Set();
  const resolved = new Set(); // user + generation with a committed or not_committed record
  const intents = []; // [user, generation]
  const pair = (user, request) => JSON.stringify([user, request]);
  records.forEach((record, index) => {
    validate(record, index);
    const { kind, user, request, at } = record;
    if (kind === 'account_deleted') accountDeleted.add(user);
    if ((kind === 'account_deleted' || kind === 'committed') && at >= windowStart) deleted.add(user);
    if (kind === 'intent') intents.push([user, request]);
    if (kind === 'committed' || kind === 'not_committed') resolved.add(pair(user, request));
  });
  const unresolved = new Set();
  for (const [user, request] of intents) {
    if (!resolved.has(pair(user, request)) && !accountDeleted.has(user)) unresolved.add(user);
  }
  return { deleted: sortedList(deleted), unresolved: sortedList(unresolved), selected: sortedList(new Set([...deleted, ...unresolved])) };
}

function parseArgs(argv) {
  const values = {};
  for (let i = 0; i < argv.length; i += 2) {
    const flag = argv[i];
    if ((flag !== '--ledger' && flag !== '--recovery-point') || i + 1 >= argv.length || flag in values) return null;
    values[flag] = argv[i + 1];
  }
  return values['--ledger'] && values['--recovery-point'] ? values : null;
}

const ISO_WITH_ZONE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;

function main(argv = process.argv.slice(2)) {
  try {
    const args = parseArgs(argv);
    if (!args || !ISO_WITH_ZONE.test(args['--recovery-point'])) throw new TypeError('usage');
    const recoveryPointMs = Date.parse(args['--recovery-point']);
    const lines = fs.readFileSync(args['--ledger'], 'utf8').split(/\r?\n/).filter(line => line.trim() !== '');
    const result = selectForRestore(lines.map(line => JSON.parse(line)), recoveryPointMs);
    process.stdout.write(`${JSON.stringify({ ...result, recoveryPoint: new Date(recoveryPointMs).toISOString() })}\n`);
    return 0;
  } catch {
    process.stderr.write(`${USAGE}\n`);
    return 2;
  }
}

module.exports = { selectForRestore, DAY_MS };

if (require.main === module) process.exitCode = main();
