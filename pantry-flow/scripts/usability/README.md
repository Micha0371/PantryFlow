# A–K exploratory usability suite

Run commands from `pantry-flow`. This suite preserves the A–K task cards and seeds from the December 4/5 exploratory runs, centralizes their configuration, and replaces the ignored, machine-specific scripts. It does not turn AI observations into a representative human study. Existing dated reports retain their original scope; their timings are not directly comparable with this revised protocol.

## Run one scenario

Prerequisites: dependencies installed, the dedicated local Supabase test stack running (`npm run db:start`), ADB, and an Android emulator with the local `com.pantryflow.test` APK installed. Build it with the existing [Android instructions](../../../docs/testing/README.md#android-e2e). No hosted backend, production package or personal data is used. The four reserved local fixture accounts are reset; the machine-wide E2E lock prevents concurrent database, Maestro and usability runs.

```sh
npm run usability -- list
npm run usability -- start A a-repeat-1 --serial emulator-5554 --observer model-version-settings
```

Keep that controller terminal running. It creates a new, non-overwriting run directory under `.verification/usability/`, seeds the scenario independently, starts the proxy and recovery watcher when needed, and prints `participant.md`. Give only that file and the UI bridge to a fresh observer who has not read the app code, oracle or previous results. Do not expose the controller's fixture/verification files to the observer. The facilitator can use a separate terminal:

```sh
node scripts/usability/ui.cjs a-repeat-1 screen
# Inspect the actual PNG before choosing a numbered target.
node scripts/usability/ui.cjs a-repeat-1 tap 4
```

The task card documents the remaining commands. Every tap needs an unused observation whose interactive layout still matches a fresh dump. Screenshots are bracketed by matching layout dumps; failed captures discard prior targets. This reduces stale actions but cannot make Android UI capture and input atomic. The bridge records command attempts, dispatched taps, character counts and screenshots without recording typed values. Rejected attempts consume the budget. Only K permits explicit rapid-tap bursts, whose actual duration and tap count are retained separately; ordinary bridge commands cannot establish sub-1.5-second timing coverage.

Save the observer's factual report as `observer.md` in that run directory, then:

```sh
npm run usability -- finish a-repeat-1
# Or stop an unsuccessful/interrupted session:
npm run usability -- abort a-repeat-1
```

Wait for the controller's final output and `result.json`. It independently reads database outcomes and verifies that a populated foreign household remains unchanged, captures diagnostics, restores the prior font/animation settings and network faults, removes reserved fixtures and stops its children. Cleanup failure makes the run incomplete. Ctrl+C requests the same cleanup; a hard kill or machine shutdown cannot guarantee it. After such an interruption, ensure the old process has stopped, use the existing `npm run e2e:cleanup`, and restore device settings from that run's metadata if necessary.

`completed` means the session/cleanup finished; it is **not** a usability pass. Read `verification.json`, `protocolValid`, `crashObserved`, screenshots and `observer.md` together. Final state cannot prove earlier purchase steps, screen discoveries, sign-out or every transient failure. K's general integrity checks especially require manual review of its stress evidence. A missing observer report is explicitly flagged. Recovery mail timing failures invalidate the harness attempt; expiry, replay and authorization remain deterministic integration/Maestro contracts, not claims from scenario I.

## Compare and pilot

Supply `--observer` with a stable label identifying the AI model/version and prompting settings, and describe them in `observer.md`; use a fresh context per AI run. Missing AI observer metadata makes the run invalid for comparison. For a useful comparison, repeat each affected scenario at least three times under the same protocol and device settings. `compare` rejects incomplete, invalid or mismatched scenario/tool/device/font/participant/AI-observer runs and retains data-check failures:

```sh
npm run usability -- compare a-repeat-1 a-repeat-2 a-repeat-3
```

The summary reports descriptive median/range, not statistical significance or a human performance grade. APK hashes identify the installed artifacts; `apkSourceCommit: null` means source provenance is unknown and must be established separately. Harness commit plus content digest identifies even uncommitted harness changes. Preserve metadata when comparing APKs; changed task cards or bridge versions require a new baseline. A facilitator smoke test is validation of the harness, not a blind usability result.

For a small real-participant pilot, start with `--participant human`, provide the task portion without the invented persona, and let the participant use the emulator naturally while a facilitator records observations and screenshots. Explain the session, obtain agreement, use anonymous run IDs, and stop on request. Record assistance and each sub-goal's outcome; do not treat bridge command counts as the person's tap counts or bridge elapsed time as their task time. This workflow does not recruit participants or conduct the study automatically.

The only maintained task configuration is `scenarios.json`; `prompts/` contains unique task/persona text and `instructions.md` the shared protocol. Deterministic bug regressions belong in the existing Maestro/component/integration suites. Run `node --test tests/usability-harness.test.cjs` for negative controls or `npm run test:fast` for the standard fast checks. Raw evidence, reset links, APKs and local state stay ignored; do not upload the entire run directory.
