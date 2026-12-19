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

const withLedger = (content, run) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'restore-selection-'));
  try {
    const file = path.join(dir, 'ledger.jsonl');
    fs.writeFileSync(file, content);
    return run(file, dir);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
};
const ONE = `${JSON.stringify(rec('intent', A, T - H, 'g1'))}\n`;
const POINT = '2026-12-01T12:00:00Z';

test('CLI: malformed command lines give the one fixed usage line, exit 2, empty stdout', () => {
  withLedger(ONE, (good, dir) => {
    const runs = [
      [], ['--ledger', good], ['--recovery-point', POINT],
      ['--ledger', good, '--recovery-point', POINT, '--extra', 'x'],
      ['--ledger', good, '--recovery-point', POINT, '--format', 'yaml'],
      ['--ledger', good, '--ledger', good, '--recovery-point', POINT],
      ['--ledger', good, '--recovery-point'],
    ];
    const lines = new Set();
    for (const args of runs) {
      const result = cli(args);
      assert.equal(result.status, 2, args.join(' '));
      assert.equal(result.stdout, '');
      assert.equal(result.stderr.trim().split('\n').length, 1);
      lines.add(result.stderr);
    }
    assert.equal(lines.size, 1);
    assert.match([...lines][0], /milliseconds since the epoch/);
    assert.ok(dir);
  });
});

test('CLI: an unreadable or non-JSON ledger gives its own fixed message and never echoes the content', () => {
  withLedger('secret-content-xyz\n', (bad, dir) => {
    const result = cli(['--ledger', bad, '--recovery-point', POINT]);
    assert.equal(result.status, 2);
    assert.equal(result.stdout, '');
    assert.equal(result.stderr.trim(), 'ledger line 1 is not valid JSON');
    const missing = cli(['--ledger', path.join(dir, 'missing.jsonl'), '--recovery-point', POINT]);
    assert.equal(missing.status, 2);
    assert.equal(missing.stderr.trim(), 'cannot read the ledger file');
  });
});

test('CLI: a bad record prints its index message, not the usage line, and never the user value', () => {
  withLedger(`${JSON.stringify(rec('intent', A, T, 'g1'))}\n${JSON.stringify({ ...rec('intent', 'secret-user-value', T, null) })}\n`, file => {
    const result = cli(['--ledger', file, '--recovery-point', POINT]);
    assert.equal(result.status, 2);
    assert.equal(result.stderr.trim(), 'invalid ledger record 1');
    assert.ok(!result.stderr.includes('secret-user-value'));
  });
});

test('CLI: an empty-string user is an invalid record', () => {
  assert.throws(() => sel([rec('intent', '', T, 'g1')]), /record 0/);
  withLedger(`${JSON.stringify(rec('account_deleted', '', T))}\n`, file => {
    assert.equal(cli(['--ledger', file, '--recovery-point', POINT]).stderr.trim(), 'invalid ledger record 0');
  });
});

test('CLI: an empty ledger is refused with exit 2 unless --allow-empty', () => {
  for (const content of ['', '\n  \n']) {
    withLedger(content, file => {
      const refused = cli(['--ledger', file, '--recovery-point', POINT]);
      assert.equal(refused.status, 2);
      assert.equal(refused.stdout, '');
      assert.match(refused.stderr, /^the ledger has no records \(a truncated or wrong file\?\); pass --allow-empty only if the ledger is truly empty\n$/);
      const allowed = cli(['--ledger', file, '--recovery-point', POINT, '--allow-empty']);
      assert.equal(allowed.status, 0);
      assert.deepEqual(JSON.parse(allowed.stdout), { ...NONE, recoveryPoint: '2026-12-01T12:00:00.000Z' });
    });
  }
});

test('CLI: a recovery point that is not a real time is refused (no calendar roll-over)', () => {
  const bad = ['2026-02-31T10:00:00Z', '2026-13-01T10:00:00Z', '2026-12-01T24:00:00Z', '2026-12-01T10:60:00Z', '2026-12-01T10:00:60Z', '2026-04-31T00:00:00+01:00',
    'not a time', '2026-12-01', '2026-12-01T12:00:00', '1764590400000'];
  withLedger(ONE, file => {
    for (const point of bad) {
      const result = cli(['--ledger', file, '--recovery-point', point]);
      assert.equal(result.status, 2, point);
      assert.equal(result.stdout, '', point);
    }
    assert.equal(cli(['--ledger', file, '--recovery-point', '2026-02-31T10:00:00Z']).stderr.trim(), 'the recovery point is not a real ISO 8601 time with an offset or Z');
  });
  const { parseRecoveryPoint } = require('../scripts/restore-selection.cjs');
  assert.equal(parseRecoveryPoint('2028-02-29T10:00:00Z'), Date.parse('2028-02-29T10:00:00Z'), 'a real leap day passes');
  assert.equal(parseRecoveryPoint('2026-12-01T13:00+01:00'), T);
  assert.equal(parseRecoveryPoint('2026-12-01T12:00:00.500Z'), T + 500);
  assert.equal(parseRecoveryPoint('2027-02-29T10:00:00Z'), null);
});

test('CLI: --format containment prints the selected users as the psql array literal', () => {
  const a = '11111111-1111-4111-8111-111111111111';
  const b = '22222222-2222-4222-8222-222222222222';
  const ledger = [rec('intent', a, T - H, 'g1'), rec('intent', b, T - H, 'g1'), rec('committed', b, T + H, 'g1')].map(r => JSON.stringify(r)).join('\n');
  withLedger(`${ledger}\n`, file => {
    const result = cli(['--ledger', file, '--recovery-point', POINT, '--format', 'containment']);
    assert.equal(result.status, 0);
    assert.equal(result.stdout, `{${a},${b}}\n`);
  });
  withLedger(ONE.replace(A, 'not-a-uuid'), file => {
    const result = cli(['--ledger', file, '--recovery-point', POINT, '--format', 'containment']);
    assert.equal(result.status, 2);
    assert.equal(result.stdout, '');
    assert.equal(result.stderr.trim(), 'a selected user is not a lower-case UUID');
  });
  withLedger(`${JSON.stringify(rec('intent', B, T - H, 'g1'))}\n${JSON.stringify(rec('not_committed', B, T - H, 'g1'))}\n`, file => {
    assert.equal(cli(['--ledger', file, '--recovery-point', POINT, '--format', 'containment']).stdout, '{}\n');
  });
});
