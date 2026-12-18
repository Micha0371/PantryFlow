# A-K usability runbook for AI agents

This is the maintained operating guide for the portable exploratory suite. The suite preserves the December 4/5 task cards and seeds, replaces ignored machine-specific scripts, rejects stale tap targets, records artifact/tool provenance, and separates participant observations from independent database checks. Historical reports describe their original protocol; their timings are not directly comparable with this revised bridge. AI observations do not constitute a representative human study.

## Roles and handoff

The **facilitator** reads this runbook, prepares the environment, starts/stops the controller, transfers the participant report, and reviews independent results. The **participant agent** receives only the generated `participant.md`, the UI command prefix, permission to view screenshots produced by that bridge, and the working directory. Use a fresh context with no inherited implementation, oracle, previous findings or expected solutions. An agent that has already reviewed those materials can facilitate or perform a smoke test, but cannot claim to be blind.

Do not pass this complete runbook to the participant: the facilitator sections describe verification and fault handling. If a separate context is unavailable, label the session as an informed harness smoke test. Starting the controller does not automatically launch an AI agent or a human study. Use only agent orchestration explicitly authorized in the current session.

## 1. Prepare the checkout and emulator

Run commands from the checkout's `pantry-flow` directory. Examples use `npm`; on Windows PowerShell use `npm.cmd` if execution policy blocks `npm.ps1`. Use UTF-8 when saving reports. Do not copy paths from another machine's historical evidence.

Prerequisites:

- Installed dependencies and the dedicated local Supabase test stack (`npm run db:start`); see the [testing guide](../../../docs/testing/README.md).
- ADB and a running Android emulator. Use `adb devices` to identify its serial; specify it explicitly if more than one device exists.
- The local `com.pantryflow.test` APK installed on that emulator. Follow the [existing build instructions](../../../docs/testing/README.md#android-e2e), then install the resulting test APK on the selected emulator. `start` uses the installed artifact; it does not build or install one.
- No concurrent database, Maestro or usability run. All worktrees share one machine-wide E2E lock and the four reserved local fixture accounts. Starting a scenario resets those accounts and clears the test app's local data. Do not run fixture scripts or start another proxy manually during a session. Internal fixture children accept only validated run IDs, not directory paths; existing evidence paths are checked after resolving junctions/symlinks.

Only the local test package/backend is supported here. Never substitute a production APK, hosted URL or personal account. The controller reads the local stack through the existing guarded fixture helpers. It starts the proxy on `127.0.0.1:54329`, forwarding to local Supabase on port 54321; scenario I uses local mail on port 54324. `ADB` may name an explicit executable. Optional `PF_USABILITY_OUT` must resolve below this checkout's `.verification/`; keep the same setting in every controller/UI terminal.

Choose a new run ID: 1-64 letters, digits, hyphens or underscores, beginning with a letter or digit. Existing directories are never silently reused. Use a stable `--observer` label identifying the AI model/version and prompting settings; explain the label in the observer report. Missing AI observer metadata makes the run invalid for comparison.

## 2. Start the controller and hand over the task

```sh
npm run usability -- list
npm run usability -- start A a-repeat-1 --serial emulator-5554 --observer model-version-settings
```

Keep this command alive in terminal 1. With an execution tool, retain its running session/process handle; tool output yielding a session ID does not mean startup is complete. Wait for `Ready:` before allowing interaction. In terminal 2, inspect readiness if needed:

```sh
npm run usability -- status a-repeat-1
```

The controller independently seeds the scenario, saves the installed APK/hash and starting state, configures font/animations, starts the applicable watcher, and writes `.verification/usability/a-repeat-1/participant.md`. Its run deadline is 30 minutes after readiness. Hand that generated file to the participant with this instruction:

> Work from the supplied directory using only the commands in participant.md and images produced by those commands. Inspect each screenshot before choosing a tap. Do not inspect source, fixtures, run metadata, other run files, previous reports or expected outcomes. Run one command at a time and wait for it to finish. Return the factual report requested by the task card; do not invoke finish/abort or inspect final checks yourself.

Do not prefill a successful route, disclose network-fault thresholds, or coach around known friction. Report any assistance or accidental exposure. Controller/bridge access restrictions are an operating protocol, not an OS-enforced sandbox.

## 3. Participant interaction

The generated task card includes the scenario-specific task, credentials, command budget and shared [participant protocol](instructions.md). Those files remain the source of truth; do not maintain a second copy of their tasks or budget values here.

```sh
node scripts/usability/ui.cjs a-repeat-1 screen
# Open the PNG path returned by this command using an image-viewing tool.
# Only then choose a target from that observation; 4 is an example, not a fixed selector.
node scripts/usability/ui.cjs a-repeat-1 tap 4
```

Wait for each command's final output before issuing another, including when a tool yields a running session ID. Do not run simultaneous bridge commands or send direct ADB/UI-automation input around the bridge. Its per-run command lock prevents overlapping commands, and direct input would bypass the recorded budget and action evidence.

`pull` starts inside the vertical scroll container found in the current UI dump, preferring a scrollable one, then one with a resource ID, then the largest (a full-screen, non-scrollable wrapper surrounds each tab). Without one it falls back to the fixed 25%-75% screen-height path. It logs `start` as `list` or `fixed`.

`swipe up` and `swipe down` start inside the same container (10% in from the edge the finger leaves, moving 36% of the screen height, clamped inside it), so a chip row or button above the list at large font sizes is not the start point. Without a container they keep the fixed 30%-70% path; `swipe left|right` always use the fixed path. Each swipe logs `start`, `from` and `to`.

A successful `screen` brackets its image with matching interactive-layout dumps. Each tap checks that the current layout still matches an unused observation. Every action that changes the UI consumes that observation. After typing, scrolling, navigation or a rejection, request and inspect a new screenshot before tapping. A failed dump discards old targets; do not fall back to an older PNG or element list. These safeguards reduce stale actions but cannot make Android capture/input atomic.

Use `mark signed-in` only after observing successful sign-in; it creates the optional post-login metric boundary. The marker is participant-reported, not independently authenticated evidence. The bridge records attempts, dispatched taps, character counts and image references without recording typed values in its action log. Rejected attempts consume the command budget; screenshots and explicit stress bursts are commands too.

Scenario I exposes only `mail` and `mail open`. The watcher resolves new local reset emails promptly and keeps link values private. If mail has not arrived/resolved, a brief wait and retry is appropriate; do not scrape the mailbox or inspect `mail.json`. Scenario K alone permits `rapid-tap`: it prints the tap count and the transport duration to the participant; record its actual duration and tap count separately. Ordinary bridge round trips cannot establish sub-1.5-second coverage, and a requested burst interval is not proof of its achieved duration.

## 4. Capture the report, finish and interpret

The participant returns a report under 600 words. The facilitator saves it as `observer.md` in the run directory before finishing. Use this compact structure, leaving unknowns explicit:

```text
Run ID; scenario; AI model/version/settings; blind or informed; assistance/exposure.
Sub-goals: observed complete / incomplete / uncertain, with screenshot references.
Main steps and sign-in boundary: screen-NNN.png references.
Friction: exact visible error text and what happened next.
Hypotheses: separate from observations; alternatives or missing evidence.
Unfinished work and reason for stopping.
```

Use **finish even when the participant failed the task or exhausted its budget**: this retains the independent checks and makes failures visible. Use **abort** for a session abandoned because of infrastructure trouble, cancellation or an intentional partial smoke test; abort skips final database verification and produces an incomplete run.

```sh
npm run usability -- finish a-repeat-1
# Alternative, not an additional command:
npm run usability -- abort a-repeat-1
```

Notification of the controller is not completion. Resume/poll terminal 1 until it exits and read `result.json`. The controller attempts independent final verification on finish, captures diagnostics, restores prior font/animation settings and network faults, removes reserved fixtures, stops children and releases its lock. An abort normally exits nonzero. Cleanup failure also makes the session incomplete.

| Result field | What the facilitator may conclude |
| --- | --- |
| `status: completed` | Session/verification/cleanup finished; this is not a usability pass. |
| `status: incomplete`, `infrastructureError` | Review interruption/cleanup diagnostics; do not count as a valid completed repetition. |
| `protocolValid` | Automated metadata, mail and fault-cycle checks passed. This does not certify blindness, assistance or every protocol rule. |
| `verification.dataChecksPassed` | The implemented final-state checks passed, including the populated foreign-household control. Inspect the individual checks and manual-review limitations. |
| `observerReportPresent` | A file exists; its content and evidence still require review. Missing reports prevent a defensible usability conclusion even if comparison accepts the run. |
| `crashObserved: false` | The log matcher found no matching crash; it does not prove absence of crashes, lost data or transient failures. |
| `metrics`, `afterSignIn` | Recorded bridge activity and elapsed time, including harness overhead. These are not human task-time/tap measurements. |

Final state cannot establish earlier purchase phases, screen discoveries, sign-out or all intermediate states. K's general integrity checks especially require review of its stress evidence. Password expiry/replay and authorization remain deterministic integration/Maestro contracts, not claims from I. Classify observations as product evidence, a hypothesis needing reproduction, or a harness/infrastructure issue; never silently convert a harness failure into a product defect or drop unsuccessful attempts from the record.

The bridge's `type` and `key` commands inject key events, which take Android out of touch mode; the soft keyboard's own keys keep touch mode and a tap restores it. A keyboard that reopens after `background` when no tap came between `type`/`key` and `background` is therefore a harness effect, not product evidence: in the KAN-209 reproduction (2026-12-15, one informed run) it appeared only out of touch mode and not with touch input. Treat such an observation as a hypothesis for a touch-input or human check.

## Evidence and safe handoff

All paths below are relative to the run directory. The participant sees only its task card and bridge-produced screenshots/output during the task.

| Files | Facilitator use |
| --- | --- |
| `participant.md`, `observer.md`, `screen-NNN.png` | Task presented, participant account of events, visual references. |
| `run.json`, `result.json` | Run identity/provenance, prior device settings, final classification and metrics. |
| `actions.jsonl`, optional `harness.jsonl` | Command attempts/rejections, stress details and fault events. |
| `baseline.json`, `after.json`, `verification.json`, `people.json` | Independent local fixture snapshots/identifiers and checks; some are absent after early failure/abort. |
| `device-logcat.txt` | Diagnostic context; test-auth deep links are redacted, but inspect before sharing. |
| `mail.json`, optional `mail-timing.jsonl`, `mail-harness-error.json` | Facilitator-only recovery diagnostics. `mail.json` can contain an active reset target: never print or attach it. |
| `installed.apk`, `state.json`, lock/control files | Local artifact and harness state; do not edit to manufacture completion or resume a terminated run. |

Keep raw runs ignored. Share an inspected, sanitized report with selected screenshots and relevant result metadata; never upload the entire directory, APK, reset links, local status credentials or environment files. Transfer findings to a deterministic regression in the existing Maestro/component/integration suites where possible. Jira changes require separate authorization and the repository's Jira CLI rules.

## Recovery from interrupted runs

| Condition | Action |
| --- | --- |
| Screen changed, capture failed or target already used | Wait for the command to finish; run `screen` and inspect the new image. Repeated failure is a harness limitation to record, not permission to bypass freshness. |
| Command budget reached | Stop interaction, report unfinished sub-goals, then have the facilitator finish. Do not raise/reset the budget mid-run. |
| Another E2E run/command is active | Wait for its owner. Never delete a live lock or run cleanup against another session. |
| No ready controller | Check the original terminal and status. A dead/finished controller cannot be resumed by editing files; investigate cleanup and start a new ID. |
| Mail not yet available | Briefly wait and retry through the bridge. Missing/aged resolved link or watcher failure requires an invalid/incomplete attempt, not a product expiry finding. |
| Proxy startup failure | Check for another local run or manually started proxy. Resolve ownership before stopping anything; do not kill all Node processes or reset the database. |
| Cancellation | Use `abort`, then wait for cleanup. Ctrl+C requests controller cleanup but cannot guarantee recovery after a hard kill or shutdown. |

After a hard kill, inspect `run.json` for the controller PID, serial and `previousDeviceSettings`. Confirm the controller, any bridge command and its watcher/proxy have stopped before invoking `npm run e2e:cleanup`. A dead lock can be taken over by the existing lock helpers; do not remove a lock whose owner is alive. If a verified leftover proxy belongs to that abandoned run, restore its test faults through its `/__test/restore` control before stopping that specific process. Restore each saved emulator setting (`system/font_scale`, and the three `global` animation scale keys); a saved `null` means delete the override rather than write the string `null`. Confirm no reserved fixture accounts or run-owned listener on port 54329 remain. Keep the abandoned evidence and use a new run ID.

## Repetitions, human pilot and maintenance

For comparisons, repeat each affected scenario at least three times with fresh participant contexts and independent controller starts. Keep device, scenario, harness, AI model/version/settings and prompting protocol consistent. Record every attempt and explain exclusions; retain task failures in descriptive summaries.

```sh
npm run usability -- compare a-repeat-1 a-repeat-2 a-repeat-3
```

`compare` requires at least two completed, automatically valid runs with matching comparison keys. It rejects mismatched scenario/tool/device/font/participant/AI-observer settings and includes data-check failures. The facilitator must additionally review report presence, blindness and assistance. The output gives descriptive median/range, not statistical significance or a human performance grade. Different APKs are identified per run; group results by artifact before drawing a before/after conclusion rather than using a pooled performance summary.

`apkSha256` hashes the installed artifact. `apkSourceCommit: null` means source provenance is unknown and must be established separately. Harness commit plus content digest identifies the tool snapshot, including uncommitted changes. Changing task cards, scenario configuration, shared participant instructions or bridge behavior changes the comparison baseline; use new repetitions rather than treating historical runs as interchangeable.

For a real-participant pilot, start with `--participant human`, provide only the task portion without the invented persona, and let the person use the emulator naturally while a facilitator records observations/screenshots. Explain the session, obtain agreement, use anonymous IDs and stop on request. Record assistance and each sub-goal's outcome. Do not treat bridge command counts as the person's tap counts or bridge elapsed time as their task time. This runbook does not recruit or conduct the study automatically.

Maintain configuration in [scenarios.json](scenarios.json), unique persona/tasks in [prompts/](prompts/), and shared participant rules in [instructions.md](instructions.md). The controller is `run.cjs`, UI bridge `ui.cjs`, local lifecycle/mail helper `fixtures.ts`, outcome checks `oracle.cjs`, and common guards/metrics `core.cjs`. Update this runbook when their operating contract changes; avoid a separate duplicate agent guide. Run `node --test tests/usability-harness.test.cjs` for focused negative controls or `npm run test:fast` for standard fast checks. Harness changes retain the [existing CI acceptance requirements](../../../docs/testing/README.md#ci-and-release-gate); a smoke test alone does not qualify every A-K scenario.
