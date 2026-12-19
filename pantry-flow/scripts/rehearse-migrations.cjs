'use strict';
// KAN-67: rehearses migrations 00001-00008 on a disposable second local Supabase stack
// (project pantryflow-kan67, ports 554xx), never on the shared test stack and never on a hosted project.
//   --reference  fresh stack with all migrations, no data: catalog, inventory and ledger become the reference
//   --upgrade    empty stack, one migration at a time with synthetic rows, refusal cases, preservation checks
//   --restore    --upgrade, then a logical backup of the populated stack restored into a new empty project, with
//                the deletion cases, containment, post-restore checks and the pgTAP suite (rehearsal/restore.cjs)
//   --all        --reference if reference-latest is missing, then --restore
// Evidence goes to .verification/kan67/<stamp>/ (counts, sha256 text hashes, md5 row fingerprints and catalog JSON, no ids or emails).
// Keys read from `supabase status` stay in memory.
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync, execFileSync } = require('node:child_process');
const { dockerExecutable } = require('./executables.cjs');
const lib = require('./rehearsal/lib.cjs');
const restore = require('./rehearsal/restore.cjs');

const root = path.resolve(__dirname, '..');
const launcher = path.join(root, 'node_modules/supabase/dist/supabase.js');
const evidenceRoot = path.join(root, '.verification/kan67');
const stackDir = path.join(evidenceRoot, 'stack');
const referenceDir = path.join(evidenceRoot, 'reference-latest');
const repoMigrations = path.join(root, 'supabase/migrations');
const stackMigrations = path.join(stackDir, 'supabase/migrations');
const sqlDir = path.join(__dirname, 'rehearsal');
const readSql = name => fs.readFileSync(path.join(sqlDir, name), 'utf8');

const EXCLUDED = 'realtime,storage-api,imgproxy,edge-runtime,studio,logflare,vector,supavisor';
// The local disposable stack's public default credential, assembled from parts (not a secret).
const PASSWORD = ['Kan67', 'local', 'only', 'pw', '1'].join('-');
const STEPS = 8;

// A rehearsal finding (a migration or a check did not behave as designed): the run stops with exit 1.
class Finding extends Error {}

const state = { runDir: null, key: null, running: false, run: null };

// ---------------------------------------------------------------- CLI and stack

function cli(args, timeout = 300000) {
  const result = spawnSync(process.execPath, [launcher, ...args, '--workdir', stackDir], {
    cwd: root, encoding: 'utf8', timeout, maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'],
  });
  return { status: result.status ?? 1, stdout: result.stdout ?? '', stderr: `${result.stderr ?? ''}${result.error ? String(result.error.code ?? 'error') : ''}` };
}

function stackStatus() {
  const result = cli(['status', '-o', 'json'], 60000);
  if (result.status !== 0) throw new Error('supabase status failed');
  return lib.parseStatusJson(result.stdout);
}

// A failed stop while another error is in flight is only reported; the original error is what surfaces.
function reportStopFailure() {
  console.error('rehearsal stack stop also failed; check docker ps for pantryflow-kan67 (the exit handler retries)');
}

// Names of containers of the rehearsal project that still exist (running or not).
function remainingContainers() {
  const result = spawnSync(dockerExecutable(), ['ps', '-a', '--filter', `name=_${lib.PROJECT_ID}`, '--format', '{{.Names}}'], { encoding: 'utf8', timeout: 60000 });
  if (result.status !== 0) return ['(docker ps failed)'];
  return lines(result.stdout ?? '').filter(name => name.endsWith(`_${lib.PROJECT_ID}`));
}

// Stops the rehearsal stack, retries once, then verifies that no rehearsal container remains.
// strict=false is for clearing a leftover before a start: a failed stop is then the start's problem.
function stopStack({ strict = true } = {}) {
  const statuses = lib.stopAttempts(() => cli(['stop', '--no-backup', '--project-id', lib.PROJECT_ID], 300000).status);
  const problem = lib.stopProblem(statuses, remainingContainers());
  if (!problem) { state.running = false; state.key = null; return 0; }
  if (strict) throw new Finding(problem);
  return 1;
}

function prepareStack(withMigrations) {
  fs.mkdirSync(stackMigrations, { recursive: true });
  fs.writeFileSync(path.join(stackDir, 'supabase/config.toml'), lib.rehearsalConfig(fs.readFileSync(path.join(root, 'supabase/config.toml'), 'utf8')));
  for (const file of fs.readdirSync(stackMigrations)) fs.rmSync(path.join(stackMigrations, file));
  if (withMigrations) for (const file of migrationFiles()) fs.copyFileSync(path.join(repoMigrations, file), path.join(stackMigrations, file));
}

function migrationFiles() {
  const files = fs.readdirSync(repoMigrations).filter(name => name.endsWith('.sql')).sort((a, b) => a.localeCompare(b));
  if (files.length !== STEPS || !files.every((name, index) => name.startsWith(String(index + 1).padStart(5, '0')))) {
    throw new Error(`expected migrations 00001-0000${STEPS}`);
  }
  return files;
}

// opts.migrations: 'all' (reference) or 'none' (upgrade, applied one at a time).
function startStack({ migrations = 'none' } = {}) {
  prepareStack(migrations === 'all');
  stopStack({ strict: false }); // a leftover rehearsal stack only; never another project
  state.running = true;
  const result = cli(['start', '-x', EXCLUDED], 900000);
  if (result.status !== 0) {
    throw new Finding(`rehearsal stack did not start (${lib.scrubMessage(`ERROR ${result.stderr}`) || 'no message'})`);
  }
  const status = lib.assertRehearsalStatus(stackStatus());
  state.key = status.SECRET_KEY ?? status.SERVICE_ROLE_KEY;
  lib.assertRehearsalContainer(lib.DB_CONTAINER);
  const port = spawnSync(dockerExecutable(), ['port', lib.DB_CONTAINER, '5432'], { encoding: 'utf8', timeout: 30000 });
  if (!(port.stdout ?? '').includes(`:${lib.DB_PORT}`)) throw new Error('rehearsal database container is not on the rehearsal port');
  return { api: status.API_URL };
}

// ---------------------------------------------------------------- SQL

const psqlBase = ['exec', '-i', '-e', 'PGCLIENTENCODING=UTF8', lib.DB_CONTAINER, 'psql', '-U', 'postgres', '-d', 'postgres', '-X', '-q', '-At', '-v', 'ON_ERROR_STOP=1', '-v', 'VERBOSITY=verbose'];

// Result form: { status, stdout, stderr }. SQL goes through stdin; vars become psql variables (:'name').
// opts.role: the database role (postgres by default); opts.args: extra psql flags; opts.timeout in ms.
function sqlResult(sql, vars = {}, { role = 'postgres', args = [], timeout = 120000 } = {}) {
  lib.assertRehearsalContainer(lib.DB_CONTAINER);
  if (!['postgres', 'supabase_admin'].includes(role)) throw new Error('unexpected database role');
  const varArgs = Object.entries(vars).flatMap(([name, value]) => ['-v', `${name}=${value}`]);
  const base = psqlBase.map((arg, index) => (psqlBase[index - 1] === '-U' ? role : arg));
  const result = spawnSync(dockerExecutable(), [...base, ...args, ...varArgs], { input: sql, encoding: 'utf8', timeout, maxBuffer: 64 * 1024 * 1024 });
  return { status: result.status ?? 1, stdout: (result.stdout ?? '').trim(), stderr: result.stderr ?? '' };
}

function runSql(sql, vars = {}) {
  const result = sqlResult(sql, vars);
  if (result.status !== 0) throw new Finding(`SQL failed: ${lib.scrubMessage(result.stderr) || 'no message'}`);
  return result.stdout;
}

const seedText = readSql('seed.sql');
const negativeText = readSql('negative-cases.sql');
const section = (text, name) => lib.sqlSection(text, name);
const lines = text => text.split(/\r?\n/u).filter(Boolean);
const expectSql = (sql, expected, what, vars = {}) => {
  const actual = runSql(sql, vars);
  if (actual !== expected) throw new Finding(`check failed: ${what}`);
};

// ---------------------------------------------------------------- Auth users

async function createUser(email, { name } = {}) {
  if (!state.key) throw new Error('rehearsal stack is not running');
  const headers = { 'Content-Type': 'application/json', apikey: state.key };
  if (state.key.startsWith('eyJ')) headers.Authorization = `Bearer ${state.key}`;
  const body = { email, password: PASSWORD, email_confirm: true };
  if (name) body.user_metadata = { name };
  const response = await fetch(`${lib.API_URL}/auth/v1/admin/users`, { method: 'POST', headers, body: JSON.stringify(body), signal: AbortSignal.timeout(60000) });
  if (!response.ok) throw new Finding(`Auth admin user creation failed (HTTP ${response.status})`);
  const { id } = await response.json();
  return lib.uuidLiteral(id);
}

async function deleteUser(id) {
  const headers = { apikey: state.key };
  if (state.key.startsWith('eyJ')) headers.Authorization = `Bearer ${state.key}`;
  const response = await fetch(`${lib.API_URL}/auth/v1/admin/users/${lib.uuidLiteral(id)}`, { method: 'DELETE', headers, signal: AbortSignal.timeout(60000) });
  if (!response.ok) throw new Finding(`Auth admin user deletion failed (HTTP ${response.status})`);
}

const userEmail = label => `pf.kan67.${label}@example.invalid`;

// ---------------------------------------------------------------- snapshots

function jsonLine(stdout) {
  const line = lines(stdout).find(entry => entry.startsWith('{'));
  if (!line) throw new Finding('snapshot SQL returned no JSON');
  return line;
}

function readLedger() {
  if (runSql(`SELECT to_regclass('supabase_migrations.schema_migrations') IS NOT NULL;`) !== 't') return [];
  return JSON.parse(runSql(`SELECT coalesce(jsonb_agg(version ORDER BY version), '[]'::jsonb)::text FROM supabase_migrations.schema_migrations;`));
}

function readRows(step) {
  return lib.parseFingerprintOutput(runSql(lib.fingerprintSql(readSql('fingerprint.sql'), step)));
}

const writeJson = (file, value) => fs.writeFileSync(path.join(state.runDir, file), `${JSON.stringify(value, null, 2)}\n`);

// label: file prefix ("step-3", "reference"); opts.step picks the fingerprint columns; opts.rows false skips rows.
function snapshot(label, { step = 0, rows = true, write = true } = {}) {
  const ledger = readLedger();
  const catalogRaw = jsonLine(runSql(readSql('../catalog-snapshot.sql')));
  const inventoryRaw = jsonLine(runSql(readSql('../baseline-inventory.sql')));
  const tables = rows ? readRows(step) : {};
  const snap = { label, ledger, catalogRaw, catalog: JSON.parse(catalogRaw), inventoryRaw, inventory: JSON.parse(inventoryRaw), tables };
  if (write) {
    writeJson(`${label}-ledger.json`, ledger);
    writeJson(`${label}-catalog.json`, snap.catalog);
    writeJson(`${label}-inventory.json`, snap.inventory);
    if (rows) writeJson(`${label}-rows.json`, lib.evidenceRows(tables));
  }
  return snap;
}

// ---------------------------------------------------------------- bookkeeping

const timed = (timings, name, fn) => {
  const started = Date.now();
  const done = value => { timings[name] = Date.now() - started; return value; };
  const result = fn();
  return result instanceof Promise ? result.then(done) : done(result);
};

function checkPreserved(where, before, after, intended = {}) {
  const problems = lib.comparePreservation(before, after, intended);
  const intendedRows = Object.values(intended).reduce((sum, keys) => sum + keys.length, 0);
  state.run.preservation.push({ where, ok: problems.length === 0, intended_rows: intendedRows, problems });
  if (problems.length) throw new Finding(`rows not preserved (${where}): ${JSON.stringify(problems)}`);
}

const note = (step, change, effect) => state.run.intended_changes.push({ step, change, effect });

function copyMigration(n) {
  const file = migrationFiles()[n - 1];
  fs.copyFileSync(path.join(repoMigrations, file), path.join(stackMigrations, file));
  return file;
}

const migrationUp = () => cli(['migration', 'up'], 300000);

// ---------------------------------------------------------------- refusal cases

// Seeds bad rows (section <key>-bad), proves the refusal leaves ledger, catalog, inventory and rows
// untouched, then fixes the rows explicitly (section <key>-fix). The migration is applied afterwards by the caller.
function refusalCase({ id, key, n, expectState, expectMessage, vars }) {
  const timings = {};
  const badIds = lines(runSql(section(negativeText, `${key}-bad`), vars));
  if (badIds.length !== 1) throw new Finding(`${id}: bad rows were not created`);
  const [bad] = badIds;
  const table = key === 'n1' ? 'public.profiles' : 'public.pantry_items';
  const before = snapshot(`${id}-before`, { step: n - 1, write: false });
  copyMigration(n);
  const result = timed(timings, 'refused_up_ms', migrationUp);
  const after = snapshot(`${id}-after`, { step: n - 1, write: false });
  const output = `${result.stdout}\n${result.stderr}`;
  const sqlstate = lib.sqlstateOf(output);
  const versions = after.ledger;
  const checks = {
    cli_exit_nonzero: result.status !== 0,
    sqlstate_ok: sqlstate === expectState,
    message_ok: expectMessage.test(output),
    ledger_unchanged: lib.canonical(before.ledger) === lib.canonical(after.ledger) && versions.at(-1) === migrationFiles()[n - 2].slice(0, 5),
    catalog_byte_equal: before.catalogRaw === after.catalogRaw,
    inventory_byte_equal: before.inventoryRaw === after.inventoryRaw,
    rows_equal: lib.canonical(lib.evidenceRows(before.tables)) === lib.canonical(lib.evidenceRows(after.tables))
      && lib.comparePreservation(before.tables, after.tables).length === 0,
  };
  const record = { case: id, before_migration: migrationFiles()[n - 1].slice(0, 5), cli_exit: result.status, sqlstate, expected_sqlstate: expectState, message: lib.scrubMessage(output), checks, sha256: lib.textHashes(before, after), timings };
  state.run.cases.push(record);
  const failed = Object.entries(checks).filter(([, ok]) => !ok).map(([name]) => name);
  if (failed.length) throw new Finding(`${id}: ${failed.join(', ')}`);
  runSql(section(negativeText, `${key}-fix`), { ...vars, bad });
  const fixed = snapshot(`${id}-fixed`, { step: n - 1, write: false });
  checkPreserved(`${id} forward-fix`, before.tables, fixed.tables, { [table]: [bad] });
  record.forward_fix = 'bad row corrected explicitly (never merged or deleted); every other row unchanged';
  note(n, `${id}: the bad row was corrected before the migration was applied`, `one row in ${table}`);
}

// ---------------------------------------------------------------- upgrade

async function seedUsers(ctx, labels, options = {}) {
  for (const label of labels) ctx.users[label] = await createUser(userEmail(label), options[label]);
}

const userVars = (ctx, extra = {}) => ({ ...ctx.users, ...extra });

async function stepData(ctx, n) {
  switch (n) {
    case 1:
      await seedUsers(ctx, ['u1', 'u2', 'u3', 'u4', 'u5', 'u6']);
      runSql(section(seedText, '00001'), userVars(ctx));
      expectSql(`SELECT count(*) || ',' || (SELECT count(*) FROM public.pantry_households) || ',' || (SELECT count(*) FROM public.pantry_household_members WHERE role='member') FROM public.profiles;`, '6,5,1', 'signup triggers and the shared household');
      break;
    case 2:
      await seedUsers(ctx, ['u7', 'u8'], { u7: { name: 'n'.repeat(100) } });
      runSql(section(seedText, '00002'), userVars(ctx));
      expectSql(`SELECT char_length(name) || ',' || (SELECT count(*) FROM public.profiles WHERE language='de') FROM public.profiles WHERE id=:'u7'::uuid;`, '100,1', 'positive profile rows', userVars(ctx));
      break;
    case 3:
      runSql(section(seedText, '00003'), userVars(ctx));
      expectSql(`SELECT count(*) FROM public.pantry_items WHERE name IN ('Olive  Oil  Extra Virgin','Crème fraîche','Greek   Yoghurt','kEFIr','Tea');`, '5', 'interior spaces, case, unicode and the trimmed padded name');
      break;
    case 4: {
      runSql(section(seedText, '00004'), userVars(ctx));
      expectSql(`SELECT count(*) FILTER (WHERE is_checked AND completed_at IS NOT NULL) || ',' || count(*) FILTER (WHERE pantry_item_id IS NOT NULL) || ',' || count(*) FROM public.pantry_shopping_items;`, '1,2,7', 'shopping rows, trigger-set completion, links');
      const [item, shopping] = runSql(section(seedText, '00004-link-ids'), userVars(ctx)).split(' ');
      runSql(`DELETE FROM public.pantry_items WHERE id='${lib.uuidLiteral(item)}'::uuid;`);
      expectSql(`SELECT pantry_item_id IS NULL FROM public.pantry_shopping_items WHERE id='${lib.uuidLiteral(shopping)}'::uuid;`, 't', 'the shopping row survives the item deletion with a NULL link');
      await attributionCase(ctx);
      note(4, 'a linked pantry item was deleted; its shopping row survived with pantry_item_id NULL (ON DELETE SET NULL)', 'one pantry_items row removed, one pantry_shopping_items row changed');
      return { 'public.pantry_items': [lib.uuidLiteral(item)], 'public.pantry_shopping_items': [lib.uuidLiteral(shopping)] };
    }
    case 6:
      runSql(section(seedText, '00006'), userVars(ctx));
      expectSql(`SELECT count(*) FROM public.pantry_items WHERE category IN ('meat_deli','ready_meals','bakery');`, '3', 'new categories');
      break;
    case 7:
      return deletionStep(ctx);
    default:
      break;
  }
  return {};
}

// Before 00007 a user left through the Auth admin API: authored rows in a shared household stay, with created_by NULL.
async function attributionCase(ctx) {
  ctx.users.u9 = await createUser(userEmail('u9'));
  runSql(section(seedText, '00004-u9'), userVars(ctx));
  expectSql(section(seedText, '00004-u9-check'), '1,1,1,2,2,0,0', 'U9 is a member authoring two items and two shopping rows', userVars(ctx));
  await deleteUser(ctx.users.u9);
  expectSql(section(seedText, '00004-u9-check'), '0,0,0,2,2,2,2', 'U9 is gone and its authored rows kept created_by NULL', userVars(ctx));
  state.run.cases.push({ case: 'A4-U9', expected: 'attribution kept as NULL (items and shopping rows authored by a deleted member stay)', items_kept_null: 2, shopping_kept_null: 2 });
  note(4, 'a member of the shared household was deleted through the Auth admin API: its account, profile and membership are gone', 'three rows removed');
  note(4, 'the member authored two pantry items and two shopping rows, which stay with created_by NULL (ON DELETE SET NULL)', 'four rows kept, attribution cleared');
}

// 00007: U4 pending; operator-path deletion of U6 (refused if ineligible, the designed outcome) and then U3.
function deletionStep(ctx) {
  runSql(section(seedText, '00007-pending'), userVars(ctx));
  expectSql(`SELECT state FROM public.account_deletion_requests WHERE user_id=:'u4'::uuid;`, 'pending', 'U4 pending request row', userVars(ctx));
  const operatorDelete = id => readSql('operator-delete.sql').replaceAll('__USER__', lib.uuidLiteral(id));
  const cascadeKeys = user => lib.parseKeyLines(runSql(section(seedText, '00007-cascade-ids'), { u: ctx.users[user] }));
  let intended = cascadeKeys('u6');
  const first = sqlResult(operatorDelete(ctx.users.u6));
  const refusal = { user: 'u6 (member of a shared household, owns none)', refused: first.status !== 0, sqlstate: lib.sqlstateOf(first.stderr), message: lib.scrubMessage(first.stderr), detail: /DETAIL:\s+(\w+)/u.exec(first.stderr)?.[1] ?? null };
  state.run.cases.push({ case: 'D7-U6', ...refusal });
  let target = 'u6';
  if (first.status !== 0) {
    if (!/PF_DELETION_INELIGIBLE/u.test(first.stderr)) throw new Finding('U6 operator deletion failed for another reason than eligibility');
    expectSql(`SELECT count(*) FROM auth.users WHERE id=:'u6'::uuid;`, '1', 'U6 still exists after the refusal', userVars(ctx));
    target = 'u3';
    intended = cascadeKeys('u3');
  }
  if (target === 'u3') {
    const result = sqlResult(operatorDelete(ctx.users.u3));
    if (result.status !== 0) throw new Finding(`U3 operator deletion failed: ${lib.scrubMessage(result.stderr)}`);
  }
  expectSql(section(seedText, '00007-remaining'), '0,0,0,0,0,true', 'cascades and admission flag after the operator deletion', { u: ctx.users[target] });
  const counts = Object.fromEntries(Object.entries(intended).map(([table, keys]) => [table, keys.length]));
  state.run.cascade = { user: target, rows_removed: counts, paused_after: true };
  note(7, `operator-path deletion of ${target.toUpperCase()}: its account, profile, household, membership, items, shopping rows and request row are gone`, JSON.stringify(counts));
  note(7, 'U4 holds a pending request row and U6 (refused) a fenced request row: seeded as the operator leaves them', 'account_deletion_requests rows added');
  return intended;
}

async function runSteps(ctx) {
  const files = migrationFiles();
  const stepZero = snapshot('step-0', { step: 0 });
  ctx.baseline = stepZero.tables;
  state.run.steps.push({ step: 0, migration: null, timings_ms: {}, ledger: stepZero.ledger });
  for (let n = 1; n <= STEPS; n += 1) {
    const timings = {};
    const versions = files.map(name => name.slice(0, 5));
    await casesBefore(ctx, n);
    copyMigration(n);
    const result = timed(timings, 'up_ms', migrationUp);
    if (result.status !== 0) throw new Finding(`migration ${versions[n - 1]} did not apply: ${lib.scrubMessage(`${result.stdout}\n${result.stderr}`)}`);
    if (lib.canonical(readLedger()) !== lib.canonical(versions.slice(0, n))) throw new Finding(`ledger after ${versions[n - 1]} is not 00001-${versions[n - 1]}`);
    for (const entry of state.run.cases) if (entry.before_migration === versions[n - 1]) entry.applied_after_fix = true;
    checkPreserved(`after ${versions[n - 1]}`, ctx.baseline, readRows(n - 1));
    const baseline = readRows(n);
    const intended = await timed(timings, 'seed_ms', () => stepData(ctx, n));
    checkPreserved(`seed of step ${n}`, baseline, readRows(n), intended);
    const snap = snapshot(`step-${n}`, { step: n });
    if (n === 7) expectSql('SELECT paused FROM public.account_deletion_admission WHERE id=1;', 't', 'admission stays paused');
    ctx.baseline = snap.tables;
    state.run.steps.push({ step: n, migration: files[n - 1], timings_ms: timings, ledger: snap.ledger, rows: lib.evidenceRows(snap.tables) });
    ctx.last = snap;
  }
}

async function casesBefore(ctx, n) {
  const vars = userVars(ctx);
  if (n === 2) {
    // N1 changes the profile of one more user, so its bad row is that user's own id.
    ctx.users.nbad = await createUser(userEmail('nbad'));
    refusalCase({ id: 'N1', key: 'n1', n, expectState: '23514', expectMessage: /profiles_language_valid/u, vars: { ...vars, bad: ctx.users.nbad } });
    refusalCase({ id: 'N2', key: 'n2', n, expectState: '23514', expectMessage: /pantry_items_category_valid/u, vars });
    refusalCase({ id: 'N3a', key: 'n3a', n, expectState: '23514', expectMessage: /pantry_items_name_valid/u, vars });
    refusalCase({ id: 'N3b', key: 'n3b', n, expectState: '23514', expectMessage: /pantry_items_name_valid/u, vars });
  }
  if (n === 3) {
    refusalCase({ id: 'N4', key: 'n4', n, expectState: '23505', expectMessage: /duplicate normalized names/u, vars });
    refusalCase({ id: 'N5', key: 'n5', n, expectState: '23514', expectMessage: /need whitespace cleanup/u, vars });
  }
  if (n === 7) {
    const households = runSql(section(negativeText, 'n6-precondition'));
    state.run.cases.push({ case: 'N6', before_migration: '00007', precondition_multi_member_households: Number(households), expected: 'applies (no row precondition)' });
    if (households !== '1') throw new Finding('N6: the multi-member household is missing');
  }
}

// ---------------------------------------------------------------- reference and drift

function runReference() {
  const timings = {};
  let failure = null;
  try {
    timed(timings, 'start_ms', () => startStack({ migrations: 'all' }));
    const snap = snapshot('reference', { rows: false });
    fs.rmSync(referenceDir, { recursive: true, force: true });
    fs.mkdirSync(referenceDir, { recursive: true });
    for (const kind of ['ledger', 'catalog', 'inventory']) fs.copyFileSync(path.join(state.runDir, `reference-${kind}.json`), path.join(referenceDir, `reference-${kind}.json`));
    state.run.reference = { timings_ms: timings, ledger: snap.ledger, server_version: snap.inventory.server_version };
    return snap;
  } catch (error) {
    failure = error;
    throw error;
  } finally { lib.settleStop(failure, () => timed(timings, 'stop_ms', stopStack), reportStopFailure); }
}

function readReference() {
  const read = kind => JSON.parse(fs.readFileSync(path.join(referenceDir, `reference-${kind}.json`), 'utf8'));
  return { ledger: read('ledger'), catalog: read('catalog'), inventory: read('inventory') };
}

function checkDrift(snap) {
  const reference = readReference();
  const drift = {
    ledger: lib.compareSnapshots(reference.ledger, snap.ledger),
    catalog: lib.compareSnapshots(reference.catalog, snap.catalog),
    inventory: lib.compareSnapshots(reference.inventory, snap.inventory),
  };
  const equal = Object.values(drift).every(entry => entry.equal);
  state.run.drift = { equal, hosted_allowlist: lib.HOSTED_ALLOWLIST, differing: Object.fromEntries(Object.entries(drift).map(([name, entry]) => [name, entry.differing])) };
  if (!equal) throw new Finding(`schema drift against the reference: ${JSON.stringify(state.run.drift.differing)}`);
}

// opts.keepUp: leave the populated 00008 stack running for the caller (which then calls stopStack).
async function runUpgrade({ keepUp = false } = {}) {
  if (!fs.existsSync(path.join(referenceDir, 'reference-catalog.json'))) runReference();
  const ctx = { users: {}, baseline: {}, last: null };
  const timings = {};
  let failure = null;
  try {
    timed(timings, 'start_ms', () => startStack({ migrations: 'none' }));
    state.run.upgrade_start_ms = timings.start_ms;
    await runSteps(ctx);
    checkDrift(ctx.last);
  } catch (error) {
    failure = error;
    throw error;
  } finally {
    if (failure || !keepUp) lib.settleStop(failure, () => timed(timings, 'stop_ms', stopStack), reportStopFailure);
  }
  return { users: ctx.users, last: ctx.last, timings };
}

// ---------------------------------------------------------------- restore

// The helpers the restore module needs, so that it never imports this file.
function restoreHelpers(restoreMethod) {
  return {
    restoreMethod,
    Finding, PASSWORD, root, stackDir, stackMigrations, runDir: state.runDir, run: state.run,
    cli, sqlResult, runSql, readSql, readRows, snapshot, stopStack, startStack, stackStatus, createUser, userEmail, writeJson, timed,
  };
}

// --restore: the populated upgrade first (stack A stays up), then the restore into B; whichever stack is up is stopped at the end.
async function runRestorePhase(restoreMethod) {
  const up = await runUpgrade({ keepUp: true });
  state.run.server_version = up.last?.inventory?.server_version ?? null;
  let failure = null;
  try { await restore.runRestore(restoreHelpers(restoreMethod), up); } catch (error) {
    failure = error;
    throw error;
  } finally { lib.settleStop(failure, () => timed(state.run.restore?.timings_ms ?? {}, 'stop_b_ms', stopStack), reportStopFailure); }
}

// ---------------------------------------------------------------- run record

function stamp(date = new Date()) {
  const two = value => String(value).padStart(2, '0');
  return `${date.getFullYear()}${two(date.getMonth() + 1)}${two(date.getDate())}-${two(date.getHours())}${two(date.getMinutes())}${two(date.getSeconds())}`;
}

function tryRun(command, args) {
  try { return execFileSync(command, args, { cwd: root, encoding: 'utf8', timeout: 30000, stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { return 'unknown'; }
}

// True only when `git status --porcelain` ran and printed nothing; a failed git call ('unknown') counts as not clean.
function isTreeClean(porcelain) {
  return porcelain === '';
}

function beginRun(mode) {
  state.runDir = path.join(evidenceRoot, stamp());
  fs.mkdirSync(state.runDir, { recursive: true });
  state.run = {
    mode, started_at: new Date().toISOString(), cli_version: tryRun(process.execPath, [launcher, '--version']).split(/\r?\n/u).at(-1),
    git_head: tryRun('git', ['rev-parse', 'HEAD']), tree_clean: isTreeClean(tryRun('git', ['status', '--porcelain'])), steps: [], cases: [], preservation: [], intended_changes: [],
  };
}

function summary() {
  const run = state.run;
  if (!run) throw new Error('no rehearsal run is active');
  const out = [`# KAN-67 rehearsal (${run.mode})`, '', `Result: ${run.result}`, `Supabase CLI ${run.cli_version}, server ${run.server_version ?? 'n/a'}, commit ${run.git_head}${run.tree_clean === false ? ' (uncommitted changes in the tree)' : ''}`, ''];
  if (run.steps.length) {
    out.push('## Steps', '', '| step | migration | up ms | seed ms |', '| --- | --- | --- | --- |');
    for (const step of run.steps) out.push(`| ${step.step} | ${step.migration ?? 'start'} | ${step.timings_ms.up_ms ?? ''} | ${step.timings_ms.seed_ms ?? ''} |`);
    out.push('');
  }
  if (run.cases.length) {
    out.push('## Cases', '');
    for (const entry of run.cases) out.push(`- ${entry.case}: ${entry.sqlstate ? `SQLSTATE ${entry.sqlstate}` : (entry.expected ?? (entry.refused ? 'refused' : 'done'))}${entry.checks ? ` (ledger/catalog/inventory/rows unchanged: ${Object.values(entry.checks).every(Boolean)})` : ''}`);
    out.push('');
  }
  out.push(...restore.restoreSummary(run.restore));
  out.push('## Preservation', '', 'Method: per-row md5 hashes in memory (ids never written). After every migration all rows seeded before must be unchanged; after each seed they must be unchanged except the intended rows listed in run.json (intended_changes). A mismatch stops the run.', '');
  out.push(`Checks: ${run.preservation.length}, all ok: ${run.preservation.every(entry => entry.ok)}`, '');
  if (run.drift) out.push('## Drift against the reference', '', `Equal: ${run.drift.equal} (the hosted helpers rls_auto_enable() and ensure_rls are ignored if present)`, '');
  if (run.error) out.push('## Error', '', run.error, '');
  return `${out.join('\n')}\n`;
}

function endRun(error) {
  const run = state.run;
  if (!run) throw new Error('no rehearsal run is active');
  run.finished_at = new Date().toISOString();
  run.result = error ? 'FAILED' : 'OK';
  if (error) run.error = lib.scrubMessage(`ERROR ${error.message}`).replace(/^ERROR\s*/u, '');
  run.server_version ??= run.reference?.server_version ?? null;
  writeJson('run.json', run);
  fs.writeFileSync(path.join(state.runDir, 'summary.md'), summary());
}

async function main(argv) {
  let args;
  try { args = lib.parseArgs(argv); } catch (error) { console.error(error.message); return 2; }
  beginRun(args.mode);
  let error = null;
  try {
    if (args.mode === 'reference') runReference();
    else if (args.mode === 'upgrade') {
      const upgraded = await runUpgrade();
      state.run.server_version = upgraded.last?.inventory?.server_version ?? null;
    } else {
      if (args.mode === 'all' && !fs.existsSync(path.join(referenceDir, 'reference-catalog.json'))) runReference();
      await runRestorePhase(args.restoreMethod);
    }
  } catch (caught) { error = caught; }
  endRun(error);
  console.log(`${error ? 'FAILED' : 'OK'}: ${state.run.mode}; evidence in ${path.relative(root, state.runDir).replaceAll('\\', '/')}`);
  if (error) console.error(error instanceof Finding ? error.message : `rehearsal error: ${lib.scrubMessage(`ERROR ${error.message}`)}`);
  return error ? 1 : 0;
}

module.exports = {
  rehearsalConfig: lib.rehearsalConfig, assertRehearsalStatus: lib.assertRehearsalStatus, compareSnapshots: lib.compareSnapshots,
  parseArgs: lib.parseArgs, comparePreservation: lib.comparePreservation, fingerprintSql: lib.fingerprintSql,
  parseFingerprintOutput: lib.parseFingerprintOutput, evidenceRows: lib.evidenceRows, sqlstateOf: lib.sqlstateOf,
  scrubMessage: lib.scrubMessage, HOSTED_ALLOWLIST: lib.HOSTED_ALLOWLIST,
  parseStatusJson: lib.parseStatusJson, startStack, stopStack, stackStatus, remainingContainers, runSql, snapshot, createUser, runUpgrade, runReference, stamp, beginRun, isTreeClean,
};

if (require.main === module) {
  const cleanup = () => { try { if (state.running) stopStack(); } catch { console.error('rehearsal stack could not be stopped; check docker ps for pantryflow-kan67'); } };
  process.on('exit', cleanup);
  for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => process.exit(130));
  main(process.argv.slice(2)).then(code => { process.exitCode = code; }, () => { process.exitCode = 1; });
}
