const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

// Quality assessment 2026-11-30, L-02: the beta checklist's header said "Two lines are met (B1, B12)"
// while the table already marked six lines met. The header's three lists must match the status cells.
const checklist = path.resolve(__dirname, '..', '..', 'docs', 'release-readiness', '2026-11-21-beta-entry-checklist.md');

function parse(text) {
  const rows = new Map();
  for (const line of text.split(/\r?\n/)) {
    const match = /^\| (B\d+) \|/.exec(line);
    if (!match) continue;
    const status = line.split('|')[6].trim();
    let state = 'open';
    if (status.startsWith('**Met')) state = 'met';
    else if (status.startsWith('**Conditionally accepted')) state = 'conditional';
    rows.set(match[1], state);
  }
  const header = text.split(/\r?\n/).find(line => line.startsWith('**Status:'));
  const list = label => {
    const found = new RegExp(`${label} lines: ([^.]*)\\.`).exec(header ?? '');
    if (!found) return null;
    // "none" marks an empty list (every line met, or none conditionally accepted).
    return found[1].trim() === 'none' ? [] : found[1].split(',').map(entry => entry.trim()).filter(Boolean);
  };
  return { rows, header: { met: list('Met'), conditional: list('Conditionally accepted'), open: list('Open') } };
}

function problems({ rows, header }) {
  const found = [];
  for (const [state, listed] of Object.entries(header)) {
    if (!listed) { found.push(`the header has no ${state} list`); continue; }
    const actual = [...rows].filter(([, s]) => s === state).map(([line]) => line);
    const missing = actual.filter(line => !listed.includes(line));
    const extra = listed.filter(line => !actual.includes(line));
    if (missing.length || extra.length) found.push(`${state}: header lists ${listed.join(', ')}, table says ${actual.join(', ')}`);
  }
  // Every gate line appears in exactly one of the header's lists.
  const all = Object.values(header).flatMap(listed => listed ?? []);
  for (const line of rows.keys()) {
    const count = all.filter(entry => entry === line).length;
    if (count !== 1 && all.length) found.push(`${line} appears ${count} times in the header lists`);
  }
  return found;
}

test('the beta checklist header lists exactly the lines the table marks met, conditionally accepted and open', () => {
  const parsed = parse(fs.readFileSync(checklist, 'utf8'));
  assert.ok(parsed.rows.size >= 13, `found ${parsed.rows.size} gate lines`);
  assert.deepEqual(problems(parsed), []);
});

test('the check reports a stale header, a line marked met in the table only, and a missing list', () => {
  const table = ['| B1 | a | s | w | e | **Met 2026-11-21** | — |', '| B2 | a | s | w | e | **Open:** x | — |', '| B3 | a | s | w | e | **Conditionally accepted** y | — |'];
  const doc = header => [header, '', ...table].join('\n');
  assert.deepEqual(problems(parse(doc('**Status: NO-GO.** Met lines: B1. Conditionally accepted lines: B3. Open lines: B2.'))), []);
  assert.equal(problems(parse(doc('**Status: NO-GO.** Met lines: B1, B2. Conditionally accepted lines: B3. Open lines: B2.'))).length, 2);
  assert.match(problems(parse(doc('**Status: NO-GO.** Two lines are met (B1, B12).'))).join(';'), /no met list/);
});

test('"none" is an empty list, and still fails when the table has a line in that state', () => {
  const met = ['| B1 | a | s | w | e | **Met 2026-11-21** | — |', '| B2 | a | s | w | e | **Met 2026-12-01** | — |'];
  const doc = (header, table) => [header, '', ...table].join('\n');
  assert.deepEqual(problems(parse(doc('**Status: NO-GO.** Met lines: B1, B2. Conditionally accepted lines: none. Open lines: none.', met))), []);
  const withOpen = [met[0], '| B2 | a | s | w | e | **Open:** x | — |'];
  const found = problems(parse(doc('**Status: NO-GO.** Met lines: B1. Conditionally accepted lines: none. Open lines: none.', withOpen)));
  assert.deepEqual(found, ['open: header lists , table says B2', 'B2 appears 0 times in the header lists']);
});
