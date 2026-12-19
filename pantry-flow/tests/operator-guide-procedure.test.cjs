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
  const command = bullet(s5, '- **Command.**');
  rule(command, 'answering the prompt in person', ["local stack's psql"], 2, 'step 5 command');
  rule(command, "owner's database role", ['READ COMMITTED'], 0, 'step 5 role');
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

// Structural pins (KAN-278): instead of one exact sentence, a rule names its elements (its route, codes and numbers),
// each must appear in the sentence that holds the anchor, in any order, and the sentence keeps its exact count of
// polarity words. A rewording passes; a deleted rule, an added or removed negation or a changed number fails.
const POLARITY = /\b(?:not|no|never|none|nothing|nor|neither|cannot|unless|without|except|excluding|instead|skip|only)\b/gi;

function rule(text, anchor, elements, polarity, label) {
  const found = sentence(text, anchor);
  requireIn(found, elements, label);
  assert.equal((found.match(POLARITY) || []).length, polarity, `${label}: ${polarity} polarity words (${POLARITY.source}) in: ${found}`);
}

function sentence(text, anchor) {
  const at = text.toLowerCase().indexOf(anchor.toLowerCase());
  assert.ok(at >= 0, `sentence with "${anchor}" exists`);
  const stop = text.lastIndexOf('. ', at);
  const from = Math.max(stop < 0 ? 0 : stop + 2, text.lastIndexOf('\n', at) + 1);
  const ends = [text.indexOf('. ', at + anchor.length), text.indexOf('\n', at)].filter(i => i >= 0);
  return text.slice(from, ends.length ? Math.min(...ends) + 1 : undefined);
}

// Case is ignored in anchors and elements, so a sentence may start with any of them. An element that starts or ends
// with a digit does not match inside a longer number ("at most 5" is not found in "at most 50", "5,000" or "5.5").
function contains(text, element) {
  const hay = text.toLowerCase();
  const needle = element.toLowerCase();
  for (let at = hay.indexOf(needle); at >= 0; at = hay.indexOf(needle, at + 1)) {
    const before = /^\d/.test(needle) && /\d[.,]?$/.test(hay.slice(Math.max(0, at - 2), at));
    const after = /\d$/.test(needle) && /^[.,]?\d/.test(hay.slice(at + needle.length, at + needle.length + 2));
    if (!before && !after) return true;
  }
  return false;
}

function requireIn(text, elements, label) {
  for (const element of elements) assert.ok(contains(text, element), `${label}: needs "${element}"`);
}

function forbidIn(text, elements, label) {
  for (const element of elements) assert.ok(!contains(text, element), `${label}: never "${element}"`);
}

function inOrder(text, markers, label) {
  const at = markers.map(m => text.indexOf(m));
  markers.forEach((m, k) => assert.ok(at[k] >= 0, `${label}: "${m}" exists`));
  assert.ok(at.every((i, k) => k === 0 || at[k - 1] < i), `${label}: in this order: ${markers.join(' | ')}`);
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
  requireIn(prompt, ['read the project name'], 'prompt');
  rule(prompt, 'any other project', ['answer No', 'nothing ran'], 2, 'wrong project at the prompt');
  rule(prompt, 'one rule', ['stop', 'give no verdict', 'do nothing more on this path', 'go to the owner', 'unresolved', 'backstop (section 4 step 4)'], 2, 'Target: rule');
  rule(prompt, '`Target:` line', ['After the command', '`oiqteedkfwmcertgxqga`'], 0, 'Target: line check');
  rule(prompt, 'another project', ['give no verdict', 'go to the owner'], 1, 'wrong Target: line');
  assert.ok(prompt.indexOf('Before you answer') < prompt.indexOf('After the command'), 'the project check comes before the answer');
});

test('guide section 7 step 5 treats a run without a prompt as run', () => {
  const noPrompt = bullet(step(5), '- **No prompt.** The write path always shows a prompt.');
  rule(noPrompt, 'no prompt appears', ['treat it as run', 'unless', '"Nothing was changed"', 'give no verdict', 'do not repeat', 'step 7 (entry B', 'step 6 first', 'not end with exit code 0'], 7, 'no prompt');
  rule(noPrompt, 'step 6 code', ['follows step 6', 'not this rule'], 1, 'step 6 code without a prompt');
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

// "Never resend" is pinned once, in the step 8 rule-list test below.
test('guide section 7 step 8 confirms each send and reruns only a send without an attempt line', () => {
  const s8 = step(8);
  const confirm = bullet(s8, '- **Confirm.**');
  rule(confirm, 'After each send', ['`verdict: accepted`', 'arrived in the ledger mailbox'], 0, 'confirm');
  rule(confirm, 'three minutes', ["Resend's sent list decides", 'absent', 'bounced', 'suppressed', 'failed', 'stop for the owner', 'sent or delivered', 'not in the mailbox', 'ledger gap (section 3)'], 2, 'not in the mailbox');
  inOrder(sentence(confirm, 'three minutes'), ['absent', 'stop for the owner', 'sent or delivered', 'ledger gap'], 'each Resend state keeps its route');
  const noAttempt = bullet(s8, '- **No `attempt` line.**');
  rule(noAttempt, 'without an `attempt` line', ['sent nothing', 'fix the cause', 'run it again'], 3, 'no attempt line');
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
  rule(reply, 'without a deletion', ['step 1 ineligible stop', 'step 9 with the account still there', 'something left behind', 'step 7 incomplete', 'challenge thread', 'not complete yet', 'within the period'], 4, 'nothing-deleted reply');
  rule(reply, 'ineligible account', ['reasoned', 'what the user can do'], 0, 'ineligible reply');
  requireIn(reply, ['legal review', 'Each attempt is noted on tab 1'], 'nothing-deleted reply');
  rule(reply, 'No new challenge', ['while it is open', 'inside the period', 'code stays `used`'], 1, 'no new challenge');
  rule(reply, 'never reuses an earlier g', ['later attempt', 'step 1', 'step 3', 'new one'], 1, 'never reuse g');
  rule(reply, '`refused`', ['owner', 'close the case', 'Closure'], 0, 'refused');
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
  inOrder(s6, ['- `PF_DELETION_CALL_BUSY`', '- `PF_DELETION_STALE`', '- Any other error'], 'step 6 error bullets');
  const busy = bullet(s6, '- `PF_DELETION_CALL_BUSY`');
  rule(busy, 'Wait a minute', ['repeat step 5', 'same g', '`outcome-<g>` check'], 0, 'CALL_BUSY repeat');
  rule(busy, 'Each repeat', ['per-case cap', '`PF_DELETION_STALE`'], 0, 'CALL_BUSY counts against the cap');
  rule(busy, 'cap is reached', ['step 7 (entry B)', '`not_committed` for g', 'go to the owner'], 0, 'CALL_BUSY at the cap');
  rule(busy, 'allowed after the cap', ['not repeated', 'same g', 'step 7 (entry B)', '`not_committed` for g', 'go to the owner', 'new go', 'step 1', 'new g', 'new intent'], 1, 'CALL_BUSY after the cap');
  const stale = bullet(s6, '- `PF_DELETION_STALE`');
  rule(stale, 'win over', ['`PF_DELETION_USE_FUNCTION`', '`40P01`', '`57014`', '"any other error" bullet', 'backend lookup below first', 'rolled back'], 0, 'STALE');
  rule(stale, 'Go to step 7', ['step 7 (entry B)', '`not_committed` for g'], 0, 'STALE route');
  rule(stale, 'unbounded loop', ['No unbounded loop'], 1, 'no unbounded loop');
  rule(stale, 'one counter per case', ['at most 3 runs of step 5', 'first run included', 'a minute apart', '`PF_DELETION_CALL_BUSY`', 'new-g attempts'], 0, 'the cap');
  rule(stale, 'Only the owner', ['only the owner may allow', 'further run', 'after the cap', 'step 1', 'new g', 'new intent', 'tab 1'], 1, 'run after the cap');
  rule(stale, 'its own go', ['does not start a new count of 3'], 1, 'a go does not reset the cap');
  rule(stale, 'one "Nothing deleted" reply', ['end of the sitting', 'not one per attempt'], 2, 'one reply per sitting');
  rule(stale, 'After the cap, entry B', ['`not_committed` for g and the owner'], 0, 'STALE at the cap');
  rule(bullet(s6, '- Any other error'), 'later run of step 5', ['same cap', '`PF_DELETION_STALE`', 'at most 3 runs', 'first run included', 'owner'], 0, 'any other error shares the cap');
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
  rule(entryB, 'who deleted the account', ['first', 'before any send'], 0, 'entry B reads first');
  rule(entryB, 'Dated 2026-12-15', ['KAN-59', 'Task 20', 'replaces the post-activation note of 2026-12-12'], 0, 'dated fix');
  rule(entryB, '`intent-*`', ['every', "Resend's sent list", 'step 1 start time', 'tab 1', 'ledger mailbox', '`user_id`', 'this UUID', 'other than g', 'other generations'], 0, 'ledger read');
  rule(entryB, 'for each of them', ['`outcome-<g′>`', '`account-deleted-<user id>`', "Resend's sent list", 'mailbox'], 0, 'outcome per other generation');
  rule(entryB, 'step 2 returned', ['`not_committed`', 'counts as having'], 0, 'step 2 outcomes count');
  rule(entryB, 'wait 5 minutes', ['after "Rolled back"', 'only open point', '`intent-<g′>` without an outcome', 'read once more'], 2, 'second read');
  inOrder(entryB, ['who deleted the account', '`intent-*`', 'wait 5 minutes', 'first of these that applies decides'], 'the ledger read comes before the routes');
  assert.doesNotMatch(s8, /Dated 2026-12-12: this reading holds only while the barrier is paused/);
  rule(s8, 'not by the editor message', ['decided by step 7', 'ledger read'], 1, 'step 8 decided by step 7');
  rule(s8, 'A 409 on `account-deleted-<user id>`', ['not a resend', 'not a stop'], 2, '409');
  rule(step(1), 'start time', ['note', 'tab 1', 'step 8 reads the ledger from that time'], 0, 'step 1 start time');
});

test('guide section 7 step 8 entry B account gone routes in order: rolled back, own commit, in-app, not decidable', () => {
  const s8 = step(8);
  const starts = ['- **Entry B, account gone:**', '- **Rolled back:**', '- **g\'s own commit:**', '- **Deleted in the app:**', '- **Not decidable:**', '- **Entry B, account still there:**'];
  const order = starts.map(b => s8.indexOf(b));
  assert.ok(order.every(i => i >= 0), 'the entry B routes exist');
  assert.ok(order.every((i, k) => k === 0 || order[k - 1] < i), 'routes in order, before the still-there bullet');
  rule(bullet(s8, starts[0]), 'first of these', ['that applies decides'], 0, 'first route wins');
  // Each route, sentence by sentence: when it applies, what it sends, and what it must never send.
  const table = [
    { start: starts[1], never: ['Send `committed`', 'did commit'], rules: [
      ['step 5 returned', ['`PF_DELETION_INELIGIBLE`', "block's own system faults", '"no request row"', '"Any other error, a lost connection or an editor timeout"', 'earlier run of step 5 with this g may have run'], 5],
      ['whatever the read shows', ['g did not commit'], 1],
      ['Send `not_committed` for g', ['`outcome-<g>`', 'send `account_deleted` only if', 'sent list shows no `account-deleted-<user id>`'], 2],
      ['which g′', ['tab 1', 'if none', 'go to the owner after the sends'], 1]] },
    { start: starts[2], never: ['`not_committed` for g'], rules: [
      ['no other generation', ['every other generation has `not_committed`', 'step 2', 'the function', 'section 4'], 1],
      ['Send `committed` for g', ['`outcome-<g>`', 'send `account_deleted`', '`account-deleted-<user id>`', "only if Resend's sent list shows none"], 2]] },
    { start: starts[3], never: ['Send `committed`', 'did commit'], rules: [
      ['exactly one other generation', ['kind `committed`', 'every other generation has an outcome'], 0],
      ["g's step 5", ['did not commit', 'deleted only once'], 2],
      ['Send `not_committed` for g', ['`outcome-<g>`', 'send `account_deleted` only if', 'sent list shows no `account-deleted-<user id>`'], 2],
      ['Note g′', ['tab 1'], 0]] },
    { start: starts[4], never: ['Send `committed`', 'Send `not_committed`'], rules: [
      ['anything else', ['more than one `committed`'], 3],
      ['Send no generation outcome', ['for g'], 1],
      ['Send `account_deleted` unless', ['already shows it', 'and go to the owner'], 1],
      ['This stop belongs', ['step 8', 'step 7 stays complete'], 0]] },
  ];
  for (const route of table) {
    const text = bullet(s8, route.start);
    route.rules.forEach(([anchor, elements, polarity]) => rule(text, anchor, elements, polarity, route.start));
    forbidIn(text, route.never, route.start);
  }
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
  rule(purge, '`account-deleted` message', ['90 days after it arrived', 'PITR retention plus 30 days', 'if that is later', 'restore selection'], 0, 'account-deleted retention');
  rule(purge, 'When it is purged', ['only it resolves', 'no `outcome-<g>`', 'purged with it'], 3, 'its intent goes with it');
  rule(purge, 'Every message purged', ['deleted from the trash', 'same check', '"Delete forever"'], 1, 'trash');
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
  inOrder(s6, ['run the query again', 'one step 6 check', 'fifth still returns a row', 'Only when it returns no row'], 'lookup limit before the no-row route');
  rule(s6, 'one step 6 check', ['at most 5', 'a minute apart', 'failed lookup and its repeat count among the 5', 'failed fifth lookup is not repeated', 'go to the owner'], 1, 'lookup limit');
  rule(s6, 'fifth still returns a row', ['go to the owner', 'owner, 2026-12-15'], 0, 'fifth lookup with a row');
  rule(s6, 'Only when it returns no row', ['step 7 (entry B)'], 2, 'no row');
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

// Section 5 steps 2 and 4 to 7 (KAN-67): the restore copy path, the containment step (the file
// scripts/rehearsal/containment.sql and its check file), the hosted verification, the access rule and the unban.
// Slices are taken by heading text; a missing marker fails the test instead of reading to the end of the file.
function section5() {
  const text = read(guidePath);
  const start = text.indexOf('\n## 5. Restore selection\n');
  assert.ok(start >= 0, 'guide section 5 exists');
  const end = text.indexOf('\n## ', start + 1);
  assert.ok(end > start, 'guide section 6 follows section 5');
  const slice = text.slice(start, end);
  assert.ok(slice.length > 0 && slice.length < text.length / 2, 'section 5 is a small part of the guide');
  return slice;
}

function between(text, from, to) {
  const a = text.indexOf(from);
  const b = text.indexOf(to);
  assert.ok(a >= 0 && b > a, `"${from}" and "${to}" exist in order`);
  return text.slice(a, b);
}

const restoreStep = () => between(section5(), '\n2. Restore into an isolated **new** project', '\n3. Record each selection');
const containmentStep = () => between(section5(), '\n4. Before any traffic reaches the restored project', '\n5. Verify the restored copy');
const verifyStep = () => between(section5(), '\n5. Verify the restored copy', '\n6. Do not open access');
const accessStep = () => between(section5(), '\n6. Do not open access', '\n7. **Unban.**');
const unbanStep = () => between(section5(), '\n7. **Unban.**', '\n**Loss rule');
const backupsSection = () => between(read(guidePath), '### Backups and restores', '### Preconditions outside the rollout');
const sqlBlocks = text => [...text.matchAll(/```sql\n([\s\S]*?)\n\s*```/g)].map(match => match[1].split('\n').map(line => line.trim()).filter(Boolean));
const sqlFile = name => read(path.resolve(__dirname, '..', 'scripts', 'rehearsal', name))
  .split('\n').map(line => line.trim()).filter(line => line && !line.startsWith('--'));

test('guide section 5 step 4 is the written containment step, not a placeholder', () => {
  const s5 = section5();
  assert.ok(!/not yet written or rehearsed/.test(s5), 'the placeholder status line is gone');
  assert.ok(!/has \*\*not\*\* been run/.test(s5), 'the rehearsal is no longer called not run');
  const step4 = containmentStep();
  assert.ok(step4.includes('`pantry-flow/scripts/rehearsal/containment.sql`'), 'names the file');
  assert.ok(step4.includes('on the **new** project, as `postgres`'), 'role and target');
  assert.ok(step4.includes('Run it before any traffic.'), 'before any traffic');
  assert.ok(step4.includes('deletes every session (refresh tokens and MFA claims cascade), refresh token, one-time token and pending auth code'), 'sessions, refresh tokens, one-time tokens');
  assert.ok(step4.includes('bans the selected users for 100 years'), 'the 100-year ban');
  assert.ok(step4.includes('Ban with a finite date, never `infinity`'), 'never infinity');
  assert.ok(step4.includes('keeps the deletion barrier paused'), 'the barrier stays paused');
});

test('guide section 5 step 4 is runnable on hosted: psql, one transaction, stop on error, the selection literal', () => {
  const step4 = containmentStep();
  assert.ok(step4.includes('the dashboard SQL editor and `supabase db query` cannot run it as written, because `:\'selected\'` is a psql variable'), 'why psql');
  assert.ok(step4.includes('-v ON_ERROR_STOP=1 --single-transaction'), 'stop on error, one transaction');
  assert.ok(step4.includes('-f pantry-flow/scripts/rehearsal/containment.sql'), 'the command runs the file');
  assert.ok(step4.includes('that the selection CLI prints (`--format containment`)'), 'the selection CLI prints the literal');
  assert.ok(/-v selected="<node scripts\/restore-selection\.cjs[^\n]*--format containment>"/.test(step4), 'the command takes the literal from the selection CLI');
  assert.ok(step4.includes('`--single-transaction` and `ON_ERROR_STOP` make it all or nothing'), 'all or nothing');
  const command = /```\n\s*psql [^\n]*\n\s*```/.exec(step4);
  assert.ok(command, 'the psql command is shown');
  assert.ok(!/BEGIN|COMMIT/.test(sqlBlocks(step4)[0].join('\n')), 'no BEGIN or COMMIT in the block: psql supplies the transaction');
});

test('guide section 5 step 4 stops on the production ref and never imports the old signing keys', () => {
  const step4 = containmentStep();
  assert.ok(step4.includes('**Target rule, before running:**'), 'target rule');
  assert.ok(step4.includes('must be the new project and **not** the production ref `oiqteedkfwmcertgxqga`'), 'not the production ref');
  assert.ok(step4.includes('would sign everyone out and ban live users'), 'what production containment does');
  assert.ok(step4.includes('Stop if it is production, and stop if you are unsure.'), 'stop');
  assert.ok(step4.includes("**Never import the old project's JWT secret or signing keys into the new project:**"), 'no old signing keys');
});

test('guide section 5 step 4 shows containment.sql and containment-check.sql statement for statement', () => {
  const step4 = containmentStep();
  const blocks = sqlBlocks(step4);
  assert.equal(blocks.length, 2, 'two sql blocks: the step and its check');
  const file = sqlFile('containment.sql');
  assert.ok(file.length >= 7, 'containment.sql has its statements');
  assert.deepEqual(blocks[0], file, 'the guide block is the file, statement for statement');
  const tables = lines => [...new Set(lines.join('\n').match(/auth\.[a-z_]+/g) || [])].sort();
  assert.ok(tables(file).length >= 5, 'the file names the auth tables');
  assert.deepEqual(tables(blocks[0]), tables(file));
  assert.ok(blocks[0].some(line => /interval '100 years'/.test(line)) && !blocks[0].some(line => /infinity/.test(line)), 'finite ban in the block');
  assert.deepEqual(blocks[1], sqlFile('containment-check.sql'), 'the check block is containment-check.sql');
  assert.ok(step4.includes('`pantry-flow/scripts/rehearsal/containment-check.sql`'), 'names the check file');
});

test('guide section 5 step 4 checks with SQL the owner can run, not with tokens', () => {
  const step4 = containmentStep();
  assert.ok(step4.includes('sessions, refresh_tokens, one_time_tokens, flow_state and oauth_authorizations are 0'), 'the zero counts');
  assert.ok(step4.includes('`selected_banned` equals `selected_present`'), 'banned equals present');
  assert.ok(step4.includes('`paused` is `t`'), 'paused');
  assert.ok(step4.includes('`selected_total` equals the number of UUIDs in the literal the selection tool printed (0 only when it printed `{}`)'), 'total tied to the printed literal');
  assert.ok(step4.includes('If `selected_total` is above 0 and `selected_present` is 0, stop: it is the wrong project or a wrong literal.'), 'present 0 is a stop');
  assert.ok(step4.includes('An empty selection (`{}`) counts only after the owner has confirmed the ledger file and the recovery point and that no intent falls in the window; record that confirmation'), 'empty selection needs the owner');
  assert.ok(/-v ON_ERROR_STOP=1 -v selected="<the same literal>" -f pantry-flow\/scripts\/rehearsal\/containment-check\.sql/.test(step4), 'check stops on error');
  assert.ok(step4.includes('`selected_missing` lists every selected UUID that is not in `auth.users`'), 'missing UUIDs');
  assert.ok(step4.includes("The one sign-in is the owner's **own test account** (outside the selection)"), 'own test account only');
  assert.ok(!/every refresh token from the old project is refused/.test(step4), 'no token-based check');
});

test('guide section 5 step 2: the logical path is a copy, the Pro restore is the restore path', () => {
  const step2 = restoreStep();
  assert.ok(step2.includes('**Restore path (Pro):** the dashboard\'s "Restore to a New Project" from a daily backup') && step2.includes('It is the only path that returns an older state.'), 'Pro restore is the restore path');
  assert.ok(step2.includes('It needs a paid plan with physical backups'), 'paid plan with physical backups');
  assert.ok(step2.includes('a data-only load is a **copy of a live project at the time of the dump**'), 'a copy of a live project');
  assert.ok(step2.includes('it is not a recovery of an older state'), 'not a recovery');
  assert.ok(step2.includes('`supabase db dump --data-only --use-copy --remote=<ref>`'), 'dump from hosted needs --remote');
  assert.ok(step2.includes('`Target:` check of [hosted-cli3](../testing/hosted-cli3.md) section 2 (without `--remote`, CLI 3 dumps the local stack)'), 'target check');
  assert.ok(step2.includes("apply migrations until its migration ledger equals the source's"), 'ledger equals the source, no fixed range');
  assert.ok(!/00001-00008/.test(step2), 'no hard-coded migration range');
  assert.ok(step2.includes('count the rows of **every table in the dump** on the new project'), 'count every dumped table');
  assert.ok(step2.includes('truncate in that same transaction every table that already had rows (log each one)'), 'truncate and log');
  assert.ok(step2.includes('`SET session_replication_role = replica`'), 'replica mode');
  assert.ok(step2.includes('`copyTables` and `dataOnlyStream` in `pantry-flow/scripts/rehearsal/restore.cjs`'), 'names the harness code');
  assert.ok(step2.includes('**milliseconds since the Unix epoch**'), 'at is milliseconds');
  assert.ok(step2.includes('An empty ledger file is refused (exit 2) unless `--allow-empty` is given'), 'empty ledger');
});

test('guide section 1 gates a paid plan on the owner check and keeps the copy and restore paths apart', () => {
  const backups = backupsSection();
  assert.ok(backups.includes('**Owner check before paying for Pro:**') && backups.includes('**physical** daily backups'), 'owner check before paying');
  assert.ok(backups.includes('a likely but unconfirmed fit'), 'Postgres 17.11 fit is unconfirmed');
  assert.ok(backups.includes('"Restore to a New Project" from a daily backup is a database-only physical copy of an older state'), 'restore path');
  assert.ok(backups.includes('is a **copy of a live project as it is at the time of the dump**'), 'logical copy');
  assert.ok(backups.includes("whose migrations equal the source's migration ledger"), 'ledger equality');
  assert.ok(!/00001-00008 applied first/.test(backups), 'no hard-coded migration range');
  assert.ok(backups.includes('Nothing that creates one is enabled before the owner accepts the restore rehearsal'), 'the gate stays');
  assert.ok(backups.includes('pins the production ref'), 're-pointing needs a build');
});

test('guide section 5 step 5 verifies the restored copy read-only before re-apply or opening', () => {
  const step5 = verifyStep();
  assert.ok(step5.includes('`pantry-flow/scripts/catalog-snapshot.sql` and `pantry-flow/scripts/baseline-inventory.sql`'), 'both snapshot files');
  assert.ok(step5.includes('last pre-incident hosted snapshots'), 'compared with the last hosted snapshots');
  assert.ok(step5.includes('`pantry-flow/supabase/tests/database/exposed_surface.test.sql`') && step5.includes('`pg_temp.surface()`'), 'exposed surface');
  assert.ok(step5.includes('Count the rows of each of the five app tables'), 'row counts');
  assert.ok(step5.includes('The pgTAP suite is **not** run against a hosted project'), 'pgTAP not on hosted');
});

test('guide section 5 step 6 keeps the global access rule and names the open owner decision', () => {
  const step6 = accessStep();
  assert.ok(step6.includes('Do not open access until every selected intent is resolved and verified: spec §7 step 6'), 'global rule');
  assert.ok(step6.includes('**open owner decision**; until it is decided, the global rule applies'), 'open owner decision');
});

test('guide section 5 step 7 unbans only an unresolved user, with the per-UUID record', () => {
  const step7 = unbanStep();
  assert.ok(step7.includes("UPDATE auth.users SET banned_until = NULL WHERE id = '<user id>'::uuid;"), 'the unban statement');
  assert.ok(step7.includes("only with the owner's per-UUID record on tab 2"), 'per-UUID record');
  assert.ok(step7.includes('A user in the deleted set is never unbanned'), 'deleted users stay banned');
});
