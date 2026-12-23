const { test } = require('node:test');
const assert = require('node:assert/strict');
const { workflowText, jobBlock } = require('./workflow-jobs.cjs');

// KAN-108: a failed scheduled run must become visible. The scheduled-alert job opens (or comments on) an issue,
// so it must need every other job, carry the only write permission, and run no repository code.
// Reads the workflow file only: no network, no shared state.

const SCHEDULED_ALERT_IF = [
  'if: >-',
  "  !cancelled() && (contains(needs.*.result, 'failure') || contains(needs.*.result, 'cancelled')) &&",
  "  (github.event_name == 'schedule' || (github.event_name == 'workflow_dispatch' && inputs.alert_drill))",
].map(line => `    ${line}`).join('\n');
const ALERT_DRILL_IF = "if: github.event_name == 'workflow_dispatch' && inputs.alert_drill";

const jobNames = workflow => {
  const jobs = workflow.slice(workflow.indexOf('\njobs:\n'));
  return [...jobs.matchAll(/^ {2}([a-z][\w-]*):$/gm)].map(match => match[1]);
};

const alertNeeds = workflow => {
  const match = /^ {4}needs: \[([^\]]*)\]$/m.exec(jobBlock(workflow, 'scheduled-alert'));
  assert.ok(match, 'scheduled-alert has a needs list');
  return match[1].split(',').map(name => name.trim()).filter(Boolean);
};

// The jobs the alert would not hear about; empty means every other job is covered, with no unknown names.
const uncovered = workflow => {
  const others = jobNames(workflow).filter(name => name !== 'scheduled-alert');
  const needs = alertNeeds(workflow);
  return { missing: others.filter(name => !needs.includes(name)), unknown: needs.filter(name => !others.includes(name)) };
};

test('the workflow-level permissions are exactly contents: read, and no other top-level permissions key exists', () => {
  const workflow = workflowText();
  const header = workflow.slice(0, workflow.indexOf('\njobs:\n'));
  assert.ok(header.includes('\npermissions:\n  contents: read\n'), 'top-level permissions is contents: read');
  assert.equal(header.match(/^permissions:/gm).length, 1);
  assert.match(header, /\npermissions:\n {2}contents: read\n(?! {2})/, 'contents: read is the only entry');
});

test('scheduled-alert is the only job with a job-level permissions block, and it grants only issues: write', () => {
  const workflow = workflowText();
  const withPermissions = jobNames(workflow).filter(name => /^ {4}permissions:/m.test(jobBlock(workflow, name)));
  assert.deepEqual(withPermissions, ['scheduled-alert']);
  assert.match(jobBlock(workflow, 'scheduled-alert'), /^ {4}permissions:\n {6}issues: write\n(?! {6})/m);
});

test('scheduled-alert needs every other job (a new job without alert coverage must fail here)', () => {
  assert.deepEqual(uncovered(workflowText()), { missing: [], unknown: [] },
    'add the new job to scheduled-alert needs, otherwise its failure in a scheduled run goes unreported');
});

test('the needs guard bites: a workflow with an extra job reports it missing, and a stale name is reported unknown', () => {
  const extra = workflowText().trimEnd() + '\n  brand-new-job:\n    runs-on: ubuntu-latest\n';
  assert.deepEqual(uncovered(extra), { missing: ['brand-new-job'], unknown: [] });
  const stale = workflowText().replace('needs: [windows-tooling,', 'needs: [ghost-job, windows-tooling,');
  assert.deepEqual(uncovered(stale), { missing: [], unknown: ['ghost-job'] });
});

test('the conditions are exact and inputs.alert_drill appears in no other job', () => {
  const workflow = workflowText();
  const alert = jobBlock(workflow, 'scheduled-alert');
  const drill = jobBlock(workflow, 'alert-drill');
  assert.ok(alert.includes(`${SCHEDULED_ALERT_IF}\n`), 'scheduled-alert condition (a timeout can report cancelled, so cancelled counts too)');
  assert.ok(drill.split('\n').includes(`    ${ALERT_DRILL_IF}`), 'alert-drill condition');
  for (const name of jobNames(workflow).filter(job => !['scheduled-alert', 'alert-drill'].includes(job)))
    assert.ok(!jobBlock(workflow, name).split('\n').filter(line => !/^ *#/.test(line)).join('\n').includes('alert_drill'), `${name} does not use alert_drill`);
});

test('the alert_drill input is a boolean that defaults to false', () => {
  const workflow = workflowText();
  assert.ok(workflow.includes("  workflow_dispatch:\n    inputs:\n      alert_drill:\n"), 'alert_drill is a dispatch input');
  const input = workflow.slice(workflow.indexOf('      alert_drill:\n'), workflow.indexOf('\n  schedule:'));
  assert.match(input, /^ {8}type: boolean$/m);
  assert.match(input, /^ {8}default: false$/m);
});

test('the new jobs check out nothing, use no action, and every run step sets working-directory: .', () => {
  const workflow = workflowText();
  for (const name of ['scheduled-alert', 'alert-drill']) {
    const block = jobBlock(workflow, name);
    assert.ok(!/uses:/.test(block) && !block.includes('actions/checkout'), `${name} uses no action`);
    const steps = block.split(/^ {6}- /m).slice(1);
    assert.ok(steps.length > 0, `${name} has steps`);
    for (const step of steps) {
      assert.match(step, /^ {8}working-directory: \.$/m, `${name}: every step sets working-directory: . (the default directory does not exist without a checkout)`);
      assert.match(step, /^ {8}run: \|?/m, `${name}: every step is a run step`);
    }
  }
});

test('the scheduled-alert script has no expression: dynamic values come from env only', () => {
  const block = jobBlock(workflowText(), 'scheduled-alert');
  const script = block.slice(block.indexOf('        run: |\n'));
  assert.ok(script.length > 0 && block.includes('        env:\n'), 'the job has an env block and a script');
  assert.ok(!script.includes('${{'), 'no expression inside the run script');
  for (const line of ['GH_TOKEN: ${{ github.token }}', 'GH_REPO: ${{ github.repository }}'])
    assert.ok(block.includes(`          ${line}\n`), `env sets ${line} (gh has no git repository to infer the repo from)`);
});

// KAN-337: a scheduled run waiting for a runner shared the push group, and a newer push run replaced and cancelled it
// before any job started, so scheduled-alert never ran. The schedule needs its own group.
const GROUP_LINE = "  group: pantryflow-tests-${{ github.workflow }}-${{ github.ref }}${{ github.event_name == 'schedule' && '-schedule' || '' }}";
const CANCEL_LINE = "  cancel-in-progress: ${{ github.event_name == 'pull_request' }}";

// Evaluates the group line for one event. Limited to this exact shape on purpose: any other form fails the match,
// so a rewritten group has to be pinned again here.
const groupFor = (workflow, eventName) => {
  const line = workflow.split('\n').find(row => row.startsWith('  group: '));
  assert.ok(line, 'the workflow has a concurrency group');
  const match = /^ {2}group: pantryflow-tests-\$\{\{ github\.workflow \}\}-\$\{\{ github\.ref \}\}(?:\$\{\{ github\.event_name == 'schedule' && '(-schedule)' \|\| '' \}\})?$/.exec(line);
  assert.ok(match, `unexpected group expression: ${line}`);
  return `pantryflow-tests-WORKFLOW-REF${eventName === 'schedule' ? (match[1] ?? '') : ''}`;
};

test('the concurrency group and cancel-in-progress lines are exact', () => {
  const lines = workflowText().split('\n');
  assert.equal(lines.filter(line => line.startsWith('  group: ')).length, 1);
  assert.ok(lines.includes(GROUP_LINE), 'concurrency group');
  assert.ok(lines.includes(CANCEL_LINE), 'cancel-in-progress cancels only superseded pull request runs');
});

test('the scheduled run has a different concurrency group than a push run', () => {
  const workflow = workflowText();
  assert.notEqual(groupFor(workflow, 'schedule'), groupFor(workflow, 'push'));
  assert.equal(groupFor(workflow, 'push'), groupFor(workflow, 'workflow_dispatch'));
});

test('the group check bites: without the -schedule suffix both events share one group', () => {
  const stripped = workflowText().replace("${{ github.event_name == 'schedule' && '-schedule' || '' }}", '');
  assert.equal(groupFor(stripped, 'schedule'), groupFor(stripped, 'push'));
});
