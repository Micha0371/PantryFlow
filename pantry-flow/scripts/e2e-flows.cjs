// The e2e flows, kept free of side effects so the selection can be unit-tested without Maestro or a stack.
// The flows in run order: each has its own seed (seed:<name>) and verify (verify:<name>).
// slice-1-1 keeps its historical report names (results.xml, debug/).
const FLOWS = [
  { name: 'slice-1-1', file: 'slice-1-1', xml: 'results.xml', debug: 'debug' },
  { name: 'slice-2-shopping', file: 'slice-2-shopping', xml: 'slice-2-shopping.xml', debug: 'slice-2-shopping' },
  { name: 'slice-3-status', file: 'slice-3-status', xml: 'slice-3-status.xml', debug: 'slice-3-status' },
  { name: 'slice-3-search', file: 'slice-3-search', xml: 'slice-3-search.xml', debug: 'slice-3-search' },
  { name: 'slice-3-entry', file: 'slice-3-entry', xml: 'slice-3-entry.xml', debug: 'slice-3-entry' },
  { name: 'pantry-cart-toggle', file: 'pantry-cart-toggle', xml: 'pantry-cart-toggle.xml', debug: 'pantry-cart-toggle' },
  { name: 'slice-3-categories', file: 'slice-3-categories', xml: 'slice-3-categories.xml', debug: 'slice-3-categories' },
  // KAN-319: the Shopping tab's List / Tiles switch and the remembered choice.
  { name: 'shopping-tiles', file: 'shopping-tiles', xml: 'shopping-tiles.xml', debug: 'shopping-tiles' },
  // One test: the PKCE link only opens in the app that registered, so it cannot be split.
  { name: 'confirmation', file: 'confirmation-register', xml: 'confirmation-register.xml', debug: 'confirmation-register' },
  // One test: the reset link is a PKCE link and only opens in the app that requested it (KAN-55).
  { name: 'recovery', file: 'recovery-request', xml: 'recovery-request.xml', debug: 'recovery-request' },
  // In-app account deletion (KAN-74, package I-b). Both serve the delete-account function with the local ledger sink (the runner starts them once);
  // edge 'open' unpauses admission for that flow only and re-pauses it afterwards, edge 'paused' leaves the server paused.
  { name: 'account-deletion', file: 'account-deletion', xml: 'account-deletion.xml', debug: 'account-deletion', edge: 'open' },
  { name: 'account-deletion-paused', file: 'account-deletion-paused', xml: 'account-deletion-paused.xml', debug: 'account-deletion-paused', edge: 'paused' },
  // In-app Change password (KAN-181): the flow changes Alice's password; the seed re-creates her and verify restores the fixture password.
  { name: 'change-password', file: 'change-password', xml: 'change-password.xml', debug: 'change-password' },
  // TEST-08 (KAN-192): the layout guards at Android font scale 2.0; the runner sets and restores the device font around this flow only.
  { name: 'large-font', file: 'large-font', xml: 'large-font.xml', debug: 'large-font', fontScale: 2 },
  // KAN-270: the system font size changes while the app is open; the open file and the check file run as one test around that change.
  { name: 'font-scale-change', file: 'font-scale-change-open', xml: 'font-scale-change-open.xml', debug: 'font-scale-change-open', fontScaleChange: 1.3 },
];

// The Maestro files the confirmation flow runs as one unit (run-e2e.cjs starts them by these names).
const CONFIRMATION_FILES = { register: 'confirmation-register', complete: 'confirmation-complete', resend: 'confirmation-resend' };

// The Maestro files the recovery flow runs as one unit, with the fixture step that reads the mail between them.
const RECOVERY_FILES = { request: 'recovery-request', reset: 'recovery-reset' };

// The Maestro files the font-change flow runs as one unit, with the adb font change between them (the check file must not relaunch the app).
const FONT_CHANGE_FILES = { open: 'font-scale-change-open', check: 'font-scale-change-check' };

// Every Maestro file the runner starts, each once.
function flowFiles() {
  return [...new Set([...FLOWS.map(flow => flow.file), ...Object.values(CONFIRMATION_FILES), ...Object.values(RECOVERY_FILES), ...Object.values(FONT_CHANGE_FILES)])];
}

// Pure: the adb arguments that set the device font scale for a flow with a fontScale and put it back to 1.0; null for every other flow.
// A fontScaleChange flow starts at 1.0, changes to that scale mid-flow (`change`) and restores 1.0.
function fontScaleSteps(flow) {
  const put = value => ['shell', 'settings', 'put', 'system', 'font_scale', String(value)];
  if (flow.fontScaleChange !== undefined) return { set: put('1.0'), change: put(flow.fontScaleChange), restore: put('1.0') };
  if (flow.fontScale === undefined) return null;
  return { set: put(flow.fontScale), restore: put('1.0') };
}

// Pure: no --flow runs every flow in order; --flow <name> runs exactly that one.
// Anything else is an error: npm swallows `--flow x` into npm's own config and passes only `x`
// on, which must not silently run every flow.
function selectFlows(argv) {
  let chosen;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg !== '--flow' && !arg.startsWith('--flow=')) {
      throw new Error(`Unexpected argument "${arg}"; usage: node scripts/run-e2e.cjs [--flow <name>] (with npm: npm run test:e2e -- --flow <name>)`);
    }
    if (chosen) throw new Error('--flow was given more than once; name exactly one flow');
    const name = arg === '--flow' ? argv[++i] : arg.slice('--flow='.length);
    chosen = FLOWS.find(candidate => candidate.name === name);
    if (!chosen) {
      const shown = name === undefined || name.startsWith('--') ? '(none given)' : `"${name}"`;
      throw new Error(`Unknown flow ${shown}; valid flows: ${FLOWS.map(f => f.name).join(', ')}`);
    }
  }
  return chosen ? [chosen] : FLOWS;
}
module.exports = { FLOWS, CONFIRMATION_FILES, RECOVERY_FILES, FONT_CHANGE_FILES, selectFlows, flowFiles, fontScaleSteps };
