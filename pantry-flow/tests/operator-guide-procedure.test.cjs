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

// Safety rules added after the hosted section 7 run on X (2026-12-11, PR #204). Each pin fails when its rule is removed.
function bullet(text, start) {
  const at = text.indexOf(start);
  assert.ok(at >= 0, `bullet "${start}" exists`);
  const end = text.indexOf('\n', at);
  return text.slice(at, end < 0 ? undefined : end);
}

test('guide section 7 checks the CLI version and SUPABASE_* before step 1', () => {
  const exec = executionText();
  const pre = exec.slice(0, exec.search(/^1\. \*\*/m));
  assert.match(pre, /Before step 1, in the shell that runs every hosted command of this case/);
  assert.match(pre, /the CLI version must read `3\.2\.0` \(`node node_modules\\supabase\\dist\\supabase\.js --version`\)/);
  assert.match(pre, /no `SUPABASE_\*` variable may be set/);
  assert.match(pre, /If either check fails, stop before step 1; nothing has changed/);
});

test('guide section 7 step 5 routes on the prompt and the Target: line', () => {
  const s5 = step(5);
  assert.match(s5, /`SUPABASE_YES` answers the prompt by itself/);
  assert.match(s5, /not piped or redirected, and never with `--yes`/);
  const prompt = bullet(s5, '- Before you answer the prompt');
  assert.match(prompt, /read the project name in it\. On any other project answer No: nothing ran\. Go to step 7 \(entry B\); with the account still there, send `not_committed` for g\./);
  assert.match(prompt, /After the command, check that the `Target:` line names `oiqteedkfwmcertgxqga`\. If it names another project, give no verdict and go to the owner\./);
  assert.ok(prompt.indexOf('Before you answer') < prompt.indexOf('After the command'), 'the project check comes before the answer');
});

test('guide section 7 step 5 treats a run without a prompt as run', () => {
  const noPrompt = bullet(step(5), '- The write path always shows a prompt.');
  assert.match(noPrompt, /If no prompt appears and the command ends, treat it as run, unless it printed "Nothing was changed" \(next bullet\): give no verdict, do not repeat it, and go to step 7 \(entry B; step 6 first if the command did not end with exit code 0\)\./);
  assert.match(noPrompt, /A step 6 code in the output \(for example `PF_DELETION_CALL_BUSY`\) follows step 6, not this rule\./);
});

test('guide section 7 step 6 sends "no request row" after a possibly-run step 5 to entry B first', () => {
  const s6 = step(6);
  const noRow = bullet(s6, '- `operator deletion: no request row for user`');
  assert.match(noRow, /if an earlier run of step 5 with this g may have run \(no prompt, lost connection, timeout\), that run committed: go to step 7 \(entry B\) with this g\. Otherwise/);
  assert.ok(noRow.indexOf('(entry B)') >= 0 && noRow.indexOf('(entry B)') < noRow.indexOf('(entry A)'), 'the entry B route is read before the entry A route');
  assert.match(step(7), /\*\*Entry B: from step 5 or any other branch of step 6\*\*, including "no request row" after a step 5 that may have run/);
});

test('guide section 7 step 6 counts a "no row" lookup only after the one-row role read', () => {
  const s6 = step(6);
  assert.match(s6, /Only when it returns no row, go to step 7 \(entry B\)/);
  assert.match(s6, /right after the lookup and in a separate run on the same path, read the role/);
  const role = /```sql\n\s*SELECT current_user,[\s\S]*?```/.exec(s6);
  assert.ok(role, 'step 6 has the role read');
  assert.match(role[0], /rolsuper FROM pg_catalog\.pg_roles WHERE rolname = current_user\) AS super/);
  assert.match(role[0], /pg_catalog\.pg_has_role\(current_user, 'pg_read_all_stats', 'USAGE'\) AS read_all_stats/);
  assert.ok(s6.indexOf('FROM pg_stat_activity') < role.index, 'the role read follows the lookup');
  assert.match(s6, /A "no row" from the lookup counts only when `current_user` here is `postgres`[^\n]*, or `super` or `read_all_stats` is true\. Otherwise stop and go to the owner\./);
});

test('guide section 7 step 6 routes PF_DELETION_INELIGIBLE to not_committed', () => {
  const inelig = bullet(step(6), '- `PF_DELETION_INELIGIBLE`');
  assert.match(inelig, /do not retry\. Go to step 7 \(entry B\) and send `not_committed` for g in step 8\./);
});

test('guide section 7 step 8 confirms each send and never resends', () => {
  const s8 = step(8);
  assert.match(s8, /After each send, confirm `verdict: accepted` and that the subject arrived in the ledger mailbox\./);
  assert.match(s8, /If it is not there within three minutes, Resend's sent list decides: absent, bounced, suppressed or failed is a stop for the owner; sent or delivered but not in the mailbox is a ledger gap \(section 3\)\./);
  assert.match(s8, /Any output without an `attempt` line \(Refused or Failed\) sent nothing; fix the cause and run it again\./);
  assert.match(s8, /After an `attempt` line, do not run the send again: a second run is a resend; go to the owner\./);
});

// Branch completeness of section 7 (KAN-59, review of e8cc775). Each pin fails when its rule is removed.
function section4() {
  const text = read(guidePath);
  const start = text.indexOf('\n## 4. Operator reconciliation');
  const end = text.indexOf('\n## 5. ', start + 1);
  assert.ok(start >= 0 && end > start, 'guide section 4 exists');
  return text.slice(start, end);
}

test('guide section 7 refuses step 5 for a g that has an outcome, and section 4 step 4 spares an open case', () => {
  const s5 = step(5);
  assert.match(s5, /Before it, look in the ledger mailbox and in Resend's sent list for any `outcome-<g>`\. If one exists, do not run step 5 with this g: go back to step 3 with a new g and a new intent/);
  assert.ok(s5.indexOf('any `outcome-<g>`') < s5.indexOf('Run it as one file'), 'the outcome check comes before the run instructions');
  const s4step4 = /^4\. If the account exists[^\n]*/m.exec(section4());
  assert.ok(s4step4, 'section 4 step 4 exists');
  assert.match(s4step4[0], /check tab 1 of the support log for an open section 7 case of that UUID\. If there is one and g is its operator g[^\n]*run the section 7 step 6 backend lookup first \(no `pf-operator-<g>` backend\), then send, and note on the case that g is closed/);
  assert.ok(s4step4[0].indexOf('check tab 1') < s4step4[0].indexOf('then send'), 'the case check comes before the send');
});

test('guide section 7 step 8 still sends account_deleted after a stopped send', () => {
  assert.match(step(8), /That stop does not hold back the other message of the entry: send it in the same sitting, so `account_deleted` still follows a `committed` that was not accepted/);
});

test('guide section 7 step 9 sends the deletion notice only when step 7 read the account as gone', () => {
  const s9 = step(9);
  const gone = bullet(s9, '- **Step 7 read the account as gone:**');
  assert.match(gone, /set the case to `completed`/);
  assert.match(gone, /worded as in the interim runbook B4 step 4/);
  const still = bullet(s9, '- **The account is still there:**');
  assert.match(still, /Send no deletion notice; the account was not deleted\./);
  assert.match(still, /Send the "Nothing deleted" reply/);
  assert.match(still, /a later attempt restarts at step 1 with a new g/);
  assert.ok(!/B4 step 4/.test(still), 'the account-still-there ending never uses the deletion notice wording');
  assert.equal((s9.match(/B4 step 4/g) || []).length, 1, 'the deletion notice wording appears once, in the account-gone ending');
  assert.match(bullet(s9, '- **Stopped for the owner:**'), /step 9 waits for the owner's answer/);
});

test('guide section 7 gives the step 1 ineligible stop a record and a reply, and keeps the case open', () => {
  assert.match(step(1), /Note the attempt on tab 1 and send the "Nothing deleted" reply \(Deadlines and notices\); the case stays open, and a later attempt restarts at step 1 with a new g\./);
  const text = section7();
  const reply = bullet(text, '- **Nothing deleted.**');
  assert.match(reply, /the deletion is not complete yet and will be completed, or answered with reasons, within the period/);
  assert.match(reply, /For an ineligible account the reply is reasoned and names what the user can do\. Wording subject to legal review/);
  assert.match(reply, /No new challenge is issued while it is open and inside the period; the code stays `used`\. Each attempt is noted on tab 1\./);
});

test('guide section 7 names the case closure states and the closure date', () => {
  const closure = bullet(section7(), '- **Closure.**');
  assert.match(closure, /four states: `completed`[^\n]*`refused`[^\n]*`no-match`[^\n]*`expired`/);
  assert.match(closure, /not the code states of C3/);
  assert.match(closure, /The closure date is the date of the final reply/);
  assert.match(closure, /A case still open at the end of the period goes to the owner\./);
});

test('guide section 7 sends "no request row" with a re-read count of 1 to entry B', () => {
  const noRow = bullet(step(6), '- `operator deletion: no request row for user`');
  assert.match(noRow, /With 0, the account is gone: go to step 7 \(entry A\)\. With 1, the account is still there: go to step 7 \(entry B\) and send `not_committed` for g in step 8; compare the UUID in the step 5 file with the UUID on tab 1, and run step 2 again before any later attempt\./);
});

test('guide section 7 compares every UUID with tab 1 and checks Target: on every hosted command', () => {
  const exec = executionText();
  const pre = exec.slice(0, exec.search(/^1\. \*\*/m));
  assert.match(pre, /Also before step 1, and again before any send of entry A: compare the user UUID in every file and command of this case with the UUID on the case's row on tab 1\. On any difference stop and fix the file\./);
  assert.match(pre, /After every hosted command of this section \(the reads of steps 1, 2, 6 and 7 included, not only step 5\), check that the `Target:` line names `oiqteedkfwmcertgxqga`\. If it names another project, give no verdict and go to the owner\./);
  const entryA = bullet(step(7), '- **Entry A: from step 1');
  assert.match(entryA, /Before any send of entry A: compare the UUID in the step 7 file with the UUID on tab 1, and confirm in the dashboard that the detail page of that UUID and the C1 email lookup both show no account\./);
  assert.match(bullet(step(8), '- **Entry A, account gone:**'), /after the UUID and dashboard checks of step 7 \(entry A\)/);
});

test('guide section 7 step 5 repeats or fences when nothing ran', () => {
  const nothing = bullet(step(5), '- Nothing ran');
  assert.match(nothing, /\(the prompt answered No on the right project, or no prompt and "Nothing was changed"\)/);
  assert.match(nothing, /Repeat step 5 with the same g in the same sitting, after the `outcome-<g>` check above; or else go to step 7 \(entry B\) and send `not_committed` for g in step 8\./);
});

test('guide section 7 step 6 caps PF_DELETION_CALL_BUSY and sends the block faults to the owner', () => {
  const s6 = step(6);
  const busy = bullet(s6, '- `PF_DELETION_CALL_BUSY`');
  assert.match(busy, /at most 3 repeats, a minute apart\. If the third repeat fails too, go to step 7 \(entry B\), send `not_committed` for g in step 8, and go to the owner\./);
  const faults = bullet(s6, "- The block's own");
  assert.match(faults, /`PF_DELETION_UNSUPPORTED_ISOLATION`: system faults\. Go to step 7 \(entry B\), send `not_committed` for g in step 8, and go to the owner\. No new g and no later attempt without the owner\./);
  assert.match(s6, /A lookup or role read that fails \(an error, the prompt answered No, a timeout\) is repeated; never repeat step 5 for it\./);
});

test('guide section 7 step 7 stops on a trigger count other than 1 and re-pauses with the named statement', () => {
  const s7 = step(7);
  assert.match(s7, /The same stop applies when the household count is not 0 with the account gone\. If the trigger count is not 1, stop too: send no message, run no dashboard deletion, and go to the owner\./);
  assert.match(s7, /set it to true at once with the re-pause statement of section 1 \(re-pause rule, first bullet: `UPDATE public\.account_deletion_admission SET paused=true WHERE id=1;`/);
  assert.match(step(1), /read `paused` as P first/);
  assert.match(step(2), /Any other outcome \(another error, the prompt answered No, a wrong `Target:`, a lost connection or lost output\): read the request row again on the write path/);
  assert.match(step(8), /is resolved by the `account_deleted` message \(section 3 step 3\); no generation outcome is sent\./);
  assert.match(step(8), /Dated 2026-12-12: this reading holds only while the barrier is paused\./);
});
