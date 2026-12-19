'use strict';
// Pure helpers of the KAN-67 migration rehearsal (no Docker, no files, no CLI). Kept apart so the
// unit tests can cover them without a stack.

const PROJECT_ID = 'pantryflow-kan67';
const API_URL = 'http://127.0.0.1:55421';
const DB_PORT = 55422;
const DB_CONTAINER = `supabase_db_${PROJECT_ID}`;
const PORT_SHIFT = [['54321', '55421'], ['54322', '55422'], ['54320', '55420'], ['54324', '55424']];

// The KAN-29 reviewed hosted-only helpers; they never exist locally and are ignored when present.
const HOSTED_ALLOWLIST = Object.freeze({
  routines: [{ name: 'rls_auto_enable', arguments: '' }],
  event_triggers: [{ name: 'ensure_rls' }],
});

// The repo config with the project id and every port moved to the 554xx range.
function rehearsalConfig(repoConfigText) {
  if (!/^project_id\s*=\s*"[^"]*"/mu.test(repoConfigText)) throw new Error('config has no project_id line');
  let text = repoConfigText.replace(/^project_id\s*=\s*"[^"]*"/mu, `project_id = "${PROJECT_ID}"`);
  text = text.replaceAll(/^(\s*(?:\w*port)\s*=\s*)(\d+)(\s*(?:#.*)?)$/gmu, (line, head, port, tail) => {
    const moved = PORT_SHIFT.find(([from]) => from === port);
    if (moved) return `${head}${moved[1]}${tail}`;
    if (/^543\d\d$/u.test(port)) throw new Error(`config port ${port} has no 554xx mapping`);
    return line;
  });
  if (/\b543\d\d\b/u.test(text)) throw new Error('config still names a 543xx port');
  return text;
}

// Throws unless the status names the rehearsal stack; never echoes a key or any other value.
function assertRehearsalStatus(status) {
  if (!status || typeof status !== 'object') throw new Error('status is not an object');
  if (status.API_URL !== API_URL) throw new Error('status API_URL is not the rehearsal stack');
  if (typeof status.DB_URL === 'string' && !status.DB_URL.includes(`:${DB_PORT}/`)) {
    throw new Error('status DB_URL is not the rehearsal stack');
  }
  if (typeof status.SECRET_KEY !== 'string' && typeof status.SERVICE_ROLE_KEY !== 'string') {
    throw new Error('status carries no service key');
  }
  return status;
}

function assertRehearsalContainer(name) {
  if (name !== DB_CONTAINER) throw new Error('not the rehearsal database container');
  return name;
}

const USAGE = 'usage: node scripts/rehearse-migrations.cjs --reference | --upgrade | --restore | --all [--restore-method data-only|full-dump]';
const RESTORE_METHODS = ['data-only', 'full-dump'];
function parseArgs(argv) {
  if (!argv.length || !['--reference', '--upgrade', '--restore', '--all'].includes(argv[0])) throw new Error(USAGE);
  const mode = argv[0].slice(2);
  const rest = argv.slice(1);
  if (!rest.length) return ['restore', 'all'].includes(mode) ? { mode, restoreMethod: 'data-only' } : { mode };
  if (rest.length !== 2 || rest[0] !== '--restore-method' || !RESTORE_METHODS.includes(rest[1]) || !['restore', 'all'].includes(mode)) throw new Error(USAGE);
  return { mode, restoreMethod: rest[1] };
}

// Code-unit order, the same as the default sort of strings, stated explicitly.
const byCodeUnit = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

// Canonical JSON text: keys sorted, so equal documents compare equal whatever the key order.
function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort(byCodeUnit).map(key => `${JSON.stringify(key)}:${canonical(value[key])}`).join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

function withoutHosted(doc) {
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) return doc;
  const copy = { ...doc };
  for (const [key, entries] of Object.entries(HOSTED_ALLOWLIST)) {
    if (!Array.isArray(copy[key])) continue;
    const kept = copy[key].filter(item => !entries.some(allowed => Object.entries(allowed).every(([field, value]) => item?.[field] === value)));
    // The catalog SQL aggregates an empty list to null; a filtered-empty list compares like that.
    copy[key] = kept.length || !copy[key].length ? kept : null;
  }
  return copy;
}

function identity(entry, index) {
  if (!entry || typeof entry !== 'object') return `#${index}`;
  const parts = ['schema', 'table', 'role', 'column', 'privilege', 'name'].filter(field => entry[field] !== undefined).map(field => String(entry[field]));
  if (!parts.length) return `#${index}`;
  return entry.arguments === undefined ? parts.join('.') : `${parts.join('.')}(${entry.arguments})`;
}

function keyed(list) {
  const map = new Map();
  list.forEach((entry, index) => {
    let key = identity(entry, index);
    for (let n = 2; map.has(key); n += 1) key = `${identity(entry, index)}~${n}`;
    map.set(key, entry);
  });
  return map;
}

function diffKeys(left, right, path, out) {
  if (canonical(left) === canonical(right)) return;
  if (Array.isArray(left) && Array.isArray(right)) {
    const a = keyed(left);
    const b = keyed(right);
    for (const key of new Set([...a.keys(), ...b.keys()])) {
      if (a.has(key) && b.has(key)) diffKeys(a.get(key), b.get(key), `${path}[${key}]`, out);
      else out.push(`${path}[${key}]`);
    }
  } else if (left && right && typeof left === 'object' && typeof right === 'object' && !Array.isArray(left) && !Array.isArray(right)) {
    for (const key of new Set([...Object.keys(left), ...Object.keys(right)])) diffKeys(left[key], right[key], path ? `${path}.${key}` : key, out);
  } else out.push(path || '(root)');
}

// Compares two catalog or inventory documents. Reports the differing keys, never their values.
function compareSnapshots(left, right) {
  const differing = [];
  diffKeys(withoutHosted(left), withoutHosted(right), '', differing);
  return { equal: differing.length === 0, differing };
}

// The columns that join the fingerprint, with the step that adds each (compare like with like).
const FINGERPRINT_TABLES = [
  { table: 'auth.users', since: 0, key: 'id', columns: [['id', 0], ['(banned_until IS NULL)', 0]] },
  { table: 'public.profiles', since: 1, key: 'id', columns: [['id', 1], ['name', 1], ['language', 1], ['is_premium', 1]] },
  { table: 'public.pantry_households', since: 1, key: 'id', columns: [['id', 1], ['name', 1], ['owner_id', 1]] },
  { table: 'public.pantry_household_members', since: 1, key: 'id', columns: [['id', 1], ['household_id', 1], ['user_id', 1], ['role', 1]] },
  { table: 'public.pantry_items', since: 1, key: 'id', columns: [['id', 1], ['household_id', 1], ['name', 1], ['status', 1], ['category', 1], ['location', 1], ['created_by', 1]] },
  {
    table: 'public.pantry_shopping_items', since: 4, key: 'id',
    columns: [['id', 4], ['household_id', 4], ['pantry_item_id', 4], ['name', 4], ['is_checked', 4], ['(completed_at IS NULL)', 4], ['created_by', 4], ['category', 6], ['note', 6]],
  },
  { table: 'public.account_deletion_requests', since: 7, key: 'user_id', columns: [['user_id', 7], ['state', 7], ['request_id', 7]] },
];

function fingerprintTables(step) {
  return FINGERPRINT_TABLES.filter(spec => spec.since <= step);
}

function rowExpression(spec, step) {
  const parts = spec.columns.filter(([, since]) => since <= step).map(([expr]) => `COALESCE((${expr})::text,'<null>')`);
  return `concat_ws('|',${parts.join(',')})`;
}

// One statement per existing table; each prints "<table>\t<json>".
function fingerprintSql(template, step) {
  return fingerprintTables(step).map(spec => template
    .replaceAll('__LABEL__', spec.table).replaceAll('__TABLE__', spec.table)
    .replaceAll('__KEY__', spec.key).replaceAll('__ROW__', rowExpression(spec, step))).join('\n');
}

function parseFingerprintOutput(stdout) {
  const tables = {};
  for (const line of stdout.split(/\r?\n/u)) {
    const tab = line.indexOf('\t');
    if (tab > 0) tables[line.slice(0, tab)] = JSON.parse(line.slice(tab + 1));
  }
  return tables;
}

// Evidence form: count and aggregate fingerprint only, never a per-row key.
function evidenceRows(tables) {
  return Object.fromEntries(Object.entries(tables).map(([table, value]) => [table, { count: value.count, fingerprint: value.fingerprint }]));
}

// Every row of `before` must exist in `after` with the same hash, except the intended rows
// ({ 'schema.table': [key, ...] }). Returns table-level counts only, never keys.
function comparePreservation(before, after, intended = {}) {
  const problems = [];
  for (const [table, value] of Object.entries(before)) {
    const skip = new Set(intended[table] ?? []);
    const now = after[table]?.rows ?? {};
    let missing = 0;
    let changed = 0;
    for (const [key, hash] of Object.entries(value.rows)) {
      if (skip.has(key)) continue;
      if (!(key in now)) missing += 1;
      else if (now[key] !== hash) changed += 1;
    }
    if (missing || changed) problems.push({ table, missing, changed });
  }
  return problems;
}

function sqlstateOf(text) {
  return /SQLSTATE\s+([0-9A-Z]{5})/u.exec(text)?.[1] ?? /ERROR:\s+([0-9A-Z]{5}):/u.exec(text)?.[1] ?? null;
}

// The error sentence of a refusal (from "ERROR" to its SQLSTATE), without ids or addresses; the CLI wraps it in JSON.
function scrubMessage(text) {
  const from = text.search(/ERROR/u);
  if (from < 0) return '';
  const rest = text.slice(from).replaceAll('\\"', '"');
  const end = /\(SQLSTATE [0-9A-Z]{5}\)/u.exec(rest);
  const sentence = end ? rest.slice(0, end.index + end[0].length) : rest.split(/\r?\n/u)[0];
  return sentence.replaceAll(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/giu, '<uuid>')
    .replaceAll(/\S+@\S+/gu, '<email>').trim().slice(0, 300);
}

// Why a stop is not trustworthy, or null: the last stop exit was non-zero, or rehearsal containers remain.
function stopProblem(statuses, remaining) {
  if (!statuses.length || statuses.at(-1) !== 0) return 'rehearsal stack stop failed (CLI exit non-zero after a retry)';
  if (remaining.length) return `rehearsal containers remain after stop (${remaining.length})`;
  return null;
}

// Exit statuses of a stop that is retried once when it fails.
function stopAttempts(stopOnce) {
  const statuses = [stopOnce()];
  if (statuses[0] !== 0) statuses.push(stopOnce());
  return statuses;
}

// Runs the stop in a finally. With an error already in flight, a failing stop is reported and the
// original error stays the one that surfaces; without one, the stop failure itself throws.
function settleStop(failure, stop, report) {
  try { stop(); } catch (stopError) {
    if (!failure) throw stopError;
    report(stopError);
  }
}

module.exports = {
  stopAttempts, settleStop, stopProblem, PROJECT_ID, API_URL, DB_PORT, DB_CONTAINER, HOSTED_ALLOWLIST, USAGE, FINGERPRINT_TABLES,
  rehearsalConfig, assertRehearsalStatus, assertRehearsalContainer, parseArgs, canonical, compareSnapshots,
  fingerprintTables, rowExpression, fingerprintSql, parseFingerprintOutput, evidenceRows, comparePreservation,
  sqlstateOf, scrubMessage,
};

// The text of one "-- @@ name" section of a SQL file.
function sqlSection(text, name) {
  const parts = text.split(/^-- @@ (\S+)[^\n]*\n/mu);
  for (let index = 1; index < parts.length; index += 2) if (parts[index] === name) return parts[index + 1];
  throw new Error(`no SQL section ${name}`);
}

const UUID_SHAPE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u;
function uuidLiteral(id) {
  const lower = String(id).toLowerCase();
  if (!UUID_SHAPE.test(lower)) throw new Error('expected a UUID');
  return lower;
}

// Lines "table TAB key" into { table: [key, ...] }.
function parseKeyLines(stdout) {
  const out = {};
  for (const line of stdout.split(/\r?\n/u)) {
    const tab = line.indexOf('\t');
    if (tab > 0) (out[line.slice(0, tab)] ??= []).push(line.slice(tab + 1).trim());
  }
  return out;
}

Object.assign(module.exports, { sqlSection, uuidLiteral, parseKeyLines, UUID_SHAPE });

// The JSON object of `supabase status -o json` (it may follow log lines). The message is fixed on purpose:
// a JSON.parse error can quote the input, which holds keys.
function parseStatusJson(stdout) {
  try {
    const parsed = JSON.parse(stdout.slice(stdout.indexOf('{')));
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
  } catch { /* fixed message below */ }
  throw new Error('supabase status output is not valid JSON');
}

const nodeCrypto = require('node:crypto');
const sha256Text = text => nodeCrypto.createHash('sha256').update(text, 'utf8').digest('hex');

// sha256 of the catalog, inventory and ledger text before and after a refusal, so "byte-equal" can be re-checked later.
function textHashes(before, after) {
  const ledgerText = snap => JSON.stringify(snap.ledger);
  return {
    catalog_before: sha256Text(before.catalogRaw), catalog_after: sha256Text(after.catalogRaw),
    inventory_before: sha256Text(before.inventoryRaw), inventory_after: sha256Text(after.inventoryRaw),
    ledger_before: sha256Text(ledgerText(before)), ledger_after: sha256Text(ledgerText(after)),
  };
}

Object.assign(module.exports, { parseStatusJson, sha256Text, textHashes });
