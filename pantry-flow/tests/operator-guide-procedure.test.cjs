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
  assert.match(bullet(s5, '- **Command.**'), /answering the prompt in person; locally the same file runs through the local stack's psql\. Use the owner's database role at the default READ COMMITTED\.$/);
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
  assert.match(s7, /a request row or a profile remains, stop: send no generation outcome and go to the owner with the counts; `account_deleted` still goes out in step 8 \(it is true\)/);
  const s8 = step(8);
  const entryA = /- \*\*Entry A, account gone:\*\*[^\n]*/.exec(s8);
  assert.ok(entryA, 'step 8 has an entry A line');
  assert.match(entryA[0], /only `account_deleted`/);
  assert.ok(!/outcome-<g>/.test(entryA[0]), 'entry A never sends a g-keyed outcome');
  assert.match(entryA[0], /No generation outcome/);
  assert.match(s8, /never invent a g/);
  assert.match(s8, /g's own commit:\*\* [^\n]*Send `committed` for g/);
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
  const prompt = bullet(s5, '- **Prompt and `Target:`.** Before you answer the prompt');
  assert.match(prompt, /read the project name in it\. On any other project answer No: nothing ran\. This is the `Target:` rule of the preamble, and it is one rule: stop, give no verdict, do nothing more on this path, and go to the owner; the intent for g stays unresolved and the backstop \(section 4 step 4\) resolves it\./);
  assert.match(prompt, /After the command, check that the `Target:` line names `oiqteedkfwmcertgxqga`\. If it names another project, give no verdict and go to the owner\./);
  assert.ok(prompt.indexOf('Before you answer') < prompt.indexOf('After the command'), 'the project check comes before the answer');
});

test('guide section 7 step 5 treats a run without a prompt as run', () => {
  const noPrompt = bullet(step(5), '- **No prompt.** The write path always shows a prompt.');
  assert.match(noPrompt, /If no prompt appears and the command ends, treat it as run, unless it printed "Nothing was changed" \(the "Nothing ran" bullet below\): give no verdict, do not repeat it, and go to step 7 \(entry B; step 6 first if the command did not end with exit code 0\)\./);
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

// Branch completeness of section 7 (KAN-59, review of e8cc775 and its refute). Each pin fails when its rule is removed.
function section4() {
  const text = read(guidePath);
  const start = text.indexOf('\n## 4. Operator reconciliation');
  const end = text.indexOf('\n## 5. ', start + 1);
  assert.ok(start >= 0 && end > start, 'guide section 4 exists');
  return text.slice(start, end);
}

function preamble() {
  const exec = executionText();
  return exec.slice(0, exec.search(/^1\. \*\*/m));
}

test('guide section 7 refuses step 5 for a g that has an outcome and restarts at step 1', () => {
  const s5 = step(5);
  assert.match(bullet(s5, '- **Outcome check.**'), /Look in the ledger mailbox and in Resend's sent list for any `outcome-<g>`\. If one exists, do not run step 5 with this g: go back to step 1 with a new g \(new reads, the step 2 fence, a new step 3 and a new intent;/);
  assert.ok(s5.indexOf('any `outcome-<g>`') < s5.indexOf('Run it as one file'), 'the outcome check comes before the run instructions');
});

test('guide section 7 compares the UUID and g right before step 5', () => {
  const s5 = step(5);
  assert.match(s5, /Right before the run, compare the UUID and the g in the step 5 file with the UUID on tab 1 and the g of step 3; on any difference do not run it, and fix the file\./);
  assert.ok(s5.indexOf('- **File.**') < s5.indexOf('Right before the run') && s5.indexOf('Right before the run') < s5.indexOf('- **Prompt and `Target:`.**'), 'the compare comes after the file is saved and right before the prompt');
});

test('guide section 4 step 4 runs the whole step 6 check before not_committed for an open case', () => {
  const s4step4 = /^4\. If the account exists[^\n]*/m.exec(section4());
  assert.ok(s4step4, 'section 4 step 4 exists');
  const rule = s4step4[0];
  assert.match(rule, /check tab 1 of the support log for an open section 7 case of that UUID\. If there is one \(its operator g is recorded there, section 7 step 3\), run the whole section 7 step 6 check for g first: the backend lookup and the role read with its criterion\./);
  assert.match(rule, /If the lookup returns a backend, wait or end it as step 6 says and look again, within step 6's limit of 5 lookups \(this is its own step 6 check\); if the fifth still returns a row, go to the owner\. Only with no backend and the criterion met, send, and note on the case that g is closed/);
  assert.ok(rule.indexOf('check tab 1') < rule.indexOf('Only with no backend'), 'the case check comes before the send');
});

test('guide section 7 step 3 records g on tab 1 before the intent', () => {
  assert.match(step(3), /record g on the case's row on tab 1 now, before the intent/);
  assert.match(read(guidePath), /the operator generation g of each section 7 attempt/);
});

test('guide section 7 step 8 still sends account_deleted after a stopped send', () => {
  assert.match(step(8), /A stop for the owner under any rule above does not hold back the other message of an entry that sends two: send it in the same sitting, so `account_deleted` still follows a `committed` that was not accepted/);
});

test('guide section 7 step 8 compares the UUID and g before every send', () => {
  assert.match(step(8), /Before every send, compare the UUID and the g in the command with the UUID on tab 1 and the g of step 3; on any difference send nothing and fix the command\./);
});

test('guide section 7 step 8 notes both outcomes on tab 2', () => {
  assert.match(step(8), /When `not_committed` and `committed` both exist for g, the owner notes both keys on tab 2 and which one the step 7 reads show to be true; `account_deleted` decides restores\./);
});

test('guide section 7 step 8 entry B still there restarts at step 1 with a new g and a new intent', () => {
  assert.match(bullet(step(8), '- **Entry B, account still there:**'), /The case stays open; a later attempt restarts at step 1 with a new g and a new intent\./);
});

test('guide section 7 step 9 orders the stopped ending first and lets it win', () => {
  const s9 = step(9);
  const order = ['- **Stopped for the owner**', '- **Step 7 read the account as gone**', '- **The account is still there:**'].map(b => s9.indexOf(b));
  assert.ok(order.every(i => i >= 0), 'the three endings exist');
  assert.ok(order[0] < order[1] && order[1] < order[2], 'stopped first, then gone, then still there');
  assert.match(s9, /in this order \(the first bullet that applies wins\)/);
  assert.match(bullet(s9, '- **Stopped for the owner**'), /this bullet comes first and wins over the two below/);
});

test('guide section 7 step 9 stopped ending sends the notice only after a clean step 7 and sets completed', () => {
  const stopped = bullet(step(9), '- **Stopped for the owner**');
  assert.match(stopped, /only if step 7 read the account as gone, found no request row, profile or household left, and the stop was not raised inside step 7 itself \(the entry A email-lookup hit, a trigger count other than 1 and a failed read count as "step 7 incomplete"\), the deletion notice of the next bullet still goes out once step 7 is complete, and it sets the case to `completed`/);
});

test('guide section 7 step 9 stopped ending sends the nothing-deleted reply otherwise and never waits', () => {
  const stopped = bullet(step(9), '- **Stopped for the owner**');
  assert.match(stopped, /In every other stopped case \(the account still there, anything left behind with the account gone, or step 7 incomplete\) the "Nothing deleted" reply goes out instead, and a later attempt starts only with the owner's answer\. No case waits without a reply\./);
  assert.match(stopped, /The owner's answer on the stop is due within the reply period of the privacy notice\./);
});

test('guide section 7 step 9 completes the case and sends the B4 notice only on "account gone"', () => {
  const s9 = step(9);
  const gone = bullet(s9, '- **Step 7 read the account as gone**');
  assert.match(gone, /set the case to `completed`/);
  assert.match(gone, /worded as in the interim runbook B4 step 4/);
  assert.ok(!/B4 step 4/.test(bullet(s9, '- **The account is still there:**')) && !/B4 step 4/.test(bullet(s9, '- **Stopped for the owner**')), 'only the account-gone ending names the deletion notice wording');
  assert.equal((section7().match(/B4 step 4/g) || []).length, 1, 'the deletion notice wording appears once in section 7');
});

test('guide section 7 step 9 sends no deletion notice and never reuses g when the account is still there', () => {
  const still = bullet(step(9), '- **The account is still there:**');
  assert.match(still, /Send no deletion notice; the account was not deleted\./);
  assert.match(still, /Send the "Nothing deleted" reply/);
  assert.match(still, /never reuses g, and uses a new g/);
});

test('guide section 7 defines "go to the owner" and ties it to step 9', () => {
  const pre = preamble();
  assert.match(pre, /"Go to the owner" below means: the owner writes a note on tab 2 \(date, UUID, g if chosen, the step, what was seen\), the case stays open, and step 9 applies its first bullet, "Stopped for the owner": the reply to the requester still goes out, and a stop never holds a case without a reply\./);
  assert.match(pre, /The owner's answer on the stop is due within the reply period of the privacy notice\./);
  assert.match(pre, /The daily check \(section 3\) and section 4 are the backstop for any intent left unresolved\./);
});

test('guide section 7 step 1 gives the ineligible stop a record and a reply, and keeps the case open', () => {
  assert.match(step(1), /Note the attempt on tab 1 and send the "Nothing deleted" reply \(Deadlines and notices\); the case stays open, and a later attempt restarts at step 1 with a new g\./);
  assert.match(step(1), /and for step 9 this is a "Stopped for the owner" case\./);
});

test('guide section 7 sends the nothing-deleted reply in the challenge thread and never reuses g', () => {
  const reply = bullet(section7(), '- **Nothing deleted.**');
  assert.match(reply, /the reply goes as a reply in the challenge thread and is short and neutral: the deletion is not complete yet and will be completed, or answered with reasons, within the period/);
  assert.match(reply, /\(the step 1 ineligible stop, step 9 with the account still there, or a stop with the account gone and something left behind or step 7 incomplete \(step 9\), where the deletion is likewise not complete yet\)/);
  assert.match(reply, /For an ineligible account the reply is reasoned and names what the user can do\. Wording subject to legal review/);
  assert.match(reply, /No new challenge is issued while it is open and inside the period; the code stays `used`\. Each attempt is noted on tab 1\./);
  assert.match(reply, /A later attempt restarts at step 1 and never reuses an earlier g; step 3 chooses a new one\./);
  assert.match(reply, /The owner may close the case as `refused` \(see Closure\)\./);
});

test('guide section 7 names the case closure states, when a case is refused, and the closure date', () => {
  const closure = bullet(section7(), '- **Closure.**');
  assert.match(closure, /four states: `completed`[^\n]*`refused`[^\n]*`no-match`[^\n]*`expired`/);
  assert.match(closure, /`refused` \(the owner decides that the account cannot be deleted, for example an ineligibility that will not be repaired within the period, and sends the reasoned final reply in the challenge thread\)/);
  assert.match(closure, /not the code states of C3/);
  assert.match(closure, /The closure date is the date of the final reply \(for `expired`, the expiry date\)/);
  assert.match(closure, /A case still open at the end of the period goes to the owner\./);
});

test('guide section 7 step 6 sends the INELIGIBLE ending to the nothing-deleted reply', () => {
  const inelig = bullet(step(6), '- `PF_DELETION_INELIGIBLE`');
  assert.match(inelig, /for step 9 this is a "Stopped for the owner" case, which sends the "Nothing deleted" reply, not the deletion notice\./);
});

test('guide section 7 sends "no request row" with a re-read count of 1 to entry B', () => {
  const noRow = bullet(step(6), '- `operator deletion: no request row for user`');
  assert.match(noRow, /With 0, the account is gone: go to step 7 \(entry A\)\. With 1, the account is still there: go to step 7 \(entry B\) and send `not_committed` for g in step 8; compare the UUID in the step 5 file with the UUID on tab 1, and run step 2 again before any later attempt\./);
});

test('guide section 7 compares every UUID and g with tab 1 and checks Target: on every hosted command', () => {
  const pre = preamble();
  assert.match(pre, /Also before step 1, before step 5 and before every send: compare the user UUID in every file and command of this case \(the step 5 file, the step 7 reads and every send included, entry B as well as entry A\) with the UUID on the case's row on tab 1, and the g in the step 5 file and in every send keyed by g with the g of step 3 \(step 2's `not_committed` for a returned UUID carries that returned id, not g\)\. On any mismatch stop, run and send nothing, and fix the file\./);
  assert.match(pre, /After every hosted command of this section \(the reads of steps 1, 2, 6 and 7 included, not only step 5\), check that the `Target:` line names `oiqteedkfwmcertgxqga`\. If it names another project, stop: give no verdict, do nothing more on that path, and go to the owner; this rule wins over any other route of a step for that command\./);
});

test('guide section 7 repeats a failed read once and then goes to the owner', () => {
  assert.match(preamble(), /A read that errors is repeated once; if it errors again, go to the owner \(one limit for every read of steps 1, 2, 6 and 7\)\./);
  assert.match(step(6), /A lookup or role read that fails \(an error, the prompt answered No, a timeout\) is repeated once; if it fails again, go to the owner\. Never repeat step 5 for it\./);
});

test('guide section 7 step 2 re-reads the row after another outcome and defers a wrong Target: to the preamble', () => {
  assert.match(step(2), /Any other outcome \(another error, the prompt answered No, a lost connection or lost output; a wrong `Target:` is the rule before step 1 instead\): read the request row again on the write path \(step 5 form, SELECT only\) before step 3, and repeat step 2 once if the fence did not run; if it still did not run, go to the owner\./);
});

test('guide section 7 entry A checks the dashboard and entry B compares the UUID before its sends', () => {
  const s7 = step(7);
  const entryA = bullet(s7, '- **Entry A: from step 1');
  assert.match(entryA, /Before any send of entry A: compare the UUID in the step 7 file with the UUID on tab 1, and confirm in the dashboard that the detail page of that UUID and the C1 email lookup both show no account\./);
  assert.match(entryA, /If the email lookup shows an account, stop: this is not entry A; send nothing, compare the UUIDs, and go to the owner/);
  assert.match(bullet(s7, '- **Entry B: from step 5'), /Before any send of entry B, compare the UUID in the step 7 file with the UUID on tab 1 and the g with the g of step 3\./);
  assert.match(bullet(step(8), '- **Entry A, account gone:**'), /after the UUID and dashboard checks of step 7 \(entry A\)/);
  assert.match(section7(), /the one exception is the check in section 7 step 7, entry A, which repeats the lookup as a check, not as a new identification/);
});

test('guide section 7 step 5 repeats or fences when nothing ran', () => {
  const nothing = bullet(step(5), '- **Nothing ran**');
  assert.match(nothing, /\(the prompt answered No on the right project, or no prompt and "Nothing was changed"\)/);
  assert.match(nothing, /Repeat step 5 with the same g in the same sitting, after the `outcome-<g>` check above; or else go to step 7 \(entry B\) and send `not_committed` for g in step 8\./);
});

test('guide section 7 step 6 caps PF_DELETION_CALL_BUSY and bounds every other rolled-back error', () => {
  const s6 = step(6);
  const busy = bullet(s6, '- `PF_DELETION_CALL_BUSY`');
  assert.match(busy, /Each repeat counts against the per-case cap of the `PF_DELETION_STALE` bullet below\. When the cap is reached, go to step 7 \(entry B\), send `not_committed` for g in step 8, and go to the owner\./);
  assert.match(busy, /On a run the owner allowed after the cap, `PF_DELETION_CALL_BUSY` is not repeated with the same g: go to step 7 \(entry B\), send `not_committed` for g in step 8, and go to the owner; a further run needs a new go and restarts at step 1 with a new g and a new intent\.$/);
  const stale = bullet(s6, '- `PF_DELETION_STALE`');
  assert.match(stale, /`PF_DELETION_USE_FUNCTION`, SQLSTATE `40P01` and `57014` returned by step 5/);
  assert.match(stale, /The cap is one counter per case: at most 3 runs of step 5 in total, the first run included, a minute apart, counting the `PF_DELETION_CALL_BUSY` repeats with the same g and the new-g attempts together\. Only the owner may allow a further run after the cap; it restarts at step 1 with a new g and a new intent, and is recorded on tab 1\. Each further run needs its own go from the owner; a go does not start a new count of 3 \(owner, 2026-12-15\)\. Between attempts of one sitting, note each attempt on tab 1 and send one "Nothing deleted" reply at the end of the sitting, not one per attempt\. After the cap, entry B with `not_committed` for g and the owner\. No unbounded loop\./);
  assert.match(stale, /\(these win over the "any other error" bullet below; for `57014` do the backend lookup below first\)/);
  assert.match(s6, /Any later run of step 5 in this case counts against the same cap as the `PF_DELETION_STALE` bullet above \(at most 3 runs of step 5 per case, the first run included, then the owner\)\./);
});

test('guide section 7 step 6 sends the block faults to the owner without a later attempt', () => {
  const faults = bullet(step(6), "- The block's own");
  assert.match(faults, /`operator deletion: barrier value differs from the value read at the start` and `operator deletion: user still exists after the delete`, and `PF_DELETION_UNSUPPORTED_ISOLATION`: system faults\./);
  assert.match(faults, /Go to step 7 \(entry B\), send `not_committed` for g in step 8, and go to the owner\. No new g and no later attempt without the owner; this wins over the later-attempt wording of step 9\./);
});

test('guide section 7 step 7 stops on a household or trigger count and names the re-pause statement', () => {
  const s7 = step(7);
  assert.match(s7, /If the account is gone but a request row or a profile remains, stop: send no generation outcome and go to the owner with the counts; `account_deleted` still goes out in step 8 \(it is true\)\./);
  assert.match(s7, /The same stop applies when the household count is not 0 with the account gone\. If the trigger count is not 1, stop too: send no generation outcome, run no dashboard deletion, and go to the owner; with the account gone `account_deleted` still goes out\./);
  assert.match(s7, /set it to true at once with the re-pause statement of section 1 \(re-pause rule, first bullet: `UPDATE public\.account_deletion_admission SET paused=true WHERE id=1;`/);
});

test('guide section 7 step 1 reads paused before the account-gone jump', () => {
  assert.match(step(1), /read `paused` as P first/);
});

test('guide section 7 step 8 says an account_deleted message resolves the intents', () => {
  assert.match(step(8), /is resolved by the `account_deleted` message \(section 3 step 3\); no generation outcome is sent\./);
});

test('guide section 7 step 8 entry B account gone reads the ledger before any send', () => {
  const s8 = step(8);
  const entryB = bullet(s8, '- **Entry B, account gone:**');
  assert.match(entryB, /first tell who deleted the account, before any send of this entry\./);
  assert.match(entryB, /Dated 2026-12-15 \(KAN-59, I-c Task 20; replaces the post-activation note of 2026-12-12\)/);
  assert.match(entryB, /List every `intent-\*` subject in Resend's sent list from the step 1 start time noted on tab 1, open each one in the ledger mailbox and read its `user_id`: those with this UUID, other than g, are the other generations\./);
  assert.match(entryB, /A generation that step 2 returned and resolved with `not_committed` counts as having `not_committed`\./);
  assert.match(entryB, /for the routes after "Rolled back", if the only open point is an `intent-<g′>` without an outcome, wait 5 minutes and read once more\./);
  assert.doesNotMatch(s8, /Dated 2026-12-12: this reading holds only while the barrier is paused/);
  assert.match(s8, /decided by step 7 \(for entry B with the account gone, together with the ledger read below\), not by the editor message/);
  assert.match(s8, /A 409 on `account-deleted-<user id>` in this entry means the function's own message arrived first: it is not a resend and not a stop\./);
  assert.match(step(1), /note the start time of this step \(owner's local time\) on the case's row on tab 1; step 8 reads the ledger from that time\./);
});

test('guide section 7 step 8 entry B account gone routes in order: rolled back, own commit, in-app, not decidable', () => {
  const s8 = step(8);
  const starts = ['- **Entry B, account gone:**', '- **Rolled back:**', '- **g\'s own commit:**', '- **Deleted in the app:**', '- **Not decidable:**', '- **Entry B, account still there:**'];
  const order = starts.map(b => s8.indexOf(b));
  assert.ok(order.every(i => i >= 0), 'the entry B routes exist');
  assert.ok(order.every((i, k) => k === 0 || order[k - 1] < i), 'routes in order, before the still-there bullet');
  assert.match(bullet(s8, starts[0]), /Then the first of these that applies decides:$/);
  const back = bullet(s8, starts[1]);
  assert.match(back, /step 5 returned one of the errors of the step 6 bullets from `PF_DELETION_INELIGIBLE` to the block's own system faults \(not "no request row", and not the last bullet, "Any other error, a lost connection or an editor timeout"\), and no earlier run of step 5 with this g may have run \(no prompt, lost connection, timeout\)\. g did not commit, whatever the read shows\./);
  assert.match(back, /send `account_deleted` only if Resend's sent list shows no `account-deleted-<user id>`\. Note on tab 1 which g′ the read shows as `committed`; if none, go to the owner after the sends\./);
  assert.match(back, /Send `not_committed` for g \(key `outcome-<g>`\)/);
  assert.doesNotMatch(back, /Send `committed`/);
  const own = bullet(s8, starts[2]);
  assert.match(own, /no other generation has `committed`, and every other generation has `not_committed` \(sent by step 2, by the function or by section 4\)\./);
  assert.match(own, /Send `committed` for g \(key `outcome-<g>`\), and send `account_deleted` \(key `account-deleted-<user id>`\) only if Resend's sent list shows none\./);
  const app = bullet(s8, starts[3]);
  assert.match(app, /exactly one other generation g′ has `outcome-<g′>` with kind `committed`, and every other generation has an outcome\./);
  assert.match(app, /Send `not_committed` for g \(key `outcome-<g>`\), and send `account_deleted` only if Resend's sent list shows no `account-deleted-<user id>`/);
  assert.doesNotMatch(app, /Send `committed`/);
  const none = bullet(s8, starts[4]);
  assert.match(none, /Send no generation outcome for g\. Send `account_deleted` unless Resend's sent list already shows it, and go to the owner\./);
  assert.match(none, /This stop belongs to step 8; step 7 stays complete\./);
});

test('guide section 7 deploy gate closes the entry B item with the dated fix', () => {
  const text = read(guidePath);
  const gate = text.slice(text.indexOf('### Deploy-gate checklist'), text.indexOf('\n## 2. '));
  const item = bullet(gate, '- [x] **Section 7 entry B before activation (post-activation note, 2026-12-12; section 7 step 8):**');
  assert.match(item, /\*\*Done 2026-12-15, after the pause was lifted, under the owner's disposition of 2026-12-14:\*\* until this fix was merged, a section 7 case ran only after a re-pause\./);
  assert.match(item, /Section 7 step 8 now tells the two apart with a ledger read \("Entry B, account gone"\); the read has not run anywhere yet \("Not claimed"\)\./);
});

test('guide "Not claimed" lists the entry B ledger read as not run and no longer claims activation is open', () => {
  const text = read(guidePath);
  assert.match(text, /and the entry B ledger read of step 8 \(added 2026-12-15, after the run on X; it has not run anywhere, local or hosted\)\./);
  assert.doesNotMatch(text, /Activation is not done and stays on owner HOLD/);
  assert.doesNotMatch(text, /; and activation\. These stay open under I-c\./);
});

test('guide "Not claimed" lists the late-start residual of step 5', () => {
  assert.match(read(guidePath), /whether the Management API can start a timed-out step 5 statement late, after the step 6 lookup found no backend/);
});

test('guide section 7 step 6 scopes "everything rolls back" to errors the statement returned', () => {
  assert.match(step(6), /\(this holds for an error the statement itself returned; a lost connection or a timeout is the last bullet below\)/);
});

test('guide ledger mailbox records the owner facts', () => {
  const text = read(guidePath);
  const mailbox = text.slice(text.indexOf('**Ledger mailbox.**'), text.indexOf('\nThe check:'));
  assert.match(mailbox, /^- Provider: Google Workspace; the ledger mailbox is `contact@mwsoftworks\.com` \(owner, 2026-12-12\)\.$/m);
  assert.match(mailbox, /^- Two-factor authentication on the mailbox: on \(owner, 2026-12-12\)\.$/m);
  assert.match(mailbox, /^- Who has access: the owner only \(owner, 2026-12-12\)\.$/m);
  assert.match(mailbox, /^- Spam and trash purge period: 30 days \(owner, 2026-12-12\)\. The daily check therefore also deletes the purged ledger messages from the trash \(item 5\)\.$/m);
  assert.doesNotMatch(mailbox, /OWNER TO FILL/);
});

test('guide daily check keeps account-deleted messages 90 days with the restore floor', () => {
  const text = read(guidePath);
  const purge = text.slice(text.indexOf('\n5. Purge:'), text.indexOf('\n6. Look at the function'));
  assert.match(purge, /An `account-deleted` message is kept 90 days after it arrived in the mailbox \(owner decision, 2026-12-12\), or the longest backup or PITR retention plus 30 days after it arrived if that is later, because the restore selection of spec §7 reads it\./);
  assert.match(purge, /When it is purged, an intent that only it resolves \(one with no `outcome-<g>`\) is purged with it/);
  assert.match(purge, /Every message purged here is also deleted from the trash in the same check \("Delete forever"\), so no stated period runs longer \(owner decision, 2026-12-12\)\./);
});

test('guide section 7 states the 3-day period of the privacy notice', () => {
  assert.match(section7(), /^- \*\*Period\.\*\* The case is completed, or answered with a reasoned reply, within the period in the privacy notice, 3 days \(owner, 2026-12-12; the notice says "We reply within 3 days"\), subject to legal review\.$/m);
});

test('guide support log records the accepted Google Workspace data-processing terms', () => {
  assert.match(read(guidePath), /^- \*\*Data-processing terms:\*\* the owner has accepted the Google Workspace Cloud Data Processing Addendum \(owner, 2026-12-12; review legal question 6\)\. The contracting Google entity is still an owner check \(B5 legal readiness\)\.$/m);
});

// KAN-222 (2026-12-15): steps 5 and 8 as short lists, the parked PR #207 minors and two owner rulings of 2026-12-15.
test('guide section 7 step 5 lists the checks before the run, then the block, then the after-run routes and the rationale', () => {
  const s5 = step(5);
  const before = ['- **Outcome check.**', '- **File.**', '- **Shell.**', '- **Command.**', '- **Terminal.**', '- **CLI version.**', '- **Compare.**', '- **Prompt and `Target:`.**'];
  const after = ['- **Exit code 0.**', '- **No prompt.**', '- **Nothing ran**'];
  const marks = [s5.indexOf('Before you run, in this order:'), ...before.map(b => s5.indexOf(b)), s5.indexOf('```sql\n   DO $$'),
    s5.indexOf('   After the run (an error that the transaction returns, a lost connection or a timeout is step 6; a prompt answered No or "Nothing was changed" is the "Nothing ran" bullet below):'), ...after.map(b => s5.indexOf(b)), s5.indexOf('   Why it is built this way:')];
  assert.ok(marks.every(i => i >= 0), 'every list item, the block and the rationale exist');
  assert.ok(marks.every((i, k) => k === 0 || marks[k - 1] < i), 'checks, block, after-run routes and rationale in this order');
  assert.match(bullet(s5, '- **Exit code 0.**'), /A step 5 that ends with exit code 0 needs no step 6; record "step 6 not needed"\./);
  const why = bullet(s5, '   Why it is built this way:');
  assert.match(why, /`supabase db query` opens one connection per invocation, so a gate between separate statements cannot hold a transaction open\./);
  assert.match(why, /The first statement inside the block sets the backend's `application_name` to `pf-operator-<g>`, before the barrier `FOR UPDATE` read/);
  assert.match(why, /`deletion_require_read_committed` refuses any isolation level other than READ COMMITTED\./);
  assert.match(why, /Locally the CLI refuses a file with more than one statement;/);
  assert.match(why, /any `RAISE` rolls back everything the block did, including the barrier flip and the marker\./);
  assert.match(why, /On hosted the write path runs as `postgres` \(role read 2026-12-11\)\.$/);
  assert.match(bullet(s5, '- **File.**'), /Replace the two placeholders and nothing else\.$/);
  assert.match(bullet(s5, '- **CLI version.**'), /The shell, terminal and prompt behavior in this list is known for CLI 3\.2\.0 only\. The version is checked before step 1 \(`--version` must read `3\.2\.0`\)\.$/);
  assert.ok(!/\bonce\b/.test(s5.slice(0, s5.indexOf('\n'))), 'the step 5 lead-in does not say the block runs once');
});

test('guide section 7 step 6 bounds the backend lookup at 5 lookups, then the owner', () => {
  const s6 = step(6);
  assert.match(s6, /and run the query again\. Run the lookup at most 5 times in one step 6 check, a minute apart; a failed lookup and its repeat count among the 5, so a failed fifth lookup is not repeated: go to the owner\. If the fifth still returns a row, go to the owner \(owner, 2026-12-15\)\. Only when it returns no row, go to step 7 \(entry B\)\./);
});

test('guide section 7 step 8 lists one rule per bullet before the entries', () => {
  const s8 = step(8);
  const rules = ['- **Only a real g.**', '- **Compare.**', '- **Confirm.**', '- **No `attempt` line.**', '- **Never resend.**', '- **The other message still goes.**', '- **Both outcomes.**'];
  const marks = [s8.indexOf('Rules for every send:'), ...rules.map(r => s8.indexOf(r)), s8.indexOf('Then, by the entry of step 7:'), s8.indexOf('- **Entry A, account gone:**')];
  assert.ok(marks.every(i => i >= 0), 'every rule bullet and the entry lead-in exist');
  assert.ok(marks.every((i, k) => k === 0 || marks[k - 1] < i), 'rules in order, before the entries');
  assert.match(bullet(s8, '- **Never resend.**'), /After an `attempt` line, do not run the send again: a second run is a resend; go to the owner\.$/);
  assert.match(bullet(s8, '- **Only a real g.**'), /never invent a g\.$/);
});

test('guide section 7 states the cap and the one reply per sitting wherever a later attempt follows', () => {
  assert.match(bullet(step(9), '- **The account is still there:**'), /never reuses g, and uses a new g; it counts against the per-case cap of step 6\./);
  assert.match(bullet(section7(), '- **Nothing deleted.**'), /Each attempt is noted on tab 1\. Several attempts in one sitting get one reply, at the end of the sitting \(step 6, the cap\)\./);
});

test('guide section 7 step 9 says why a trigger-count stop with the account gone sends the nothing-deleted reply', () => {
  const stopped = bullet(step(9), '- **Stopped for the owner**');
  assert.match(stopped, /A trigger count other than 1 with the account gone therefore sends the "Nothing deleted" reply even though `account_deleted` goes out in step 8: the reply errs on the safe side, and the deletion notice goes out once the owner has resolved the stop and step 7 is complete\./);
});
