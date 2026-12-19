'use strict';
// Which user accounts a restored database copy must have their deletion re-applied or keep blocked (deletion spec section 7
// "Restore procedure", step 2). Pure logic over ledger records as kept by scripts/e2e-ledger-sink.cjs
// ({ at, key, kind, user, request }), plus a small operator CLI. No network, no database, no credentials.
//   node scripts/restore-selection.cjs --ledger <file.jsonl> --recovery-point <ISO 8601 with offset or Z> [--format json|containment] [--allow-empty]
// Ledger records carry `at` as milliseconds since the Unix epoch (a number), one JSON object per line.
const fs = require('node:fs');

const DAY_MS = 24 * 3600 * 1000;
const KINDS = new Set(['intent', 'committed', 'not_committed', 'account_deleted']);
const USAGE = 'usage: restore-selection.cjs --ledger <file.jsonl> --recovery-point <ISO 8601 with offset or Z> [--format json|containment] [--allow-empty] (ledger "at" is milliseconds since the epoch)';

function validate(record, index) {
  const ok = record !== null && typeof record === 'object'
    && KINDS.has(record.kind)
    && typeof record.user === 'string' && record.user !== ''
    && Number.isFinite(record.at)
    && (record.kind === 'account_deleted' || (typeof record.request === 'string' && record.request !== ''));
  if (!ok) throw new TypeError(`invalid ledger record ${index}`);
}

// Code-unit order, the same as the default sort of strings, stated explicitly.
const byCodeUnit = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const sortedList = set => [...set].sort(byCodeUnit);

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

const VALUE_FLAGS = new Set(['--ledger', '--recovery-point', '--format']);

// { '--ledger', '--recovery-point', '--format', '--allow-empty' } or null on a malformed command line.
function parseArgs(argv) {
  const values = {};
  for (let i = 0; i < argv.length; i += 1) {
    const flag = argv[i];
    if (flag in values) return null;
    if (flag === '--allow-empty') values[flag] = true;
    else if (VALUE_FLAGS.has(flag) && i + 1 < argv.length) { values[flag] = argv[i + 1]; i += 1; } else return null;
  }
  if (!values['--ledger'] || !values['--recovery-point']) return null;
  if (values['--format'] !== undefined && !['json', 'containment'].includes(values['--format'])) return null;
  return values;
}

const ISO_WITH_ZONE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;

// Milliseconds for an ISO 8601 time with a zone, or null when the text is not one or names a day or time that does not
// exist (Date.parse would roll 2026-02-31 over to March).
function parseRecoveryPoint(text) {
  const match = ISO_WITH_ZONE.exec(text);
  if (!match) return null;
  const [year, month, day, hour, minute, second] = match.slice(1, 7).map(value => Number(value ?? 0));
  const calendar = new Date(Date.UTC(year, month - 1, day, hour, minute, second));
  const same = calendar.getUTCFullYear() === year && calendar.getUTCMonth() === month - 1 && calendar.getUTCDate() === day
    && calendar.getUTCHours() === hour && calendar.getUTCMinutes() === minute && calendar.getUTCSeconds() === second;
  const ms = Date.parse(text);
  return same && Number.isFinite(ms) ? ms : null;
}

// The selected users as a psql array literal for the containment step (-v selected='{uuid,uuid}'). A user that is not
// a lower-case UUID is refused: the value goes into a shell command line and a SQL cast.
const UUID_SHAPE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
function containmentLiteral(selected) {
  if (!selected.every(user => UUID_SHAPE.test(user))) throw new TypeError('a selected user is not a lower-case UUID');
  return `{${selected.join(',')}}`;
}

class CliError extends Error {}

function readRecords(file) {
  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch { throw new CliError('cannot read the ledger file'); }
  const lines = text.split(/\r?\n/).filter(line => line.trim() !== '');
  return lines.map((line, index) => {
    try { return JSON.parse(line); } catch { throw new CliError(`ledger line ${index + 1} is not valid JSON`); }
  });
}

// Exit 0 with the result on stdout; exit 2 with one fixed line on stderr. No message carries a ledger value.
function main(argv = process.argv.slice(2)) {
  try {
    const args = parseArgs(argv);
    if (!args) throw new CliError(USAGE);
    const recoveryPointMs = parseRecoveryPoint(args['--recovery-point']);
    if (recoveryPointMs === null) throw new CliError('the recovery point is not a real ISO 8601 time with an offset or Z');
    const records = readRecords(args['--ledger']);
    if (records.length === 0 && !args['--allow-empty']) {
      throw new CliError('the ledger has no records (a truncated or wrong file?); pass --allow-empty only if the ledger is truly empty');
    }
    const result = selectForRestore(records, recoveryPointMs);
    if (args['--format'] === 'containment') process.stdout.write(`${containmentLiteral(result.selected)}\n`);
    else process.stdout.write(`${JSON.stringify({ ...result, recoveryPoint: new Date(recoveryPointMs).toISOString() })}\n`);
    return 0;
  } catch (error) {
    // TypeError messages come from validate() and name a record index only; CliError messages are fixed text.
    const known = error instanceof CliError || error instanceof TypeError;
    process.stderr.write(`${known ? error.message : 'unexpected error'}\n`);
    return 2;
  }
}

module.exports = { selectForRestore, parseRecoveryPoint, parseArgs, containmentLiteral, DAY_MS };

if (require.main === module) process.exitCode = main();
