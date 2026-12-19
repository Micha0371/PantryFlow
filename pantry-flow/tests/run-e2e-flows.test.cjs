const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { FLOWS, CONFIRMATION_FILES, RECOVERY_FILES, FONT_CHANGE_FILES, selectFlows, flowFiles, fontScaleSteps } = require('../scripts/e2e-flows.cjs');

const names = FLOWS.map(flow => flow.name);

test('no --flow selects every flow in the fixed order', () => {
  assert.deepEqual(selectFlows([]).map(flow => flow.name),
    ['slice-1-1', 'slice-2-shopping', 'slice-3-status', 'slice-3-search', 'slice-3-entry', 'pantry-cart-toggle', 'slice-3-categories', 'confirmation', 'recovery', 'account-deletion', 'account-deletion-paused', 'change-password', 'large-font', 'font-scale-change']);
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

// The multi-file flows (confirmation, recovery, font-scale-change) have their own header tests.
test('every single-file flow header names its own seed; the three confirmation files name seed:confirmation', () => {
  for (const flow of FLOWS.filter(flow => !['confirmation', 'recovery', 'font-scale-change'].includes(flow.name))) {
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

test('the font-change flow starts with its open file, and both files name seed:font-scale-change', () => {
  assert.deepEqual(Object.values(FONT_CHANGE_FILES), ['font-scale-change-open', 'font-scale-change-check']);
  assert.equal(FLOWS.find(flow => flow.name === 'font-scale-change').file, FONT_CHANGE_FILES.open);
  for (const file of Object.values(FONT_CHANGE_FILES)) {
    const text = fs.readFileSync(path.join(__dirname, '../.maestro', `${file}.yaml`), 'utf8');
    assert.ok(text.includes('Seed: seed:font-scale-change'), `${file}.yaml must name Seed: seed:font-scale-change`);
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
    'pantry-cart-toggle', 'slice-3-categories', 'confirmation-register', 'recovery-request', 'account-deletion', 'account-deletion-paused', 'change-password', 'large-font', 'font-scale-change-open', 'confirmation-complete', 'confirmation-resend', 'recovery-reset', 'font-scale-change-check']);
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

// KAN-74: the two deletion flows serve the function; only 'account-deletion' opens admission, and every path re-pauses it.
test('only account-deletion unpauses; account-deletion-paused leaves the server paused; no other flow touches the function', () => {
  assert.deepEqual(FLOWS.filter(flow => flow.edge).map(flow => [flow.name, flow.edge]), [['account-deletion', 'open'], ['account-deletion-paused', 'paused']]);
});

// Source pins on the runner: sink and function start before the first deletion flow; 'open' is the only unpause; every path re-pauses.
function deletionWiringProblems(runner) {
  const problems = [];
  if (!/if \(flow\.edge && !edge\) \{[\s\S]*?fork\([^\n]*e2e-ledger-sink\.cjs[\s\S]*?startEdge\(\)/.test(runner)) problems.push('the sink (a forked child) and the function must start lazily for the first flow with an edge');
  if (/startLedgerSink/.test(runner)) problems.push('the sink must not run in-process: spawnSync blocks the runner event loop');
  if (!/if \(flow\.edge\) setAdmission\(flow\.edge !== 'open'\)/.test(runner)) problems.push("admission must be set to paused=(edge !== 'open') per deletion flow");
  if ((runner.match(/setAdmission\(/g) ?? []).length !== 1) problems.push('setAdmission may be called only once, for the per-flow setting');
  if (!/\} finally \{ if \(flow\.edge\) \{ try \{ repauseAdmission\(\); \}/.test(runner)) problems.push('each deletion flow must re-pause admission in a finally');
  if (!/finally \{\s*const logs[\s\S]*?try \{ edge\?\.stop\(\); \}[\s\S]*?repauseAdmission\(\)[\s\S]*?try \{ sink\?\.kill\(\); \}/.test(runner)) problems.push('the outer finally must stop the function, re-pause and kill the sink');
  if (!/if \(admissionProblem\) failure \|\|= new Error\(admissionProblem\)/.test(runner)) problems.push('a failed re-pause must fail the run');
  if (!/process\.once\(signal[^\n]*edge\?\.stop\(\); repauseAdmission\(\)[^\n]*sink\?\.kill\(\)/.test(runner)) problems.push('the signal handler must stop the function, re-pause and kill the sink');
  return problems;
}
test('deletion wiring in run-e2e.cjs: lazy start, one unpause, re-pause on every path', () => {
  assert.deepEqual(deletionWiringProblems(read('scripts/run-e2e.cjs')), []);
});
test('deletion wiring pins fail on broken copies', () => {
  const runner = read('scripts/run-e2e.cjs');
  assert.match(deletionWiringProblems(runner.replace("'e2e-ledger-sink.cjs'", "'x.cjs'")).join(), /start lazily/);
  assert.match(deletionWiringProblems(runner + ' startLedgerSink(1);').join(), /in-process/);
  assert.match(deletionWiringProblems(runner.replace("setAdmission(flow.edge !== 'open')", 'setAdmission(false)')).join(), /paused=/);
  assert.match(deletionWiringProblems(runner + ' setAdmission(false);').join(), /only once/);
  assert.match(deletionWiringProblems(runner.replace('try { repauseAdmission(); } catch (error) { admissionProblem', 'try { } catch (error) { admissionProblem')).join(), /in a finally/);
  assert.match(deletionWiringProblems(runner.replace('try { edge?.stop(); } catch (error) { admissionProblem', 'try { null; } catch (error) { admissionProblem')).join(), /outer finally/);
  assert.match(deletionWiringProblems(runner.replace('if (admissionProblem) failure', 'if (false) failure')).join(), /fail the run/);
  assert.match(deletionWiringProblems(runner.replace('try { edge?.stop(); repauseAdmission(); } catch (error) { console.error', 'try { null; } catch (error) { console.error')).join(), /signal handler/);
});

// The e2e build always shows the Delete account entry; a release build shows it only when built with --deletion-entry=on.
test('the e2e build always sets EXPO_PUBLIC_ACCOUNT_DELETION=1 and the release build sets it only for --deletion-entry=on', () => {
  assert.match(read('scripts/build-e2e.cjs'), /EXPO_PUBLIC_ACCOUNT_DELETION: '1'/);
  const release = read('scripts/build-release.cjs');
  const bundleStep = release.slice(release.indexOf('function buildBundle('), release.indexOf('const ARTIFACT_ENTRIES'));
  assert.doesNotMatch(bundleStep, /ACCOUNT_DELETION/, 'buildBundle names the flag only through deletionEntryEnv');
  assert.match(release, /\.\.\.deletionEntryEnv\(deletionEntry\)/);
  assert.match(release, /function deletionEntryEnv\(deletionEntry\)[\s\S]*?EXPO_PUBLIC_ACCOUNT_DELETION: '1'/);
});

// The flows use only ids the deletion screens define, and the paused flow's text is the try-later notice.
test('the deletion flows target real test ids and the helper types the fixture password', () => {
  const screens = read('app/delete-account.tsx') + read('app/account-deleted.tsx') + read('app/(tabs)/settings.tsx');
  const files = ['.maestro/account-deletion.yaml', '.maestro/account-deletion-paused.yaml', '.maestro/helpers/delete-account-submit.yaml'].map(read).join('\n');
  for (const id of new Set([...files.matchAll(/^\s*(?:- )?id: ([\w-]+)/gm)].map(match => match[1]))) {
    if (['login-submit', 'pantry-screen', 'settings-signout'].includes(id)) continue;
    assert.ok(screens.includes(`testID="${id}"`), `${id} must be a testID of the deletion screens or Settings`);
  }
  assert.ok(read('.maestro/helpers/delete-account-submit.yaml').includes('inputText: PF-local-test-only-9281!'));
  assert.ok(read('tests/integration/local-stack.ts').includes("password = 'PF-local-test-only-9281!'"));
  assert.match(read('lib/i18n/en.ts'), /deletion_rejected_try_later: 'Account deletion isn.{1,2}t available right now. Try again later.'/);
});

// TEST-08 (KAN-192, ruling H2-5): the large-font flow runs at font scale 2.0; only flows with a fontScale change the device font.
test('large-font is the only flow with a fontScale, 2, and sits before the font-change flow', () => {
  const flow = FLOWS.at(-2);
  assert.deepEqual(flow, { name: 'large-font', file: 'large-font', xml: 'large-font.xml', debug: 'large-font', fontScale: 2 });
  assert.deepEqual(FLOWS.filter(f => f.fontScale !== undefined).map(f => f.name), ['large-font']);
});

test('fontScaleSteps sets the scale for a flow with fontScale and restores 1.0, and does nothing for other flows', () => {
  assert.deepEqual(fontScaleSteps({ name: 'x', fontScale: 2 }), {
    set: ['shell', 'settings', 'put', 'system', 'font_scale', '2'],
    restore: ['shell', 'settings', 'put', 'system', 'font_scale', '1.0'],
  });
  assert.equal(fontScaleSteps({ name: 'slice-1-1' }), null);
  for (const flow of FLOWS.filter(f => f.fontScale === undefined && f.fontScaleChange === undefined)) assert.equal(fontScaleSteps(flow), null);
});

// KAN-270: a flow with fontScaleChange starts at 1.0, changes the font while the app is open, and restores 1.0.
test('fontScaleSteps: a font-change flow starts at 1.0, changes to its scale, and restores 1.0', () => {
  const put = value => ['shell', 'settings', 'put', 'system', 'font_scale', value];
  const flow = FLOWS.at(-1);
  assert.deepEqual(flow, { name: 'font-scale-change', file: 'font-scale-change-open', xml: 'font-scale-change-open.xml', debug: 'font-scale-change-open', fontScaleChange: 1.3 });
  assert.deepEqual(fontScaleSteps(flow), { set: put('1.0'), change: put('1.3'), restore: put('1.0') });
  assert.equal('change' in fontScaleSteps({ name: 'large-font', fontScale: 2 }), false);
});

// Source pins: inside the font-scale-change branch the runner runs the open file, then the adb font change, then the check file.
function fontChangeWiringProblems(runner) {
  const inBranch = '(?:(?!\\} else)[\\s\\S])*?';
  const branch = new RegExp(`flow\\.name === 'font-scale-change'\\) \\{${inBranch}maestroFlow\\(FONT_CHANGE_FILES\\.open${inBranch}run\\(adb, fontSteps\\.change\\)${inBranch}maestroFlow\\(FONT_CHANGE_FILES\\.check`);
  return branch.test(runner) ? [] : ["run-e2e.cjs must, in the font-scale-change branch, run the open file, then the adb font change, then the check file"];
}
// The red-proof property: the check file never relaunches or clears state, and its first wait is for the text the open file typed.
function fontChangeYamlProblems(open, check) {
  const problems = [];
  const code = text => text.replace(/\r\n/g, '\n').split('\n').filter(line => !/^\s*#/.test(line)).join('\n');
  const typed = /^- inputText: (.+)$/m.exec(code(open))?.[1];
  if (!typed) problems.push('font-scale-change-open.yaml must type a name with inputText');
  if (/launchApp|clearState/.test(code(check))) problems.push('font-scale-change-check.yaml must not launchApp or clearState');
  const firstWait = /extendedWaitUntil:\n\s+visible:\n\s+id: (\S+)\n\s+text: (.+)/.exec(code(check));
  if (!firstWait || firstWait[1] !== 'add-item-name' || firstWait[2].trim() !== typed) problems.push('the check file must first wait for add-item-name with the text the open file typed');
  else if (code(check).indexOf(firstWait[0]) > code(check).search(/^- tapOn/m)) problems.push('the check file must wait before it taps anything');
  return problems;
}
test('font-change wiring: open file, then the adb change, then the check file, inside the branch', () => {
  assert.deepEqual(fontChangeWiringProblems(read('scripts/run-e2e.cjs')), []);
});
test('font-change check file keeps the app and waits for the typed text', () => {
  assert.deepEqual(fontChangeYamlProblems(read('.maestro/font-scale-change-open.yaml'), read('.maestro/font-scale-change-check.yaml')), []);
});
test('font-change pins fail on broken copies', () => {
  const runner = read('scripts/run-e2e.cjs');
  const open = read('.maestro/font-scale-change-open.yaml');
  const check = read('.maestro/font-scale-change-check.yaml');
  assert.match(fontChangeWiringProblems(runner.replace('run(adb, fontSteps.change);', '/* removed */')).join(), /open file, then the adb/);
  const swapped = runner.replace('run(adb, fontSteps.change);', '').replace(/(maestroFlow\(FONT_CHANGE_FILES\.open)/, 'run(adb, fontSteps.change); $1');
  assert.match(fontChangeWiringProblems(swapped).join(), /open file, then the adb/);
  assert.match(fontChangeWiringProblems(runner.replace(/(\n\s*)run\(adb, fontSteps\.change\);/, '$1/* removed */').replace("if (flow.name === 'confirmation') {", "run(adb, fontSteps.change);\n      if (flow.name === 'confirmation') {")).join(), /open file, then the adb/);
  assert.match(fontChangeYamlProblems(open, check.replace('- extendedWaitUntil:', '- launchApp\n- extendedWaitUntil:')).join(), /must not launchApp/);
  assert.match(fontChangeYamlProblems(open, check.replace(/text: Oats/, 'text: Tea')).join(), /first wait/);
  assert.match(fontChangeYamlProblems(open.replace('inputText: Oats', 'inputText: Tea'), check).join(), /first wait/);
});

// Source pins on the runner: set before the flow, restore in a finally around that flow and again in the outer finally.
function fontWiringProblems(runner) {
  const problems = [];
  if (!/fontScaleSteps\(flow\)/.test(runner)) problems.push('run-e2e.cjs must call fontScaleSteps(flow) per flow');
  if (!/try \{\s*if \(fontSteps\) run\(adb, fontSteps\.set\);[\s\S]*?\} finally \{ if \(fontSteps\) \{ const restored = restoreFont\(\); fontRestoreProblem \|\|= restored; \} \}/.test(runner)) {
    problems.push('the flow must run in a try that sets the font first and restores it in its own finally');
  }
  if (!/finally \{\s*const logs[\s\S]*?const restored = restoreFont\(\); fontRestoreProblem \|\|= restored;/.test(runner)) problems.push('the outer finally must restore the font scale too');
  // The restore never throws (it must not replace a flow's error) and a failed restore fails the run without overriding an earlier error.
  if (!/const restoreFont = \(\) => \{ try \{ run\(adb[^\n]*return null; \} catch/.test(runner) || /const restoreFont[^\n]*throw/.test(runner)) problems.push('restoreFont must be non-throwing and return null on success');
  if (!/if \(fontRestoreProblem\) failure \|\|= new Error\(fontRestoreProblem\)/.test(runner)) problems.push('a failed font restore must be recorded with failure ||=');
  if (!/process\.once\(signal, \(\) => \{ if \(flows\.some\(flow => fontScaleSteps\(flow\)\)\) \{ restoreFont\(\); \}/.test(runner)) problems.push('the SIGINT/SIGTERM handler must restore the font');
  if (/fontSteps\.restore\)/.test(runner) && /run\(adb, fontSteps\.restore\)/.test(runner)) problems.push('no throwing restore');
  // `x ||= restoreFont()` short-circuits: once a problem is set the restore is skipped and the device stays at 2.0.
  if (/\|\|= restoreFont\(\)/.test(runner)) problems.push('no short-circuit: call restoreFont() unconditionally, then keep the first problem');
  if (!/run\(adb, \['shell', 'settings', 'put', 'system', 'font_scale', '1\.0'\], \{ timeout: 15000 \}\)/.test(runner)) problems.push('the restore adb call needs a 15000 ms timeout');
  if (/PANTRY_E2E_FONT_SCALE/.test(runner)) problems.push('no global font env var (ruling H2-5)');
  return problems;
}
test('font scale wiring in run-e2e.cjs: set, per-flow restore, outer restore', () => {
  assert.deepEqual(fontWiringProblems(read('scripts/run-e2e.cjs')), []);
});
test('font scale wiring pins fail on broken copies', () => {
  const runner = read('scripts/run-e2e.cjs');
  assert.match(fontWiringProblems(runner.replaceAll('fontScaleSteps(flow)', 'null')).join(), /must call/);
  assert.match(fontWiringProblems(runner.replace('const restored = restoreFont(); fontRestoreProblem ||= restored;', '')).join(), /own finally/);
  assert.match(fontWiringProblems(runner.replaceAll('restoreFont()', '')).join(), /outer finally/);
  assert.match(fontWiringProblems(runner.replace('const restored = restoreFont(); fontRestoreProblem ||= restored;', 'run(adb, fontSteps.restore);')).join(), /own finally|no throwing/);
  assert.match(fontWiringProblems(runner.replace('return null; } catch (error) {', 'return null; } catch (error) { throw error;')).join(), /non-throwing/);
  assert.match(fontWiringProblems(runner.replace('if (fontRestoreProblem) failure ||= new Error(fontRestoreProblem);', '')).join(), /failure \|\|=/);
  assert.match(fontWiringProblems(runner.replace('process.once(signal, () => { if (flows.some(flow => fontScaleSteps(flow))) { restoreFont(); }', 'process.once(signal, () => {')).join(), /SIGINT/);
  assert.match(fontWiringProblems(runner.replaceAll('const restored = restoreFont(); fontRestoreProblem ||= restored;', 'fontRestoreProblem ||= restoreFont();')).join(), /short-circuit/);
  assert.match(fontWiringProblems(runner.replace(', { timeout: 15000 }', '')).join(), /timeout/);
  assert.match(fontWiringProblems(runner + ' PANTRY_E2E_FONT_SCALE').join(), /no global/);
});

// The flow must fail on the pre-fix app (KAN-184): the register-email assertion comes before the only hideKeyboard, and sign-in
// never hides the keyboard, so it reaches password and Sign In by scrolling with the keyboard open.
function largeFontYamlProblems(yaml) {
  const problems = [];
  const code = yaml.replace(/\r\n/g, '\n').split('\n').filter(line => !/^\s*#/.test(line)).join('\n');
  if (/helpers\/login\.yaml/.test(code)) problems.push('must not use helpers/login.yaml');
  if (!yaml.includes('Seed: seed:large-font')) problems.push('must name its seed');
  for (const id of ['go-register', 'login-password', 'login-submit', 'pantry-filter-open', 'edit-item-delete']) {
    if (!yaml.includes(`id: ${id}`)) problems.push(`must use ${id}`);
  }
  const hides = [...code.matchAll(/^\s*-\s*hideKeyboard/gm)].map(m => m.index);
  if (hides.length !== 1) problems.push(`exactly one hideKeyboard, found ${hides.length}`);
  const proof = code.search(/assertVisible:\s*\n\s*id: register-email\s*\n\s*text: \S+/);
  if (proof < 0) problems.push('register-email must be asserted visible with its text');
  else if (hides.length > 0 && hides[0] < proof) problems.push('the register-email assertion must come before hideKeyboard');
  const tapEmail = code.search(/tapOn:\s*\n\s*id: login-email/);
  const tapSubmit = code.search(/tapOn:\s*\n\s*id: login-submit/);
  if (tapEmail < 0 || tapSubmit < tapEmail) problems.push('sign-in steps must run login-email to login-submit');
  else if (hides.some(h => h > tapEmail && h < tapSubmit)) problems.push('no hideKeyboard between login-email and login-submit');
  // Sign-in: the typed email is asserted right after its inputText; password and Sign In are reached by scrolling.
  if (!/inputText: pf\.test\.alice@example\.com\n- assertVisible:\s*\n\s*id: login-email\s*\n\s*text: pf\.test\.alice@example\.com/.test(code)) problems.push('login-email must be asserted visible with its text right after its inputText');
  for (const id of ['login-password', 'login-submit']) {
    if (!new RegExp(`scrollUntilVisible:\\s*\\n\\s*element:\\s*\\n\\s*id: ${id}\\b`).test(code)) problems.push(`${id} must be reached by scrollUntilVisible`);
  }
  if (!/scrollUntilVisible:\s*\n\s*element:\s*\n\s*id: login-email\s*\n\s*text: pf\.test\.alice@example\.com\s*\n\s*direction: UP/.test(code)) problems.push('the email text after the password must be checked by scrollUntilVisible direction UP');
  const regInput = code.search(/inputText: large\.font@example\.com/);
  if (regInput < 0 || (proof >= 0 && proof < regInput)) problems.push('the register-email assertion must come after its inputText');
  // An element block is its id line plus any deeper-indented lines; visibilityPercentage there is nested (Maestro 2.12 rejects it).
  if (/element:\s*\n(?:\s{6,}\S.*\n)*\s{6,}visibilityPercentage/.test(code)) problems.push('visibilityPercentage must sit at the scrollUntilVisible level, not under element');
  return problems;
}
test('large-font.yaml: register-email proof before the one hideKeyboard, sign-in by scrolling, guarded controls covered', () => {
  assert.deepEqual(largeFontYamlProblems(read('.maestro/large-font.yaml')), []);
});
test('large-font.yaml pins fail on broken copies', () => {
  const yaml = read('.maestro/large-font.yaml').replace(/\r\n/g, '\n');
  const swap = (from, to) => { assert.ok(yaml.includes(from), `fixture text present: ${from}`); return yaml.replace(from, to); };
  assert.match(largeFontYamlProblems(yaml + '\n- hideKeyboard\n').join(), /exactly one hideKeyboard/);
  assert.match(largeFontYamlProblems(swap('- hideKeyboard\n', '')).join(), /exactly one hideKeyboard/);
  assert.match(largeFontYamlProblems(swap('- inputText: pf.test.alice@example.com', '- hideKeyboard\n- inputText: pf.test.alice@example.com')).join(), /between login-email and login-submit/);
  assert.match(largeFontYamlProblems(swap('- hideKeyboard\n', '').replace('- inputText: large.font@example.com', '- hideKeyboard\n- inputText: large.font@example.com')).join(), /before hideKeyboard/);
  assert.match(largeFontYamlProblems(swap('    text: large.font@example.com\n', '')).join(), /register-email must be asserted/);
  assert.match(largeFontYamlProblems(swap('      id: edit-item-delete\n    direction: DOWN\n    visibilityPercentage: 100', '      id: edit-item-delete\n      visibilityPercentage: 100\n    direction: DOWN')).join(), /not under element/);
  assert.match(largeFontYamlProblems(swap('    text: pf.test.alice@example.com\n- scrollUntilVisible:', '    text: x\n- scrollUntilVisible:')).join(), /right after its inputText/);
  assert.match(largeFontYamlProblems(swap('- inputText: pf.test.alice@example.com\n', '- inputText: pf.test.alice@example.com\n- tapOn: Milk\n')).join(), /right after its inputText/);
  assert.match(largeFontYamlProblems(swap('- scrollUntilVisible:\n    element:\n      id: login-password\n', '- assertVisible:\n    id: login-password\n- scrollUntilVisible:\n    element:\n      id: x\n')).join(), /login-password must be reached by scrollUntilVisible/);
  assert.match(largeFontYamlProblems(swap('- scrollUntilVisible:\n    element:\n      id: login-submit\n', '- assertVisible:\n    id: login-submit\n- scrollUntilVisible:\n    element:\n      id: x\n')).join(), /login-submit must be reached by scrollUntilVisible/);
  assert.match(largeFontYamlProblems(swap('    direction: UP', '    direction: DOWN')).join(), /direction UP/);
  assert.match(largeFontYamlProblems(swap('      text: pf.test.alice@example.com\n    direction: UP', '    direction: UP')).join(), /direction UP/);
  assert.match(largeFontYamlProblems(swap('- inputText: large.font@example.com\n- assertVisible:\n    id: register-email\n    text: large.font@example.com\n', '- assertVisible:\n    id: register-email\n    text: large.font@example.com\n- inputText: large.font@example.com\n')).join(), /after its inputText/);
  const nested = swap('      id: edit-item-delete\n    direction: DOWN\n    visibilityPercentage: 100', '      id: edit-item-delete\n      visibilityPercentage: 100\n    direction: DOWN');
  assert.match(largeFontYamlProblems(nested.replace(/\n/g, '\r\n')).join(), /not under element/);
  assert.deepEqual(largeFontYamlProblems(yaml.replace(/\n/g, '\r\n')), []);
  assert.match(largeFontYamlProblems(yaml + '\nfile: helpers/login.yaml').join(), /login\.yaml/);
  assert.match(largeFontYamlProblems(yaml.replace('id: pantry-filter-open', '')).join(), /pantry-filter-open/);
});

// The SQL setAdmission hands to psql, run through an injected docker call (a lone "$" instead of "$$" once passed every source pin).
test('setAdmission and repauseAdmission give psql a valid dollar-quoted DO block with the right paused value', () => {
  const { setAdmission, repauseAdmission } = require('../scripts/run-edge-local.cjs');
  const seen = [];
  const run = (args, options) => { seen.push({ args, sql: options.input }); return { status: 0 }; };
  for (const paused of [true, false]) {
    seen.length = 0;
    setAdmission(paused, run);
    const [{ args, sql }] = seen;
    assert.ok(args.includes('ON_ERROR_STOP=1') && args.includes('psql'));
    assert.match(sql, /^DO \$\$ BEGIN .* END \$\$;$/);
    assert.equal((sql.match(/\$/g) ?? []).length, 4, 'two $$ delimiters, no stray $');
    assert.ok(sql.includes(`SET paused=${paused} WHERE id=1;`));
  }
  assert.throws(() => setAdmission('yes', run), /true or false/);
  assert.throws(() => setAdmission(true, () => ({ status: 1 })), /could not set deletion admission paused=true/);
  assert.equal(typeof repauseAdmission, 'function');
});

// The ids a Maestro flow names (id: x), whole, including a system id such as android:id/button1.
const flowIds = yaml => [...new Set([...yaml.matchAll(/^\s*(?:- )?id: ([\w:/-]+)/gm)].map(match => match[1]))];
// The app ids of a flow that no screen text defines as testID="..."; only the Android system namespace android:id/ is skipped.
const unknownFlowIds = (yaml, screens) => flowIds(yaml).filter(id => !id.startsWith('android:id/') && !screens.includes(`testID="${id}"`));

// KAN-181: the change-password flow changes Alice's password with the fixture's fake values and targets only ids the screens define.
test('the change-password flow is registered, uses the fixture passwords and real test ids', () => {
  assert.deepEqual(FLOWS.find(flow => flow.name === 'change-password'), { name: 'change-password', file: 'change-password', xml: 'change-password.xml', debug: 'change-password' });
  const yaml = read('.maestro/change-password.yaml');
  const stack = read('tests/integration/local-stack.ts');
  assert.ok(stack.includes("password = 'PF-local-test-only-9281!'"));
  assert.ok(stack.includes("changedPassword = 'PF-local-changed-7736!'"));
  assert.ok(stack.includes("wrongPassword = 'PF-local-wrong-0000!'"));
  for (const typed of ['PF-local-wrong-0000!', 'PF-local-test-only-9281!', 'PF-local-changed-7736!']) assert.ok(yaml.includes(`inputText: ${typed}`), typed);
  // Seeded and verified like every flow, and the verify step proves the old password gone, the new one working, and restores the fixture password.
  const fixtures = read('scripts/e2e-fixtures.ts');
  assert.match(fixtures, /^ {2}'change-password': async \(/m);
  assert.match(fixtures, /^ {2}'verify:change-password': verifyChangePassword,/m);
  assert.match(fixtures, /async function verifyChangePassword[\s\S]*?invalid_credentials[\s\S]*?password: changedPassword[\s\S]*?updateUserById\(changedAliceId, \{ password \}\)/);
  // Every app id the flow taps or asserts is a testID of a screen it passes through (the Android system dialog's android:id/ buttons are not app ids).
  const screens = ['app/change-password.tsx', 'app/(tabs)/settings.tsx', 'app/(tabs)/index.tsx', 'app/(auth)/login.tsx'].map(read).join('\n');
  assert.deepEqual(unknownFlowIds(yaml, screens), []);
  assert.ok(flowIds(yaml).includes('change-done-button'), 'the id scan must see the flow ids');
  assert.deepEqual(flowIds(yaml).filter(id => id.startsWith('android:id/')), ['android:id/button1'], 'the system dialog button is the only excluded id');
  // The check itself can fail: an unknown id is reported, and a system-dialog id is the only thing skipped.
  assert.deepEqual(unknownFlowIds(yaml + '\n- tapOn:\n    id: not-a-real-id\n', screens), ['not-a-real-id']);
  assert.deepEqual(unknownFlowIds(yaml, ''), flowIds(yaml).filter(id => !id.startsWith('android:id/')));
  // After a Save tap the flow waits for the next state before asserting its text (KAN-291).
  assert.match(yaml, /id: change-submit\r?\n(?:#[^\n]*\n)?- extendedWaitUntil:\r?\n {4}visible: Current password is incorrect\./);
  assert.match(yaml, /id: change-submit\r?\n(?:#[^\n]*\n)?- extendedWaitUntil:\r?\n {4}visible:\r?\n {6}id: change-done/);
});

// KAN-302: the uploaded .verification/maestro must not carry the fixture link codes; the runner scrubs on every exit path.
function scrubWiringProblems(runner) {
  const problems = [];
  if (!/writeFileSync\(path\.join\(out, 'android-logcat\.txt'\), scrubText\(/.test(runner)) problems.push('the logcat dump must be written scrubbed');
  if (!/finally \{\s*const logs[\s\S]*?const scrubProblem = scrubOutput\(\);\s*if \(scrubProblem\) \{ console\.error\(scrubProblem\); failure \|\|= new Error\(scrubProblem\); \}/.test(runner)) problems.push('the outer finally must sweep the output and fail the run on leftovers');
  if (!/try \{ fixture\('cleanup'\); \}[^\n]*\n(?:\s*\/\/[^\n]*\n)?\s*const scrubProblem = scrubOutput\(\);[^\n]*\n[^\n]*\n\s*proxy\.kill\(\);/.test(runner)) problems.push('the sweep must run last in the finally: after the cleanup fixture, right before the proxy stops');
  if (!/const scrubOutput = \(\) => \{[^\n]*scrubTree\(out\)[^\n]*leftovers/.test(runner)) problems.push('scrubOutput must sweep the output folder and report leftovers');
  if (!/process\.once\(signal[^\n]*scrubOutput\(\)/.test(runner)) problems.push('the signal handler must sweep the output');
  return problems;
}
test('scrub wiring in run-e2e.cjs: scrubbed logcat, sweep in the finally and the signal handler', () => {
  assert.deepEqual(scrubWiringProblems(read('scripts/run-e2e.cjs')), []);
});
test('scrub wiring pins fail on broken copies', () => {
  const runner = read('scripts/run-e2e.cjs');
  assert.match(scrubWiringProblems(runner.replace("'android-logcat.txt'), scrubText(", "'android-logcat.txt'), (")).join(), /written scrubbed/);
  assert.match(scrubWiringProblems(runner.replace('{ console.error(scrubProblem); failure ||= new Error(scrubProblem); }', '{ console.error(scrubProblem); }')).join(), /fail the run on leftovers/);
  assert.match(scrubWiringProblems(runner.replace("  try { fixture('cleanup'); } catch (error) { failure ||= error; }\r\n", '').replace("  try { fixture('cleanup'); } catch (error) { failure ||= error; }\n", '').replace('  proxy.kill();', "  try { fixture('cleanup'); } catch (error) { failure ||= error; }\n  proxy.kill();")).join(), /run last/);
  assert.match(scrubWiringProblems(runner.replace('scrubTree(out)', 'scrubTree(root)')).join(), /sweep the output folder/);
  assert.match(scrubWiringProblems(runner.replace(/(process\.once\(signal[^\n]*?)scrubOutput\(\)/, '$1null')).join(), /signal handler/);
});
