const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

// Operator guide section 7 step 5 and the pgTAP helper pg_temp.deletion_operator_sql hold the same DO block.
// The guide fills two placeholders by hand, the helper through format(%L); everything else must be equal.
const guidePath = path.resolve(__dirname, '..', '..', 'docs', 'release-readiness', '2026-12-06-in-app-deletion-operator-guide.md');
const pgtapPath = path.resolve(__dirname, '..', 'supabase', 'tests', 'database', 'account_deletion.test.sql');
const read = file => fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');

function guideBlock(text) {
  const start = text.indexOf('## 7. External deletion request');
  assert.ok(start >= 0, 'guide section 7 exists');
  const section = text.slice(start);
  const lines = section.split('\n');
  const doStarts = lines.filter(line => /^\s*DO \$\$$/.test(line)).length;
  assert.equal(doStarts, 1, 'guide section 7 has exactly one DO block');
  const from = lines.findIndex(line => /^\s*DO \$\$$/.test(line));
  assert.ok(from >= 0, 'guide section 7 has a DO block');
  const to = lines.findIndex((line, i) => i > from && /^\s*END \$\$;$/.test(line));
  assert.ok(to > from, 'guide DO block ends');
  const indent = /^\s*/.exec(lines[from])[0].length;
  return lines.slice(from, to + 1).map(line => line.slice(indent)).join('\n');
}

function helperBlock(text) {
  const match = /format\(\$op\$(DO \$\$\n[\s\S]*?\nEND \$\$;)\$op\$,/.exec(text);
  assert.ok(match, 'pgTAP helper pg_temp.deletion_operator_sql has a DO block');
  return match[1];
}

test("the operator guide's procedure equals the pgTAP helper's text", () => {
  const guide = guideBlock(read(guidePath));
  const helper = helperBlock(read(pgtapPath));
  assert.equal((guide.match(/'<user id>'::uuid|'<g>'::uuid/g) || []).length, 2, 'guide has exactly the two placeholders');
  assert.equal((helper.match(/%L::uuid/g) || []).length, 2, 'helper has exactly the two placeholders');
  const normalize = text => text.replace(/'<user id>'::uuid|'<g>'::uuid|%L::uuid/g, '<X>');
  assert.equal(normalize(guide), normalize(helper));
  assert.match(guide, /FOR UPDATE/);
});

// The surrounding procedure text: each item below once cost an unsafe or unreachable path in review.
function section7() {
  const text = read(guidePath);
  const start = text.indexOf('## 7. External deletion request');
  assert.ok(start >= 0, 'guide section 7 exists');
  const end = text.indexOf('\n## ', start + 1);
  return text.slice(start, end < 0 ? undefined : end);
}

function executionText() {
  const text = section7();
  const from = text.indexOf('\n### Execution\n');
  const to = text.indexOf('\n### Locked-out user');
  assert.ok(from >= 0 && to > from, 'Execution heading and the locked-out block exist');
  return text.slice(from, to);
}

function step(n) {
  const exec = executionText();
  const at = exec.search(new RegExp(`^${n}\\. \\*\\*`, 'm'));
  assert.ok(at >= 0, `execution step ${n} exists`);
  const next = exec.slice(at + 1).search(new RegExp(`^${n + 1}\\. \\*\\*`, 'm'));
  return next < 0 ? exec.slice(at) : exec.slice(at, at + 1 + next);
}

test('guide section 7 keeps the identity challenge C1 to C8 before Execution', () => {
  const text = section7();
  const challenge = text.indexOf('### Identity challenge');
  const execution = text.indexOf('\n### Execution\n');
  assert.ok(challenge >= 0 && execution > challenge, 'challenge comes before Execution');
  for (let n = 1; n <= 8; n += 1) {
    assert.ok(text.slice(challenge, execution).includes(`- **C${n}. `), `item C${n}`);
  }
});

test('guide section 7 keeps the execution steps 1 to 9 in order', () => {
  const titles = [...executionText().matchAll(/^(\d+)\. \*\*([^*]+)\*\*/gm)].map(m => `${m[1]}|${m[2].replace(/[.,:]+$/, '')}`);
  assert.deepEqual(titles, [
    '1|Read the state', '2|Fence, always', '3|Choose the generation', '4|Send the intent', '5|Run the transaction',
    '6|If the transaction reports an error', '7|Verify in a new session', '8|Send the outcome', '9|Record',
  ]);
});

test('guide section 7 keeps the account-gone path, the backend check and the one-statement file', () => {
  const s1 = step(1);
  assert.match(s1, /SELECT count\(\*\) FROM auth\.users WHERE id='<user id>'::uuid;[^\n]*go to step 7/);
  assert.ok(s1.indexOf('FROM auth.users') < s1.indexOf('FROM public.account_deletion_requests'), 'account read comes first');
  assert.match(step(2), /PF_DELETION_ACCOUNT_GONE[^\n]*go to step 7/);
  assert.match(step(2), /55P03/);
  const s5 = step(5);
  assert.match(s5, /Run it as one file, never statement by statement/);
  assert.match(s5, /db query --remote=oiqteedkfwmcertgxqga --workdir <isolated> --file <absolute path>/);
  assert.ok(!s5.replace('(no `--read-only`)', '').includes('--read-only'), 'the run form is not read-only');
  assert.match(s5, /READ COMMITTED/);
  // One file, one statement: a single top-level DO ... END $$; with both post-checks raising inside the block.
  const sql = /```sql\n([\s\S]*?)```/.exec(s5)[1].replace(/^ {3}/gm, '');
  assert.match(sql, /^DO \$\$\n[\s\S]*\nEND \$\$;\n$/, 'exactly one DO block and nothing after it but a newline');
  assert.equal((sql.match(/\bEND \$\$;/g) || []).length, 1, 'exactly one END $$;');
  assert.equal((sql.match(/\bDO \$\$/g) || []).length, 1, 'exactly one DO $$');
  assert.ok(!/\bCOMMIT\b/.test(sql) && !/\bSET LOCAL\b/.test(sql), 'no COMMIT or SET LOCAL anywhere');
  assert.ok(!/^BEGIN;/m.test(sql), 'no top-level BEGIN; statement');
  const marker = "PERFORM pg_catalog.set_config('application_name', 'pf-operator-' || v_request::text, true);";
  assert.ok(sql.includes(marker), 'the block sets the application_name marker');
  assert.ok(sql.indexOf(marker) < sql.indexOf('FOR UPDATE'), 'the marker is set before the barrier FOR UPDATE read');
  assert.ok(sql.indexOf(marker) > sql.indexOf('\nBEGIN\n'), 'the marker is inside the block');
  assert.match(sql, /IS DISTINCT FROM v_paused THEN\n\s*RAISE EXCEPTION/);
  assert.match(sql, /IF EXISTS \(SELECT 1 FROM auth\.users WHERE id=v_user\) THEN\n\s*RAISE EXCEPTION/);
  assert.ok(sql.indexOf('delete_own_account') < sql.indexOf('IS DISTINCT FROM v_paused'), 'the checks come after the delete');
  assert.ok(!/^SELECT /m.test(sql), 'no separate gate statement outside the DO block');
  const s6 = step(6);
  assert.match(s6, /FROM pg_stat_activity/);
  assert.match(s6, /application_name = 'pf-operator-' \|\| '<g>'::uuid::text/);
  assert.match(s6, /pg_terminate_backend/);
  assert.match(s6, /PF_DELETION_USE_FUNCTION/);
  assert.match(step(7), /no `pf-operator-<g>` backend/);
  assert.match(step(9), /`fenced` row remains/);
});

test('guide section 7 sends only account_deleted when the account was already gone', () => {
  const s6 = step(6);
  assert.match(s6, /`fenced` row stays/);
  assert.match(s6, /no request row[^\n]*go to step 7 \(entry A\)/);
  assert.match(step(1), /go to step 7 \(entry A\)/);
  assert.match(step(2), /PF_DELETION_ACCOUNT_GONE[^\n]*go to step 7 \(entry A\)/);
  const s7 = step(7);
  assert.match(s7, /\*\*Entry A: from step 1, step 2, or the "no request row" branch of step 6\*\*/);
  assert.match(s7, /Skip the `pf-operator-<g>` backend check/);
  assert.match(s7, /a request row or a profile remains, stop: send no message/);
  const s8 = step(8);
  const entryA = /- \*\*Entry A, account gone:\*\*[^\n]*/.exec(s8);
  assert.ok(entryA, 'step 8 has an entry A line');
  assert.match(entryA[0], /only `account_deleted`/);
  assert.ok(!/outcome-<g>/.test(entryA[0]), 'entry A never sends a g-keyed outcome');
  assert.match(entryA[0], /No generation outcome/);
  assert.match(s8, /never invent a g/);
  assert.match(s8, /Entry B, account gone:\*\* `committed` for g/);
});
