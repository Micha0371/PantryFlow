'use strict';
// KAN-337: tells a session whether the weekly scheduled CI run happened. If GitHub never starts the run (a YAML error,
// a schedule disabled after 60 days without activity) or the run is cancelled before any job starts, nothing alerts:
// scheduled-alert is a job of that run. This reads the public API without credentials and writes nothing.
//   node scripts/check-scheduled-run.cjs   -> exit 0 ok, 1 no healthy scheduled run, 2 could not check
// It requires node: modules only.

const API = 'https://api.github.com/repos/Micha0371/PantryFlow/actions/workflows/pantryflow-tests.yml';
// The cron fires weekly; a day of slack for a late start keeps a normal week from failing.
const MAX_AGE_MS = 8 * 24 * 3600 * 1000;
const TIMEOUT_MS = 15000;

// evaluate({ workflow, runs, now }): workflow is the workflow object, runs the parsed runs response, now a Date or ms.
// Pure: returns { code, message }. Anything unexpected is code 2, never a pass.
function evaluate({ workflow, runs, now }) {
  const unexpected = { code: 2, message: 'Could not check: the GitHub API answer has an unexpected shape.' };
  if (!workflow || typeof workflow.state !== 'string') return unexpected;
  if (!runs || !Array.isArray(runs.workflow_runs)) return unexpected;
  if (workflow.state !== 'active') {
    return { code: 1, message: `The workflow is not active (state: ${workflow.state}), so no scheduled run will start. Re-enable it in Actions.` };
  }
  const newest = runs.workflow_runs[0];
  if (!newest) return { code: 1, message: 'No scheduled run found on main. Look at Actions: the schedule may be disabled or the workflow file invalid.' };
  const created = Date.parse(newest.created_at);
  const nowMs = Number(now);
  if (Number.isNaN(created) || Number.isNaN(nowMs)) return unexpected;
  const link = typeof newest.html_url === 'string' ? ` ${newest.html_url}` : '';
  if (nowMs - created > MAX_AGE_MS) {
    return { code: 1, message: `The newest scheduled run is older than 8 days (created ${newest.created_at}).${link}` };
  }
  if (newest.conclusion === 'cancelled') {
    return { code: 1, message: `The newest scheduled run was cancelled (replaced while pending, or cancelled by hand), so no alert could run.${link}` };
  }
  return { code: 0, message: `OK: the newest scheduled run was created ${newest.created_at}.${link}` };
}

async function getJson(fetchFn, url) {
  const response = await fetchFn(url, {
    headers: { 'User-Agent': 'pantryflow-check-scheduled-run', Accept: 'application/vnd.github+json' },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status} for ${url.split('?')[0]}`);
  return response.json();
}

// Returns the exit code. fetch, now and log are injectable so tests never touch the network.
async function main({ fetch: fetchFn = globalThis.fetch, now = Date.now(), log = console.log } = {}) {
  try {
    // The cache-buster keeps a proxy from serving an old answer.
    const bust = Number(now);
    const workflow = await getJson(fetchFn, `${API}?_=${bust}`);
    const runs = await getJson(fetchFn, `${API}/runs?event=schedule&branch=main&per_page=5&_=${bust}`);
    const { code, message } = evaluate({ workflow, runs, now });
    log(message);
    return code;
  } catch (error) {
    log(`Could not check: ${error?.message || error}`);
    return 2;
  }
}

if (require.main === module) {
  // main() catches its own errors; the rejection handler keeps any other failure from passing.
  main().then(code => { process.exitCode = code; }, error => {
    console.error(`Could not check: ${error?.message || error}`);
    process.exitCode = 2;
  });
}

module.exports = { evaluate, main, MAX_AGE_MS };
