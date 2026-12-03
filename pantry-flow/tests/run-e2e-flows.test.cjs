const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { FLOWS, CONFIRMATION_FILES, RECOVERY_FILES, selectFlows, flowFiles } = require('../scripts/e2e-flows.cjs');

const names = FLOWS.map(flow => flow.name);

test('no --flow selects every flow in the fixed order', () => {
  assert.deepEqual(selectFlows([]).map(flow => flow.name),
    ['slice-1-1', 'slice-2-shopping', 'slice-3-status', 'slice-3-search', 'slice-3-entry', 'slice-3-categories', 'confirmation', 'recovery']);
});

test('--flow <name> and --flow=<name> select exactly that flow', () => {
  for (const name of names) {
    assert.deepEqual(selectFlows(['--flow', name]).map(flow => flow.name), [name]);
    assert.deepEqual(selectFlows([`--flow=${name}`]).map(flow => flow.name), [name]);
  }
});

test('an unknown or missing flow name fails and lists the valid names', () => {
  for (const argv of [['--flow', 'nope'], ['--flow'], ['--flow='], ['--flow', '--other']]) {
    assert.throws(() => selectFlows(argv), error => /^Unknown flow /.test(error.message) && names.every(name => error.message.includes(name)));
  }
  assert.throws(() => selectFlows(['--flow', 'nope']), /"nope"/);
});

test('unconsumed arguments and a repeated --flow fail clearly instead of running everything', () => {
  // `npm run test:e2e --flow x` (no `--`) reaches the script as just ["slice-3-entry"].
  assert.throws(() => selectFlows(['slice-3-entry']), /^Error: Unexpected argument "slice-3-entry"; usage: /);
  assert.throws(() => selectFlows(['--flow', 'slice-3-entry', 'extra']), /Unexpected argument "extra"/);
  assert.throws(() => selectFlows(['--other']), /Unexpected argument "--other"/);
  assert.throws(() => selectFlows(['--flow', 'slice-3-entry', '--flow', 'slice-3-search']), /more than once/);
  assert.throws(() => selectFlows(['--flow=slice-3-entry', '--flow', 'slice-3-entry']), /more than once/);
});

test('every flow names a Maestro file that exists and a debug folder, and report names are unique', () => {
  for (const flow of FLOWS) {
    assert.ok(fs.existsSync(path.join(__dirname, '../.maestro', `${flow.file}.yaml`)), `${flow.file}.yaml must exist`);
    assert.ok(flow.xml && flow.debug);
  }
  assert.equal(new Set(names).size, names.length);
  assert.equal(new Set(FLOWS.map(flow => flow.xml)).size, FLOWS.length);
});

test('every flow header names its own seed; the three confirmation files name seed:confirmation', () => {
  for (const flow of FLOWS.filter(flow => !['confirmation', 'recovery'].includes(flow.name))) {
    const text = fs.readFileSync(path.join(__dirname, '../.maestro', `${flow.file}.yaml`), 'utf8');
    assert.ok(text.includes(`Seed: seed:${flow.name}`), `${flow.file}.yaml must name Seed: seed:${flow.name}`);
  }
  const files = Object.values(CONFIRMATION_FILES);
  assert.deepEqual(files, ['confirmation-register', 'confirmation-complete', 'confirmation-resend']);
  for (const file of files) {
    const text = fs.readFileSync(path.join(__dirname, '../.maestro', `${file}.yaml`), 'utf8');
    assert.ok(text.includes('Seed: seed:confirmation'), `${file}.yaml must name Seed: seed:confirmation`);
  }
});

test('the recovery flow starts with its request file, and both files name seed:recovery', () => {
  assert.deepEqual(Object.values(RECOVERY_FILES), ['recovery-request', 'recovery-reset']);
  assert.equal(FLOWS.find(flow => flow.name === 'recovery').file, RECOVERY_FILES.request);
  for (const file of Object.values(RECOVERY_FILES)) {
    const text = fs.readFileSync(path.join(__dirname, '../.maestro', `${file}.yaml`), 'utf8');
    assert.ok(text.includes('Seed: seed:recovery'), `${file}.yaml must name Seed: seed:recovery`);
  }
});

test('every flow has a seed and a verify command in e2e-fixtures', () => {
  const source = fs.readFileSync(path.join(__dirname, '../scripts/e2e-fixtures.ts'), 'utf8');
  for (const flow of FLOWS) {
    assert.match(source, new RegExp(`^  '?${flow.name}'?: async \\(`, 'm'), `seed for ${flow.name}`);
    assert.match(source, new RegExp(`^  'verify:${flow.name}': \\w+,`, 'm'), `verify:${flow.name}`);
  }
});

test('flowFiles names every Maestro file the runner starts, each once', () => {
  assert.deepEqual(flowFiles(), ['slice-1-1', 'slice-2-shopping', 'slice-3-status', 'slice-3-search', 'slice-3-entry',
    'slice-3-categories', 'confirmation-register', 'recovery-request', 'confirmation-complete', 'confirmation-resend', 'recovery-reset']);
});

// Source-text pins for the wiring between the recovery files. Each check is a function of the three texts, so the tests below also
// run it against deliberately broken copies and require the matching problem (a pin that cannot fail pins nothing).
const read = relative => fs.readFileSync(path.join(__dirname, '..', relative), 'utf8');
function recoveryWiringProblems(runner, yaml, fixtures) {
  const problems = [];
  if (!/maestroFlow\(RECOVERY_FILES\.request[\s\S]*?fixture\('recovery-link'\)[\s\S]*?maestroFlow\(RECOVERY_FILES\.reset/.test(runner)) {
    problems.push("run-e2e.cjs must run the request file, then fixture('recovery-link'), then the reset file");
  }
  const envName = /maestroFlow\(RECOVERY_FILES\.reset[^\n]*\{\s*(MAESTRO_\w+):/.exec(runner)?.[1];
  if (!envName) problems.push('run-e2e.cjs must hand the link to the reset file in a MAESTRO_ environment variable');
  else if (!yaml.includes('${' + envName + '}')) problems.push(`recovery-reset.yaml must use \${${envName}}`);
  const literal = /export const recoveredPassword = '([^']+)'/.exec(fixtures)?.[1];
  if (!literal) problems.push('tests/integration/local-stack.ts must define recoveredPassword');
  else {
    const typed = [...yaml.matchAll(/inputText: (PF-local-recovered\S*)/g)].map(match => match[1]);
    if (typed.length < 2 || typed.some(value => value !== literal)) problems.push('recovery-reset.yaml must type exactly the recoveredPassword literal (new password and sign-in)');
  }
  return problems;
}
const wiring = () => [read('scripts/run-e2e.cjs'), read('.maestro/recovery-reset.yaml'), read('tests/integration/local-stack.ts')];

test('recovery wiring: order of the files and the link fixture, the link variable and the recovered password agree', () => {
  assert.deepEqual(recoveryWiringProblems(...wiring()), []);
});

test('recovery wiring pins fail on broken copies', () => {
  const [runner, yaml, fixtures] = wiring();
  const swapped = runner.replace("fixture('recovery-link');", '/* removed */');
  assert.match(recoveryWiringProblems(swapped, yaml, fixtures).join(), /request file, then fixture/);
  const wrongOrder = runner.replace("fixture('recovery-link');", '').replace(/(maestroFlow\(RECOVERY_FILES\.request)/, "fixture('recovery-link'); $1");
  assert.match(recoveryWiringProblems(wrongOrder, yaml, fixtures).join(), /request file, then fixture/);
  assert.match(recoveryWiringProblems(runner, yaml.replaceAll('${MAESTRO_RESET_URL}', '${MAESTRO_RESET_LINK}'), fixtures).join(), /must use/);
  assert.match(recoveryWiringProblems(runner.replace('MAESTRO_RESET_URL', 'MAESTRO_RESET_LINK'), yaml, fixtures).join(), /must use/);
  assert.match(recoveryWiringProblems(runner, yaml, fixtures.replace("'PF-local-recovered-4417!'", "'PF-local-recovered-9999!'")).join(), /recoveredPassword literal/);
  assert.match(recoveryWiringProblems(runner, yaml.replace('inputText: PF-local-recovered-4417!', 'inputText: PF-local-recovered-0000!'), fixtures).join(), /recoveredPassword literal/);
});
