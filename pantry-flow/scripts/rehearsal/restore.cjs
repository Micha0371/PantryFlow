'use strict';
// KAN-67 task C: the restore rehearsal. Pure helpers (cases, ledger, comparison, parsing) plus runRestore(h, up),
// which drives the populated stack A (left up by runUpgrade), a logical backup, and a new empty project B.
// The helper bundle `h` comes from scripts/rehearse-migrations.cjs (this module never imports it).
// Users appear in evidence by case label only; ids, tokens and keys stay in memory.
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { selectForRestore } = require('../restore-selection.cjs');
const lib = require('./lib.cjs');

// Code-unit order, the same as the default sort of strings, stated explicitly.
const byCodeUnit = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

const MIN = 60 * 1000;
const HOUR = 60 * MIN;

// state: what A holds at T; deleteAfter: the deletion runs on A after T; expect: the spec table's set.
// ledger: [kind, offset from T in ms, generation]; the generation of account_deleted is null.
const CASES = [
  { label: 'v02-a', state: 'plain', expect: null, ledger: [] },
  { label: 'v02-b', state: 'pending', expect: 'unresolved', ledger: [['intent', -HOUR, 'g1']] },
  { label: 'v02-c', state: 'pending', deleteAfter: true, expect: 'deleted', ledger: [['intent', -HOUR, 'g1'], ['committed', 5 * MIN, 'g1']] },
  { label: 'v02-d', state: 'pending', deleteAfter: true, expect: 'deleted', ledger: [['intent', -HOUR, 'g1'], ['committed', 5 * MIN, 'g1'], ['account_deleted', 6 * MIN, null]] },
  { label: 'v02b', state: 'pending', deleteAfter: true, expect: 'deleted', ledger: [['intent', -48 * HOUR, 'g1'], ['committed', 5 * MIN, 'g1']] },
  { label: 'v02c-1', state: 'plain', expect: 'deleted', ledger: [['intent', -31 * HOUR, 'g0'], ['committed', -30 * HOUR, 'g0'], ['account_deleted', -2 * HOUR, null]] },
  { label: 'v02c-2', state: 'pending', secondGeneration: true, expect: 'unresolved', ledger: [['intent', -5 * HOUR, 'g1'], ['not_committed', -4 * HOUR, 'g1'], ['intent', -HOUR, 'g2']] },
  { label: 'v02c-3', state: 'plain', expect: null, ledger: [['intent', -5 * HOUR, 'g1'], ['not_committed', -4 * HOUR, 'g1']] },
];

// Users seeded by task A that are in no set: they must sign in on B and see only their own household.
const NON_SELECTED = ['u1', 'u2', 'u5'];
const VERSIONS = ['00001', '00002', '00003', '00004', '00005', '00006', '00007', '00008'];
const CLEARED = ['sessions', 'refresh_tokens', 'one_time_tokens', 'mfa_amr_claims', 'flow_state', 'oauth_authorizations'];
const AUTH_COUNT_NAMES = ['users', 'identities', ...CLEARED];

// Synthetic ledger records ({ at, key, kind, user, request }) for the cases; `requests` ({ label: { g1, g2 } }) optionally
// names real generations, otherwise "<label>-<g>" is used.
function caseLedger(T, ids, requests = {}) {
  const records = [];
  for (const entry of CASES) {
    for (const [kind, offset, generation] of entry.ledger) {
      const request = generation === null ? null : (requests[entry.label]?.[generation] ?? `${entry.label}-${generation}`);
      records.push({ at: T + offset, key: request === null ? kind : `${kind}-${request}`, kind, user: ids[entry.label], request });
    }
  }
  return records;
}

// The expected sets of the spec table, in the shape of selectForRestore.
function expectedSets(ids) {
  const of = set => CASES.filter(entry => entry.expect === set).map(entry => ids[entry.label]).sort(byCodeUnit);
  const deleted = of('deleted');
  const unresolved = of('unresolved');
  return { deleted, unresolved, selected: [...new Set([...deleted, ...unresolved])].sort(byCodeUnit) };
}

// Evidence form of the ledger: case labels and offsets from T, no user id, request id or key text.
function labelledLedger(records, ids) {
  const generations = new Map();
  return records.map(entry => {
    const user = Object.keys(ids).find(name => ids[name] === entry.user) ?? 'unknown';
    const pair = `${entry.user}|${entry.request}`;
    if (entry.request !== null && !generations.has(pair)) generations.set(pair, `g${[...generations.keys()].filter(key => key.startsWith(entry.user)).length + 1}`);
    return { user, kind: entry.kind, generation: entry.request === null ? null : generations.get(pair), at: entry.at };
  });
}

// containment-check.sql prints one row: sessions, refresh_tokens, one_time_tokens, flow_state, oauth_authorizations,
// selected_total, selected_present, selected_banned, paused, selected_missing (comma list of UUIDs, empty when none).
const CHECK_COLUMNS = ['sessions', 'refresh_tokens', 'one_time_tokens', 'flow_state', 'oauth_authorizations', 'selected_total', 'selected_present', 'selected_banned', 'paused', 'selected_missing'];
function parseContainmentCheck(line) {
  const cells = line.split('|');
  if (cells.length !== CHECK_COLUMNS.length) throw new Error('containment-check.sql output has an unexpected shape');
  const row = Object.fromEntries(CHECK_COLUMNS.map((name, index) => [name, cells[index]]));
  for (const name of CHECK_COLUMNS.slice(0, 8)) row[name] = Number(row[name]);
  row.selected_missing = row.selected_missing === '' ? [] : row.selected_missing.split(',');
  return row;
}

// What is wrong with a containment check row, as short fixed phrases (no ids). A selected UUID missing from auth.users
// is reported by count and is a problem here: the rehearsal's selection is all present.
function containmentCheckProblems(row) {
  const problems = [];
  for (const name of ['sessions', 'refresh_tokens', 'one_time_tokens', 'flow_state', 'oauth_authorizations']) if (row[name] !== 0) problems.push(`${name} is not 0`);
  if (row.selected_banned !== row.selected_present) problems.push('a selected user that exists is not banned');
  if (row.selected_present + row.selected_missing.length !== row.selected_total) problems.push('selected users present and missing do not add up to the selection');
  if (row.selected_missing.length) problems.push(`${row.selected_missing.length} selected user(s) missing from auth.users`);
  if (row.paused !== 't') problems.push('admission is not paused');
  return problems;
}

function arrayLiteral(list) {
  return `{${list.map(lib.uuidLiteral).join(',')}}`;
}

// roles, schema, the replica setting, then data: the order of the documented project-move restore.
function restoreStream({ roles, schema, data }) {
  const line = text => (text.endsWith('\n') ? text : `${text}\n`);
  return `${line(roles)}${line(schema)}SET session_replication_role = replica;\n${line(data)}`;
}

// "schema.table" of every COPY block of a data dump.
function copyTables(dataSql) {
  const tables = [];
  for (const match of dataSql.matchAll(/^COPY "?([A-Za-z_0-9]+)"?\."?([A-Za-z_0-9]+)"? /gmu)) tables.push(`${match[1]}.${match[2]}`);
  return [...new Set(tables)];
}

function quoteTable(table) {
  if (!/^[a-z_0-9]+\.[a-z_0-9]+$/u.test(table)) throw new Error('unexpected table name');
  return table.split('.').map(part => `"${part}"`).join('.');
}

// Data-only restore into a project that has the migrations applied: replica mode, truncate the tables whose
// rows the migrations already seeded (the dump then supplies A's values), then the data.
function dataOnlyStream({ data, truncate = [] }) {
  const line = text => (text.endsWith('\n') ? text : `${text}\n`);
  const clear = truncate.length ? `TRUNCATE ${truncate.map(quoteTable).join(', ')};\n` : '';
  return `SET session_replication_role = replica;\n${clear}${line(data)}`;
}

// Rows of A at T against rows of B. changed: kept on B but allowed to differ; removed: must be gone from B; every
// other row must be equal; B may hold no row A did not have. Reports table-level counts only, never keys.
function compareRestored(atT, onB, { changed = {}, removed = {} } = {}) {
  const tables = Object.keys(atT);
  if (!tables.length) throw new Error('nothing to compare');
  const problems = [];
  let compared = 0;
  for (const table of tables) {
    const before = atT[table].rows;
    const after = onB[table]?.rows;
    const keep = new Set(changed[table] ?? []);
    const gone = new Set(removed[table] ?? []);
    const entry = { table, missing: 0, differing: 0, extra: 0, removed_still_there: 0, kept_missing: 0, table_missing: after ? 0 : 1 };
    const now = after ?? {};
    for (const [key, hash] of Object.entries(before)) {
      if (gone.has(key)) { if (key in now) entry.removed_still_there += 1; continue; }
      if (keep.has(key)) { if (!(key in now)) entry.kept_missing += 1; continue; }
      if (!(key in now)) entry.missing += 1;
      else if (now[key] !== hash) entry.differing += 1;
      else compared += 1;
    }
    for (const key of Object.keys(now)) if (!(key in before)) entry.extra += 1;
    if (Object.entries(entry).some(([name, value]) => name !== 'table' && value)) problems.push(entry);
  }
  return { problems, compared };
}

// A sign-in that opened a session: HTTP 200 with an access and a refresh token.
function signedIn(grant) {
  return grant?.status === 200 && typeof grant.json?.access_token === 'string' && typeof grant.json?.refresh_token === 'string';
}

function parsePgTap(text) {
  const totals = /Files=(\d+), Tests=(\d+)/u.exec(text);
  if (!totals) return null;
  return { files: Number(totals[1]), tests: Number(totals[2]), pass: /Result:\s*PASS/u.test(text) };
}

// The lines of a pgTAP run that name a failing file or test (descriptions only), without ids; at most 80.
function failedTestLines(text) {
  const wanted = /^(?:\S+\.sql \.+ (?!ok\b).*|\s*not ok\b.*|\s*#\s+Failed test\b.*|\s*Failed \d+\/\d+.*|Test Summary Report.*)$/u;
  return text.split(/\r?\n/u).filter(line => wanted.test(line)).slice(0, 80)
    .map(line => line.replaceAll(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/giu, '<uuid>').replaceAll(/\S+@\S+/gu, '<email>').trim().slice(0, 200));
}

// Written recovery steps a restore needs on top of the documented restore (measured, then listed).
function recoverySteps({ ledgerVersions, cronJob }) {
  const steps = [];
  const complete = Array.isArray(ledgerVersions) && VERSIONS.every(version => ledgerVersions.includes(version));
  if (!complete) steps.push('migration-ledger');
  if (!cronJob) steps.push('cron-job');
  return steps;
}

// ---------------------------------------------------------------- HTTP against the stack

// One request without connection reuse: the same address 127.0.0.1:55421 serves stack A and then stack B, and a
// pooled connection to A is dead by then. Resolves { status, headers, json }; a network error carries only its code.
function httpJson(method, url, headers, body) {
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? null : JSON.stringify(body);
    const request = http.request(url, { method, agent: false, headers: { ...headers, ...(payload ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) } : {}) }, timeout: 60000 }, response => {
      const chunks = [];
      response.on('data', chunk => chunks.push(chunk));
      response.on('end', () => {
        let json = null;
        try { json = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { /* no JSON body */ }
        resolve({ status: response.statusCode, headers: response.headers, json });
      });
    });
    request.on('timeout', () => request.destroy(new Error('timeout')));
    request.on('error', error => reject(new Error(`HTTP request failed (${error.code ?? error.message})`)));
    if (payload) request.write(payload);
    request.end();
  });
}

const keyHeaders = key => (key.startsWith('eyJ') ? { apikey: key, Authorization: `Bearer ${key}` } : { apikey: key });
const authCall = (api, key, pathAndQuery, body) => httpJson('POST', `${api}${pathAndQuery}`, keyHeaders(key), body);

const passwordGrant = (api, key, email, password) => authCall(api, key, '/auth/v1/token?grant_type=password', { email, password });
const refreshGrant = (api, key, token) => authCall(api, key, '/auth/v1/token?grant_type=refresh_token', { refresh_token: token });
const errorCode = result => String(result.json?.error_code ?? result.json?.error ?? 'none').slice(0, 40);

async function restRows(api, key, token, table) {
  const response = await httpJson('GET', `${api}/rest/v1/${table}?select=household_id`, { apikey: key, Authorization: `Bearer ${token}`, Prefer: 'count=exact' });
  if (response.status !== 200 || !Array.isArray(response.json)) return { status: response.status, count: null, households: [] };
  return { status: response.status, count: Number(/\/(\d+)$/u.exec(String(response.headers['content-range'] ?? ''))?.[1] ?? NaN), households: [...new Set(response.json.map(row => row.household_id))] };
}

const tally = list => list.reduce((out, value) => { out[value] = (out[value] ?? 0) + 1; return out; }, {});

// ---------------------------------------------------------------- the rehearsal

function sourceOfLine(line, parts) {
  let start = 0;
  for (const [name, text] of parts) {
    const count = text.split('\n').length - (text.endsWith('\n') ? 1 : 0);
    if (line <= start + count) return name;
    start += count;
  }
  return 'data';
}

// Runs the restore as `role`; the failure is described without row data.
function restoreAs(h, role, stream, parts) {
  const result = h.sqlResult(stream, {}, { role, args: ['--single-transaction'], timeout: 900000 });
  if (result.status === 0) return { ok: true, role };
  const line = Number(/psql:<stdin>:(\d+):/u.exec(result.stderr)?.[1] ?? NaN);
  return { ok: false, role, message: lib.scrubMessage(result.stderr), line: Number.isFinite(line) ? line : null, source: Number.isFinite(line) ? sourceOfLine(line, parts) : null };
}

const counts = (h, name, vars = {}) => h.runSql(lib.sqlSection(h.readSql('restore-cases.sql'), name), vars).split(',').map(Number);
const authCounts = h => Object.fromEntries(counts(h, 'auth-counts').map((value, index) => [AUTH_COUNT_NAMES[index], value]));
// The migration ledger as the restore left it: null when the table is missing, else the sorted versions.
const ledgerState = h => (h.runSql(lib.sqlSection(h.readSql('restore-cases.sql'), 'ledger-exists')) === 't'
  ? JSON.parse(h.runSql(lib.sqlSection(h.readSql('restore-cases.sql'), 'ledger-versions'))) : null);
const cronState = h => h.runSql(lib.sqlSection(h.readSql('restore-cases.sql'), 'cron-exists')) === 't'
  && h.runSql(lib.sqlSection(h.readSql('restore-cases.sql'), 'cron-state')) === 't';
const section = (h, name) => lib.sqlSection(h.readSql('restore-cases.sql'), name);

async function runRestore(h, up) {
  const record = { cases: {}, timings_ms: {} };
  h.run.restore = record;
  const timings = record.timings_ms;
  const dumpDir = path.join(h.runDir, 'dump');
  const files = { roles: path.join(dumpDir, 'roles.sql'), schema: path.join(dumpDir, 'schema.sql'), data: path.join(dumpDir, 'data.sql'), ledger: path.join(dumpDir, 'ledger.jsonl') };
  fs.mkdirSync(dumpDir, { recursive: true });
  try {
    await rehearse(h, up, record, timings, files);
  } finally {
    for (const file of [files.data, files.ledger]) fs.rmSync(file, { force: true });
    record.data_sql_deleted = !fs.existsSync(files.data);
  }
}

async function rehearse(h, up, record, timings, files) {
  const { Finding } = h;
  const fail = message => { throw new Finding(message); };
  const api = lib.API_URL;
  // ---- Phase 1: the V02 states on A
  let status = h.stackStatus();
  const anon = status.ANON_KEY ?? status.PUBLISHABLE_KEY;
  if (typeof anon !== 'string') fail('status carries no anon key');
  const ids = {};
  const requests = {};
  const started = Date.now();
  for (const entry of CASES) {
    ids[entry.label] = await h.createUser(h.userEmail(entry.label));
    requests[entry.label] = {};
    if (entry.state === 'pending') {
      h.runSql(section(h, 'pending'), { u: ids[entry.label] });
      requests[entry.label].g1 = h.runSql(section(h, 'request'), { u: ids[entry.label] });
      if (entry.secondGeneration) {
        h.runSql(section(h, 'pending'), { u: ids[entry.label] });
        requests[entry.label].g2 = h.runSql(section(h, 'request'), { u: ids[entry.label] });
        requests[entry.label] = { g1: requests[entry.label].g1, g2: requests[entry.label].g2 };
        if (requests[entry.label].g1 === requests[entry.label].g2) fail('v02c-2: the second pending generation did not replace the first');
      }
    }
    record.cases[entry.label] = { state: entry.state, expect: entry.expect, delete_after_t: Boolean(entry.deleteAfter) };
  }
  for (const user of NON_SELECTED) ids[user] = up.users[user];
  const tokens = new Map();
  for (const label of [...CASES.map(entry => entry.label), ...NON_SELECTED]) {
    const grant = await passwordGrant(api, anon, h.userEmail(label), h.PASSWORD);
    if (grant.status !== 200 || typeof grant.json?.refresh_token !== 'string') fail(`sign-in on A failed for ${label} (HTTP ${grant.status})`);
    tokens.set(label, grant.json.refresh_token);
  }
  record.sessions_on_a = tokens.size;
  // Pending one-time tokens and auth codes exist in a real backup too: a recovery request for a selected and a
  // non-selected user (one with PKCE, which also creates a flow state row).
  const recover = (label, extra = {}) => authCall(api, anon, '/auth/v1/recover', { email: h.userEmail(label), ...extra });
  const recoveries = [await recover('v02-b'), await recover('u1', { code_challenge: 'k'.repeat(43), code_challenge_method: 's256' })];
  record.recovery_requests_on_a = recoveries.map(entry => entry.status);
  if (recoveries.some(entry => entry.status !== 200)) fail('a recovery request on A did not succeed');
  timings.phase1_ms = Date.now() - started;

  // ---- Phase 2: T, the logical backup, the changes after T
  const T = Date.now();
  record.recovery_point = new Date(T).toISOString();
  const atT = { auth: authCounts(h), paused: h.runSql(section(h, 'paused')), rows: h.readRows(8), own: {}, households: {} };
  for (const user of NON_SELECTED) {
    atT.own[user] = counts(h, 'own-counts', { u: ids[user] });
    atT.households[user] = h.runSql(section(h, 'own-households'), { u: ids[user] }).split(/\r?\n/u).filter(Boolean);
  }
  record.at_t = { auth_counts: atT.auth, paused: atT.paused, rows: lib.evidenceRows(atT.rows), own_counts: atT.own };
  if (atT.auth.sessions < 1 || atT.auth.refresh_tokens < 1 || atT.auth.one_time_tokens < 1) fail('no session, refresh token or one-time token exists on A at T (the containment check would be vacuous)');
  const ledger = caseLedger(T, ids, requests);
  fs.writeFileSync(files.ledger, `${ledger.map(entry => JSON.stringify(entry)).join('\n')}\n`);
  const label = id => Object.keys(ids).find(name => ids[name] === id) ?? 'unknown';
  h.writeJson('restore-ledger.json', { recovery_point: record.recovery_point, records: labelledLedger(ledger, ids) });

  const dump = (name, args, file) => {
    const result = h.timed(timings, `dump_${name}_ms`, () => h.cli(['db', 'dump', ...args, '-f', file], 600000));
    if (result.status !== 0 || !fs.existsSync(file)) fail(`db dump ${name} failed (${lib.scrubMessage(`ERROR ${result.stderr}`) || 'no message'})`);
    return fs.statSync(file).size;
  };
  const method = h.restoreMethod;
  record.restore_method = method;
  record.dump_bytes = {};
  if (method === 'full-dump') {
    record.dump_bytes.roles = dump('roles', ['--role-only'], files.roles);
    record.dump_bytes.schema = dump('schema', [], files.schema);
  }
  record.dump_bytes.data = dump('data', ['--data-only', '--use-copy'], files.data);

  const afterStart = Date.now();
  const gone = [];
  for (const entry of CASES.filter(item => item.deleteAfter)) {
    const result = h.sqlResult(h.readSql('operator-delete.sql').replaceAll('__USER__', lib.uuidLiteral(ids[entry.label])));
    if (result.status !== 0) fail(`${entry.label}: the deletion after T failed on A (${lib.scrubMessage(result.stderr)})`);
    gone.push(entry.label);
  }
  const production = {};
  for (const entry of CASES) production[entry.label] = h.runSql(section(h, 'present'), { u: ids[entry.label] }) === '1' ? 'present' : 'absent';
  for (const entry of CASES) {
    const want = entry.deleteAfter ? 'absent' : 'present';
    if (production[entry.label] !== want) fail(`${entry.label}: production says ${production[entry.label]}, expected ${want}`);
    record.cases[entry.label].production_after_t = production[entry.label];
  }
  const aFinal = h.snapshot('restore-A-final', { step: 8 });
  timings.after_t_ms = Date.now() - afterStart;

  // ---- A stops, B starts: data-only has the 8 migrations applied by the CLI at start, full-dump is a project with nothing applied
  h.timed(timings, 'stop_a_ms', () => h.stopStack());
  h.timed(timings, 'start_b_ms', () => h.startStack({ migrations: method === 'data-only' ? 'all' : 'none' }));
  status = h.stackStatus();
  const bAnon = status.ANON_KEY ?? status.PUBLISHABLE_KEY;
  if (typeof bAnon !== 'string') fail('status of B carries no anon key');
  record.b_before_restore = { migrations_folder_files: fs.readdirSync(h.stackMigrations).length, ledger: ledgerState(h), custom_tables: h.runSql(`SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind='r';`), users: h.runSql('SELECT count(*) FROM auth.users;'), profiles: h.runSql('SELECT count(*) FROM public.profiles;') };
  if (method === 'full-dump') {
    if (record.b_before_restore.migrations_folder_files !== 0 || record.b_before_restore.custom_tables !== '0') fail('B is not an empty project');
  } else if (record.b_before_restore.migrations_folder_files !== VERSIONS.length || recoverySteps({ ledgerVersions: record.b_before_restore.ledger, cronJob: true }).length
    || record.b_before_restore.users !== '0' || record.b_before_restore.profiles !== '0') {
    fail('B does not hold the 8 applied migrations and no user data');
  }

  // ---- restore (the documented project-move path), timed from here to "access opened"
  const restoreStart = Date.now();
  const replica = ['replica-setting', 'SET session_replication_role = replica;\n'];
  let parts = [];
  let stream;
  record.restore = { attempts: [] };
  if (method === 'full-dump') {
    parts = [['roles', fs.readFileSync(files.roles, 'utf8')], ['schema', fs.readFileSync(files.schema, 'utf8')]];
    stream = restoreStream({ roles: parts[0][1], schema: parts[1][1], data: fs.readFileSync(files.data, 'utf8') });
  } else {
    // Rows the migrations seed on B collide with the dump: every dumped table that already holds rows on B is
    // truncated inside the restore transaction, so A's values (for example the admission flag) win.
    const data = fs.readFileSync(files.data, 'utf8');
    const tables = copyTables(data);
    const collisions = {};
    for (const table of tables) {
      const rows = Number(h.runSql(`SELECT count(*) FROM ${quoteTable(table)};`));
      if (rows > 0) collisions[table] = rows;
    }
    record.restore.dumped_tables = tables.length;
    record.restore.collisions_on_b = collisions;
    stream = dataOnlyStream({ data, truncate: Object.keys(collisions) });
  }
  // The restore runs as postgres, the role the operator guide names. There is no retry as another role: a restore that
  // only works as supabase_admin is a finding about the procedure, not something to paper over.
  const result = restoreAs(h, 'postgres', stream, [...parts, replica]);
  record.restore.attempts.push(result);
  timings.restore_ms = Date.now() - restoreStart;
  if (!result.ok) fail(`the restore did not complete (${JSON.stringify(record.restore.attempts)})`);
  record.restore.role = result.role;

  // ---- step 6: measure, then repair what the restore did not carry
  const measured = {
    ledger_versions: ledgerState(h),
    cron_job: cronState(h),
    auth_counts: authCounts(h),
    paused: h.runSql(section(h, 'paused')),
  };
  measured.auth_survives = ['users', 'identities', 'sessions', 'refresh_tokens'].map(name => [name, measured.auth_counts[name] === atT.auth[name]]);
  record.measured = { ...measured, auth_counts_at_t: atT.auth, auth_survives: Object.fromEntries(measured.auth_survives) };
  const needed = recoverySteps({ ledgerVersions: measured.ledger_versions, cronJob: measured.cron_job });
  record.recovery_steps_needed = needed;
  if (needed.includes('migration-ledger')) {
    const repo = path.join(h.root, 'supabase/migrations');
    const copied = fs.readdirSync(repo).filter(name => name.endsWith('.sql'));
    for (const name of copied) fs.copyFileSync(path.join(repo, name), path.join(h.stackMigrations, name));
    try {
      const repair = h.cli(['migration', 'repair', '--status', 'applied', ...VERSIONS], 300000);
      if (repair.status !== 0) fail('migration repair failed');
    } finally { for (const name of copied) fs.rmSync(path.join(h.stackMigrations, name), { force: true }); }
  }
  if (needed.includes('cron-job')) h.runSql(section(h, 'cron-schedule'));
  record.after_recovery = { ledger_versions: ledgerState(h), cron_job: cronState(h) };
  if (recoverySteps({ ledgerVersions: record.after_recovery.ledger_versions, cronJob: record.after_recovery.cron_job }).length) fail('the recovery steps did not restore the ledger or the cron job');
  for (const [name, equal] of measured.auth_survives) if (!equal) fail(`auth.${name} count on B differs from A at T`);
  if (measured.paused !== 't') fail('account_deletion_admission.paused is not true after the restore');

  // ---- Phase 3: selection (exact) and containment
  const records = fs.readFileSync(files.ledger, 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line));
  const selection = selectForRestore(records, T);
  const expected = expectedSets(ids);
  if (JSON.stringify(selection) !== JSON.stringify(expected)) fail('the selection differs from the spec table');
  record.selection = { deleted: selection.deleted.map(label), unresolved: selection.unresolved.map(label), selected: selection.selected.length };

  const before = authCounts(h);
  // As the guide says: postgres, -v ON_ERROR_STOP=1 (the harness's psql already has it) and --single-transaction.
  const containmentStart = Date.now();
  const contained = h.sqlResult(h.readSql('containment.sql'), { selected: arrayLiteral(selection.selected) }, { role: 'postgres', args: ['--single-transaction'] });
  record.containment = { role: 'postgres', before: Object.fromEntries(CLEARED.map(name => [name, before[name]])) };
  if (contained.status !== 0) fail(`containment failed (${lib.scrubMessage(contained.stderr)})`);
  const after = authCounts(h);
  record.containment.after = Object.fromEntries(CLEARED.map(name => [name, after[name]]));
  timings.containment_ms = Date.now() - containmentStart;
  const leftovers = CLEARED.filter(name => after[name] !== 0);
  if (leftovers.length) fail(`containment left rows in ${leftovers.join(', ')}`);
  const [bannedCount, presentCount] = h.runSql(section(h, 'banned'), { ids: arrayLiteral(selection.selected) }).split(',').map(Number);
  record.containment.selected_banned = { banned: bannedCount, present: presentCount };
  if (presentCount !== selection.selected.length || bannedCount !== presentCount) fail('not every selected account is present and banned after containment');
  if (h.runSql(section(h, 'paused')) !== 't') fail('admission is not paused after containment');
  // The read-only check file of the operator guide (section 5, step 4), run as written.
  const checkRow = parseContainmentCheck(h.runSql(h.readSql('containment-check.sql'), { selected: arrayLiteral(selection.selected) }));
  record.containment.check_file = checkRow;
  const checkProblems = containmentCheckProblems(checkRow);
  if (checkProblems.length) fail(`containment-check.sql: ${checkProblems.join('; ')}`);

  // ---- checks over the real Auth and PostgREST of B
  const checks = {};
  const checkStart = Date.now();
  const refreshed = [];
  for (const token of tokens.values()) refreshed.push((await refreshGrant(api, bAnon, token)).status);
  checks.C1 = { refresh_tokens_tried: refreshed.length, statuses: tally(refreshed), ok: refreshed.length > 0 && refreshed.every(code => code < 200 || code >= 300) };
  const refusals = [];
  for (const id of selection.selected) refusals.push(await passwordGrant(api, bAnon, h.userEmail(label(id)), h.PASSWORD));
  checks.C2 = { selected_tried: refusals.length, statuses: tally(refusals.map(entry => entry.status)), error_codes: tally(refusals.map(errorCode)), error_messages: tally(refusals.map(entry => String(entry.json?.msg ?? entry.json?.message ?? 'none').slice(0, 80))), ok: refusals.length === selection.selected.length && refusals.every(entry => entry.status >= 400 && entry.status < 500 && errorCode(entry) === 'user_banned') };
  checks.C3 = { users: {}, ok: true };
  for (const user of NON_SELECTED) {
    const grant = await passwordGrant(api, bAnon, h.userEmail(user), h.PASSWORD);
    const token = grant.json?.access_token;
    const [ownItems, ownShopping, allItems, allShopping] = atT.own[user];
    const items = typeof token === 'string' ? await restRows(api, bAnon, token, 'pantry_items') : { count: null, households: [] };
    const shopping = typeof token === 'string' ? await restRows(api, bAnon, token, 'pantry_shopping_items') : { count: null, households: [] };
    const own = new Set(atT.households[user]);
    const entry = {
      signed_in: grant.status === 200, own_items_at_t: ownItems, items_seen: items.count, own_shopping_at_t: ownShopping, shopping_seen: shopping.count,
      other_households_in_table: { items: allItems - ownItems, shopping: allShopping - ownShopping },
      foreign_household_rows_seen: [...items.households, ...shopping.households].filter(id => !own.has(id)).length,
    };
    entry.ok = entry.signed_in && items.count === ownItems && shopping.count === ownShopping && ownItems > 0 && ownShopping > 0
      && allItems > ownItems && allShopping > ownShopping && entry.foreign_household_rows_seen === 0;
    checks.C3.users[user] = entry;
    checks.C3.ok &&= entry.ok;
  }
  // The case users in no set (v02-a, v02c-3) must sign in on B as well.
  const unselected = CASES.filter(entry => entry.expect === null).map(entry => entry.label);
  const unselectedResults = {};
  for (const labelName of unselected) unselectedResults[labelName] = signedIn(await passwordGrant(api, bAnon, h.userEmail(labelName), h.PASSWORD));
  checks.C3.case_users_in_no_set = { tried: unselected.length, signed_in: Object.values(unselectedResults).filter(Boolean).length, users: unselectedResults };
  checks.C3.ok &&= unselected.length > 0 && checks.C3.case_users_in_no_set.signed_in === unselected.length;
  checks.C4 = { paused: h.runSql(section(h, 'paused')), ok: h.runSql(section(h, 'paused')) === 't' };
  timings.checks_ms = Date.now() - checkStart;
  record.checks = checks;
  const failed = Object.entries(checks).filter(([, value]) => !value.ok).map(([name]) => name);
  if (failed.length) fail(`checks failed on B: ${failed.join(', ')}`);

  // ---- re-apply (spec section 7 step 5) for the deleted set; unresolved accounts stay banned
  const reapplyStart = Date.now();
  const removed = {};
  const reapplied = [];
  for (const id of selection.deleted) {
    if (h.runSql(section(h, 'present'), { u: id }) !== '1') continue;
    for (const [table, keys] of Object.entries(lib.parseKeyLines(h.runSql(lib.sqlSection(h.readSql('seed.sql'), '00007-cascade-ids'), { u: id })))) (removed[table] ??= []).push(...keys);
    const result2 = h.sqlResult(h.readSql('operator-delete.sql').replaceAll('__USER__', lib.uuidLiteral(id)));
    if (result2.status !== 0) fail(`re-apply failed for ${label(id)} (${lib.scrubMessage(result2.stderr)})`);
    if (h.runSql(lib.sqlSection(h.readSql('seed.sql'), '00007-remaining'), { u: id }) !== '0,0,0,0,0,true') fail(`re-apply left rows for ${label(id)}`);
    reapplied.push(label(id));
  }
  record.reapply = { users: reapplied, rows_removed: Object.fromEntries(Object.entries(removed).map(([table, keys]) => [table, keys.length])) };
  if (reapplied.length !== selection.deleted.length) fail('a user of the deleted set was already absent on B');
  const [stillBanned, stillPresent] = h.runSql(section(h, 'banned'), { ids: arrayLiteral(selection.unresolved) }).split(',').map(Number);
  record.reapply.unresolved_banned = { banned: stillBanned, present: stillPresent };
  if (stillPresent !== selection.unresolved.length || stillBanned !== stillPresent) fail('an unresolved account is not present and banned after the re-apply');
  const reopened = Date.now();
  timings.reapply_ms = reopened - reapplyStart;
  timings.restore_to_access_opened_ms = reopened - restoreStart;
  record.access_opened_at = new Date(reopened).toISOString();

  // ---- post-restore verification
  const tests = path.join(h.stackDir, 'supabase/tests/database');
  fs.rmSync(tests, { recursive: true, force: true });
  fs.mkdirSync(tests, { recursive: true });
  const repoTests = path.join(h.root, 'supabase/tests/database');
  for (const name of fs.readdirSync(repoTests).filter(file => file.endsWith('.sql'))) fs.copyFileSync(path.join(repoTests, name), path.join(tests, name));
  const pg = h.timed(timings, 'pgtap_ms', () => h.cli(['test', 'db'], 900000));
  const tap = parsePgTap(`${pg.stdout}\n${pg.stderr}`);
  record.V1 = { failed_lines: failedTestLines(`${pg.stdout}\n${pg.stderr}`), cli_exit: pg.status, files_copied: fs.readdirSync(tests).length, summary: tap, ok: pg.status === 0 && tap?.pass === true && tap.tests > 0 };
  const bFinal = h.snapshot('restore-B-final', { step: 8 });
  const drift = { ledger: lib.compareSnapshots(aFinal.ledger, bFinal.ledger), catalog: lib.compareSnapshots(aFinal.catalog, bFinal.catalog), inventory: lib.compareSnapshots(aFinal.inventory, bFinal.inventory) };
  record.V2 = { equal: Object.values(drift).every(entry => entry.equal), differing: Object.fromEntries(Object.entries(drift).map(([name, entry]) => [name, entry.differing])), hosted_allowlist: lib.HOSTED_ALLOWLIST };
  const rowCheck = compareRestored(atT.rows, bFinal.tables, { changed: { 'auth.users': selection.unresolved }, removed });
  record.V3 = { compared_rows: rowCheck.compared, problems: rowCheck.problems, excepted: { kept_banned: selection.unresolved.length, removed_by_reapply: record.reapply.rows_removed } };
  record.V3.ok = rowCheck.problems.length === 0 && rowCheck.compared > 0;
  if (!record.V1.ok) fail(`pgTAP on B did not pass (${JSON.stringify(record.V1.summary)}, exit ${pg.status})`);
  if (!record.V2.equal) fail(`B differs from A final: ${JSON.stringify(record.V2.differing)}`);
  if (!record.V3.ok) fail(`row fingerprints of B differ from A at T: ${JSON.stringify(rowCheck.problems)}`);
}

function restoreSummary(restore) {
  if (!restore) return [];
  const out = ['## Restore rehearsal', ''];
  const t = restore.timings_ms ?? {};
  out.push(`Recovery point T: ${restore.recovery_point}. Restore as ${restore.restore?.role ?? 'n/a'}${restore.restore?.attempts?.length > 1 ? ' (postgres was tried first and failed)' : ''}.`);
  out.push(`Measured local RTO: restore start to access opened ${t.restore_to_access_opened_ms ?? 'n/a'} ms (restore ${t.restore_ms ?? 'n/a'} ms, containment ${t.containment_ms ?? 'n/a'} ms, checks ${t.checks_ms ?? 'n/a'} ms, re-apply ${t.reapply_ms ?? 'n/a'} ms; B stack start ${t.start_b_ms ?? 'n/a'} ms not included).`, '');
  out.push(`Restore method: ${restore.restore_method ?? 'n/a'}.`, '');
  if (restore.restore_method === 'data-only') {
    const collided = Object.entries(restore.restore?.collisions_on_b ?? {});
    out.push('Procedure step (data-only): the migrations are applied on the new project first (the CLI does it at start), then the data dump of A is loaded in one transaction with session_replication_role = replica. Dumped tables that already hold rows on the new project are truncated inside that transaction before the load, so that A values win (for example the deletion admission flag, which A holds as paused); excluding them from the dump (-x) would keep the migration seed instead.');
    out.push(`Measured collisions (dumped tables with rows on the new project before the load; ${restore.restore?.dumped_tables ?? 'n/a'} tables dumped): ${collided.length ? collided.map(([table, rows]) => `${table} (${rows} rows)`).join(', ') : 'none'}.`, '');
  }
  const m = restore.measured;
  if (m) {
    out.push('Measured after the restore (before containment):', '', `- migration ledger present with 00001-00008: ${Array.isArray(m.ledger_versions) && VERSIONS.every(version => m.ledger_versions.includes(version))}`, `- cron job pf_purge_orphan_flow_states present: ${m.cron_job}`, `- auth rows equal to A at T: ${JSON.stringify(m.auth_survives)}`, `- account_deletion_admission.paused: ${m.paused}`, '');
  }
  const steps = restore.recovery_steps_needed ?? [];
  out.push(steps.length ? `Recovery steps the real procedure must contain (needed here): ${steps.join(', ')}.` : 'No extra recovery step was needed beyond the documented restore.', '');
  if (restore.containment) out.push('Containment (role ' + restore.containment.role + '): before ' + JSON.stringify(restore.containment.before) + ', after ' + JSON.stringify(restore.containment.after) + '.', '');
  if (restore.checks) {
    for (const [name, value] of Object.entries(restore.checks)) out.push(`- ${name}: ${value.ok ? 'ok' : 'FAILED'}${name === 'C3' ? ` (case users in no set signed in: ${value.case_users_in_no_set.signed_in} of ${value.case_users_in_no_set.tried}: ${Object.keys(value.case_users_in_no_set.users).join(', ')})` : ''}${name === 'C2' ? ` (statuses ${JSON.stringify(value.statuses)}, error codes ${JSON.stringify(value.error_codes)})` : ''}`);
    out.push('');
  }
  if (restore.V1) out.push(`- V1 pgTAP on B: ${restore.V1.ok ? 'pass' : 'FAILED'} ${JSON.stringify(restore.V1.summary)}`);
  if (restore.V1?.failed_lines?.length) {
    const files = restore.V1.failed_lines.filter(line => /\.sql \.+/u.test(line)).map(line => path.basename(line.split(' ')[0]));
    out.push(`  - failing pgTAP files: ${files.join(', ')} (failing test lines in run.json)`);
  }
  if (restore.V2) {
    out.push(`- V2 catalog, inventory, ledger equal to A final: ${restore.V2.equal}`);
    for (const [name, keys] of Object.entries(restore.V2.differing ?? {})) {
      const triggers = keys.filter(key => key.startsWith('triggers['));
      if (keys.length) out.push(`  - ${name}: ${keys.length} differing keys${triggers.length ? `; triggers: ${triggers.join(', ')}` : ''}`);
    }
  }
  if (restore.V3) out.push(`- V3 rows equal to A at T apart from the listed exceptions: ${restore.V3.ok} (${restore.V3.compared_rows} rows compared)`);
  out.push('', '## Findings', '', 'F1 (restore method): run .verification/kan67/20261219-050203 at commit 0628cf1 (method full-dump: roles, schema and data from `supabase db dump` into an empty project) lost both auth.users triggers (on_auth_user_created, pf_guard_account_deletion) and kept the Supabase default grants. Numbers: V2 catalog 296 and inventory 46 differing keys, pgTAP 1137 tests with 5 failing files (account_deletion, deletion_repeatable_read, deletion_serializable, exposed_surface, original_grants), migration ledger and cron job absent. The rehearsed procedure is therefore data-only into a project with the migrations applied (`--restore-method full-dump` reproduces F1). A Pro-plan "Restore to a New Project" is a physical database copy that includes roles, triggers and ACLs, and cannot be rehearsed locally.', '', 'F2 (ban value): banned_until = infinity made Auth answer HTTP 500 (Database error querying schema) in the same run; containment now bans with now() + 100 years and C2 records the refusal code above.', '');
  out.push('The integration suite is not rerun against B (owner decision O3(a)): it is pinned to the shared test stack by a safety check.', '');
  return out;
}

module.exports = {
  signedIn, copyTables, quoteTable, dataOnlyStream, failedTestLines, CASES, NON_SELECTED, VERSIONS, caseLedger, expectedSets, labelledLedger, arrayLiteral, parseContainmentCheck, containmentCheckProblems, restoreStream, compareRestored, parsePgTap, recoverySteps,
  runRestore, restoreSummary,
};
