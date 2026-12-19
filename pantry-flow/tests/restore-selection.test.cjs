const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { selectForRestore, DAY_MS } = require('../scripts/restore-selection.cjs');

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const T = Date.parse('2026-12-01T12:00:00Z');
const H = 3600 * 1000;
const rec = (kind, user, at, request = null) => ({ at, key: `${kind}-${request}`, kind, user, request });
const sel = records => selectForRestore(records, T);
const NONE = { deleted: [], unresolved: [], selected: [] };

test('DAY_MS is 24 hours', () => assert.equal(DAY_MS, 24 * 3600 * 1000));

test('V02-a: no records for a user puts it in no set', () => {
  assert.deepEqual(sel([]), NONE);
  assert.deepEqual(sel([rec('intent', B, T, 'g1'), rec('committed', B, T, 'g1')]).unresolved, []);
});

test('V02-b: only an intent is unresolved, not deleted', () => {
  assert.deepEqual(sel([rec('intent', A, T - H, 'g1')]), { deleted: [], unresolved: [A], selected: [A] });
});

test('V02-c: intent plus committed after T is deleted, not unresolved', () => {
  assert.deepEqual(sel([rec('intent', A, T - H, 'g1'), rec('committed', A, T + H, 'g1')]), { deleted: [A], unresolved: [], selected: [A] });
});

test('V02-d: account_deleted is deleted as well', () => {
  const out = sel([rec('intent', A, T - H, 'g1'), rec('committed', A, T + H, 'g1'), rec('account_deleted', A, T + 2 * H)]);
  assert.deepEqual(out, { deleted: [A], unresolved: [], selected: [A] });
});

test('V02b: the outcome time counts, not the intent age', () => {
  const out = sel([rec('intent', A, T - 48 * H, 'g1'), rec('committed', A, T + H, 'g1')]);
  assert.deepEqual(out.deleted, [A]);
});

test('V02c-1: old committed plus in-window account_deleted is deleted', () => {
  const out = sel([rec('intent', A, T - 31 * H, 'g1'), rec('committed', A, T - 30 * H, 'g1'), rec('account_deleted', A, T - 2 * H)]);
  assert.deepEqual(out, { deleted: [A], unresolved: [], selected: [A] });
});

test('V02c-2: not_committed for g1 does not resolve an open g2', () => {
  const out = sel([rec('intent', A, T - H, 'g1'), rec('not_committed', A, T - H, 'g1'), rec('intent', A, T - H, 'g2')]);
  assert.deepEqual(out, { deleted: [], unresolved: [A], selected: [A] });
});

test('V02c-3: intent plus not_committed only is in no set', () => {
  assert.deepEqual(sel([rec('intent', A, T - H, 'g1'), rec('not_committed', A, T - H, 'g1')]), NONE);
});

test('window boundary: exactly T-24h is deleted, one ms older is not', () => {
  const at = T - DAY_MS;
  assert.deepEqual(sel([rec('intent', A, at - H, 'g1'), rec('committed', A, at, 'g1')]).deleted, [A]);
  assert.deepEqual(sel([rec('intent', A, at - H, 'g1'), rec('committed', A, at - 1, 'g1')]), NONE);
  assert.deepEqual(sel([rec('account_deleted', A, at)]).deleted, [A]);
  assert.deepEqual(sel([rec('account_deleted', A, at - 1)]), NONE);
});

test('an old account_deleted resolves an intent with no outcome', () => {
  assert.deepEqual(sel([rec('intent', A, T - 80 * H, 'g1'), rec('account_deleted', A, T - 70 * H)]), NONE);
});

test('a committed outside the window resolves its intent without selecting', () => {
  assert.deepEqual(sel([rec('intent', A, T - 90 * H, 'g1'), rec('committed', A, T - 80 * H, 'g1')]), NONE);
});

test('an outcome of another user does not resolve the intent', () => {
  const out = sel([rec('intent', A, T - H, 'g1'), rec('not_committed', B, T - H, 'g1')]);
  assert.deepEqual(out.unresolved, [A]);
});

test('two users mixed: sorted, no duplicates, selected is the union', () => {
  const out = sel([
    rec('intent', B, T - H, 'g1'),
    rec('intent', A, T - H, 'g1'), rec('committed', A, T + H, 'g1'), rec('account_deleted', A, T + 2 * H),
    rec('intent', B, T - H, 'g1'),
  ]);
  assert.deepEqual(out, { deleted: [A], unresolved: [B], selected: [A, B] });
  const swapped = sel([rec('committed', B, T, 'g1'), rec('committed', A, T, 'g1'), rec('intent', B, T, 'g2'), rec('intent', A, T, 'g2')]);
  assert.deepEqual(swapped, { deleted: [A, B], unresolved: [A, B], selected: [A, B] });
});

test('validation: TypeError naming the index, never the user value', () => {
  const secret = 'secret-user-value';
  const cases = [
    [rec('weird', secret, T, 'g1')],
    [rec('intent', secret, T, null)],
    [rec('committed', secret, T, null)],
    [rec('intent', 42, T, 'g1')],
    [rec('account_deleted', secret, Number.NaN)],
    [null],
  ];
  for (const records of cases) {
    assert.throws(() => sel(records), error => error instanceof TypeError && /record 0/.test(error.message) && !error.message.includes(secret));
  }
  assert.throws(() => sel([rec('account_deleted', A, T), rec('bogus', A, T)]), /record 1/);
  assert.throws(() => selectForRestore([], Number.NaN), TypeError);
  assert.throws(() => selectForRestore([], '2026'), TypeError);
  assert.throws(() => selectForRestore('x', T), TypeError);
});

const cli = args => spawnSync(process.execPath, [path.join(__dirname, '..', 'scripts', 'restore-selection.cjs'), ...args], { encoding: 'utf8' });

test('CLI: reads a jsonl ledger and prints the selection', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'restore-selection-'));
  try {
    const file = path.join(dir, 'ledger.jsonl');
    fs.writeFileSync(file, [rec('intent', A, T - H, 'g1'), rec('committed', A, T + H, 'g1'), rec('intent', B, T, 'g1')].map(r => JSON.stringify(r)).join('\n') + '\n');
    const result = cli(['--ledger', file, '--recovery-point', '2026-12-01T13:00:00+01:00']);
    assert.equal(result.status, 0);
    assert.deepEqual(JSON.parse(result.stdout), { deleted: [A], unresolved: [B], selected: [A, B], recoveryPoint: '2026-12-01T12:00:00.000Z' });
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('CLI: usage errors give one fixed line, exit 2, empty stdout', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'restore-selection-'));
  try {
    const bad = path.join(dir, 'bad.jsonl');
    fs.writeFileSync(bad, 'secret-content-xyz\n');
    const good = path.join(dir, 'good.jsonl');
    fs.writeFileSync(good, '');
    const runs = [
      [], ['--ledger', good], ['--recovery-point', '2026-12-01T12:00:00Z'],
      ['--ledger', good, '--recovery-point', '2026-12-01T12:00:00Z', '--extra', 'x'],
      ['--ledger', good, '--recovery-point', 'not a time'],
      ['--ledger', good, '--recovery-point', '2026-12-01'],
      ['--ledger', path.join(dir, 'missing.jsonl'), '--recovery-point', '2026-12-01T12:00:00Z'],
      ['--ledger', bad, '--recovery-point', '2026-12-01T12:00:00Z'],
    ];
    const lines = new Set();
    for (const args of runs) {
      const result = cli(args);
      assert.equal(result.status, 2, args.join(' '));
      assert.equal(result.stdout, '');
      assert.equal(result.stderr.trim().split('\n').length, 1);
      assert.ok(!result.stderr.includes('secret-content-xyz'));
      lines.add(result.stderr);
    }
    assert.equal(lines.size, 1);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
