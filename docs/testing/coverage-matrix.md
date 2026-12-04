# PF-TEST-001 behavioral coverage

Reference: validated commit `e6dbcf8f09bf43bc8dc0c08d7eac62eaf46a45a8`.
Historical harness branch: `pantryflow/pf-test-001`. The reference branch is unchanged.
Sources: approved Slice 1 plan E/F, approved strict-duplicate rules in the user
request, migrations 00001–00003, current app/hooks/lib and device findings in H.
Later user-approved hardening supersedes the old examples permitting client
timestamp writes or requiring permanently non-null authors.

“Automated” describes executable coverage, not an assertion that an unexecuted
suite passed. Execution results are recorded separately in README.md.

### Current scope (documentation reconciliation, 2026-12-04)

The reference commit above is the original baseline. Later sections cover migrations 00001–00006, packages A–G, and H1/H2 password recovery, reset routing and layout. Each row distinguishes mocked tests, local integration, Maestro and physical/hosted checks; coverage descriptions do not establish that a run passed on the current head.

[Current release position](../README.md#release-position) links to the artifact and installed-behavior records. Recovery implementation (KAN-54/55 Fertig) does not close hosted/device qualification (KAN-56). Deletion design (KAN-57 Fertig) does not establish implemented deletion (KAN-58/59). Review follow-ups remain in Jira: KAN-196/197 (recovery), KAN-198 (test quality), KAN-199 (bulk operations), KAN-200 (grants), and KAN-201 (fixture-scoped retention tests).

The [December 1 usability re-run](../quality/2026-12-01-usability-rerun.md) is exploratory AI-driven emulator evidence on packages A–E, not a representative human study, a physical-phone check, or a substitute for the acceptance boundaries below. Its bad-connection scenario did not exercise failed-read recovery.

## Beta Priority 1 write isolation

Specification and evidence: [independent write-isolation regressions](2026-11-24-rls-write-isolation.md). Existing filtered/returning, attribution and immutable-column tests remain unchanged. New SQL assertions run against disposable PostgreSQL; HTTP uses ordinary users and owner read-back. Gateway denials are reported separately from policy detectors.

| ID | Restriction and observable outcome | Coverage and failability | Boundary |
|---|---|---|---|
| RLS-WRITE-01 | `items_update_member`: own bare status update persists; foreign full row unchanged | `write_isolation.test.sql`; one permissive USING/effective-check mutant must fail the matching foreign-state assertion | Unfiltered minimal HTTP PATCH separately checks actual gateway boundary |
| RLS-WRITE-02 | `items_delete_member`: own bare deletion persists; foreign row survives unchanged | Same SQL suite; DELETE predicate mutant must fail foreign-state assertion | Minimal HTTP DELETE is not credited as an RLS detector when gateway blocks it |
| RLS-WRITE-03 | `shopping_update_member`: own completion persists with timestamp; foreign full row unchanged | Same SQL suite; permissive USING/WITH CHECK mutant must fail foreign-state assertion | Manual fixtures avoid pantry-FK cascade masking |
| RLS-WRITE-04 | `shopping_delete_member`: own bare deletion persists; foreign row survives unchanged | Same SQL suite; DELETE predicate mutant must fail foreign-state assertion | Fresh pre-delete snapshot prevents cascading UPDATE diagnostics |
| RLS-WRITE-05 | `profiles_update_own`: own allowed name update persists; foreign full profile unchanged | Same SQL suite; permissive USING/effective-check mutant must fail foreign-state assertion | No premium/identity privilege changes; those controls keep separate tests |
| RLS-INSERT-01 | `items_insert_member`: own minimal insert persists; foreign insert with actor attribution is rejected and absent | SQL and `write-isolation.integration.ts`; household-only check removal must fail foreign-state assertions | No RETURNING, representation or invalid attribution to mask the policy |
| RLS-INSERT-02 | `shopping_insert_member`: same household boundary for manual shopping insert | Same SQL/API suites and household-only mutant | Valid columns/name, no pantry-link FK to cause an unrelated rejection |

`npm run test:rls-mutations` runs intact baselines before/after all seven mutations, checks actual foreign-state diagnostics and retains commands/diffs. The supported local database/integration commands and Android runner serialize via a shared machine-wide lock. These checks do not modify hosted policies or verify hosted behavior.

## Slice 2 coverage — KAN-6 (Shopping List MVP)

Contract: [approved D1/D2/D4 model](../planning/slice-2-shopping-database.md) and
the D3 prompt in [the implementation plan](../planning/slice-2-implementation-plan.md).
These cases cover the database, the shopping data/provider layer, the Shopping
screens, the low/out prompt and the Android journey (steps 1–5).

| ID | Observable outcome | Automated coverage | Limit |
| --- | --- | --- | --- |
| SHOP-DB-01 | Blank/null/overlong names fail; edge trim/case uniqueness applies only to open names; internal spaces remain significant | shopping.test.sql and shopping API group in behavior.integration.ts | Translated validation in the client: SHOP-STATE-01 and SHOP-UI-02 |
| SHOP-DB-02 | Manual/linked adds share a namespace; duplicate rename/reopen fails without overwriting | pgTAP and ordinary-user API read-back | No merge/rename on conflict |
| SHOP-DB-03 | Concurrent add, rename, reopen and add-versus-reopen produce one open winner | Separate authenticated clients through real PostgREST | PGlite is not used as concurrency evidence |
| SHOP-DB-04 | Completion is server-timed, retained and reopenable; edits preserve completion time; shopping does not change pantry state | pgTAP and API full pantry-row comparison | No bulk clear or automatic pantry synchronization |
| SHOP-DB-05 | Foreign/anonymous access, forged creators and client-owned timestamp/identity changes fail | Ordinary-role pgTAP and public-key API checks | Admin used only for fixture preparation/deletion |
| SHOP-DB-06 | Cross-household links fail; same-household relink preserves name/completion; deleting the former target preserves the new link, deleting the current target clears only the link | Composite-FK pgTAP and direct API add/update/relink/deletion | Optional links remain inside the same household |
| SHOP-DB-07 | Members may edit another author's item; author deletion nulls attribution; household deletion cascades rows | API shared-membership fixture plus pgTAP deletion assertions | No invitations or multi-household UI introduced |
| SHOP-DB-08 | 00004 preserves populated Slice 1.1 rows | PGlite upgrade regression in database.test.cjs | Supplemental actual local PG17 incremental-upgrade probe passed; not production populated-upgrade approval |
| SHOP-STATE-01 | Shopping names are validated and database/transport errors map to contract keys (duplicate, permission, missing, invalid name, missing pantry link, generic) | shopping-data.test.cjs (unit) | The screens show these keys: SHOP-UI-01, SHOP-UI-02 and SHOP-LINK-01 |
| SHOP-STATE-02 | Provider state follows household scope, guards stale and superseded writes, drops a missing row and re-reads, reconciles an add with a concurrent refresh by id, and surfaces mapped errors | shopping-state.test.cjs, list-provider-contract.cjs (unit) | Mounting and screens: SHOP-UI-01 and SHOP-UI-02; the low/out prompt: SHOP-LINK-01 |
| SHOP-STATE-03 | Ordinary members persist and read back insert, linked insert, rename, check, reopen and delete; bypassed client checks surface as the contract keys for duplicate, foreign-household, foreign-link, 121-character, hidden-id rename and hidden-id delete; completed names repeat and reopen into an open duplicate fails | shopping-data.integration.ts against real local Auth/PostgREST with ordinary clients | Local stack only; relinking from the client is not exposed in step 2 |
| SHOP-STATE-04 | Unmount, sign-out, household change and superseded reads do not apply stale results | Provider-level unit tests in shopping-state.test.cjs | Aborting an HTTP request mid-flight is not asserted, since it cannot show whether the server committed |
| SHOP-UI-01 | The Shopping tab is gated and placed between Pantry and Settings; loading, empty, error/retry and sectioned list states | navigation.test.cjs, shopping-screen.test.cjs (unit) | Android loading-failure/retry, empty and sectioned states: SHOP-E2E-01 |
| SHOP-UI-02 | Inline add, complete/reopen, rename and confirmed remove with locks, translated errors and keyboard-safe tap settings; an add error clears as soon as the field is edited; an add error that arrives after the field was edited names the submitted item ("Milk: …"), and stays plain when the field holds the submitted text again (KAN-37); a failed complete/reopen error names its item and disappears once that item is removed or changed; household changes reset drafts/locks/feedback and discard obsolete add/toggle completions, including leaving and returning to the same household | shopping-screen.test.cjs, shopping-edit.test.cjs, components/shopping-add.test.tsx; leaving the edit screen during a save or remove abandons its callbacks through the shared `useItemMutation` (mutation.test.cjs) | Android first taps with the keyboard open on Add, a row circle, edit Save and Remove; tab-switch draft; confirmed remove: SHOP-E2E-01. The named add error (KAN-37) is unit-tested only: reaching it on a device needs an add that is still pending while the field is edited |
| SHOP-UI-03 | A tap on a Pantry or Shopping row opens exactly one edit screen: further taps, on the same or another row, are ignored until the list is focused again, with a one-second fallback when no navigation took the focus away (KAN-33). The Pantry add actions (the empty-state Add Item button and the + button) share the Pantry list's lock, so a fast repeated tap opens one Add Item screen and a row tap right after an add is ignored (KAN-38) | single-open.test.cjs (hook rules, fake timers), shopping-screen.test.cjs and screens.test.cjs (repeated row taps; repeated add taps, + then row) | Android fast double tap on a Shopping and a Pantry row, then Cancel leaves no second edit screen: SHOP-E2E-01. The Shopping check was shown failing on the pre-fix APK; that run stopped there, so the Pantry check has only run green. Android fast double tap on the empty pantry's + button, then Cancel leaves no second Add Item screen (Slice 1.1 flow), shown failing on the pre-fix APK and passing on the fixed one; the empty-state button is unit-tested only. A tap after the fallback during a navigation slower than one second could still open a second screen |
| SHOP-UI-04 | A successful remove closes the Shopping or Pantry edit screen without rendering or announcing the "no longer available" state; a missing item, a remove failing after the row was dropped, and a remove failing otherwise (form, values and error kept) behave as before (KAN-35) | shopping-edit.test.cjs, edit-item-remove.test.cjs, with a successful delete that drops the row before it resolves, as both providers do. The "fails after the row was dropped" case is the providers' missing-row behavior, for Shopping and, since CR-01, for Pantry (STATE-04) | The flash lasts one dismissal animation and is not asserted on a device |
| SHOP-UI-05 | On Android, an error under a form field is announced by TalkBack when it appears or changes: the error text has the alert role inside an always-mounted polite live region (KAN-34). On iOS nothing announces it: React Native 0.88 maps the alert role to no VoiceOver trait and has no live regions, so this is part of PF-IOS-001 | input.test.cjs (unit: role, live region, region kept when empty, changed text) | Android TalkBack check by the owner: the Shopping duplicate add error is spoken on appear and again after an edit cleared it. Android only; no VoiceOver run. Screen-level errors and a repeated identical form error: SHOP-UI-06 |
| SHOP-UI-06 | On Android, TalkBack announces every screen-level error without the user moving focus (KAN-39). Errors that replace a screen (pantry and shopping list load, the Edit Item and shopping item detail screens) are announced while that screen is focused: for one second after focus nothing is spoken, so TalkBack's own tab announcement does not cut them off, then the error shown at that moment is; again on returning to the screen; and at once when they appear later on the visible screen; the session restore error (AuthGate) is announced when it appears. Errors inside a screen (shopping action, sign-out, Add Item load) use the same always-mounted live region as SHOP-UI-05. A failed submit that leaves the same field error is announced again (KAN-84): the six forms (Add Item, Edit Item, shopping add and rename, sign-in, registration) pass a new `announceKey` to `Input` on every failure. iOS is unchanged (PF-IOS-001) | error-announcement.test.cjs (hooks with fake focus and timers; `InlineError`), input.test.cjs, screens.test.cjs, shopping-screen.test.cjs, shopping-edit.test.cjs (unit: each site, the pre-mounted live regions, the repeated Add/Edit Item error, the `announceKey` wiring of sign-in, registration and Shopping add) | Android TalkBack checks by the owner: KAN-39 and KAN-84 evidence. The sign-out, session restore, item detail and action errors are unit-tested only; the test proxy cannot make them fail on a device |
| SHOP-LINK-01 | The low/out prompt fires only on a change to low or out; Yes adds once, linked; No or dismiss adds nothing; the pantry save is never reverted; no prompt, and no add for an Add answered once the edit screen has closed or lost focus; an add that already started shows its failure notice (item name above the error text) even after the screen was left, unless the account or household changed since, and stays silent on success (KAN-160, UX-31); Delete and Save do nothing while the prompt is open; Cancel stays usable while the prompt or its failure notice is pending, so a native alert that never answers cannot lock the form, and a late answer after Cancel adds nothing (KAN-36) | edit-item-prompt.test.cjs, mutation.test.cjs, pantry-shopping.test.cjs (unit) | Since UX-01B the same prompt also follows a status change from the Pantry list (STATUS-09: `shopping-prompt.test.cjs`, `pantry-list-status.test.cjs`); the edit screen's own prompt is unchanged. Android prompt wording, Back as Not now, Not now and Add: SHOP-E2E-01; the prompt reached from the status control, with a linked add: STATUS-E2E-01. The prompt-path duplicate notice is unit-only since KAN-138: neither flow reaches it any more. A lost prompt (a save that returns while the app is in the background) locked the form on the pre-fix APK and is recovered by Cancel on the fixed one, checked once on the phone (KAN-32 and KAN-36 evidence); it is not part of the Maestro suite |
| SHOP-LINK-02 | Shopping rename/complete/reopen/remove never change pantry data; pantry status changes create no shopping items; open duplicates are rejected with the duplicate key, a completed duplicate does not block, reopening into an open duplicate fails; pantry deletion keeps a named standalone shopping item | pantry-shopping.integration.ts against real local Auth/PostgREST with ordinary clients | Local stack only |
| SHOP-E2E-01 | Android release-mode test APK: the low/out prompt (Back, Not now, Add), no prompt for the already open Milk (KAN-138), a fast double tap on a Shopping and a Pantry row opening one edit screen, keyboard-open add, toggle, rename and remove, duplicate message cleared by editing, complete/reopen, remove cancel/confirm, tab-switch draft, cold restart, shopping load failure/retry and another household's empty list | `.maestro/slice-2-shopping.yaml` on real local Auth/PostgREST through the loopback proxy | Emulator in the CI Android job; physical phone results in the evidence section below |
| SHOP-E2E-02 | The journey's persisted outcome: exact shopping rows, the pantry link, completion state, the pantry row as last saved, and nothing for the other household | `e2e-fixtures.ts verify:slice-2-shopping` with ordinary clients after the flow | Local stack only |
| DB-ENV-02 | Every migration from 00004 on applies without `extensions` on search_path, as in the hosted CLI push session | migration-push-search-path.test.cjs (PGlite, fast job), with a negative control for an unqualified `uuid_generate_v4()` | Models only search_path resolution, not every hosted login-role privilege; added after the 2026-11-11 hosted 00004 push failed and rolled back |
| DB-ENV-01 | Running PostgreSQL major must be 17 | Separate environment.test.sql, plan(1), in existing database CI job | The identical assertion was demonstrated failing on separate local 15.19; update deliberately with future major upgrades |

KAN-7 / step-1 local validation on 2026-11-11: 53 Node checks, Jest/RNTL, typecheck and target
safety passed; 21 original + 1 environment + 43 shopping pgTAP assertions passed;
six original API groups, six shopping groups and two real-email cases passed.
The actual PostgreSQL 17.11 incremental-upgrade probe started from 00001–00003
with one existing pantry item and its profile/household/membership. Migration up
applied only 00004; saved before/after snapshots of all four original tables
matched exactly, then the fixture was removed. Ignored local evidence includes
`kan7-upgrade-{before,after,result}.json` and `kan30-negative-result.json`.
CI and Android results on the exact PR head remain separate required checks.
Step 2 local validation (shopping data module and provider, after the PR #26 review fixes): 100 Node tests and 1 Jest/RNTL test from `npm run test:fast`; 65 pgTAP assertions in 3 files and 21 integration tests from `npm run test:local`.
Step 4 local validation (low/out prompt and pantry/shopping independence): 166 Node tests and 2 Jest/RNTL tests from `npm run test:fast`; 65 pgTAP assertions in 3 files and 22 integration tests from `npm run test:local`.

Concurrency limit: the API tests dispatch requests together from separate
authenticated clients, but do not force or prove overlapping execution inside
PostgreSQL. The one-winner outcomes remain valid in either serialization; the
partial unique index is the authoritative protection. These cases are not
evidence that a particular lock interleaving was exercised.

### Slice 2 Android evidence (KAN-25, KAN-26)

On 2026-11-12 one full `npm run test:e2e` run on a physical phone exited 0.

- Device: Xiaomi 23122PCD1G, Android 16 (API 36), arm64-v8a, over Wi-Fi ADB,
  charging with "Stay awake" on.
- App: release-mode test APK `com.pantryflow.test` 0.1.0, arm64-v8a, built from
  cc57ad4 (SHA-256 `2B06821F4670C48772FE4BC4C29CE670E73751A7558DBDEA96788127DC740DF9`).
  Runner and flows at f2fdb97, which changes no app code. The local stack is
  reached only through the loopback proxy and `adb reverse`.

| Stage | Result |
| --- | --- |
| Slice 1.1 journey, then `e2e-fixtures.ts verify` | Passed (9m 36s), verified |
| Slice 2 shopping journey (SHOP-E2E-01), then `shopping-verify` (SHOP-E2E-02) | Passed (9m 13s), verified |
| Confirmation-required registration, PKCE confirmation and restart persistence | Passed |
| Expired email link recovery and resend, then confirmation | Passed |
| logcat check for native font/asset failures | Passed |
| Cleanup of the reserved local test accounts | Done |

The owner and the agent reviewed the four screenshots: the pantry list with
icons, the confirmation-required screen, the completed shopping state and the
list after a cold restart. They show the completed item's strikethrough and
filled check, and the rename and completion persisting across the restart.
Screenshots stay in ignored `.verification`.

[CI run 43218155689](https://github.com/Micha0371/PantryFlow/actions/runs/43218155689) on fd47ba6 passed all four jobs, including the emulator
Android job. That run predates the KAN-17 add-error fix and the review
assertions added to the shopping flow after the phone run (Bread back under
"To buy" after reopen, Rye bread back after retry, a single Milk after the
rejected prompt add). [CI run 43300263994](https://github.com/Micha0371/PantryFlow/actions/runs/43300263994) on 0cc3bf0, which includes all of
them, passed all four jobs, including the emulator Android job. Later commits
only change documentation.

The low/out prompt itself has no screenshot; its title, its message naming the
item and each button's outcome are asserted in the flow instead.

Two earlier phone runs are not counted.
- In one, another app came to the foreground during the journey.
- In the other, Wi-Fi ADB dropped after 11 minutes.

Neither failed inside the app.

Limits: no iOS run. A lost native alert (a save that returns while the app is
in the background) was reproduced and fixed later; see the KAN-32 and KAN-36
evidence below.
No network loss or handover was tested during a mutation. The evidence comes
from one device over Wi-Fi ADB, against the local stack only, not hosted. It is
not a production-readiness claim.

Still open beyond Slice 2:
- Production gates in [production follow-ups](production-follow-ups.md),
  including PF-IOS-001 (iOS build and physical behavior), PF-AUTH-001 (password
  recovery), PF-I18N-001 (English/German launch content) and PF-DATA-001
  (populated-database migration upgrade test).
- Hosted use of the Slice 2 schema, which follows the tracked hosted migration
  path (KAN-29, adopt the hosted migration-history baseline).
- Low-priority follow-ups:
  - KAN-85 (KAN-32/36 review follow-ups (minors));
  - KAN-86 (KAN-27 review follow-ups (minors)).

  KAN-37 was fixed by the KAN-34, KAN-37 and KAN-38 change (PR #36); see its
  Android evidence below. KAN-39 and KAN-84 are covered by SHOP-UI-06 and their
  evidence below.

### KAN-33 and KAN-35 Android evidence

On 2026-11-13 the same phone (Xiaomi 23122PCD1G, Android 16, arm64-v8a) ran
over USB ADB; Wi-Fi ADB had dropped the Maestro driver twice that night.

- **Red:** the pre-fix APK from the step 5 evidence (SHA-256 starting
  `2B06821F`) with the new flow. Slice 1.1 passed; the shopping journey failed
  at the double-tap check, because after Cancel a second "Edit item" screen for
  Milk was still open.
- **Green:** an APK built from e8a6995 (SHA-256
  `ad1786f6d125336003ee3fc5aa4680414780c646a2065cc090786eddeba7f847`) with the
  flow from the KAN-33/KAN-35 evidence commit. `npm run test:e2e` exited 0:
  Slice 1.1 with verify, the shopping journey (both double taps) with
  shopping-verify, the four confirmation flows, the logcat check and cleanup.

Two earlier red attempts over Wi-Fi ADB broke inside Slice 1.1 (a retry that
could not reach the stack while a build ran in parallel, then a stalled Maestro
driver) and are not counted.

After the green phone run, the final review raised both "no second edit screen"
waits from 5 s to 15 s. That change has not run on the phone; it ran on the
emulator in [CI run 43334319720](https://github.com/Micha0371/PantryFlow/actions/runs/43334319720)
on 50352d3, which passed all four jobs, including the Android job with both
double taps. The Pantry double tap stays on
the name text "Milk", which the phone run showed opening the row; the row's
pressable combines several texts into one label, so `id` plus `text: Milk`
would not match it.

### KAN-34, KAN-37 and KAN-38 Android evidence

The same phone (Xiaomi 23122PCD1G, Android 16, arm64-v8a) ran over Wi-Fi ADB,
against the local stack through the loopback proxy and `adb reverse`.

- **Red (2026-11-13):** the KAN-33/KAN-35 APK from e8a6995 (SHA-256 starting
  `ad1786f6`) with the first version of the new Slice 1.1 step. The journey failed at the add double
  tap: after Cancel, a second "Add Item" screen was still open.
- **Green (2026-11-14, with the first version of the step):** an APK built from fc22508 (SHA-256
  `c7f8afe03b9a8cbcbcdc5eb6e180cc5a7877931bd0ff6fc38bd2fd1549290035`).
  `npm run test:e2e` exited 0: Slice 1.1 with the add double tap, then verify
  (8m 59s); the shopping journey with both KAN-33 double taps, then
  shopping-verify (7m 16s); the five confirmation flows with their verify
  steps; and cleanup.
- **TalkBack (KAN-34, 2026-11-17):** TalkBack 17.1 with a German system
  language and "Display speech output" on. Alice's Shopping list held Milk. Adding
  "Milk " showed the duplicate error, and TalkBack's speech caption read "This
  item is already on your shopping list.. Warnhinweis" ("Warnhinweis" is the
  alert role in German).
  A backspace cleared the error; adding again showed it and TalkBack spoke it
  again. The owner operated the phone; the agent typed the text over ADB and took
  the screenshots.
- **Screen-level error (optional check):** with shopping reads failing, the
  Shopping tab showed "Could not load the shopping list.", but TalkBack only
  said "Shopping ausgewählt". That error used only the alert role; KAN-39
  fixed it later (see its evidence below).

Earlier attempts are not counted: three red attempts that never reached the
check (missing Maestro path, Java 8, characters dropped over Wi-Fi ADB), a green
attempt that lost Wi-Fi ADB at the shopping cold restart after the double taps
had passed, a red re-run that started while the phone's screen was locked, and
a TalkBack attempt without the speech display, where only the
owner's hearing recorded the announcement. Screenshots stay in ignored
`.verification`.

The first CI run on fc22508 ([run 43979888156](https://github.com/Micha0371/PantryFlow/actions/runs/43979888156))
failed in the Android job at the new step: on the emulator's shorter screen
the focused name field's keyboard covers Save, so waiting for Save timed out.
The step now waits for the name field, closes the keyboard with a tap on the
plain "Category" label, taps Cancel and requires the name field to be gone
(09b489b). An intermediate version used `hideKeyboard` and passed on the
pre-fix APK on the phone, so it would have missed the defect; it was replaced.
The final step was shown failing on the pre-fix APK on the phone (a second
Add Item screen after Cancel), and Slice 1.1 passed with it on the fixed APK.
In that phone run the shopping journey's cold restart tapped the home screen's
"Shopping" icon before the app came forward; that run is not counted.
[CI run 43988001632](https://github.com/Micha0371/PantryFlow/actions/runs/43988001632)
on 09b489b passed all four jobs, including the emulator Android job with the
add double tap and both KAN-33 double taps.

Limits: Android only, one device, local stack only. The KAN-37 named error and
the empty-state Add Item button are covered by unit tests only. With the final
step, the full suite has passed on the emulator only; on the phone, Slice 1.1
passed and the unchanged shopping journey last passed on 2026-11-14.

### KAN-32 and KAN-36 evidence

KAN-32's two defects are unreachable through the current UI, so the evidence is
unit tests only (STATE-03). Four of the five new cases were shown failing on the
previous code (a stuck spinner, a missing re-read, a hidden load error, and
`['new', 'new', 'a']` for the duplicated row); the fifth, a write on a loaded
list issuing no re-read, guards unchanged behavior and passed before and after. KAN-36's Delete-and-Save test pins existing guards; it
was shown failing with `onDelete`'s busy guard removed.

The lost-alert check ran on 2026-11-17 on the same phone (Xiaomi 23122PCD1G,
Android 16) over Wi-Fi ADB, with the owner at the phone and the developer
option "Don't keep activities" on:

- **Pre-fix APK** (SHA-256 `c7f8afe0…0035`): the prompt opened over a busy edit
  screen (Save spinning, Cancel and Delete disabled). After Home and back,
  Android recreated the activity and React Native rebuilt the whole UI: a fresh
  edit screen without the prompt, every button enabled, Milk saved as Low and
  nothing added to the shopping list.
- **Fixed APK** from d9e5cd5 (SHA-256
  `1eeb6682631d348801f795c38f2dea8001acc55a3f2f3b28b5e2f7b5ae711115`): Cancel was
  enabled while the prompt was open, Delete stayed disabled and Save kept its
  spinner. After Home and back, the same rebuild as before.

So this trigger doesn't lock the form on either build.

The final review found the likely trigger: in React Native 0.88's
`DialogModule`, an alert requested while the app is in the background is parked
on a helper object that is created anew on each call, so it is never shown when
the app returns. A save that returns while the person is in another app
therefore loses the prompt. The agent reproduced this on the phone with a Maestro
check (`.verification/i1-check.yaml`, "Don't keep activities" off): the proxy
delays the pantry save by 30 s, the flow presses Home, waits for the save and
returns to the app.

- **Pre-fix APK:** no prompt, Save spinning, Cancel, Save and Delete all
  disabled, unchanged 15 s later. The form is locked; only the system back
  gesture leaves it.
- **Fixed APK:** no prompt, Cancel enabled, Save and Delete disabled. Cancel
  closed the screen, and the list showed Milk as Low.

Screenshots stay in ignored `.verification`.

[CI run 43998165097](https://github.com/Micha0371/PantryFlow/actions/runs/43998165097)
on d9e5cd5 passed all four jobs, including the emulator Android job.

Limits: no iOS run (PF-IOS-001); the Maestro flows are unchanged.

### KAN-39 and KAN-84 Android evidence

The same phone (Xiaomi 23122PCD1G, Android 16, arm64-v8a, TalkBack on, German
system language) ran over Wi-Fi ADB, against the local stack through the
loopback proxy and `adb reverse`. The owner operated TalkBack.

- **Tracer (2026-11-18), APK from 0c0615c (SHA-256 starting `67750b6b`):** with
  shopping reads failing from app start, opening the Shopping tab gave only
  "Shopping ausgewählt"; activating Try again, which shows the error on the
  visible screen, was announced. So the announcement reaches TalkBack on
  Android 16, but on a tab switch the tab announcement cut it off. A first
  attempt does not count: the fault was switched on after sign-in, when the
  shopping list had already loaded.
- **Fix, APK from ed07f54 (SHA-256 starting `edd34a47`):** the announcement
  waits one second after focus. Opening the Shopping tab gave "Shopping
  ausgewählt", then the error; Pantry and back to Shopping announced it again.
- **Final build, APK from 78a409c (SHA-256 starting `71a1c9c6`):**
  - with pantry reads failing from app start, the error appeared on the
    Pantry tab after the client's retries and TalkBack read it without a tap;
  - with shopping reads failing from app start, opening Shopping, and Pantry
    then Shopping again, read the error both times;
  - Add Item with an empty name, Add Item pressed twice: "Name is required."
    was read both times (KAN-84 item 3).
- **Maestro on the phone (same APK, TalkBack off):** all six flows passed,
  including the shopping journey with both cold-restart waits (KAN-84 item 5),
  with the Slice 1.1 and shopping database checks. The run then stopped at the
  check after the resend flow: Maestro hung 135 seconds inside its own
  `launchApp` step (the app itself started in 0.6 s), so the 60-second
  disposable link had expired when the check opened it. The two remaining
  confirmation steps ran on the CI emulator, not on the phone. An earlier
  attempt does not count: the phone canceled the unattended install of
  Maestro's driver app.

An antivirus app on the phone (AVG) flagged the sideloaded test APK as
suspicious and offered to uninstall it; it was dismissed. The screenshots were
lost with their worktree. A copy of the warning screenshot was recovered from
the session transcript on 2026-11-30; see the
[DIST-01 original-warning record](../release-readiness/2026-11-30-dist-01-original-warning.md).

### KAN-27 quality cleanup (no behavior change)

KAN-27 closed the open SonarCloud bugs and Critical/Major findings in
`pantry-flow/` and `tools/jira/` (48 findings). It changes no tested behavior;
the evidence is equivalence, not new coverage:

- **Startup redaction:** byte-identical output on a 7,240-case corpus; the old
  pattern took about 9 s on a 100,000-character line, the new scan is linear.
  A test pins 12,000 CR-separated labels on one line (the final review found
  that an earlier recursive version overflowed the stack there).
- **Catalog and inventory SQL:** identical parsed JSON before and after on the
  local stack, still read-only.
- **pgTAP:** 3 files, 65 tests before and after; wrong error codes in the new key
  tables fail exactly the 22 checks that use them.
- **Email checks (app and Jira CLI):** identical results on a 23-case table and
  200,000 random strings; the old patterns took 5 s (JS) and 31 s (Python) on
  `a@b.b.…b. `.
- **verify-hosted.cjs:** a failure after the run is reported and exits 1
  instead of crashing as an unhandled rejection.
- **App code:** new tests pin Button colors and opacity, the confirmation
  screen's states, every `fetchAllPages` exit, the tab icons, and stable auth and
  i18n context values; the test proxy's control, PKCE, delayed-write and 502
  paths; the Jira CLI suite grew from 45 to 47 tests (the new email-shape cases).

### KAN-85 and KAN-86 review minors

These close the review minors from the KAN-32/36 and KAN-27 packages and three
from the KAN-39/84 package (PR #39). Nothing in the app's behavior changes.

- **Pinned with new tests**, each shown failing with a deliberate mutation:
  - a pantry write that settles after the same user changes household does not
    re-read for the new household, so its list is not stranded loading
    (`isCurrent` guard, pantry-state.test.cjs);
  - a successful write on a loaded list clears an earlier refresh error;
  - a failure notice answered late, after Cancel, navigates, alerts and adds
    nothing (edit-item-prompt.test.cjs);
  - a Pantry load error on an unfocused tab is announced only once the tab is
    focused (screens.test.cjs).
- **Fixed:** the proxy's 502 test uses an upstream that drops connections
  instead of a closed port; `get_issue` marks its unused argument `_args`; the
  Jira suite count above; `announceError` lives in `lib/accessibility.ts`, so
  `Input` no longer depends on the router.
- **Declined:**
  - Cancel stays enabled during the shopping add after a pantry save, so nothing can lock the form (KAN-36). A failure notice missed after an explicit Cancel is the same outcome as a late answer.
  - After a write on a list that never loaded, the re-read briefly shows only the new row, and the end state is correct. For the pantry list this is unreachable through the UI. The shopping list can show it once, when the low/out prompt adds to a shopping list that never loaded; both providers stay alike.
  - AuthGate announces the session restore error as soon as it appears. That error comes seconds after start, when the request fails, and the phone showed such a late error is read correctly.

## UX-01B coverage — KAN-91 (change pantry status from the list)

Contract: the status control on each Pantry row opens an anchored selector;
choosing a status writes it with a conditional update (compare-and-set on the
cached status) and offers the D3 shopping prompt. Files are under
`pantry-flow/tests/`. The Android journey follows owner amendment A4.

| ID | Observable outcome | Automated coverage | Limit |
| --- | --- | --- | --- |
| STATUS-01 | A successful change writes only `status`, filtered by id, household and the cached status; the returned row replaces the cached one and reports the previous status | `pantry-status.test.cjs` (writes only status, returned row replaces the cached one); `integration/pantry-status.integration.ts` (matching compare-and-set returns the row and the previous status) | Local stack only |
| STATUS-02 | A concurrent rename survives a status write: the update touches only `status` | `integration/pantry-status.integration.ts` (concurrent rename); `pantry-status.test.cjs` (name changed elsewhere) | Separate authenticated clients, not a PGlite connection |
| STATUS-03 | A database already at the target status returns `already`: no write, `updated_at` unchanged, no prompt | `pantry-status.test.cjs`; `integration/pantry-status.integration.ts`; `pantry-list-status.test.cjs` (already never prompts, announces the database status) | None |
| STATUS-04 | A stale cache retries once against the database status; a second mismatch throws a conflict, and the provider adopts the fresh row, shows "Status not changed" with the conflict reason and the reconciled status | `pantry-status.test.cjs` (retry success, second mismatch conflict); `integration/pantry-status.integration.ts` (stale previous status retried); `pantry-list-status.test.cjs` (conflict message) | Exactly one retry by design; the conflict path is not driven on a device |
| STATUS-05 | A deleted row, or another household's row, gives the same `PF_PANTRY_MISSING` result: the row is dropped and the list re-read; edit is disabled while the write is pending and afterwards re-enabled | `pantry-status.test.cjs` (confirmed missing row drops and re-reads); `integration/pantry-status.integration.ts`; `pantry-list-status.test.cjs` (edit action disabled in flight, re-enabled after success, failure and a missing record) | Missing record is STATE-04's contract; no device run |
| STATUS-06 | An uncertain outcome (a thrown update, or an error with `code: ''`) throws `PF_PANTRY_STATUS_UNKNOWN`, keeps the cached row, marks it unconfirmed and starts a re-read; a confirmed coded error (e.g. `42501`) is rethrown unchanged with no mark; the mark clears on an accepted list read or an authoritative row, and survives a later write that discards the reconciling read; an unconfirmed item selecting its cached status still asks the database | `pantry-status.test.cjs` (uncertain cases, mark lifecycle, unconfirmed shortcut); `integration/pantry-status.integration.ts` (lost response after a committed write holds the new status) | Fault injection only; the lost-response case uses a fetch wrapper, not a real network drop |
| STATUS-07 | An uncertain outcome shows "Status change not confirmed", never prompts, and keeps the item's edit action disabled until confirmed, so the edit screen opens only on a confirmed record | `pantry-list-status.test.cjs` (uncertain outcome test); `components/pantry-item-row.test.tsx` (editDisabled disables only the content control) | Not run on a device |
| STATUS-08 | Household or identity change during a write or while the prompt is open: a write settling after the change writes nothing into the new scope, a later Add does nothing, and a late answer to an obsolete offer does not clear a newer prompt; the offer requests the native dialog synchronously, and a second selection inside the locked operation makes no call | `pantry-status.test.cjs` (household change); `shopping-prompt.test.cjs` (invalidate, household change, late answer, synchronous offer); `pantry-list-status.test.cjs` (household change with open prompt, lock gap, completion after losing focus, selector closes when its item leaves) | Unit/provider level; not driven by a real household switch on a device |
| STATUS-09 | The D3 prompt fires only for in stock to low, in stock to out, low to out and out to low; never for a change to in stock; Add uses the saved name and id and one linked add; a failed add shows the shopping notice and keeps the new status; Not now adds nothing | `shopping-prompt.test.cjs` (four D3 transitions, saved name and id, other household's item, failed add, prompting state); `pantry-list-status.test.cjs` (prompting transitions, failed add notice) | Android wording and the Add button from the status control: STATUS-E2E-01; the status control's "Not now" no longer runs on Android since KAN-138, the edit screen's "Not now" is covered by SHOP-E2E-01 |
| STATUS-10 | Selecting the current status changes nothing: the selector closes and no call, write or prompt happens | `pantry-list-status.test.cjs` (same status closes without any call); `components/status-selector.test.tsx` (current option, scrim or Back dismiss, never select); `pantry-status.test.cjs` (cached status makes no API call) | None |
| STATUS-11 | The selector places itself: below the row when there is room, flipped above for the last row, a 16 dp edge margin, centered when neither side fits (large font), never over the top inset; a double tap or a second control writes once | `status-menu.test.cjs`; `pantry-list-status.test.cjs` (double tap, other controls disabled while in flight) | Real positioning at the largest font and in split screen: A11Y-STATUS-01 |
| STATUS-E2E-01 | Android journey, owner amendment A4: Out with the open Milk already on the list shows no prompt and no notice (KAN-138, UX-15; status stays Out); In Stock with no prompt; complete the open Milk on the Shopping tab; Low and Add creates a new open linked Milk with no notice; Out with that open Milk shows no prompt and adds nothing (KAN-138); Out again changes nothing; the name still opens the edit screen. Taps: status change without prompt 2, with the prompt answered 3 | `.maestro/slice-3-status.yaml` on real local Auth/PostgREST through the loopback proxy, from its own seed (`seed:slice-3-status`) in `run-e2e.cjs` | Passed on the phone (2026-11-19) for the steps that ran then (see the UX-01B Android evidence below); the KAN-138 steps 1 and 5 have not run on a device yet (CI Android only) |
| STATUS-E2E-02 | The journey's persisted outcome: Milk `out` with name and category unchanged, exactly three shopping rows (Milk completed and linked, Milk open and linked, Rye bread completed and unlinked), and nothing for the other household | `e2e-fixtures.ts verify:slice-3-status` with ordinary clients after the flow | Local stack only |
| A11Y-STATUS-01 | The content control reads name, details and "Edit item"; the status control reads name, status and "Change status" and is at least 48 dp; each option is at least 48 dp, the group is labelled with the item name and only the checked option is checked; tapping the status never opens the edit screen | `components/pantry-item-row.test.tsx` (labels, 48 dp, pressing status never calls onPress); `components/status-selector.test.tsx` (radio group label, checked option, 48 dp options) | Owner acceptance on the phone (2026-11-19), see the UX-01B Android evidence below: selector placement on the first and last rows, TalkBack focus into the menu and back to the status control, one announcement, no accidental edit, a dialog interrupted by backgrounding leaving the controls usable. Touch size is unit-tested at 48 dp and judged on the phone, not measured. Split screen was not checked |

### UX-01B Android evidence

The phone (Xiaomi 23122PCD1G, Android 16, arm64-v8a, German system language)
ran over Wi-Fi ADB, against the local stack through the loopback proxy and
`adb reverse`.

- **Maestro (2026-11-19), APK from 595b16d:** `npm run test:e2e` exited 0. All
  eight flows passed, including the Slice 3 status journey (3m 8s) and
  `status-verify`, after the Slice 1.1 and shopping journeys with their checks
  and the five confirmation flows. TalkBack was off.
- **Badge alignment:** during that run the owner saw the status badge sitting
  at the top of its row. `StatusBadge` kept `alignSelf: 'flex-start'` inside the
  new full-height status control. 4cf9841 removes it, with a row test that
  failed first.
- **Owner acceptance, APK from 4cf9841 (SHA-256 starting `059f5c09`):** the
  reserved account Alice had twelve local pantry items, including a long name,
  so the list scrolled. The screenshot shows every badge centred. The owner
  reported every step working:
  - the menu opens below the first row and above the last;
  - a tap outside closes it without a change;
  - with TalkBack on:
    - the row reads as two controls, edit and change status;
    - focus moves into the menu with the selected option announced;
    - choosing a status returns focus to the status control and announces it once;
    - Back closes the menu without a change;
    - the Milk prompt is read and Not now adds nothing;
    - backgrounding during a prompt leaves the badges usable.
  The step at the largest font was optional. Split screen was not checked. The
  owner operated TalkBack.

## UX-02 coverage — KAN-92 (search the pantry)

Contract: a search field above the Pantry list filters the loaded rows by name,
locally. A query is a case-insensitive substring of the trimmed text; nothing is
written. Files are under `pantry-flow/tests/`. The device run and the TalkBack
check are pending an owner session, so nothing below is claimed as run on a phone.

| ID | Observable outcome | Automated coverage | Limit |
| --- | --- | --- | --- |
| SEARCH-01 | The helper returns the same array for an empty or whitespace-only query, matches a case-insensitive substring of the trimmed query, lower-cases German characters consistently (no folding of umlauts) and keeps the list order | `pantry-search.test.cjs` | Pure function |
| SEARCH-02 | Screen states: typing filters rows and clearing restores the list; the field is a labelled search input that keeps taps and dismisses the keyboard on drag; a whitespace-only query shows the full list; no match shows its own state with the query and a clear action and no EmptyState; an empty pantry shows EmptyState and no field | `pantry-search-screen.test.cjs` (first five cases) | Component level |
| SEARCH-03 | Mutation consistency: results follow add, rename, delete and status change while a query is active, and search never calls a write | `pantry-search-screen.test.cjs` (results follow mutations; search never calls a write) | Component level |
| SEARCH-04 | A household change clears the query | `pantry-search-screen.test.cjs` (household change) | Provider level; no real household switch on a device |
| SEARCH-05 | The status selector closes when its item leaves the results; an emptied pantry drops the stale query | `pantry-search-screen.test.cjs` (selector closes; emptied pantry) | Component level |
| SEARCH-06 | The result count is announced once after typing pauses | `pantry-search-screen.test.cjs` (announcement) | Announcement call only; what TalkBack speaks is A11Y-SEARCH-01 |
| SEARCH-07 | Keyboard: results taps are kept with the keyboard open, a drag dismisses it, and a row, status or add press calls `Keyboard.dismiss`; while the keyboard is shown the add button and the list's bottom padding lift by the keyboard's overlap with the screen and return when it hides, and the listeners are removed on unmount (the Android phone hid the add button behind the keyboard) | `pantry-search-screen.test.cjs` (labelled search input, keyboard dismissed and keyboard-lift cases); `keyboard-overlap.test.cjs` | Phone (APK from c959e0e): the add button stays above the keyboard while searching, opens Add Item with the keyboard closed, and returns when the keyboard hides (owner check, 2026-11-19). The first build (fb053b3) showed the defect, which d4112c0 and c959e0e fixed |
| SEARCH-E2E-01 | Android journey: `ri` leaves Rice only, ` RI ` the same, `zz` shows the no-match state, its clear button restores Milk, Rice and Rye flour, and tapping Rice with the keyboard open opens the edit screen on the first tap, and the query survives the return | `.maestro/slice-3-search.yaml` from its own seed (`seed:slice-3-search`) in `run-e2e.cjs` | Passed on the phone (2026-11-19, APK from c959e0e): see the UX-02 Android evidence below |
| SEARCH-E2E-02 | Search wrote nothing: the pantry rows are exactly Milk (dairy, out), Rice and Rye flour (in stock), and the other household has none | `e2e-fixtures.ts seed:slice-3-search` (ordinary client insert) and `verify:slice-3-search` with ordinary clients | Local stack only; runs with the device journey |
| A11Y-SEARCH-01 | TalkBack reads the field label, the clear button and the result count; focus lands sensibly on the no-match state; the keyboard covers neither the results nor the add button | None automated | Owner TalkBack check on the phone (2026-11-19). The field is read as "Search items" (the placeholder) rather than its label "Search pantry", accepted as a meaningful name. The count is announced once after a pause, the clear control is read and easy to hit, and the no-match message and button are reachable. Keyboard: see SEARCH-07 |

### UX-02 Android evidence

Phone: Xiaomi 23122PCD1G, Android 16, arm64-v8a, German system language. It ran over Wi-Fi ADB against the local stack through the loopback proxy and `adb reverse`.

- **APK from fb053b3, first build:**
  - It crashed at launch with "No routes found". Metro's shared `%TEMP%/metro-cache` reused a router transform from another worktree, so the bundle held no screens. Not an app defect.
  - After the cache was cleared and the app rebuilt, two runs failed only because WhatsApp took the foreground mid-run. With it silenced, all nine flows passed, including the search journey and `search-verify`.
  - The owner's checks found the add button hidden behind the keyboard while searching (SEARCH-07). Everything else passed.
- **APK from c959e0e, final build (SHA-256 starting `8348181f`):** `npm run test:e2e` exited 0. All nine flows passed: Slice 1.1, Slice 2, the status and search journeys with their database checks, and the five confirmation flows. The owner then confirmed that the add button stays above the keyboard, opens Add Item, and returns afterwards.

Not checked: iOS (PF-IOS-001).

## UX-06 coverage — KAN-96 (High findings)

Contract: the High findings of the [form layout evaluation](../quality/2026-11-19-form-layout-evaluation.md), per the [UX-06 plan](../planning/2026-11-19-ux-06-form-consistency-plan.md). Medium and Low findings are dispositioned in KAN-96 afterwards. Files are under `pantry-flow/tests/`.

| ID | Observable outcome | Automated coverage | Limit |
| --- | --- | --- | --- |
| FORM-01 | Add Item, Edit Item and the shopping item keep Cancel and Save in a footer outside the ScrollView. The footer is the in-flow last child of the KeyboardAvoidingView column (not an overlay), and the ScrollView ends at its top, so the last field scrolls above it | `form-footer.test.cjs` (per screen: footer outside the ScrollView, in-flow, not absolute) | Component level |
| FORM-02 | On Android the footer lifts by the keyboard overlap and returns when the keyboard hides; iOS keeps KeyboardAvoidingView `padding` and applies no overlap | `form-footer.test.cjs` (lifts and returns; iOS no overlap); `keyboard-overlap.test.cjs` | iOS not run on a device (PF-IOS-001) |
| FORM-03 | A form opened while the keyboard is already visible lifts its footer: the hook seeds the overlap on the next frame, and a stale seed is dropped | `keyboard-overlap.test.cjs` (seed at mount; seed dropped if hidden); `form-footer.test.cjs` (per screen, visible at mount) | Seed measures once; an unsettled layout corrects at the next keyboard event |
| FORM-04 | The footer adds the bottom safe-area inset when the keyboard is hidden (3-button navigation), and the overlap when it exceeds the inset | `form-footer.test.cjs` (inset hidden; overlap shown; iOS inset only) | On iOS the inset also stays while the keyboard is up (cosmetic gap) |
| FORM-05 | Delete (Edit Item) and Remove (shopping item) stay inside the scroll content, never next to Save | `form-footer.test.cjs` (destructive actions stay in the scroll content) | Component level |
| FORM-06 | A shopping row press dismisses the keyboard before it opens the editor, and a fast double tap still opens it once (KAN-33) | `shopping-screen.test.cjs` (dismiss before push; fast-tap single push) | Component level |
| FORM-07 | Sign-in and registration add the keyboard overlap to their ScrollView bottom padding on Android, so the submit button can be scrolled above the keyboard | `auth-layout.test.cjs` | Component level |
| FORM-08 | The post-registration "Check your email" view stacks message, Resend and Go to sign in with 12 dp gaps, Resend first, with confirm-email's title spacing; Go to sign in is the secondary variant on all three confirmation screens (owner approval 2026-11-20) | `auth-layout.test.cjs` (stack and order; title spacing; secondary variant) | — |
| FORM-09 | The missing-item states (Edit Item, shopping item) stack the message, Retry and Back with 12 dp gaps and full-width buttons; the loading spinner keeps its own centered style | `missing-state-layout.test.cjs` | Not triggered on the phone; screen tests only |
| A11Y-FORM-01 | TalkBack reads the "Check your email" view as message, Resend, Go to sign in | None automated | Owner TalkBack check on the phone (2026-11-20) |

### UX-06 Android evidence

Phone: Xiaomi 23122PCD1G, Android 16, arm64-v8a, 3-button navigation (`navigation_mode` 0), against the local stack through the loopback proxy and `adb reverse`, over Wi-Fi ADB (USB ADB was not recognized during the session).

- **Local gates at `aaf74a2`:** `npm run test:fast` exited 0 (typecheck, 372 node tests, 18 jest, 1 safety); `npm run test:integration` 30/30.
- **APK from `aaf74a2`** (arm64-v8a, SHA-256 starting `137cabdc`; the bundle was checked for `login-submit` and `form-footer`):
  - First attempt: the phone dropped off ADB before the first flow; no flow ran.
  - Second run: Slice 1.1, Slice 2, the status and search journeys and the first four confirmation flows passed. The final confirmation pass failed with "device offline" mid-tap (a Wi-Fi drop; the router was later found to have been reset), not an app assertion.
  - Rerun of the whole confirmation block (the same commands and fixtures as `run-e2e.cjs`): all five confirmation flows passed. Together, every e2e flow passed on this APK. The logcat asset scan was not repeated in the rerun.
- **Owner checks (2026-11-20):** Add Item with the keyboard open on entry: Cancel and Add item visible, clear of the navigation buttons. Edit Item: Save visible with the keyboard open; Delete reachable by scrolling. Shopping item opened from a row with the add-field keyboard up: the keyboard closes and Save and Cancel are visible; Save stays visible with the name field's keyboard open. Sign-in → registration with the keyboard up: the keyboard closes on navigation; everything is reachable. "Check your email": spacing and order correct, TalkBack order correct. A first registration attempt failed only because the router was down; the retry passed.

Not checked: iOS (PF-IOS-001); the missing-item states on a device. **The owner accepted the iOS risk for merging PR #53 on 2026-11-20** (no Mac or iPhone available); the iOS keyboard and footer check (FORM-02, FORM-04) is tracked under KAN-69 for the first iOS simulator or TestFlight run.

## Slice 1.1 baseline coverage

| ID | Approved behavior / observable outcome | Reused automated coverage | Additional coverage | Manual / deferred limit |
| --- | --- | --- | --- | --- |
| AUTH-01 | Registration creates profile, household and one membership | `auth.test.cjs`; PGlite signup triggers | Local integration fixtures and real signup; pgTAP; Maestro confirmation-required signup | Real mail delivery is PF-EMAIL-001 |
| AUTH-02 | Signed-in vs confirmation-required outcomes route correctly | `auth.test.cjs`, `screens.test.cjs` | Maestro against local confirmation-enabled Auth | Hosted auto-confirm path historically tested on phone |
| AUTH-03 | Login succeeds, wrong credentials reject, feedback permits retry | Auth identity tests; historical device group 21 | Local integration rejects invalid/unconfirmed credentials; Maestro login | Maestro asserts translated wrong-password feedback and successful retry |
| AUTH-04 | Logout clears protected state; failed logout stays recoverable | `auth.test.cjs`, `screens.test.cjs` | Local refresh-token invalidation; Maestro signed-out deep link | Access JWTs are not claimed to revoke immediately |
| AUTH-05 | Saved session/cold restart restores identity and inventory | Auth restoration/race tests | Maestro process restart without clearing storage | Real device history retained |
| CRUD-01 | Empty state offers add, list opens correct item | `screens.test.cjs` | Maestro empty → add → edit | Empty-state art remains visual review |
| CRUD-02 | Add trimmed name/category/location; default in_stock persists | Pantry data/state tests | Local CRUD; Maestro + direct DB assertion of exactly one Milk/Dairy record | No quantity/batch model introduced |
| CRUD-03 | Edit name/category/location/status updates shared list immediately | `pantry-state.test.cjs`; validation tests | Maestro all stock states and delayed rename; local persistence reads | Schema keys remain language-independent |
| CRUD-04 | Cancel edits/deletes preserves data, confirm deletes only target | Provider delete/state tests | Maestro native alert cancel/confirm; local deletion readback | Native confirmation uses Android system button IDs |
| DUP-01 | Same household rejects exact/case/edge-space duplicates | `pantry-data.test.cjs`, `database.test.cjs` | Local HTTP and pgTAP; Maestro duplicate add | Unicode edge whitespace covered in existing DB tests |
| DUP-02 | Duplicate rename rejected; self edit allowed | Existing SQL/client/screen checks | Local API, pgTAP, Maestro | Existing record ID excluded client-side |
| DUP-03 | Category/location/status do not change uniqueness | Existing SQL checks | Local direct API and pgTAP | No silent merge/rename/delete |
| DUP-04 | Different names and different households allowed | Existing SQL checks | Two local households; Maestro distinct names | Internal whitespace intentionally remains significant |
| DUP-05 | Database enforces uniqueness with UI bypass and concurrency | Existing PGlite checks (single connection) | Local overlapping HTTP insert/update transactions; exactly one winner | Real multi-connection test complements PGlite |
| DUP-06 | 23505 uses existing translated validation without navigation | Existing add/edit screen tests | Maestro duplicate messages | English-visible Slice 1 assertions use approved text |
| ERR-01 | Blank/overlong/invalid values cannot persist | Existing data/SQL tests | Local HTTP and pgTAP constraints | Native text length limit remains platform behavior |
| ERR-02 | Loading/error differ from empty; retry recovers correct household | Household/provider/screen tests | Maestro real REST 503 through local proxy, retry succeeds | No offline queue or offline success promised |
| STATE-01 | Shared consumers observe add/edit/delete; stale reads cannot undo writes | `pantry-state.test.cjs` | Maestro list updates | Detailed timing stays in deterministic hook tests |
| STATE-02 | Account/household identity changes discard stale results and clear cache | Household/provider/auth tests | Maestro switches to empty second household | Switching households inside one account is outside Slice 1 |
| STATE-03 | A pantry write before the first successful read keeps the load error, re-reads after it settles and never leaves a spinner or a partial list; a write on a loaded list issues no re-read; an added row that a read already returned appears once (KAN-32) | `pantry-state.test.cjs` (five cases) | None: no current flow writes before the list has loaded | Unreachable through today's UI; mirrors the ShoppingProvider fix (SHOP-STATE-02) |
| STATE-04 | An item deleted on another device: a pantry update or delete that finds no row for this household (zero rows from the id-and-household-filtered write, `PGRST116` or `PF_PANTRY_MISSING`) drops the stale row at once, starts a household re-read and shows the edit screen's existing "no longer available" state with Back instead of the form. Transport, permission and server errors keep the cached row and issue no re-read; a failed re-read shows the load error with retry; a later write or a household change wins over the re-read, and a missing result that settles after a household change starts no re-read (CR-01, KAN-115) | `pantry-data.test.cjs` (contract), `pantry-state.test.cjs` (six cases), `edit-item-remove.test.cjs` (save path) | `behavior.integration.ts`: the provider's exact update and delete against a row deleted elsewhere and another household's row through real PostgREST return the same missing result, so nothing reveals a foreign row | Not run on a device or in Maestro: a second client deleting mid-edit needs a timed external delete; mirrors the ShoppingProvider recovery (SHOP-STATE-02). Since UX-01B the status write reuses this missing-record path (`PF_PANTRY_MISSING`, drop and re-read) and adds the uncertain-outcome mark and reconciliation: STATUS-05 and STATUS-06 |
| RACE-01 | Double submit locked immediately, failure unlocks retry | `mutation.test.cjs`, provider failed-write tests | Retained, not duplicated in Maestro | Synchronous race best covered in hook test |
| RACE-02 | Cross-screen save/delete exclusion and abandoned completion | Existing mutation/provider tests | Maestro delayed real PATCH, disabled delete, Back/new modal stays open | Proxy affects only local test transport |
| SEC-01 | All four tables isolate households/users | Existing SQL tests; 13 historical hosted groups | Local API both directions; pgTAP ordinary authenticated roles | Hosted runner excluded from CI |
| SEC-02 | No creator spoof/null, immutable identity/household/time | Existing SQL tests | Local HTTP + pgTAP creator/privilege checks | Author deletion may deliberately clear creator |
| SEC-03 | Profile name/language allowed; premium escalation denied | Existing SQL tests | Local API + pgTAP | Existing premium data audit remains operational |
| SEC-04 | Anonymous clients cannot access or create inventory | Existing SQL tests | Local anonymous client HTTP assertions | Admin client used only for fixture lifecycle |
| SEC-07 | The SECURITY DEFINER sign-up trigger functions `handle_new_user()` and `handle_new_profile()` are not executable by PUBLIC, anon or authenticated; sign-up still creates profile, household and membership (KAN-133, migration 00005) | `database.test.cjs` (PGlite: `has_function_privilege` for anon, authenticated and a grant-less role, no PUBLIC ACL entry, sign-up creates profile, household and membership) | pgTAP `trigger_functions.test.sql` (privilege checks, sign-up creates the profile) | **Applied on hosted 2026-12-01** (owner, CLI 3.2.0 `db push` with interactive consent, after a read-only before-read and a dry run listing only 00005). Read-back 02:13 UTC: 00005 in the migration list; both functions `{postgres=X/postgres,service_role=X/postgres}`, anon and authenticated EXECUTE false, no PUBLIC entry; triggers `on_auth_user_created` and `on_profile_created` enabled. `ops/hosted-baseline/reconcile-profile.sql` (one-shot) must not be re-run: it expects the old grants |
| DATA-01 | Migrations apply in order on empty real Supabase | PGlite real SQL (UUID adapter) | Local `db reset --local` then pgTAP/API | No hosted migration is applied by this harness |
| DATA-02 | Legacy invalid/duplicate rows abort migration without data loss | Existing `database.test.cjs` transactional rollback fixture | Retained | Real upgrade fixture against populated Supabase remains deferred |
| DATA-03 | Author deletion preserves another owner's household item | Existing SQL case | Retained | Local API fixture cleanup also verifies owner cascades |
| DATA-04 | Paging beyond 1000 does not truncate or conceal failed pages | `pantry-data.test.cjs` | Retained | Native 1000-row scroll performance deferred |
| DATA-04A | (Jira DATA-04, KAN-158) A pantry row with a category or location this build does not know (written by a newer app version, KAN-158) is read, listed as Other and kept unchanged by a rename or status change; a newly chosen unknown value is still rejected | `unknown-values.test.cjs` (parse, display key, validate with stored value, provider update and status payloads, edit-screen payload); `components/pantry-item-unknown.test.tsx` (row shows Other) | Retained | Since KAN-155 (package G, migration 00006) `bakery`, `meat_deli` and `ready_meals` are known categories, so these tests use `spices` as the unknown value; the real second-device write of a new category waits for the hosted push of 00006 |
| NAV-01 | Pantry/settings, modals, Back and signed-out deep links | Existing screen/AuthGate/mutation checks | Maestro deep links, cancel, Android Back | Visual tab icon appearance still needs screenshot review |
| LIFE-01 | Foreground starts token refresh; background stops it | New `lifecycle.test.cjs` | Maestro Home/foreground + cold restart | Long-duration expiry/background OS eviction deferred |
| LIFE-02 | Device connectivity loss recovers after reconnect | Existing failed-read/write retry tests | Native REST 503/recovery through local proxy | Actual airplane-mode/network handover remains manual/deferred; no offline queue is approved |
| I18N-01 | English, persisted locale, fallback and language-independent keys | Screen translated errors; i18n provider checks; `i18n-catalogue.test.cjs` (EN/DE key parity, missing keys); `i18n-encoding.test.cjs` | Local DB rejects translated enum values | Language selection: LANG-01 to LANG-10 and LANG-PHONE-01. German layout and font scaling: KAN-62 section (L10N-PHONE-A to E, phone 2026-11-26) |
| DEVICE-01 | First category tap works with keyboard open | New RNTL native-primitives case; since KAN-120 chips are a plain wrapping View (no scroll responder) and the add/edit form ScrollViews carry `keyboardShouldPersistTaps='handled'` (`keyboard-contract.test.cjs`) | Maestro leaves keyboard open and DB verifies Dairy | Catches the confirmed first-tap failure |
| DEVICE-02 | Native fonts/assets initialize without prior AppDirectories failure | SDK-compatible dependency retained | Separate native APK; native autolink prerequisite and Android logcat error gates; screenshots | Pixel-perfect glyph rendering remains manual; absence of errors alone is insufficient |

Excluded product features remain excluded: shopping, invitations, multi-household
selection, premium limits, quantities/expiry/batches, filters, pull-to-refresh,
offline queue, password reset and OAuth. Tests must not add them to make a
scenario pass. A discovered behavioral defect gets its own reproducible failing
case and separate reviewable fix; it must not silently alter this reference.

## SDK upgrade compatibility gates (PF-SDK-001)

| ID | Behavior | Coverage | Execution status |
| --- | --- | --- | --- |
| SDK-01 | Existing acceptance scenarios survive SDK 52 → 58 | Original Node, RNTL, pgTAP, API and Maestro suites retained | Fast, local database/API and two fresh Android/Maestro CI runs pass |
| SDK-02 | Category first tap remains handled with keyboard open | `keyboard-contract.test.cjs` (chips are a plain wrapping View; the add-item and edit-item form ScrollViews carry `'handled'`), async RNTL case, existing Maestro flow | Node/component, Maestro and physical keyboard-open first tap pass |
| SDK-03 | Windows prebuild relocates native package correctly | `native-tooling.test.cjs` exercises actual Expo config plugin; Windows CI job | Original-module replay fails; corrected regression passes locally and on Windows CI |
| SDK-04 | Fresh native fonts/icons and lifecycle work on SDK 58 | Existing Maestro native font/error checks and physical ARM64 smoke | Maestro and physical Android 16 pass; native icons visually verified |

## Email confirmation release gate (PF-EMAIL-001)

| ID | Behavior | Automated coverage | Remaining acceptance |
| --- | --- | --- | --- |
| EMAIL-01 | Confirmation-enabled signup has no session until valid link | Auth regressions; real local Auth/Mailpit integration; first-signup Maestro path separate from resend | Controlled custom-SMTP first signup passed on physical Android at 23:38 Berlin on 2026-11-09, with backend session verification |
| EMAIL-02 | S256 PKCE callback exchanges once and survives restart | Native Crypto RFC 7636 vector; callback component tests; real Auth integration | Maestro and physical hosted callback passed |
| EMAIL-03 | Expired/replayed/invalid links cannot authenticate | Parser and screen regressions; actual local Auth expiry and replay | Physical expired-link recovery passed |
| EMAIL-04 | Resend creates a usable replacement; overlap and rate limits recover | Resend screen tests; actual local Auth/Mailpit resend | Hosted resend receipt and Android completion passed |
| EMAIL-05 | Confirmation session restores after restart and isolates household | Real local session restore; Maestro confirmation-complete and fixture verification | Native suite passed in full run 42599010616; physical hosted callback session survived cold restart |
| EMAIL-06 | A confirmation link cannot replace an already signed-in account: no code is exchanged, the existing session is kept, and the callback rejects | `tests/email-confirmation.test.cjs` (a callback cannot replace an already signed-in account); removing the guard fails an assertion within a second ([S13 remediation](../release-readiness/S13-ASSERTION-REMEDIATION.md)) | Mocked Supabase client; the PKCE setting and hosted confirmation are separate (SP-4 partial) |
| EMAIL-07 | A failed session read stops a confirmation link: no code is exchanged, the authentication state is kept, and the callback rejects with that error (KAN-124) | `tests/email-confirmation.test.cjs` (a getSession() error stops the callback before any code exchange); removing the check, swallowing the error or replacing it each fails a named assertion within milliseconds ([KAN-124 record](../release-readiness/KAN-124-GETSESSION-ERROR.md)) | Mocked Supabase client; a real storage failure on a phone is not reproduced |
| AUTH-TEST-02 | Confirmation callbacks with different codes stay independent: each code is exchanged on its own and each outcome belongs to its own code (KAN-125) | `tests/email-confirmation.test.cjs` (concurrent callbacks with different codes each exchange their own code); the mutant that returns whichever request is active, whatever its code (`exchanges.values().next().value` in place of `exchanges.get(code)`), fails it (checked 2026-12-01) | Mocked Supabase client |
| AUTH-TEST-03 | A settled confirmation callback is not cached: the same code exchanges again after it failed or succeeded (KAN-126) | `tests/email-confirmation.test.cjs` (a finished callback is not reused); the mutant that never removes finished requests (`exchanges.delete(code)` removed, `.catch` kept) fails it (checked 2026-12-01) | Mocked Supabase client |

Local email integration passed against Auth 2.197.0, matching hosted Auth.
The pinned CLI 2.122.1 replaces the older local Auth that ignored resend PKCE
challenges. Since 2026-11-28 the pin is CLI 3.2.0 with Auth v2.198.0, the hosted
version; the local email integration passes on it. This change is separate from the validated SDK baseline.

### Custom SMTP investigation (2026-11-09)

Resend delivered mail from `noreply@auth.householdkit.app`. A fresh signup
link, after click/open tracking were disabled, confirmed the controlled account
but did not establish a hosted session (`last_sign_in_at` remained empty), and
the Android app showed login. The earlier successful physical acceptance used
a resent confirmation. It does not establish that initial custom-SMTP signup
works. That initial failure was kept open until the final acceptance below.

The native runner now exercises a valid first signup before resetting only the
reserved local confirmation account and exercising expiry/resend. It checks
the backend sign-in timestamp before any independent password login, explicitly
stops/relaunches the app for session persistence, and retains separate first-link
reports. Maestro receives an explicit device argument when `ANDROID_SERIAL` is
set, since that ADB environment variable alone did not restrict Maestro's target.

The first local investigation run used an outdated emulator APK lacking the
current callback screen. Its failure is not evidence about the current source.
After rebuilding, valid first-signup native confirmation, force-stop/relaunch
persistence, logout and deliberately invalid callback recovery passed. The
backend sign-in timestamp was verified before resetting that reserved fixture.
Current local API integration (including first-link PKCE exchange, restart and
replay) and fast checks also pass. These local results were kept separate from
the hosted email/browser acceptance completed below.

The focused fresh-APK native rerun also passed the existing actual expiry,
resend, confirmation, force-stop/relaunch and invalid-link recovery path. Local
fixture cleanup completed. This was the confirmation subset, not a new claim
that the whole CRUD suite or hosted SMTP flow passed. Local reports are
`.verification/maestro/confirmation-first-complete.xml`,
`confirmation-resend.xml` and `confirmation-complete.xml` in the same directory.

### Android initial-link startup race

The diagnostic hosted signup used S256 and returned HTTP 200. Opening its email
confirmed the account without a sign-in timestamp. Android recorded a VIEW
launch into the test app, but the restarted Router received the root without
the callback/code. The installed Router's Android initial-URL implementation
uses a 150 ms timeout before substituting that root.

`native-confirmation-link.test.cjs` executes that installed timeout boundary with
a delayed React Native bridge and an already cached native confirmation. It
failed with the original identity routing, and passes with `+native-intent.tsx`.
The fallback uses Expo's native link cache only for initial Android root startup,
accepts only the configured app's exact confirmation route, and clears that
cache after handoff. Tests also cover foreign links, other navigation, expired
callbacks, cache replay, unavailable native API and unchanged iOS behavior.
The attempted emulator background-kill reproduction refused to proceed because
Android had not actually killed the process; it is not counted as evidence.

The startup fix is commit `85d0114`, separate from the harness commits. Local
fast checks pass (50 Node checks, one RNTL case, target safety and typecheck).
A fresh ARM64 build passed and the patched diagnostic test APK is installed.
A token-free native error callback displayed translated recovery. Full CI run
[42709533982](https://github.com/Micha0371/PantryFlow/actions/runs/42709533982)
passed fast, database, Windows tooling and fresh Android/Maestro at `85d0114`.
The real confirmation sent at 23:17 Berlin time was opened at 23:33. The patched
app reached the actual callback and displayed invalid/expired recovery rather
than login. Auth recorded confirmation at that click but no sign-in. This does
not establish successful valid-link exchange or the precise expiry stage; a
prompt live retry was needed. That consumed fixture was removed with
exact relational and aggregate checks, and its obsolete password was removed.
The fresh retry sent at 23:37 was opened at 23:38: the callback carried a code,
the token request carried its stored verifier, and Auth returned HTTP 200 and
recorded an actual sign-in. The protected empty pantry survived force-stop and
relaunch. Logout returned to login, and exact fixture cleanup preserved the
three manual-test accounts, three households and single pantry item. The
successful callback was warm (`recovered: false`), so it verifies the real
SMTP flow on the patched APK without proving that the fallback caused that
success. The fallback is independently covered by the failing-before/passing-after
delayed-bridge regression. Subsequent integration and sender-authentication
verification are recorded in the [2026-11-10 evidence](../release-readiness/2026-11-10-email-authentication.md), including public DNS and fresh Gmail SPF/DKIM/DMARC PASS. The initial recipient test alone did not establish those results.

## UX-04 coverage — KAN-94 (faster item entry)

Contract: Return on the Add Item name field saves and stays for the next item; the Add item button saves and stays open like Return (KAN-145, UX-18); Cancel reads Done after a save. Files are under `pantry-flow/`.

| ID | Observable outcome | Automated coverage | Limit |
| --- | --- | --- | --- |
| ENTRY-01 | Return with a valid name adds once, clears the name, keeps category and location, stays open and shows the confirmation line | `tests/add-item-entry.test.cjs` (Return save) | Component level |
| ENTRY-02 | Return with an empty or overlong name shows the existing error and adds nothing | `tests/add-item-entry.test.cjs` (invalid input) | Component level |
| ENTRY-03 | A duplicate, including an item saved earlier in the same visit, shows the duplicate error and keeps the name; any failed save keeps name, category and location | `tests/add-item-entry.test.cjs` (duplicate; failed save) | Component level |
| ENTRY-04 | At most one item per intent: Return plus the button, or repeated Return, while a save is pending | `tests/add-item-entry.test.cjs` (busy guard) | Component level; a hardware or IME double submit is covered only through the same guard |
| ENTRY-05 | Cancel reads Done after a save and closes without adding (the button no longer closes: see UX-18) | `tests/add-item-entry.test.cjs` (Done) | Component level |
| ENTRY-06 | A save resolving after the screen closed neither navigates nor updates state; text typed during a pending save is not cleared | `tests/add-item-entry.test.cjs` (late resolve; typed text kept) | Component level |
| ENTRY-07 | A Return save is announced once (the confirmation line is not a live region) | `tests/add-item-entry.test.cjs` (announce once) | The spoken output is not asserted; see the phone check |
| ENTRY-E2E-01 | Journey: add button, `Oats` + Return (confirmation, empty field), `Tea` + Return, `Rice` + Return (duplicate error, name stays), Done; the list shows Oats and Tea. `verify:slice-3-entry` reads back exactly Milk, Rice, Rye flour, Oats and Tea, with Oats and Tea at the default category `other`, location `pantry` and status `in_stock`, and nothing for the other household | `.maestro/slice-3-entry.yaml` from its own seed (`seed:slice-3-entry`); `verify:slice-3-entry` in `scripts/e2e-fixtures.ts` | Proves the name field keeps focus between items (typing lands without a tap); does not claim keyboard retention, which is a phone check. **Passed on the phone** (run 5, 2026-11-21, below) |
| ENTRY-PHONE-01 | On the phone: the Return key label, focus and keyboard kept between items (checked with the on-screen keyboard's own Return key, not adb or Maestro, whose key-event Enter hides the soft keyboard), and the TalkBack announcement spoken once per save | None automated | **Owner check passed on the phone (2026-11-21)**, below |

### Tap counts (beyond typing)

Before is measured against main with UX-06, where Save is already visible above the keyboard.

| Task | Before | After |
| --- | --- | --- |
| One item | add + Add item = 2 | add + Return + Done = 3, or add + Add item = 2 |
| Five items | 5 × (add + Add item) = 10 | add + 5 × Return + Done = 7 |

### Deviation

KAN-94's "keeps selected status" does not apply: the Add form has no status field, and new items stay `in_stock`. Category and location are kept between items.

### UX-04 Android evidence

Phone: Xiaomi 23122PCD1G, Android 16, arm64-v8a, against the local stack through the loopback proxy and `adb reverse`, over Wi-Fi ADB. USB ADB wasn't usable: Windows bound the phone's ADB interface to the generic WinUSB driver, which adb doesn't see.

- **Local gates at `746a4c1`:** `npm run test:fast` exited 0 (typecheck, 388 node tests, 18 jest, 1 safety); `npm run test:integration` 30/30; `git diff --check` clean.
- **APK from `746a4c1`** (arm64-v8a, SHA-256 starting `2eaff733`; the bundle was checked for `login-submit`, `add-item-saved`, `add-item-name` and `pantry-fab-add`):
  - Runs 1–4 failed for reasons outside the app, each confirmed from its screenshot: an overlay bubble caught the password-field tap; Maestro typed a doubled first character in the shared login step; the system USB-debugging dialog opened mid-run; a messaging app came to the foreground. None reached a UX-04 step with a failure.
  - **Run 5: `npm run test:e2e` exited 0.** Every flow passed: Slice 1.1, Slice 2, the status and search journeys, the new faster-entry journey (ENTRY-E2E-01) with `entry-verify`, and the five confirmation flows.
- **Owner checks with the on-screen keyboard (2026-11-21):**
  - the Return key shows the "next" arrow;
  - after `Oats` + Return and `Tea` + Return, the keyboard stays open and the cursor stays in the field, with the confirmation line shown;
  - `Rice` + Return shows the duplicate error and keeps the name, and typing clears the error;
  - the footer button reads Done and closes to a list with Oats and Tea;
  - TalkBack speaks "<name>, added" once, not cut off;
  - a quick double Return adds one item.

All passed.

Not checked: iOS (PF-IOS-001).

## KAN-61 coverage — language selection

Contract: the app starts in the saved device choice, else the phone language (German phones get German, everything else English); signed in, a pending choice for that user is written to `profiles.language` first, else the account language is applied. Settings has an English / Deutsch radio row. Files are under `pantry-flow/`.

| ID | Observable outcome | Automated coverage | Limit |
| --- | --- | --- | --- |
| LANG-01 | The phone rule: a German first locale (any region) gives `de`, anything else `en`; without a saved choice the app starts in the phone language and does not save it, so a phone language change is followed at the next start | `tests/language.test.cjs` (phoneLocale; phone start, not saved; phone change followed) | Unit level; the real device locale is the owner check |
| LANG-02 | A saved device choice wins over the phone language; an invalid saved value falls back to the phone language | `tests/language.test.cjs` (saved choice; invalid value) | Unit level |
| LANG-03 | The build-time default `EXPO_PUBLIC_DEFAULT_LOCALE` replaces phone detection when valid and is ignored when invalid, and a saved choice wins over it; `e2e:prepare` writes the English default unless `PANTRY_TEST_LOCALE=phone` | `tests/language.test.cjs` (build-time default; saved choice over the default; e2e prepare) | Production never sets it; the built APK is not inspected |
| LANG-04 | On sign-in the account language is applied; a pre-KAN-61 account (`en`) stays English on a German phone, as the design accepts | `tests/language-sync.test.cjs` (account language; pre-KAN-61 account) | Component level |
| LANG-05 | A pending choice is written to the profile before anything else, with no profile read, and then applied; a failed write keeps it pending and still applies it; sign-up stores the current locale as pending for the new user; a newer Settings choice is never overridden by the startup sync (late read; choice during or before the pending flush) | `tests/language-sync.test.cjs` (pending first; failed pending write; signUp pending; late read vs choice; choice during flush; choice before save); `tests/settings-language.test.cjs` (choice noted) | Mocked Supabase; the real write is LANG-09 |
| LANG-06 | An offline profile read keeps the current language without error; a read for a previous user is never applied to the new one; signing out applies nothing; a user change or sign-out during a pending flush, a user change during the pending read, and a sign-out during the profile read apply nothing for the old user; a late storage read does not overwrite an explicit choice | `tests/language-sync.test.cjs` (offline read; stale user; sign out; stale user and sign-out during flush; user change during pending read; sign-out during read; storage read vs setLocale) | Ordering is simulated with controlled promises; each guard test was checked to fail with the user guard removed |
| LANG-07 | Settings shows English and Deutsch in their own language with the current one checked; choosing a language applies at once and saves to the profile when signed in, or only on the device when signed out | `tests/settings-language.test.cjs` (language row; choose Deutsch; signed out) | Component level |
| LANG-08 | A failed profile save keeps the choice, shows the error and remembers it as pending, and Retry saves; the last of two quick choices wins on screen and in the profile, saved in order with one pending clear after the last save; leaving Settings mid-save still finishes it; a language change from outside Settings or a user change drops a failed save's error and Retry, so it is never written to another account; an update that touches no row is a failure | `tests/settings-language.test.cjs` (failed save and Retry; last tap wins; leaving mid-save; outside change; user change; no-row update is a failure); `tests/language-sync.test.cjs` (profile-language read, validate, write) | Component level |
| LANG-09 | Database boundary: a profile defaults to `en` (00001); a user updates and reads back their own language (00002 grant); another user's language is neither readable nor updatable, 0 rows (00001 policies); `fr` is rejected by `profiles_language_valid` (00002) | `tests/integration/profile-language.integration.ts` (ordinary authenticated clients, local stack; each test creates its own fixture users and starting state, so order does not matter) | Local stack only, not the hosted project |
| LANG-10 | The chips expose radio semantics with the checked state inside a radio group; the language group is named "Language" | `tests/settings-language.test.cjs` (radio semantics; radio group named Language) | Props only; the spoken output is the TalkBack check |
| LANG-PHONE-01 | On the owner's phone: the German phone starts in German (build with `PANTRY_TEST_LOCALE=phone`); a chosen language persists across a restart; the second fixture account keeps its own language; TalkBack reads the radio chips and the "Language" group | Device run 2026-11-23, POCO X6 (Android 16, phone locale `de-DE`), main at `501a792`, Wi-Fi ADB, local stack. **E2E:** the English e2e build (arm64) passed `npm run test:e2e`, all 11 flows (a first attempt failed in the shopping flow's login on a keyboard-doubled character, `ppf.test…`; the rerun passed). **Owner checks**, on the `PANTRY_TEST_LOCALE=phone` build with app data cleared: (1) the fresh app started in German (login screen); (2) Alice's server-created account (language `en`) switched the app to English at sign-in, and Deutsch chosen in Settings stayed after a full restart, with `profiles.language = de` on the server; (3) Bob signed in in English and Alice again in German; (4) TalkBack announced the language group and the radio options with their state (owner: "works flawless") | **Passed.** Fixture accounts are created on the server, so they start in English; the "starts in German" check is the fresh app before sign-in |

## KAN-121 Part 5 coverage — e2e flows run alone (TEST-04, D2)

Contract: every Maestro flow seeds its own starting state (`e2e-fixtures.ts seed:<flow>`) and checks only its own effects (`verify:<flow>`); `npm run test:e2e -- --flow <name>` runs one flow; one run at a time per machine (lock in `os.tmpdir()`). The confirmation flows form one test (`confirmation`), because the PKCE link only opens in the app that registered.

| ID | Observable outcome | Automated coverage | Limit |
| --- | --- | --- | --- |
| E2E-IND-01 | Each flow passes alone from its own seed: slice-1-1, slice-2-shopping, slice-3-status, slice-3-search, slice-3-entry, confirmation | Device runs 2026-11-23/24, POCO X6 (Android 16), Wi-Fi ADB, local stack, branch `pantryflow/kan-121-e2e-seeds` at `57ef1ab`: all six passed with `--flow` (shopping on a rerun: the first attempt never started: the app install failed with `INSTALL_FAILED_USER_RESTRICTED`, "Install canceled by user") | Device-only. The owner reports seeing the Xiaomi install prompt once in the whole session; why that single install was refused is not established |
| E2E-IND-02 | The full suite passes with per-flow seeds | Same session: `npm run test:e2e`, all 10 Maestro flows passed (31 min) | Device-only |
| E2E-IND-03 | Order does not matter: slice-3-entry, then slice-1-1, each alone after the full suite | Same session: both passed | Two orders sampled, not all permutations |
| E2E-IND-04 | One e2e run per machine (machine-wide lock in the OS temp folder, held by `run-e2e.cjs`): every `e2e-fixtures.ts` command (prepare, seed, verify, cleanup, confirmation steps) refuses while another live run holds it, before any stack access or cleanup; the runner's own calls pass via `PANTRY_E2E_RUNNER_PID`; a dead or corrupt holder is taken over without a window in which the file is empty, and a live racer's lock is put back, not destroyed | Unit-tested: `tests/e2e-lock.test.cjs` (the lock functions: live holder refused, dead/corrupt/empty holder taken over, racer displaced) and `tests/e2e-fixtures-lock.test.cjs` (the real command code against a stubbed stack: a refused seed calls neither `fixtures` nor `cleanup`; every command refused; runner pid and a released or dead lock allowed). Manual proof only: the cross-worktree refusal, shown once in the Task 13 report. Untested: the Ctrl+C release in `run-e2e.cjs` (reasoned and reviewed, never exercised), `run-e2e.cjs` setting the runner pid, and two truly simultaneous takeovers (a narrow rename-to-relink window remains) |
| E2E-IND-05 | `--flow` selects exactly one flow; an unknown name fails with the list of valid names; an extra argument or a repeated `--flow` fails (`npm run test:e2e --flow x` without `--` is refused, not run as all flows); every flow header names its seed (the confirmation files name `seed:confirmation`) and every flow has a seed and a verify command | `tests/run-e2e-flows.test.cjs` | — |
| E2E-IND-06 | The login helper retries only the email typing (max 3 attempts) when the Wi-Fi keyboard doubles a character, keeping the exact-email assertion; the password is typed once and sign-in is submitted once outside the retry, so a doubled password character or a failed sign-in fails the flow at once | YAML parsed (js-yaml); review of `.maestro/helpers/login.yaml` (Maestro `retry`) | Success path rerun on the phone after the narrowing: slice-3-entry passed 2026-11-24 at `89812e7`. Not exercised on a failing attempt: no doubling occurred |
| E2E-IND-07 | The confirmation scenario's empty household is checked against a real foreign row: `seed:confirmation` gives Alice one Milk row, "Your pantry is empty" and `verify:confirmation` must hold for the new user while it exists, and `verify:confirmation` reads back that Alice still has exactly that row | `scripts/e2e-fixtures.ts` `seed:confirmation` and `verify:confirmation` (seed and verify assertions run only against the local stack) | Rerun on the phone with the new seed 2026-11-24 at `89812e7`: the whole `confirmation` scenario passed, with Alice's row present. Not shown to fail on a real leak (no leak was introduced) |

## KAN-122 coverage — sign-in error messages (UX-09)

Contract: sign-in says "Invalid email or password" only when Auth rejects the credentials (`invalid_credentials`). A request that fails or times out before an answer gets a connection message; rate limiting, server errors and an unconfirmed address each get their own message; anything else gets the generic error. Registration uses the same connection and server messages, the email rate-limit message for 429 and keeps "Could not create account" for every rejection. Sign-in, sign-up and resending the confirmation email end after 15 s without an answer (`pantry-flow/lib/auth-timeout.ts`); token refresh, PKCE exchange and sign-out have no timeout; data requests have their own (KAN-127 section). The mapping is `pantry-flow/lib/auth-error.ts`. The error field and its announcement (KAN-84 `announceKey`) are unchanged.

| ID | Observable outcome | Automated coverage | Limit |
| --- | --- | --- | --- |
| AUTH-ERR-01 | Each failure maps to its own message, and none of them except a credential rejection maps to the credential message: credential rejection (with and without the API version header); failed request (React Native "Network request failed"); client timeout; aborted request; 429; 500; 503 and 504 without a JSON body; 507; `email_not_confirmed`; an unknown 400 code; a non-JSON 400 page; errors that are not from Auth | `tests/auth-error.test.cjs`: real supabase-js `signInWithPassword` with only `fetch` stubbed. Removing any branch of the mapping fails at least one test (checked 2026-11-26) | Component level; the transport errors are modelled on supabase-js, the device run is AUTH-ERR-PHONE-01 |
| AUTH-ERR-02 | The sign-in screen shows the mapped message: the connection message for a failed request, the credential message for a rejection | `tests/screens.test.cjs` (KAN-122 test) | Component level |
| AUTH-ERR-03 | The local Auth server returns the codes the mapping relies on: `email_not_confirmed` before confirmation, `invalid_credentials` for a wrong password | `tests/integration/behavior.integration.ts` (signup test, local stack, CI database job) | Local stack only; hosted is AUTH-ERR-07 |
| AUTH-ERR-04 | English and German texts for the new keys (`err_auth_connection`, `err_auth_server`, `err_login_rate_limit`, `err_login_unconfirmed`), informal "du"; catalogue parity and encoding guards pass | `tests/i18n-catalogue.test.cjs`, `tests/i18n-encoding.test.cjs` | Wording is not reviewed by a native speaker |
| AUTH-ERR-05 | Sign-in, sign-up and resend end after the timeout when the server accepts the connection and never answers, and sign-in then shows the connection message; a request that answers in time is not aborted later; a caller's own abort signal is kept; token refresh (aborting it after the server rotated the token would replay the old refresh token), PKCE exchange and sign-out get no timeout; the app client is wired through it | `tests/auth-timeout.test.cjs` (real supabase-js client with a server that never answers; 50 ms timeout). Removing the caller-signal guard, the timer clear, sign-up from the list, or the URL filter each fails a test (checked 2026-11-26) | Why it is needed: React Native's Android HTTP client has no timeouts (`OkHttpClientProvider`: connect, read and write 0). The 15 s value is not tuned on a real slow network. Data requests: KAN-127 section |
| AUTH-ERR-06 | Registration: failed or timed-out request shows the connection message, a server error the server message, 429 the email rate-limit message; a rejection (for example a weak password) and errors not from Auth keep "Could not create account"; the screen shows the mapped message | `tests/auth-error.test.cjs` (real supabase-js `signUp`), `tests/screens.test.cjs` (registration test). Removing either new branch fails a test | Component level |
| AUTH-ERR-07 | Hosted Auth rejects a wrong password with `invalid_credentials` (with the API version header supabase-js sends) | `scripts/verify-hosted.cjs` check, run only in an owner-approved hosted verification; its logic is tested with fake responses in `tests/hosted-runner.test.cjs` (a different code fails the check; dropping the header fails the test) | **Not run on hosted yet** |
| AUTH-ERR-08 | Registration names a malformed email as the email's problem, on the email field (quality assessment 2026-11-30, M-01, and the review of #129). The screen checks the shape first (`lib/email-shape.ts`, trimmed) and sends nothing. At registration, a `validation_failed` without the over-72-byte context maps to the email message (section 2.6 amendment): this covers addresses the loose shape check lets through, such as `info@müller.de`. The message sits on the email field, is announced there, and clears when the email changes; the password field and its status line are not blamed | `tests/auth-error.test.cjs` (Auth's invalid-email body, exactly 72 bytes, a body mentioning 72; the 72-byte context still comes first); `tests/screens.test.cjs` "M-01" and "M-01 review" (malformed emails send nothing; the message is on the email field only and clears on typing; a server answer for `info@müller.de` lands on the email field; a padded well-formed email is sent trimmed); 10 mutants killed across #129 and its follow-up | Live Auth's answer for a malformed email is taken from its documented body (also the fixture); not re-run against hosted |
| AUTH-COPY-01 | No app text promises household sharing before it is delivered (decision S3-Q3; assessment L-04): the shopping removal confirmation says "your shopping list" in EN and DE | `tests/i18n-catalogue.test.cjs` scans every EN and DE text; 1 mutant killed (the German sharing text restored) | Pattern-based: it catches the phrasings used so far, not every possible wording |
| AUTH-ERR-PHONE-01 | On the phone, with the server unreachable, sign-in shows the connection message, not the credential message; a server that never answers ends with it after the timeout; registration shows it too | **PASS.** Device run 2026-11-26, POCO X6 (Android 16, phone locale `de-DE`), Wi-Fi ADB, local stack through the test proxy, APK from `main` at `a9099e1` (arm64-v8a, SHA-256 starting `651ba0d7`); [checklist](2026-11-26-phone-session-checklist.md). Wrong password: credential message (EN, DE). Correct password, nothing listening: connection message (EN, DE). 503 stub: server message. 429 stub: rate-limit message. Unconfirmed account: confirmation message. Server that accepts and never answers: connection message after about 20 s (15 s timeout plus about 2–3 s screen polling) for sign-in and registration. Registration, nothing listening: connection message. TalkBack announced the German connection message without moving focus (owner, by ear) | Device-only; the hang was measured with polling, not a stopwatch |

## KAN-127 coverage — data requests that never answer (UX-10)

Contract: every data request (PostgREST, `/rest/v1/`) ends after 20 s without an answer (owner decision 2026-11-27; sign-in forms keep 15 s). Token refresh, the confirmation-link exchange and sign-out still have no timeout. A read that ends this way shows the screen's existing load error with Retry. A write that ends without a database answer (a timeout, a lost connection, a gateway page, an unreadable answer) may have been committed: the pantry and shopping lists keep their cached rows, re-read, and the screen says "The change could not be confirmed. Check the list once it loads before trying again." (German: "Die Änderung konnte nicht bestätigt werden. Prüfe die Liste, sobald sie geladen ist, bevor du es erneut versuchst."). It never says the change failed, and it never claims the list was refreshed: the re-read is started, not awaited (wording changed after the PR #86 review). When the re-read also gets no answer, the list shows its load error with Retry. A coded database rejection keeps its own message. No write is retried automatically: supabase-js retries only reads, and never an aborted request. A manual retry of an add that did commit meets the unique-name rules (DI-1) and gets the duplicate message, not a silent copy. The status change keeps its own unconfirmed handling (A1, UX-01B), and the language setting keeps its pending-and-retry handling (owner decision 2026-11-27). Code: `pantry-flow/lib/auth-timeout.ts`, `pantry-flow/lib/write-outcome.ts`, the two list hooks, Edit Item's delete.

| ID | Observable outcome | Automated coverage | Limit |
| --- | --- | --- | --- |
| DATA-TO-01 | A data read and a data write that never answer end after the data timeout with an uncoded error and no data; data requests use the data timeout, not the form timeout; a timely answer is not aborted later; a caller's own signal is kept; refresh, PKCE exchange and sign-out get none; the app client is wired through it; the values are 15 s and 20 s | `tests/auth-timeout.test.cjs` (real supabase-js client, a server that accepts and never answers, 50 ms test timeouts) | The 20 s value is not tuned on a real slow network |
| DATA-TO-02 | Only a failure without a database or PostgREST code counts as an unknown outcome; the wrapper keeps the original failure as its cause | `tests/write-outcome.test.cjs` | Unit level |
| DATA-TO-03 | Pantry add, edit and delete without a database answer keep the cached rows, re-read the list, and reject with the unknown-outcome error; the re-read shows what the server did commit; a permission (coded) failure still issues no re-read | `tests/pantry-state.test.cjs` | Mocked client; real client in DATA-TO-06 |
| DATA-TO-04 | Shopping add, rename, complete, reopen and delete: the same; a malformed answer (after the server accepted the write) is an unknown outcome; a refused name is still rejected before anything is sent | `tests/shopping-state.test.cjs` | Mocked client; real client in DATA-TO-06 |
| DATA-TO-05 | The unknown outcome maps to `err_change_unconfirmed` for pantry saves, shopping changes (list, item detail, the low/out prompt's add) and Edit Item's delete, which keeps the form | `tests/pantry-data.test.cjs`, `tests/shopping-data.test.cjs`, `tests/edit-item-remove.test.cjs`; EN/DE parity and encoding guards | Component level |
| DATA-TO-06 | End to end below the screens: the real supabase-js client with the app's timeouts, a server that never answers, the real list hooks: the read ends with the load error; an add ends unconfirmed with the right message, is sent once and is followed by a re-read (pantry and shopping) | `tests/data-timeout.test.cjs` | No device; see DATA-TO-PHONE |
| DATA-TO-07 | When the re-read after an unconfirmed write also gets no answer, the pantry and shopping lists keep their rows and show the error as `refreshError` (an inline message, not the full-screen load error with Retry), never a synchronized state; the message in both languages never claims a refresh. Changed by KAN-132, see UX-11 | `tests/data-timeout.test.cjs` (a server that answers the first read and then stops answering; a wording guard for EN and DE) | No device; see DATA-TO-PHONE |
| DATA-TO-08 | The e2e proxy's delayed pantry write (slice-1-1's abandoned-save check) answers after 12 s, well before the 20 s data timeout, so it still models a slow save that answers. It held writes for 30 s before KAN-127; with the timeout, the app would give up at 20 s and re-read before the write committed, so the list could never show "Milk Saved" | `tests/e2e-proxy.test.cjs` (the delay stays between 10 s and the data timeout minus 5 s) | Found after the first Android run on #86 (`a382be3`) failed in the e2e step; that job's log was not read here |
| DATA-TO-09 | A household lookup that fails (no answer within the data timeout, a network or a server error, or any other error) shows each list's load error, "Could not load items." / "Could not load the shopping list.", with Try again re-running the lookup; only an answer without a membership row, or a row without a household, keeps "No household found. Please sign out and back in." The lookup uses `maybeSingle()`, so "no row" is an empty answer and never PostgREST's single-object 406 (`PGRST116`), which is ambiguous between no row and more than one; `PGRST116` now only means more than one row (ruled out by `UNIQUE(user_id)`) and counts as a failed lookup. Before this, every failed lookup showed the sign-out message | `tests/data-timeout.test.cjs` (real supabase-js, the app's timeouts, real `useHousehold`, `HouseholdProvider` and both list providers: no answer, an empty answer, two rows, and the request's `Accept` header), `tests/household.test.cjs` (each failure kind), `tests/household-scope.test.cjs` and `tests/list-provider-contract.cjs` (both lists, Try again re-runs the lookup) | Found while preparing the phone check (observation 4.1); the `PGRST116` ambiguity was raised in the owner review of #91. 8 mutants of the rule fail a named test, including going back to `single()` (checked 2026-11-28). Not run against a real PostgREST here (local stack stopped); the empty-array answer for no row is PostgREST's standard array response. **Since run on the phone** against the local stack's PostgREST (DATA-TO-PHONE observation 4.1, 2026-11-28): with every read hanging, the household timeout showed the load error, never the sign-out message; the no-row answer itself was seen when the old session of a re-created test account showed "Kein Haushalt gefunden" (2026-11-28, round 2 setup). On the phone: checklist observation 4.1 |
| DATA-TO-10 | A request the app's timeout ends rejects with an `AbortError`, whatever the platform fetch rejects with, so postgrest-js does not retry a read the timeout ended: the read is sent once and ends after one data timeout. On the phone, `expo/fetch` (Expo 58 installs it as the global fetch) rejects an aborted request with a plain `FetchError` ("fetch failed: Fetch request has been canceled"); postgrest-js retried every timed-out GET three times (after 1, 2 and 4 s), each with a fresh 20 s, so the load error came after 81 to 100 s instead of about 20. A failure the timeout did not cause (a dropped connection) passes through unchanged and is still retried. Writes were never affected: postgrest-js does not retry them | `tests/auth-timeout.test.cjs` (a hanging server that rejects like `expo/fetch`: one request, ends within 900 ms with `dataMs` 50; the rejection's name for a data and a sign-in request; a non-timeout failure kept as is) | Found in the phone session 2026-11-28 (checks 2.1, 2.4b and observation 4.1). The Node tests missed it because Node's fetch rejects an abort with an `AbortError`. 4 mutants of the rule fail a named test (never convert, always convert, another name, rethrow the original), measured against a green baseline. On the phone: DATA-TO-PHONE round 2 |
| DATA-TO-PHONE | On the phone through the test proxy with a server that never answers: the pantry list, a save and a shopping add each end with a message; a failed re-read after the save shows the load error with Retry (superseded by UX-11 (KAN-132): the rows stay and the error is the inline `refreshError`) | Owner's POCO X6 (Android 16), Wi-Fi debugging, local stack through `scripts/phone-fault-proxy.cjs`, 2026-11-28; times measured from the PC by polling the screen (adds 1 to 3 s). **Round 1**, APK from main `dd39b51` (SHA-256 `456d3218...`): 2.2 / 2.2b / 2.2c, 2.3, 2.4, 2.4c, 3.1 and 3.2 PASS (writes ended unconfirmed after 22 to 24 s; committed rows present exactly once and the hung write absent, both confirmed in the database). 2.1 and 2.4b **FAIL** on time (load error after 81 to 100 s); observation 4.1 showed the right message („Artikel konnten nicht geladen werden.", never "No household found") after 93 s. Cause and fix: DATA-TO-10. **Round 2**, APK from this branch (`24e470f`, SHA-256 `6640dcf0...`): 2.1 PASS (read sent once, load error 20 s after it), 2.4 PASS (22 s), 2.4b PASS (load error 17 s after leaving Add Item), 2.4c PASS, 4.1 PASS (24 s, no household message, nothing retried). German at font scale 1.45 and density 610 (KAN-44): the Add Item and Shopping could-not-be-confirmed messages and the load error wrap completely; the Shopping message wraps in a narrow column under the input (owner accepted 2026-11-28) | Screenshots in the ignored `.verification/phone-20261128/`. **Found:** the list keeps showing the old rows without a loading sign while it re-reads after an unconfirmed change (2.4b) → KAN-132 (UX-11), owner decision 2026-11-28. The Add Item footer buttons break words in German at the largest size („Abbrech-en", „Hinzufü-gen"); not covered before (L10N-PHONE-E ran signed-in screens in English) → own PR (owner: stack them). One stray row from a driving mistake of mine (a name typed twice) was not an app defect and was removed with the fixtures |

Checks written test first. Removing or weakening any single rule (29 mutants: both timeouts, the caller-signal guard, the timer clear, the 20 s value, the URL scope, the uncoded-failure rule, the wrapper, each hook's re-read and rejection, both mappings, Edit Item's delete message, the list's load error after a failed re-read, and the old refresh wording in either language) fails a named test (checked 2026-11-27). The first pass found that removing a timeout hung the run instead of failing it; every request that depends on a timeout now races a 2 s deadline that fails with a named assertion.

## KAN-100 coverage — screen reader semantics for chips, status pills and the shopping field (A11Y-01)

Contract: every choice control is a named radio group whose options expose role and checked state and are at least 48 dp tall. Chips already had radio roles (KAN-61); this adds the group names on Add Item and Edit Item, the 48 dp chip height (L1), radio semantics and 48 dp for Edit Item's status pills (M7) and a screen-reader name for the Shopping add field (L2).

**Deviation (owner decision 2026-11-26):** the ticket asks for one combined row label (name, status, category, location). Since UX-01B a pantry row has two buttons: open (`Milk, Dairy, Fridge`, edit hint) and status (`Milk, Low`, status hint). The two-button design is kept; the status is read once, on the status button. The ticket's row criterion is superseded by UX-01B.

| ID | Observable outcome | Automated coverage | Limit |
| --- | --- | --- | --- |
| A11Y-CHIP-01 | Every chip is at least 48 dp tall | `tests/settings-language.test.cjs` (48 dp touch target) | Style props; the rendered size is the phone check |
| A11Y-CHIP-02 | Add Item's and Edit Item's category and location chips are radio groups named Category and Location | `tests/add-item-entry.test.cjs`, `tests/edit-item-prompt.test.cjs` (KAN-100 tests) | Component level |
| A11Y-STATUS-01 | Edit Item's status pills are one radio group named Status; each pill is a radio with a checked state that follows the selection; each is at least 48 dp tall | `tests/edit-item-prompt.test.cjs` (KAN-100, M7) | Component level |
| A11Y-ROW-01 | Pantry rows: the open button reads name, category and location; the status button reads name and status (UX-01B, kept) | `tests/components/pantry-item-row.test.tsx` | See the deviation above |
| A11Y-SHOP-01 | The Shopping add field has the label "New item for the shopping list" (German: "Neuer Artikel für die Einkaufsliste") in addition to its placeholder | `tests/shopping-screen.test.cjs` (adding test) | Android may let a label hide the typed text from TalkBack; the phone check must confirm TalkBack still reads what was typed |
| A11Y-PHONE-01 | TalkBack on the phone: chips read as "<option>, radio button, checked/not checked" inside the named group; status pills the same; the Shopping field reads its label and the typed text; the 48 dp chips do not push Add Item's or Edit Item's controls out of reach | **PASS after fix F3.** Device run 2026-11-26, POCO X6 (Android 16, phone locale `de-DE`), Wi-Fi ADB, local stack through the test proxy, APK from `main` at `a9099e1` (arm64-v8a, SHA-256 starting `651ba0d7`); [checklist](2026-11-26-phone-session-checklist.md). Accessibility tree: chips and status pills are `RadioButton`s with `checked`, 48 dp; Add Item and Edit Item expose the Category and Location groups. **F3:** Edit Item's Status group was missing from the tree (React Native flattened the View); fixed with `collapsable={false}` in `46f801b` and rechecked on the phone (APK SHA-256 starting `a3048801`): the Status group spans the pills. Owner by ear: status pills read name, radio role and state; the Shopping field reads its label and the typed text (label kept); the tab bar reads cleanly (the icon glyph is not spoken). Save, Cancel and Delete reachable in all four layout passes | Chip reading by ear was not repeated (same component as LANG-PHONE-01) |

## KAN-62 coverage — bilingual layout, font scaling and native messages

Device run 2026-11-26 (see AUTH-ERR-PHONE-01 for device, build and transport). Each pass covered signed-out screens (sign-in, registration, "Check your email", confirm email), the pantry list with a long name, the status menu, search, Add Item and Edit Item with the keyboard open, Edit Item scrolled, the shopping list with the keyboard open, its duplicate error, the item detail and Settings. Screenshots are kept locally in the ignored `pantry-flow/.verification/phone-20261126/` (fixtures only; one shot with a system notification was blacked out).

| ID | Pass | Result |
| --- | --- | --- |
| L10N-PHONE-A | English, default font and display size | PASS |
| L10N-PHONE-B | German, default sizes | PASS |
| L10N-PHONE-C | English, font scale 1.45 (the phone's maximum) | PASS after F2: the status menu wrapped "In Stock" onto two lines; rechecked in English after the fix (follow-up 2026-11-26, APK from `46f801b`): one line |
| L10N-PHONE-D | German, font scale 1.45 | **F1:** "Bestätigungs-E-Mail erneut senden" wrapped and the fixed-height Button cut off "senden" (Check your email, confirm email). **F2:** the status menu broke "Vorrätig" as "Vorräti/g". Both fixed in `46f801b` and rechecked on the phone at 1.45: the button shows both lines, the menu fits "Vorrätig" on one line |
| L10N-PHONE-MSG | System dialogs in both languages: Delete item, Remove shopping item, "Add to shopping list?" prompt and its failure notice; sign-out error | PASS: titles, messages and buttons in the app language; the sign-out error follows a later language switch. Failure notice (follow-up): the proxy was stopped while the prompt was open, then Add: "Not added to the shopping list" / "Nicht zur Einkaufsliste hinzugefügt" with the save error, in both languages |
| L10N-PHONE-E | Maximum display size plus font 1.45 (follow-up) | HyperOS offers no display-size setting, so passes C and D ran at the default density. Android's largest display-size step for this screen (`wm density 610`: 1.5× capped by a 320 dp minimum width) was applied over adb and reset afterwards; the + button measured 214 px instead of 168, so the scaling took effect. Full pass PASS (signed-out screens in German, signed-in in English): F1 fix holds, status menu fits, actions reachable. Observation: Add Item with the keyboard open shows only the name field and the footer; the chips are reached by scrolling (checked) |
| L10N-PHONE-F | German, signed-in form screens at the maximum display size plus font 1.45 (KAN-127 phone session 2026-11-28; L10N-PHONE-E ran these screens in English only) | **F4:** Add Item's footer buttons broke inside words, „Abbrech-en" and „Hinzufü-gen". Owner decision 2026-11-28: stack the buttons when they do not fit side by side. Fix: a footer button reports when its label needs a second line, and `FormFooter` then stacks its buttons full width, in the same order, for that window width and font scale; it tries the row again only when either changes, so it cannot flip back and forth. The footer, not the screen, sizes each button (Add Item, Edit Item and the shopping item screen). Tests (written first, seen failing): `tests/form-footer-fit.test.cjs`; 8 mutants of the rule fail a named test against a green baseline. **Phone recheck PASS 2026-11-29** (owner's POCO X6, APK from main `2ef4d51`, SHA-256 `ed8b1aaa...`, button positions read from `uiautomator`): in German at font 1.45 and density 610, Add Item („Abbrechen" / „Hinzufügen"), Edit Item and the shopping item („Abbrechen" / „Speichern") stack full width with whole words, Cancel first; in English at default sizes all three stay side by side in equal halves; after resetting font and density, German Add Item is side by side again. Observation: with the keyboard open, the stacked footer on Add Item leaves room for the name field only; the chips are reached by scrolling, as before. Screenshots in the ignored `.verification/phone-20261129/` |
| L10N-PHONE-BACK | Back arrow wording (checklist 4.9) | The back button's accessibility label comes from the phone's system language: with the app in English on a German phone it is "Nach oben" (accessibility tree). A system label, not app text: recorded as a language limitation. **Accepted by the owner 2026-11-27:** it is Android's standard up-button label (AppCompat `abc_action_bar_up_description`, "Navigate up" / "Nach oben"), react-native-screens offers no way to set it, and it is only out of step when the app and phone languages differ. Possible later fix: Android per-app language, so system strings follow the app language |
| L10N-PHONE-LIMITS | What was not covered | iOS out of scope (Amendment 3). The back-arrow wording was read from the accessibility tree, not heard with TalkBack |

Fix tests (written first, watched fail): `tests/button.test.cjs` (minimum height, padding, centred label), `tests/components/status-selector.test.tsx` (no zero flex basis), `tests/edit-item-prompt.test.cjs` (`collapsable={false}` on the Status group). They pin the props; the layout effect is the phone recheck above.

## KAN-77 coverage — release configuration of the Android beta artifact (step 1)

Contract: the production config (`pantry-flow/app.json`) builds `com.householdkit.pantryflow` (the Play Console app, owner decision 2026-11-27; the iOS bundle ID stays `com.pantryflow.app` until KAN-69) with the `pantryflow` scheme, version `0.1.0` and version code 1, targeting the API level Google Play requires (36 since 2026-08-31). Nothing from the app's private storage, including the saved sign-in session in AsyncStorage, goes into Android cloud backup or device-to-device transfer: `allowBackup` is false, and data extraction rules (`pantry-flow/plugins/with-backup-exclusion.cjs`) exclude every storage domain from both, because on Android 12+ some manufacturers still run device transfer when backup is off. Expo's template permissions the app does not use (external storage, overlay) are blocked. The release manifest carries no cleartext traffic, network security config or debuggable flag, and only reviewed permissions and exported components. App source names no local address, test fixture account or server secret. The separate test APK (`com.pantryflow.test`, cleartext for the local stack) is unchanged apart from inheriting the backup exclusion.

| ID | Observable outcome | Automated coverage | Limit |
| --- | --- | --- | --- |
| REL-CONFIG-01 | `app.json` keeps the production identity, a positive version code, backup off, the four blocked permissions (storage read and write, system alert window, and the unused VIBRATE, which now fails the manifest inspection if it returns) and the backup plugin; each broken setting is reported | `tests/release-config.test.cjs` (VIBRATE case written first, failed before `app.json` blocked it) | Config level. Real manifest inspect 2026-12-01: **PASS**, merged permissions INTERNET, ACCESS_NETWORK_STATE and the app's own DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION (VIBRATE gone) |
| REL-CONFIG-02 | The backup rules exclude all nine storage domains (path `.`) from cloud backup and device transfer and include nothing; the plugin sets `allowBackup="false"` and `dataExtractionRules` and writes the rules file into the generated project | `tests/release-config.test.cjs` (removing a section, a domain or the whole-domain path, or adding an include, is reported) | Android documents no way to switch device transfer off entirely; excluding every domain is the documented control. Restore on a real device not tested |
| REL-CONFIG-03 | The merged release manifest has the expected package, version, target API, backup settings, no cleartext, network security config or debuggable flag, only reviewed permissions and exported components, and the `pantryflow` scheme only | `tests/release-config.test.cjs` with manifest fixtures; real run: `node scripts/release-config.cjs inspect` (prebuild of the unchanged `app.json` in the ignored `.verification/release-app`, Gradle `:app:processReleaseMainManifest`) | Local run, see REL-CONFIG-05; not part of CI |
| REL-CONFIG-04 | App source (`app`, `components`, `hooks`, `lib`, `plugins`) has no local or emulator address, test fixture account, Supabase secret key or service-role reference | `tests/release-config.test.cjs` (each planted string reported; the email placeholder is not) | Source text only; the built JS bundle is checked with the signed artifact (step 3) |
| REL-CONFIG-05 | Real merged release manifest, 2026-11-27 | **PASS** on the step 1 branch: package `com.pantryflow.app` (renamed since, see REL-CONFIG-06), versionCode 1, versionName 0.1.0, minSdk 24, targetSdk 36, `allowBackup="false"`, `dataExtractionRules="@xml/data_extraction_rules"`; permissions INTERNET, VIBRATE and the app's own AndroidX `DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION` (declared at signature level); exported MainActivity and AndroidX `ProfileInstallReceiver` (protected by `android.permission.DUMP`). The first run flagged those two AndroidX entries; they are accepted only while their protection holds | Manifest of an unsigned, unbuilt project; the signed artifact is inspected again in step 3 |
| REL-CONFIG-06 | The Android package is the Play Console app's, `com.householdkit.pantryflow`; the old Android name is rejected; the iOS bundle ID is unchanged | `tests/release-config.test.cjs` (written first, failed on the old name); real run 2026-11-27 after the rename: `node scripts/release-config.cjs inspect` **PASS**, merged package `com.householdkit.pantryflow`, exported `com.householdkit.pantryflow.MainActivity` and the AndroidX receiver, permissions INTERNET, VIBRATE and `com.householdkit.pantryflow.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION`, no problems | Play locks the package at the first upload; nothing has been uploaded |
| REL-CONFIG-07 | `android.permission.ACCESS_NETWORK_STATE`, added by the Sentry SDK's Android module (KAN-104), is a reviewed permission (owner acceptance 2026-11-29; disclosed in B5); any other new permission is still reported | `tests/release-config.test.cjs` (written first, failed on the old list; a second new permission, `ACCESS_WIFI_STATE`, is reported) | Found by the preliminary KAN-77 build of 2026-11-29: the builder's inspection reported it as not reviewed |
| REL-CONFIG-08 | CI runs the real merged-manifest inspection (`release-config.cjs inspect`) in the `release-manifest` job for every Android-relevant change, gated like the Android job, without `continue-on-error`; the inspection runs with Sentry uploads off and no token | `tests/release-config.test.cjs` (job present, gate, `needs`, the inspect step; 5 workflow mutants killed; `manifestMergeEnv`) | Real run 2026-11-29 on Windows: **PASS**, no problems, Sentry upload task skipped. Before the fix the inspection failed on that upload task (broken since #110). The first CI run of the job is on this PR |

Checks written test first. Removing any single check of `scripts/release-config.cjs` or the plugin (37 mutants, including the target API level and each source pattern) fails a test (checked 2026-11-27).

### KAN-77 step 3 — signed release build

The builder and its checks are described in the [release build runbook](../release-readiness/2026-11-27-android-release-build.md).

| ID | Observable outcome | Automated coverage | Limit |
| --- | --- | --- | --- |
| REL-BUILD-01 | The build refuses a non-hosted URL, a missing key, a secret key or a non-anon token, without echoing the key | `tests/build-release.test.cjs` | Unit level |
| REL-BUILD-02 | Release builds are signed with the upload key read from the environment; debug builds keep the debug key; an unrecognised template stops the build; no literal password in the build file | `tests/build-release.test.cjs` | Unit level; the real signing is REL-BUILD-05 |
| REL-BUILD-03 | The artifact is signed only by the upload certificate `72:D9:…:84:A2`; unsigned, other-key or second-signer artifacts are reported | `tests/build-release.test.cjs` with `keytool -printcert` output | Unit level |
| REL-BUILD-04 | Bytecode and bundled-source checks: hosted project present; no local address or port, fixture account, test package or scheme, secret-key prefix or `service_role` reference outside the reviewed library expressions, each pinned to its exact text and count; an extra occurrence or a changed count is reported; tokens have the `anon` role; a source map without contents is reported | `tests/build-release.test.cjs`, including the installed supabase files checked against the reviewed list | The reviewed expressions are pinned to supabase-js 2.119.0; the source map comes from the build folder of the same Gradle run, not from the artifact |
| REL-BUILD-05 | Real single-ABI trial build from a clean commit, 2026-11-27 | **PASS** on the step 3 branch: `:app:bundleRelease` (arm64-v8a), signed by the upload key, package `com.pantryflow.app` (before the rename to `com.householdkit.pantryflow`; this trial artifact is superseded), version 0.1.0 (1), target API 36, backup rules in the AAB, no bundle or source-map problems. The first trial flagged `sb_secret_` and `127.0.0.1` in the bytecode; both were traced to supabase-js (a prefix check and default trace targets) in the source map of all 1,834 bundled files, which led to the per-file source-map check | Trial artifact, not for upload; the full four-ABI build of a merged commit is the upload candidate |
| REL-BUILD-07 | The manifest and backup rules are checked from the AAB itself: decoded from aapt2's protobuf XML (attributes in any order, as aapt2 sorts them), then the step 1 checks; a truncated or malformed file is refused | `tests/build-release.test.cjs` (protobuf fixtures: a safe manifest passes, an unsafe one is reported), `tests/release-config.test.cjs` (attribute order); real run: `node scripts/build-release.cjs inspect` on the trial AAB `0b0672db…`, read-only, no problems (2026-11-27) | The first real decode found the order-sensitive rules check (domain before path), now fixed |
| REL-BUILD-08 | Every AAB build has its own version code (owner rule 2026-11-30): the builder refuses a code that isn't higher than every code in the tracked ledger `pantry-flow/release-builds.json` (a malformed or missing ledger is refused, not read as empty), and records each build there as soon as the AAB exists, before the inspection. The ledger starts with the preliminary build (code 1, `a546416`, `d6474db1…`); `app.json` moves to code 2 for the release candidate | `tests/release-version-codes.test.cjs` (7 tests); 6 mutants killed (same code allowed again, ledger check skipped, malformed ledger read as empty, duplicate recorded, missing ledger read as empty, recorded only after the inspection) | The builder's wiring is checked in its source, because a real build needs the keystore. The 2026-11-27 trials used code 1 under the old package `com.pantryflow.app`, a different Play app, so they aren't in this ledger |
| REL-BUILD-06 | The e2e test build's Windows path workaround is unchanged after moving it into `scripts/windows-native-paths.cjs` | `tests/build-release.test.cjs` (byte-for-byte output of the former inline code) | Linux CI does not run this Windows-only path |

Checks written test first. Removing any single check of `scripts/build-release.cjs`, `scripts/windows-native-paths.cjs` or the rules-order handling (48 mutants) fails a test (checked 2026-11-27, after the PR #84 review); earlier passes found gaps in the source-map strings, the node_modules-only allowlist, a cut-off varint and the allowlist message, now covered. The step 1 mutation pass (37 mutants) still passes.

## KAN-83 coverage — the password policy enforced by Auth itself (password spec §6, P01–P05)

Contract: local Auth (CLI 3.2.0 / Auth v2.198.0, `minimum_password_length = 15`, no character rules) enforces the approved policy whatever the client does: sign-up, password change, raw HTTP and the admin API all refuse a password under 15 code points or over 72 UTF-8 bytes. `tests/integration/password-policy.integration.ts`, part of `test:integration` (CI database job); reserved `pf.test.pwpolicy.*` accounts only, all removed.

| ID | Observable outcome | Automated coverage | Limit |
| --- | --- | --- | --- |
| PWA-01 (P01, P02) | A password change accepts and rejects exactly the 17 rows of the spec's §2.3 table: 14/15 ASCII, 14/15 `ä`, 15 😀, 14 and 7 × `e`+U+0301 (code points, not visible characters), 64/72/73 ASCII, 36/37/64 `ä`, 18/19/64 😀, a passphrase with leading and trailing spaces; each boundary value then signs in exactly as given, and the passphrase without its spaces does not | `password-policy.integration.ts` | — |
| PWA-02 (P01, P02) | Sign-up rejects every disallowed row with the same outcome (422 `weak_password`/`length`, or 400 `validation_failed` over 72 bytes) and creates no account; 15 ASCII characters are accepted | `password-policy.integration.ts` | Accepted rows go through the password change, not sign-up, so the run sends one confirmation email instead of nine |
| PWA-03 (P03) | No truncation at 72 bytes: a 72-byte password (ASCII, and umlauts) signs in, its 71-byte prefix gets `invalid_credentials` | `password-policy.integration.ts` | — |
| PWA-04 (P04) | Bypassing the app: raw `POST /auth/v1/signup` and raw `PUT /auth/v1/user` with a 14-code-point password return 422 `weak_password` and change nothing; the admin API (service role) can neither create nor update a user with it | `password-policy.integration.ts` | — |
| PWA-05 (P05) | A legacy account whose 6-character password was set before the policy (directly in the database: Auth refuses it everywhere) signs in with a session and `weakPassword [length]`; its next password must comply (14 rejected, a 24-character passphrase accepted and then signing in without an advisory) | `password-policy.integration.ts` | — |

Shown to detect a wrong server setting (checked 2026-11-28 by restarting local Auth): with the old minimum of 6, four of the five tests fail (only the truncation test, which does not depend on the minimum, passes); with a minimum of 16, both table tests fail on the 15-character rows. No test account remained after the failing runs. Not covered here: the app's §2.6 feedback (P06–P17, with the registration follow-up), password reset and change screens (KAN-42), and hosted Auth (separate owner approval).

## KAN-82 coverage — the approved password policy (KAN-81)

Contract (owner decisions 2026-11-27 and 2026-11-28; section 2.6 of `docs/planning/2026-11-19-password-recovery-session-spec.md`, adopted by the owner 2026-11-28): sign-up needs at least 15 Unicode code points and at most the Auth server's 72 UTF-8 bytes, with no character rules. One pure evaluator (`evaluateNewPassword`) feeds a shared `NewPasswordField`: a persistent policy line (the field's accessibility hint), a live status line, a visibility toggle and password-manager attributes. A refused submit shows the status text through the form-error mechanism and sends nothing; the password is sent exactly as typed. The server enforces the same minimum (local Auth v2.198.0, CLI 3.2.0, `minimum_password_length = 15`), stays authoritative, and its rejections map from the error code and weak-password reasons, never from message text. Existing accounts with shorter passwords still sign in; the advisory `weakPassword` is neither shown nor acted on during the supervised beta (revisit with KAN-42). Hosted Auth is unchanged (separate owner approval). German strings are drafts the owner has not approved yet (KAN-60).

| ID | Observable outcome | Automated coverage | Limit |
| --- | --- | --- | --- |
| PW-01 (P09) | The evaluator counts code points: 14 are not enough, 15 are; spaces count; an emoji is one character; 7 x (e + U+0301) count 14; the status line shows nothing for an empty field, "14 more characters needed" for 1, "1 more character needed" for 14 (singular, a small addition to section 2.6), "Minimum length reached" for 15 or a paste of 20 | `tests/password-policy.test.cjs`, `tests/new-password-field.test.cjs` | — |
| PW-02 (P10) | More than 72 UTF-8 bytes is too long and shows the too-long text: 73 ASCII, 37 umlauts, 19 emoji, 64 umlauts; 72 ASCII, 36 umlauts and 18 emoji are fine; leading and trailing spaces count; the byte count matches Node's UTF-8 encoding, including an unpaired surrogate | `tests/password-policy.test.cjs`, `tests/new-password-field.test.cjs` | — |
| PW-03 (P16) | Registration refuses a short or over-long password with the status text as its error (announced again on a repeated submit, KAN-84); nothing reaches the server; the button is enabled once all fields are filled, so a short password gets the explanation | `tests/screens.test.cjs` | — |
| PW-04 (P06) | Registration sends the password exactly as typed: leading and trailing spaces kept, a decomposed u-umlaut not normalized to NFC | `tests/screens.test.cjs` | — |
| PW-05 (P12, P15) | New-password field: `new-password` / `newPassword`, autocorrect and autocapitalize off, a Show/Hide button with role, state and a 48 dp target that changes `secureTextEntry` but never the value, no placeholder. Sign-in: `current-password` / `password`, no policy or length feedback, a 6-character password submits | `tests/new-password-field.test.cjs`, `tests/screens.test.cjs` | Autofill and the on-screen keyboard are native and not run here |
| PW-06 (P17, P16) | Server rejections map from `error_code` and reasons: `length`, `pwned`, `characters` (several reasons: length, then pwned, then characters), `validation_failed` with a submitted password over 72 bytes (too long) or without (can't be used), anything else the generic message; message text is never consulted (a "longer than 72" text with a short password stays "can't be used"); a client-valid password the server rejects shows the mapped message and is not treated as success; transport, 5xx and 429 keep their KAN-122 messages | `tests/auth-error.test.cjs` (real supabase-js with stubbed fetch), `tests/screens.test.cjs` | `same_password`, current-password and recovery rows belong to the reset and change screens (KAN-42) |
| PW-07 | An existing account whose password is below the minimum signs in: a valid session with `weakPassword {reasons: [length]}` is kept with no warning or error; a genuine authentication error still fails; an answer without a session is rejected even when `error` is null; treating `weakPassword` as an error is caught | `tests/auth.test.cjs` (real supabase-js token answer for the first case) | — |
| PW-08 (P08, P11, P14) | The policy line is visible before typing and is the field's accessibility hint; the status line is not a live region; announcements come only from state changes plus one count after a 1 s pause (typing 20 characters one by one: two announcements); no string or element says strong or secure; the EN and DE strings exist and the placeholder is retired; no screen or field measures the password itself | `tests/new-password-field.test.cjs`, `tests/password-policy.test.cjs`, `tests/i18n.test.cjs`, `tests/i18n-catalogue.test.cjs` | English is the section 2.6 wording; the German wording was approved by the owner on 2026-11-28; real TalkBack behaviour is the phone check (P13b), not run |
| PW-LOCAL | Against the real local Auth v2.198.0 with the minimum at 15: server and app agree on 14/15 ASCII, 14/15 umlauts, 8 umlauts (16 bytes, refused: the byte-count bypass of v2.197.0 is closed), 15 emoji, 72/73 bytes in ASCII and umlauts; each rejection maps to its message; an account with a 13-character password set before the policy signs in with a session and `weakPassword [length]`, and a wrong password still gets `invalid_credentials`; `test:local` (pgTAP 88, integration 41) and the e2e fixtures pass | Manual probe 2026-11-28, ignored `.verification/kan82-boundaries.ts`; reserved `pf.test.kan82.*` accounts, all removed | Local only; the hosted change and its read-back need separate owner approval |
| PW-HOSTED | Hosted Auth (v2.199.0, counts code points) has minimum 15 and no required characters; the other password and email settings are unchanged from FV-A1 (leaked-password protection off on Free, secure password change and require-current-password off); a public sign-up with 14 ASCII characters and with 8 umlauts (16 bytes) is refused with 422 `weak_password`/`length` | Owner dashboard change and screenshot read-back, agent rejected-only check, 2026-11-28: [record](2026-11-28-hosted-auth-password-15.md) | The "before" values are FV-A1's (2026-11-21); the accepted-side sign-up (step 6) was not run |
| PW-PHONE (P13b) | On the owner's phone (POCO X6, Android 16, test APK from `d4ba72b`, German, 2026-11-28): with TalkBack, the five state changes (more needed, the paused count, minimum reached, too long, back to minimum) were each spoken exactly once and nothing else came from the app; the Show/Hide toggle reads its label and role, switches the label, keeps the value (checked: identical 71 characters) and the cursor at the end. At the largest font scale (1.45) and display size (density 610), every registration state (empty, "14 weitere Zeichen nötig", minimum reached, too long, refused submit) wraps without clipping, and the button stays reachable by scrolling | Owner listening plus `uiautomator` reads; screenshots in the ignored `.verification/p13b-2026-11-28/` | **Found:** TalkBack said only "Bearbeitungsfeld" on every field (no accessible name; pre-existing) and nothing of the policy (React Native drops `accessibilityHint` on an Android text field). Fixed in PW-A11Y; recheck on the phone pending |
| PW-A11Y | Every field's visible label is its accessible name (an explicit one wins); on Android the new-password field's name is the label plus the policy, with no separate hint, and on iOS the policy is the hint; after a refused submit only the red error shows (owner decision 2026-11-28), and typing again clears it so the status line returns | `tests/input.test.cjs`, `tests/new-password-field.test.cjs`, `tests/screens.test.cjs`; 10 mutants killed (2026-11-28) | **Phone recheck PASS 2026-11-28** (owner's POCO X6, German, APK from main `dd39b51`, SHA-256 `456d3218...`): the owner heard with TalkBack "Name" and "E-Mail" on registration, "Passwort" followed by the policy on the new-password field, and "Name" with its hint on Add Item; `uiautomator` showed the same names (`content-desc`) there and "E-Mail" and "Passwort" on the sign-in fields, which were not listened to. Hearing the policy a second time, as the grey line, is accepted by the owner (2026-11-28). Recorded on 2026-11-29 (reconciliation) |

Checks written test first. Removing or weakening any single rule (48 mutants, checked 2026-11-28 after the section 2.6 change: the evaluator's code points, bytes, remaining count and both limits; the toggle, its state and 48 dp target; the autofill and keyboard attributes; the policy hint; a live region on the status line in any state; the state rule, the 1000 ms pause and its cancellation; the singular count; the submit refusal and its text; the submitted password handed to the mapping; trimming the password; every mapping row, keying on message text, and the 429 row; sign-in getting a hint or a length rule) fails a named test.

## KAN-129 coverage — launcher icons and the display name (brand package v2)

Owner decisions 2026-11-29: the v2 PantryFlow icons, and the display name "PantryFlow" (was "Pantry Flow"). Images and provenance: `pantry-flow/assets/brand/README.md`.

| ID | Behaviour | Evidence | Limits |
| --- | --- | --- | --- |
| BRAND-01 | `app.json` names the app "PantryFlow" and points Expo to the brand images: the full-bleed app icon (`icon`), the Android legacy icon (`android.icon`, a rounded square whose round variant is a full circle; KAN-131 F1), the adaptive foreground, the monochrome (themed) image and the background `#5B8C6A`, which is `colors.primary`. The legacy icon is opaque; the foreground and monochrome stay within the 33-unit safe radius; the monochrome is white only; the Play icon is 512 × 512 and opaque | `tests/launcher-icons.test.cjs`: the committed files, plus synthetic images for each defect. 15 mutants of the checks fail a named test against a green baseline (2026-11-29; one survivor, a dropped `android.icon` check, was found and closed with a test) | Pixel checks on the files; how launchers draw them is BRAND-PHONE |
| BRAND-02 | A clean `expo prebuild` generates every density of the legacy, round, foreground and monochrome icons; the v26 adaptive XML with background, foreground and **monochrome** layers; `iconBackground #5B8C6A`; `app_name` PantryFlow; and the manifest's `android:icon` and `android:roundIcon`. A second clean prebuild produces byte-identical icon resources. Package, permissions, exported components and backup rules are unchanged | `node scripts/release-config.cjs inspect` (a real prebuild plus the Gradle manifest merge; now including `iconResourceProblems`), run locally on 2026-11-29 with no problems; the checker is tested on fixtures in the same test file | The manifest merge does not compile resources; the compiled test APK does: `aapt2 dump resources` of the KAN-131 APK lists every density of `ic_launcher`, `ic_launcher_round`, `ic_launcher_foreground` and `ic_launcher_monochrome`, the `anydpi-v26` XML and `iconBackground #ff5b8c6a` |
| BRAND-03 | Both build workspaces (the e2e test APK and the release project) copy `assets/` with the source folders, so prebuild finds the icons. The test APK keeps its own name "PantryFlow Tests" and package | Same test file (`APP_FOLDERS`, used by `build-e2e.cjs`) | — |
| BRAND-PHONE | How launchers draw it, and the app still starting and navigating (KAN-131) | 2026-11-29, test APK from `6b986ad` (SHA-256 `4e7b6ea0...`, label "PantryFlow Tests"). **Phone** (owner's POCO X6, Android 16, HyperOS 3.0 launcher): circle mask, icon clean; install, launch, sign-in, Pantry and Shopping lists work. **Emulator** (API 35, Google APIs image, Pixel launcher): circle mask, icon with clear margins; **themed icons on: the monochrome layer drawn in the wallpaper colours, PASS**. Generated legacy and round icons checked at real size from the prebuild output; after F1 the legacy square has rounded corners and the round icon is a full circle. **Owner visual acceptance 2026-11-29:** the owner inspected the icon on their own phone (the installed test APK) and accepted it; confirmed again after an independent review on the same day | Findings: **F1** sharp-cornered legacy square on Android 7: fixed in this PR (`android.icon`) on the owner's instruction ("add the rounded legacy icon"), and confirmed by the owner after the review (2026-11-29). **F2** HyperOS draws the adaptive icon slightly larger, so the roof sits close to the top of the circle (not cut): owner kept the size. **F3** "roof cut off on the Pixel launcher" was a misreading of a downscaled screenshot, refuted at full size. Not available: an Android 7 device or image (legacy icons only from the generated files), a squircle-mask launcher (simulated only), the Play Console preview (file checks only). Screenshots in the ignored `.verification/kan131-20261129/`; a home-screen screenshot showing the owner's other apps was deleted |

## KAN-104 coverage — crash and error reporting with Sentry (OPS-01, B2)

Owner decisions 2026-11-29: Sentry with EU event storage (organization `mw-software-solutions` in `de.sentry.io`, project `pantryflow`), crashes and unhandled errors only, nothing from test builds. Requirements: the KAN-104 comment of 2026-11-29.

| ID | Behaviour | Evidence | Limits |
| --- | --- | --- | --- |
| CRASH-01 | Client-side scrubbing (`lib/crash-scrub.ts`): no user, request body, cookies, headers, query, `extra` or contexts other than app, device, OS and runtime; e-mails, JWTs, Supabase keys and quoted database values masked; only navigation, lifecycle and orientation breadcrumbs, with query strings, route params and ids removed | `tests/crash-reporting.test.cjs` | Applies to JavaScript events only; native crash reports are built by the native SDK (CRASH-PHONE) |
| CRASH-02 | Init options (`lib/crash-reporting.ts`): off without a DSN; `sendDefaultPii` off; no tracing, profiling, replay, sessions, screenshots, view hierarchy, failed-request capture or logs; integrations that would add them removed; environment `production-beta` (or `verification` in the verification build) | Same test file | — |
| CRASH-03 | The forced-crash trigger (`lib/crash-verification.ts`, deep link `<scheme>://sentry-verify/js` or `/native`) is registered only with `EXPO_PUBLIC_SENTRY_VERIFICATION=1`, in no screen, gesture or setting | Same test file (without the flag nothing is registered; other links do nothing) | — |
| CRASH-04 | Builds: e2e test builds get an empty DSN, Metro's cache is cleared, and the build fails if the bundle contains a Sentry DSN; `PANTRY_SENTRY_VERIFICATION=1` makes the verification APK, whose bundle must contain it; the release build rejects a DSN that is not the EU ingest of project `pantryflow`; uploads off (`SENTRY_DISABLE_AUTO_UPLOAD`) | Same test file; the verification builds of 2026-11-29 passed the bundle check | Uploads: CRASH-05 |
| CRASH-05 | Readable stack traces: the verification and release builds upload the JS source maps (Sentry Metro serializer, debug IDs), the R8 mapping and native debug files (Sentry Android Gradle plugin through the Expo plugin; no tracing instrumentation, no JVM or native source context), with the organization token `OWN/PANTRYFLOW_SENTRY_AUTH_TOKEN` read from Credential Manager and never printed; test builds never get the token. The bundle check accepts a DSN followed directly by the next Hermes string | `tests/crash-reporting.test.cjs` (build values with and without token, organization tokens only, the credential read in the release and verification builds only, metro config, copied files, plugin options, the Hermes case). Verification 2026-11-29 on the owner's phone: build log shows the source-map upload (debug ID), the ProGuard mapping and 75 native debug files uploaded, the token absent from the log; **PANTRYFLOW-3** (JS) resolved to `lib/crash-verification.ts` line 21 with its source line, no processing errors; **PANTRYFLOW-2** (native) deobfuscated with the uploaded mapping, real line numbers | JS source maps carry the app's own JS source (sourcesContent), so it is stored at Sentry (EU organization); no user data. The first upload build failed on the bundle check: the DSN check's digit boundary did not hold for Hermes, which stores strings back to back (fixed here; the boundary was also in main via #109) |
| CRASH-PHONE | A real JS error and a real native crash from a release-configured build reach Sentry, and the payloads hold nothing personal | 2026-11-29, verification APK (arm64, release bundle) on the owner's POCO X6, Android 16. **PANTRYFLOW-1** `Error: PantryFlow Sentry verification …` (fatal, JS SDK 8.28.1) and **PANTRYFLOW-2** `RuntimeException: TEST - Sentry Client Crash` (Java SDK 8.57.0), environment `verification`. Each received event inspected field by field: no e-mail, IP address, JWT, key, test account, item name, request data or `extra`; only the `error` category arrived (no transactions, replays or sessions). **Found and fixed on Sentry's side (project Advanced Data Scrubbing, read back on new events):** `user.geo` (city derived from the IP), the native installation id (`user.id` and its tag) and `contexts.device.id`; all three now removed (`_meta` shows the project rule) | The emulator could not deliver: AVG intercepts its HTTPS ("trust anchor not found"), so the phone was used. The device context keeps technical details (model, OS build, memory and storage, battery, locale, time zone, chipset, connection type), and native crashes carry technical breadcrumbs (network type and signal, battery, activity lifecycle): the privacy notice (B5) must describe these. JS stack traces are minified until source maps are uploaded |
## B5 coverage — in-app links to the privacy policy and account deletion (Google Play)

Owner decision 2026-11-30: the release candidate links the privacy policy and the account-deletion page from Settings. Google Play requires an in-app privacy link and an in-app deletion path for apps with accounts; a link to the deletion web page counts ([B5 readiness record](../release-readiness/2026-11-30-b5-website-legal-readiness.md)).

| ID | Behaviour | Evidence | Limits |
| --- | --- | --- | --- |
| LEGAL-01 | Each page has one `https://householdkit.app` address per language: `/pantryflow/privacy` and `/pantryflow/delete-account` (EN), `/pantryflow/datenschutz` and `/pantryflow/konto-loeschen` (DE) (`lib/legal-links.ts`) | `tests/legal-links.test.cjs` | Live since 2026-11-30: all four URLs return 200 in the right language (live check, [readiness record](../release-readiness/2026-11-30-b5-website-legal-readiness.md) section 11). Re-check before the release candidate is tested |
| LEGAL-02 | Settings shows a "Privacy" section between the language row and Sign Out, with "Privacy policy" and "Delete account". Each is a link for TalkBack (role link, label, hint "Opens in your browser") and at least 48 dp high. It opens the page in the app language in the browser (`Linking.openURL`). A page that can't be opened shows an error, which the next successful open clears (`components/LegalLinks.tsx`) | `tests/legal-links.test.cjs`; 8 mutants killed (wrong language path ×2, app language ignored, role, hint, failure not shown, error not cleared, links missing from Settings) | — |
| LEGAL-03 | Settings scrolls (`ScrollView`, content `flexGrow: 1`), so the language row, the privacy links and Sign Out stay reachable when large text makes the content taller than the screen (pre-RC review 2026-11-30: a small phone at the largest font could push Sign Out under the tab bar of the fixed screen) | `tests/legal-links.test.cjs`; 3 mutants killed (fixed View again, content not allowed to grow, Sign Out outside the ScrollView) | The phone check is LEGAL-PHONE |
| LEGAL-PHONE | On the phone: both links open the browser on the right page, TalkBack reads them as links, and at the largest text and display size (German, font 1.45, density 610) Settings scrolls and Sign Out stays reachable | **PASS 2026-11-30**, test APK from the #127 branch (`737f7905…`, local stack) on the owner's POCO X6, Android 16: the four links opened Firefox on `householdkit.app/pantryflow/privacy`, `/delete-account`, `/datenschutz` and `/konto-loeschen` (checked in the activity's intent); German at font 1.45 and density 610 with the language-save error and Retry forced through the fault proxy: Abmelden fully visible above the tab bar (content fits on this tall screen; scrolling covers smaller ones, LEGAL-03); TalkBack read both as link with the hint "Öffnet sich im Browser" (owner). Phone restored afterwards. Screenshots in ignored `.verification/legal-phone-20261130/` | Test build, not the release candidate; the release candidate gets the store install check in step 11 |
| TEST-TIMEOUT-01 | Every Node test runner stops a hung test after a per-test limit and names it in the output: `npm test` and 60 s (`scripts/test-timeouts.cjs`; `nodeTestArgs` for `npm test`, `test:isolated` sets the flag directly in `run-tests-alone.cjs`), `test:safety` 60 s, integration 120 s (separate, larger limit); Jest keeps its own 30 s | `tests/test-timeouts.test.cjs` (argument order, a deliberately hanging test fails within 10 s with its name, limit sanity, every runner passes its timeout) | Limits from the slowest Node test measured 2026-12-01 (about 14 s); the integration value is the plan default, not measured (needs the local stack) (KAN-107) |
| TEST-06 | A household change shows none of the previous household's rows on the render before the reload effect runs (`visibleItems` filter in `hooks/household-list.ts`, assessment L-01); a session restore that resolves `{ session: null, error }` settles like a rejection: not loading, `err_restore_session`, no session, and Retry recovers (L-14) (KAN-140) | `tests/pantry-state.test.cjs` (a household change hides the previous household's rows before the reload effect runs: records every render, including the one before the effect); `tests/auth.test.cjs` (a session-restore that resolves with an error settles like a rejection). Mutant M02 (`visibleItems = items`) fails the first; mutant M18 (`if (err) throw err;` removed in `retrySession`) fails the second (checked 2026-12-01) | The list hook is exercised through PantryProvider; ShoppingProvider shares the hook |

## KAN-138 coverage — no shopping prompt for an item already on the list (UX-15)

| ID | Observable outcome | Automated coverage | Limit |
| --- | --- | --- | --- |
| UX-15 | A status change to low or out offers no "Add to shopping list?" prompt when an open shopping entry already exists for the item, by pantry link or by trimmed, case-insensitive name; a completed entry does not count; while the shopping list is loading or failed, the prompt is still offered | `tests/shopping-data.test.cjs` (`hasOpenShoppingEntry`: linked, same name trimmed, completed row, other name and link, empty list); `tests/shopping-prompt.test.cjs` (no alert and no add for a linked and a same-name open row; a completed row and a loading or failed list still prompt); `tests/pantry-list-status.test.cjs` (an already-listed item changed to Out shows no alert and is announced for TalkBack); journeys `.maestro/slice-3-status.yaml` steps 1 and 5 and `.maestro/slice-2-shopping.yaml` (no prompt, no notice) | The Maestro journeys run only in the CI Android job; the add form's own duplicate message is unchanged; the prompt-path duplicate notice is now unit-only |

## KAN-139 coverage — structured Settings (UX-16, SETTINGS-HELP-01)

| ID | Observable outcome | Automated coverage | Limit |
| --- | --- | --- | --- |
| UX-16 | Settings shows the signed-in email under "Account" ("Signed in as", one wrapping text; the line is omitted without an email), then Language, Privacy, Help and Sign Out in that order; the four section titles (Account, Language, Privacy, Help) are header-role texts (`components/SettingsSection.tsx`, `components/LegalLinks.tsx`) | `tests/legal-links.test.cjs` (email shown and omitted; testID order; all four header titles); `tests/i18n-catalogue.test.cjs` (EN/DE parity) | The registration name is not shown (owner: multi-user households later); no phone check yet |
| SETTINGS-HELP-01 | "Contact support" opens exactly `mailto:contact@mwsoftworks.com?subject=PantryFlow%20beta` (link role, hint, at least 48 dp); a rejected open shows "Could not open the page."; the address `contact@mwsoftworks.com` is always shown under it as selectable text, from the same constant as the mailto; "Version 0.1.0 (2)" comes from `appVersionLabel(Constants.expoConfig)` ("0.1.0" without a build number, row omitted without a version) | `tests/legal-links.test.cjs` (mailto, failure, support address, version row); `tests/app-version.test.cjs` (three cases) | Whether a mail app handles the link is device-dependent |

## KAN-135 coverage — refresh on pull, tab focus and return to the app (UX-12)

| ID | Observable outcome | Automated coverage | Limit |
| --- | --- | --- | --- |
| UX-12 | Both lists re-read on a pull, on tab focus and when the app returns to the foreground. A pull always reads; focus and foreground skip a read when the last successful one finished less than 30 s ago. No refresh starts while a read runs or a write is pending. The rows stay visible while it runs (no full-screen spinner), a failed refresh keeps them and shows the load message above the list, and the next success clears it. A refresh that started under another household is dropped | `tests/list-provider-contract.cjs` (run for Pantry in `tests/pantry-state.test.cjs` and Shopping in `tests/shopping-state.test.cjs`: one read per pull, single flight, 30 s throttle on a fake clock, pending write, failed refresh keeps rows and sets `refreshError`, AppState `active` triggers and unmount removes the listener, household switch drops the result); `tests/pantry-search-screen.test.cjs` and `tests/shopping-screen.test.cjs` (`RefreshControl` calls `refresh('pull')`, also on the empty state's scroll container; focus calls `refresh('focus')` once; `refreshError` renders the load message); `tests/e2e-proxy.test.cjs` (`/__test/outside-write` runs one fixed fixture command, accepts POST only (405) and refuses an `Origin` header (403), answers 200 after it finished and 500 on failure; the fixture-script override counts only with `PANTRY_PROXY_PORT`); `tests/e2e-fixtures-lock.test.cjs` (the `outside-write` command sits behind the run lock); `.maestro/slice-2-shopping.yaml` (a row added outside the app via `helpers/outside-write.js` is absent, then visible after a swipe down on `shopping-list`; `verify:slice-2-shopping` expects it) | The Maestro step runs only in CI's Android job, not locally; the real AppState event and the native pull gesture are not exercised by unit tests |

## KAN-136 coverage — clear completed and put all back on the list (UX-13)

| ID | Observable outcome | Automated coverage | Limit |
| --- | --- | --- | --- |
| UX-13 | The Completed header (only while there are completed entries) offers "Put all back on the list" (`shopping-reopen-completed`, no confirmation) and "Clear completed" (`shopping-clear-completed`, asks "Clear completed items?" with Cancel / Clear first); both are buttons of at least 48 dp and are disabled while either runs. Clearing deletes only the completed entries the user saw (by id) in the caller's household; rows completed elsewhere meanwhile stay, and the list is re-read when fewer were deleted than shown. The bulk error clears on the next add or toggle and when no completed entry is left. Buttons keep their label and a busy state for TalkBack while loading. a failure keeps the rows and shows its message, an unclear outcome re-reads and shows the unconfirmed message. Putting back reopens at most one completed entry per normalized name and skips names or pantry links that are already open; a failure of one entry does not stop the others (an unclear one ends the run) and re-reads, then the error shows. Both bulk actions hold every affected id pending, so no refresh interleaves. Version 1 reactivates the existing entries; it is not a shopping history or a template function. Ticked entries never reappear automatically and clearing is never the default when a trip ends | `tests/shopping-data.test.cjs` (`deleteCompletedShoppingItems` filter, ids and returned ids, `reopenCandidates` names, spaces, case, repeated completed names, open pantry links); `tests/shopping-state.test.cjs` (optimistic removal, ids pending and no refresh during the write, failure keeps rows, unclear outcome re-reads, reopen continues after a failure); `tests/shopping-screen.test.cjs` (buttons only with completed entries, cancel deletes nothing, confirm clears, failure and unconfirmed messages, disabled while running, put-back failure); `tests/button.test.cjs` (button role, label and busy state while loading, disabled state, 48 dp minimum); `tests/integration/shopping-data.integration.ts` (two households under RLS: A's seen completed rows deleted, a completed row of A outside the ids, A's open rows and all of B's rows stay) | No Maestro step; the confirmation dialog and the 48 dp touch targets are not exercised on a device |

## KAN-146 coverage — add all Low and Out pantry items to the shopping list (UX-19)

| ID | Observable outcome | Automated coverage | Limit |
| --- | --- | --- | --- |
| UX-19 | When the pantry and shopping lists are both loaded and at least one Low or Out item can be added or put back, the Shopping tab shows "Add low and out items from your pantry" (`shopping-add-from-pantry`, at least 48 dp) above the list, also when the list is empty; it is hidden while either list is loading, failed, or showing a failed re-read of either list (`refreshError` of the shopping or the pantry list: nothing is planned from an unknown state). Tapping asks with the item names (Cancel does nothing); confirming adds new entries and puts completed ones back, one after another, with the button busy (loading) and, like put all back, clear completed and mark in stock, disabled meanwhile (one of the four bulk runs at a time), and reports each non-zero outcome (added, back on the list, already on the list, and a "Please check" group for failed items) as a count line followed by the item names, five per line and then "and N more" (KAN-172, UX-35). A duplicate answer counts as already on the list; a failed or unconfirmed write turns the result title into the error text while still listing what succeeded; an unconfirmed write also ends the run, so the remaining items are not attempted. An open entry with the same link or normalized name wins over a completed one (skip); at most one completed entry per name is put back | `tests/pantry-shopping.test.cjs` (`planRestock`: add, reactivate, skip, open wins, link before name, one reactivation per name, In Stock ignored, order kept, orphaned completed entry by name; `restockOutcome`; `restockFailure` (a caught undefined is a failure); `summaryLines`); `tests/shopping-screen.test.cjs` (visibility including stale, failed and failed-re-read lists, cancel, one write per entry, result lines, loading and disabled while running, the other three bulk controls disabled while it runs, a thrown undefined as failure, duplicate as skipped, failure and unconfirmed write as error title with the succeeded lines); `tests/integration/restock.integration.ts` (local stack: add, reactivate and skip against real rows; a same-name row added between plan and write gives one open row and a skipped outcome; an unlinked open entry skips; a completed entry whose pantry item was deleted matches by name; another household's rows are never read or changed) | The restock step runs in `.maestro/slice-2-shopping.yaml` (put back after ticking off); the add path, the result's other lines and the touch target are not exercised on a device |

## KAN-150 coverage — mark bought shopping items as In Stock in the pantry (UX-23)

| ID | Observable outcome | Automated coverage | Limit |
| --- | --- | --- | --- |
| UX-23 | While the pantry and shopping lists are both loaded and at least one completed shopping entry is linked to a Low or Out pantry item, the Completed header offers "Mark bought items as In Stock" (`shopping-mark-in-stock`, at least 48 dp) first among the completed-section actions (KAN-176, UX-39: Mark In Stock, Put all back, Clear completed), in the same wrapping row; the whole action row is hidden while a category filter is active (KAN-179, UX-42) (it wraps on a 1080-px wide screen, not three stacked rows); it is hidden while either list is loading, failed or showing a failed re-read of either list (`refreshError`) and when nothing is left to mark. Tapping asks with the item names, joined by ", " (Cancel writes nothing); confirming sets each item In Stock one after another through the pantry provider's status write (no new database function, no direct write, no add-to-list prompt), with the button busy (loading) and, like the other three bulk controls, disabled meanwhile (one bulk run at a time), and reports each non-zero outcome (marked, already In Stock, no longer in the pantry, and a "Please check" group for failed items) as a count line followed by the item names, five per line and then "and N more" (KAN-172, UX-35). Already In Stock covers a write that found the item there and a conflict that landed on In Stock; no longer in the pantry covers an item deleted elsewhere or gone from the loaded list, with no new row and no error. Any other failure or an unconfirmed write turns the result title into the error text while still listing what succeeded; an unconfirmed or uncoded failure also ends the run. Two completed entries linked to one pantry item give one write. The shopping entries stay completed; the button stays as long as a completed, linked entry points to a Low or Out item, so a whole trip can be reconciled later; without the action no pantry status changes | `tests/pantry-shopping.test.cjs` (`planMarkInStock`: completed and linked marks, open, unlinked, In Stock and missing-pantry entries ignored, one per pantry item, pantry order; `markOutcome`: done, already, missing, conflict landed In Stock, unconfirmed and other failures, a caught undefined or other falsy value as failed); `tests/shopping-screen.test.cjs` (visibility including stale, failed and failed-re-read lists and the gone button, cancel writes nothing, one write per item, result lines, loading and disabled while running, the other three bulk controls disabled while it runs, already, conflict and missing counted without an error, failure and unconfirmed write as error title with the succeeded lines and the run ending after an unclear one, entries untouched and no add prompt); `tests/i18n-catalogue.test.cjs` (the eight approved texts, EN and DE); `tests/integration/mark-in-stock.integration.ts` (local stack: bought items go In Stock and the entries stay completed; changed or deleted since the plan counts as already or missing and no row appears; a stale cached status is retried; another household's linked id is missing and its row unchanged under RLS); `.maestro/slice-2-shopping.yaml` with `verify:slice-2-shopping` (restock from the pantry, tick off, cancel and confirm the mark, pantry shows In Stock, the button is gone, the entry stays completed) | The Maestro steps run on the CI emulator only; the dialogs and the 48 dp touch targets are checked only there |

## KAN-151 coverage — cart button on each pantry row (UX-24)

| ID | Observable outcome | Automated coverage | Limit |
| --- | --- | --- | --- |
| UX-24 | While the pantry and shopping lists are both loaded, each pantry row, whatever its status, shows a cart button at its trailing edge (`pantry-item-cart-<id>`, icon only, no chip border or background, at least 48 x 48 dp, a separate TalkBack button after the status control; the row and status labels are unchanged). It is the outline cart with the label "<name>, Add to shopping list" when the item has no open entry (same link or normalized name), and the filled primary-colour cart with "<name>, On the shopping list" when it has one; it is hidden while either list is loading, failed or showing a failed re-read of either list (`refreshError`). One tap puts the item on the list by the restock rule (`planSingleRestock`, the same rule as the Shopping tab's "add all"): an open entry means nothing is written and "Already on the list" is announced; a completed entry (link preferred, then name) is put back ("Back on the list"); otherwise a new linked entry is added ("Added to the shopping list"). The pantry status is never written. The button is disabled and busy while its own request runs, so a second tap creates nothing, other rows stay usable; a duplicate answer (another phone was first, the unique open-name index) is announced as already on the list, not as an error; any other failure shows "Not added to the shopping list" with the mapped reason and the tap can be repeated | `tests/pantry-shopping.test.cjs` (`planSingleRestock`: open by link and by name, open wins over completed, completed by link before name, add, In Stock planned like Low and Out; `planRestock` Task 1 tests unchanged on the shared rule); `tests/components/pantry-item-row.test.tsx` (hidden without a state, label and icon per state, filled primary colour, separate button after status, size, no chip border or background, press reaches only the cart handler, busy and disabled state, other labels unchanged); `tests/pantry-list-status.test.cjs` (label and icon per case and status, completed entry alone is add, hidden on loading or failed lists and while either list has a failed re-read (shown again once it clears), tap adds once with its link, reactivates, skips on an open entry, never writes the status, second tap while pending, pending per item, duplicate as already on the list, failure notice for add and reactivation); `tests/i18n-catalogue.test.cjs` (the three approved texts, EN and DE); `tests/integration/cart.integration.ts` (local stack: adding or reactivating for another household's pantry item, entry or household is refused and changes nothing; two concurrent inserts of one open name leave one row and the loser reads as already on the list; a late add after a reactivation is refused by the index) | One cart tap in `.maestro/slice-2-shopping.yaml` with `verify:slice-2-shopping` (the completed linked Milk is put back, the row shows the on-list label, the status stays In Stock, the entry is open and linked in the database); it runs on the CI emulator only, and the filled icon, colour and 48 dp target are not checked on a device |

## KAN-145 coverage — Add Item keeps the form open, Done closes it (UX-18)

| ID | Observable outcome | Automated coverage | Limit |
| --- | --- | --- | --- |
| UX-18 | The Add item button saves like Return and keeps the form open: the name and any error are cleared, "Added: <name>" is shown and announced, and the name field is focused again. Category and location keep the last choice (owner decision). The secondary button reads Cancel before the first save (closes without saving) and Done after it (closes). Single-item users tap Done once more (accepted) | `tests/add-item-entry.test.cjs` (button saves, stays, clears name and error, confirms, announces, refocuses; category and location kept across two button saves; Cancel before a save closes without adding, Done after a save closes); journeys `.maestro/slice-1-1.yaml` (Milk and Milk Fridge saves, each followed by Done) | The Maestro journeys run only in the CI Android job; keyboard and focus behaviour on a device are not checked here |

## KAN-147 coverage — ask before discarding an unsaved item (UX-20)

| ID | Observable outcome | Automated coverage | Limit |
| --- | --- | --- | --- |
| UX-20 | Leaving Add Item or Edit Item with unsaved input asks "Discard this item?" / "What you entered will be lost." with Keep editing (stays, input intact) and Discard (leaves once, no second question). After Keep editing or a dismissal of the question, the question comes back on the next Back with new edits (KAN-170, UX-33; a clean form still leaves without asking). One navigation guard covers hardware Back, the header back and Cancel/Done. Add Item is dirty when the name has non-space text, or category or location differ from their values at the last successful save (the starting values before any save), so right after a save or with an empty or spaces-only name it never asks, while a save in flight still asks (the name stays until the save succeeds). Edit Item is dirty when name, category, location or status differ from the loaded item, or while its save is in flight (KAN-157: Back then asks; Keep editing waits for the save and the normal post-save exit follows; Discard leaves and the request still completes); its successful save and confirmed delete leave without asking | `tests/add-item-entry.test.cjs` (dialog texts and buttons, Keep editing, Discard once, empty and spaces-only form, clean after a save, category-only and location-only change, category change after a save, restored value is clean, save in flight asks, Keep editing during it, clean once it succeeded, guard callback from Back); `tests/edit-item-discard.test.cjs` (KAN-170: Keep editing and a dismissal after a save succeeded ask again on the next edit; unchanged, edited name, Discard, category and status changes, save and confirmed delete never ask, guard callback from Back, Back during a pending save asks, Keep editing then the post-save exit without a second question, an unchanged form with a save in flight asks, Discard leaves without cancelling the save, clean again after a failed save); `tests/i18n-catalogue.test.cjs` (EN and DE wording pinned); journeys `.maestro/slice-1-1.yaml` (Edit Item Cancel after a duplicate error answers Discard; Back during a delayed edit save answers Discard and the abandoned save still completes) and `.maestro/slice-3-entry.yaml` (field emptied before Done) | The guard is stood in for in the tests (React Navigation's prevent-remove is not run); the real hardware Back, header back and the native dialog buttons are checked only by the Maestro Discard tap in the CI Android job |

## KAN-148 coverage — status chip recognisable as a control (UX-21)

| ID | Observable outcome | Automated coverage | Limit |
| --- | --- | --- | --- |
| UX-21 | The status control on each pantry row (`pantry-item-status-<id>`) is framed by a 1 px neutral border (the muted text colour, 4.51:1 against the white card, at least 3:1) that is not a status colour and that the borderless cart button lacks; its chevron is 20 dp in the text colour and stays visible while a status change is busy (the spinner is added beside it, no longer replacing it). The control stays at least 48 x 48 dp, with the same label, role, hint, state and test ID as before, and no new text | `tests/components/pantry-item-row.test.tsx` (chevron size and text colour, chevron kept while busy, border present and not a status colour while the cart has none, border contrast against the card at least 3:1 by the WCAG formula, size and labels unchanged) | The look on a device (frame, 20 dp icon, spacing next to the cart) is not checked automatically |

## KAN-149 coverage — no keyboard over the tab bar after returning to the app (UX-22)

| ID | Observable outcome | Automated coverage | Limit |
| --- | --- | --- | --- |
| UX-22 | When the app goes to the background, the Shopping tab closes the keyboard and blurs the add field (`shopping-add-input`), so returning to the app does not bring the keyboard back over the tab bar; the typed text stays and the keyboard opens again only when the user taps the field. Only the `background` state does this: `inactive` (system dialogs) and `active` change nothing, and consecutive adds in the foreground keep the focus as before. The list's refresh on return is untouched; no new text | `tests/shopping-screen.test.cjs` (background dismisses the keyboard, blurs the field and keeps the text; inactive and active do nothing; an add in the foreground neither blurs nor dismisses; unmount removes the listener) | The real Android focus restore and keyboard are not exercised: the tests stand in for the field and AppState; checked on a phone only |

## KAN-132 coverage — the list shows as refreshing while it re-reads after an unconfirmed change (UX-11)

| ID | Observable outcome | Automated coverage | Limit |
| --- | --- | --- | --- |
| UX-11 | After a write whose answer was lost ("could not be confirmed"), the forced re-read sets the same `refreshing` state as a pull, so both lists show the `RefreshControl` indicator while it runs. The rows stay visible and `loading` stays false; a failed re-read keeps the rows and sets `refreshError` (not a full-screen error); an ordinary successful write shows no refresh; a pull finishing meanwhile does not clear the indicator; a re-read that settles after a household change or unmount sets no state. A record gone elsewhere, with no unconfirmed outcome outstanding, still re-reads with the full read and load error with Retry (CR-01). A forced re-read that supersedes a running full read also settles `loading` | `tests/pantry-status.test.cjs` and `tests/shopping-state.test.cjs` (re-read refreshing until it settles, failure keeps rows and sets `refreshError`, ordinary write not refreshing; Pantry also: pull finishing during the re-read, household change, unmount); `tests/pantry-search-screen.test.cjs` and `tests/shopping-screen.test.cjs` (`RefreshControl` `refreshing` with the rows kept; the screens bind the hook's `refreshing`, so these run against a mocked hook) | Not run on a phone; the 20 s data timeout case (KAN-127 2.4b) is covered at provider level only |

## KAN-152 coverage — Settings groups separated as cards (UX-25)

| ID | Observable outcome | Automated coverage | Limit |
| --- | --- | --- | --- |
| UX-25 | Each Settings group (Account, Language, Privacy, Help) is its own card on the screen background: the same surface colour, 1 px border, corner radius and padding as the pantry and shopping rows. The group heading sits above its card, outside it, in the shopping list's section-header style (small, muted, uppercase) and keeps the header role; the Privacy links render in the same card. Sign out stays below the cards and the screen still scrolls to it; no new texts and every existing testID is unchanged | `tests/settings-section.test.cjs` (card surface, border, radius and padding; heading before the card and outside it with header role and section-header style; testID on the outer wrapper); `tests/legal-links.test.cjs` (Privacy heading keeps the header role inside the shared section); `tests/settings-language.test.cjs` and `tests/screens.test.cjs` (Settings screen behaviour unchanged) | The card look, spacing and scrolling to Sign out at large text are not checked on a device; the Maestro flows only tap `settings-signout` |

## KAN-137 coverage — a hung sign-in refresh or sign-out ends with a message (UX-14)

| ID | Observable outcome | Automated coverage | Limit |
| --- | --- | --- | --- |
| UX-14 | Only the wait for the session before a data request (the token refresh at cold start or on resume) ends after the 20 s data timeout; the request that follows keeps its own 20 s timeout, one per page of a paginated read, so a slow but working connection still loads. A list read whose session wait runs out ends in the existing load error (`err_load_items` / `err_load_shopping`) with Try again, and starts no page request; the household lookup ends as the lists' load error; Try again waits on the same single-flighted refresh and starts no new one. A sign-out that never answers ends after 20 s with `err_signout` and the Sign Out button is usable again; there is no local-only sign-out. The refresh request itself stays excluded from request timeouts. A session that arrives after the timeout is not applied by the restore call itself (in the app a late session still arrives through `onAuthStateChange`, `INITIAL_SESSION` or `TOKEN_REFRESHED`). The cold-start session restore ends the same way after 20 s, in the existing restore error (`err_restore_session`) with Retry | `tests/session-wait-timeout.test.cjs` (the real auth provider: a hung cold-start restore ends in the restore error at 20 s, a quick one is unaffected, a late answer of the restore call is ignored until Retry, with the auth-state listener stubbed; Pantry and Shopping providers on the real read side and data layer: error exactly at 20 s and not before, no page request after a timed-out wait even when the session arrives late, Retry waits again and loads, a quick session with a 19 s request and with two 15 s pages still loads; the household lookup ends as `household_unavailable`, sends no request meanwhile and re-looks on retry; the real supabase client with a session restore that never answers sends no request and the wait ends as an AbortError; `boundedWait` passes answers and failures through; the real settings screen shows `err_signout` and the button leaves its loading state, and a second press signs out; the real auth provider still clears the session when a sign-out finishes after the screen gave up) | Fake timers stand in for the 20 s; the real hung token refresh on a phone is not exercised. Writes that wait for the session are bounded since KAN-161 (UX-32). Pages 2+ wait for the session unbounded (the session is loaded by then). On a truly hung socket Retry waits on the same refresh and fails every 20 s until the app restarts. After a late sign-out the provider's session is cleared; the redirect for a signed-out user is covered by the `AuthGate` test in `tests/screens.test.cjs`, not combined with this path |

## KAN-157 coverage — Shopping tab when the pantry failed to refresh (UX-29, part 1)

| ID | Observable outcome | Automated coverage | Limit |
| --- | --- | --- | --- |
| UX-29 (Shopping tab part) | Pull-to-refresh and focusing the Shopping tab also re-read the pantry list through the pantry provider's existing `refresh(reason)` (`pull`, `focus`; a pantry whose first load failed has nothing to refresh yet, so its existing `retry` runs instead), so "add from pantry" and "mark bought items as In Stock" return without a visit to the Pantry tab. While the pantry read has failed (`error` or `refreshError`) one line, `shopping-pantry-unavailable`, says "Your pantry couldn't be loaded, so adding from it is unavailable. Pull down to try again." (DE in the catalogue); it sits in an always-mounted polite live region like the other inline messages, so it should be announced once when it appears (unverified until the phone pass). It is absent while the pantry is only loading, when the pantry is fine and when the shopping list itself failed (its own error screen). The list's pull spinner still reflects only the shopping read | `tests/shopping-screen.test.cjs` (line and hidden buttons for a failed pantry re-read and a failed pantry load; absent while loading, when fine and on a shopping error; the line appears inside the already-mounted live region, no live region on the text; a pull re-reads both lists; focus re-reads the pantry; a pull after a failed first pantry load retries it; the buttons return after a good read); `tests/i18n-catalogue.test.cjs` (`shopping_pantry_unavailable`, EN and DE) | No phone check: the real pull and TalkBack speech are not run here. The Edit Item part of UX-29 is covered separately |

## KAN-97 coverage — first-use experience (UX-07, first-use part; package F1 task 4)

| ID | Observable outcome | Automated coverage | Limit |
| --- | --- | --- | --- |
| FIRST-USE-01 | The sign-in title is "Sign in" / "Anmelden". While Sign In is disabled, `auth_login_hint` shows below it and is the button's `accessibilityHint`; the hint disappears once email and password are filled and returns if one is cleared. The visible hint is hidden from TalkBack and VoiceOver so the text is spoken once, with the button. Registration does the same with `auth_register_hint` for Create Account | `tests/first-use.test.cjs` (hint present/absent with the button state, `accessibilityHint` on the button, visible copy hidden, title text; real `Button` passes the hint to its pressable) | Spoken output is device-only (TalkBack and VoiceOver reading the hint once is not asserted by any automated test) |
| FIRST-USE-02 | On sign-in the resend link is in its own row after the prompt `auth_resend_prompt`, not in the "Create one" row; the link keeps testID `login-resend-confirmation` with a 48 dp minimum height; prompt and link wrap at the largest font scale | `tests/first-use.test.cjs` (separate row, prompt before link, testID, `minHeight` 48, `flexWrap`) | Wrapping and clipping at the largest font scale in EN and DE are device-only |
| FIRST-USE-03 | Registration shows `auth_name_hint` under the Name field only (the `Input` `hint` is read once as its own element) | `tests/first-use.test.cjs` (hint prop on Name only; `Input` renders it after the field and before the error) | Device-only: TalkBack reading order and clipping |
| FIRST-USE-04 | The empty pantry keeps its title, shows the new subtitle and a second, secondary button (`empty-state-secondary`, "Go to shopping list") that switches to the Shopping tab; the Add Item button is unchanged | `tests/first-use.test.cjs` (`EmptyState` optional secondary button, testID, press); `tests/screens.test.cjs` (pantry passes the new texts and navigates to `/(tabs)/shopping`) | No Maestro flow asserts the changed texts; the tab switch on a device is not automated |
| FIRST-USE-05 | Add Item shows `item_optional_hint` once, directly under the Category label; Edit Item does not | `tests/form-spacing.test.cjs` (one hint, position after the Category label, absent on edit) | Layout and clipping on a device are not automated |
| FIRST-USE-06 | The approved EN and DE texts for these keys are pinned verbatim | `tests/first-use.test.cjs` (values in both catalogues); `tests/i18n-catalogue.test.cjs` and `tests/i18n-encoding.test.cjs` (key parity and encoding for all keys) | Wording review is owner-approved (2026-12-02), not tested for tone |

## KAN-120 coverage — form spacing, wrapping chips and the compact Shopping add label (UX-06B; package F1)

| ID | Observable outcome | Automated coverage | Limit |
| --- | --- | --- | --- |
| UX-06B-01 | Form spacing follows the convention in `docs/quality/2026-11-19-form-layout-evaluation.md` section 3, per role (labels, chip groups, hint, error, Delete, confirm-email, callback) | `tests/form-spacing.test.cjs` (dp values asserted per screen) | Computed styles only; how it looks on a device is not asserted |
| UX-06B-02 | Category and location chips wrap in a plain row (`flexWrap`, gap 8, 48 dp minimum height) instead of scrolling; all options render; radio semantics kept | `tests/form-spacing.test.cjs` (12-option group, no ScrollView); `tests/keyboard-contract.test.cjs` (form ScrollViews carry `'handled'`) | Wrapping depends on screen width and font scale. Not done (skipped, not passed): Maestro at 1080x2400; largest font scale in German for wrapped chips; TalkBack. Maestro slice-1-1 scrolls to Delete because wrapped chips push it below the fold on 1080x1920 |
| UX-06B-03 | The Shopping add button uses a body-size (`compact`) label; height and the default label stay | `tests/form-spacing.test.cjs` (`Button` compact vs default, 48 dp minimum) | Look at the largest font scale in German not checked on a device (skipped) |

## KAN-156 coverage — chips ordered by usage (UX-28; package F1)

| ID | Observable outcome | Automated coverage | Limit |
| --- | --- | --- | --- |
| UX-28 | Category and location chips are ordered by how often the household uses each option, most used first; ties and no data keep the fixed order; "other" is last; unknown stored values are ignored. Ruling F1-2: the order is computed from the items loaded when the form opens; a cold open (items not yet loaded) keeps the fixed order for that form session and does not reorder under the user's finger | `tests/chip-order.test.cjs` (`orderByUsage`); `tests/add-item-entry.test.cjs` and `tests/unknown-values.test.cjs` (forms use the order) | The cold-open ruling is asserted at form level only; no device check. Not done (skipped, not passed): Maestro at 1080x2400; largest font scale in German for wrapped chips; TalkBack |

## KAN-130 coverage — brand header on sign-in and registration (package F1)

| ID | Observable outcome | Automated coverage | Limit |
| --- | --- | --- | --- |
| BRAND-HEADER-01 | Sign-in and registration show the logo, "PantryFlow" as real text (a single TalkBack header) and the tagline `brand_tagline`, inside the form container above the title. The logo is decorative (`accessible=false`, `importantForAccessibility='no-hide-descendants'`, `accessibilityElementsHidden`) | `tests/brand-header.test.cjs` (logo size, texts, hidden-logo props, header position on both screens, tagline in EN and DE) | Not done (skipped, not passed): Maestro at 1080x2400; largest font scale in German for the header, tagline, hints and resend row. TalkBack on the owner's phone (0.1.2 (4) from Google Play, German, 2026-12-03): the owner reported every step of the checklist as expected: "PantryFlow" read as a heading, the tagline and the visible sign-in hint read, the logo not read, Anmelden read as a disabled button with empty fields. The owner did not report the button's spoken hint separately; the visible hint is read either way, so the fallback is not needed. Create Account not checked |
| BRAND-HEADER-02 | The logo asset `assets/brand/in-app/pantryflow-logo.png` is the approved file: SHA-256 `ca203ea07f08afeb73a857570ae83158a67e61e5e06731857de9f4d83ec146db`, 1024 x 1024 RGBA, listed with its provenance in `pantry-flow/assets/brand/README.md` | `tests/brand-header.test.cjs` (the pinned constant, the README row, PNG size and colour type) | Provenance is documented, not machine-verified |

## KAN-171 coverage — "Still saving…" hint during long writes (UX-34; package F2)

| ID | Observable outcome | Automated coverage | Limit |
| --- | --- | --- | --- |
| UX-34-A | A save that is still running after 5 s (`STILL_SAVING_DELAY_MS`) shows `still_saving_hint` ("Still saving…" / "Wird noch gespeichert …", approved 2026-12-02) in the muted hint style; nothing shows before 5 s; it disappears at once when the save ends by success, failure or an unconfirmed outcome (all end `busy`). It claims nothing about the outcome; the existing success, error and "could not be confirmed" messages are unchanged | `tests/still-saving.test.cjs` (`useStillSaving`: false at 4999 ms, true at 5000 ms, false at once when busy ends, a new save starts from zero, no hint for a save under 5 s, timer cleared on unmount; EN/DE texts pinned; hint style and muted colour); `tests/components/shopping-still-saving.test.tsx` (Shopping add bar: hidden at 4999 ms, shown at 5000 ms, gone on success, failure and an unconfirmed outcome); `tests/i18n-catalogue.test.cjs`, `tests/i18n-encoding.test.cjs` (same keys in EN and DE, no mojibake) | Timers are faked; no real 5 s wait. Maestro `.maestro/slice-1-1.yaml` with the 12 s Edit Item hold passed at 1080x1920 and 1080x2400 (2026-12-02, (APK from b82a4af, run on e57f62b)). Emulator at font scale 2.0 in German (controller, 2026-12-02): during a held save the hint sits above the footer without clipping and is gone when the save ends. Not done: the largest font scale in English; TalkBack hears the hint once |
| UX-34-B | Placement: Add Item, Edit Item and the shopping item screen show the hint directly above the form footer (outside it, so the footer layout and stacking are unchanged), testIDs `add-item-still-saving`, `edit-item-still-saving`, `shopping-item-still-saving`, driven by the screen's save `busy`; Edit Item uses `busy && !prompting` (while the shopping prompt is open the item is already saved). The Shopping tab shows `shopping-add-still-saving` under the add bar (add `busy`) and `shopping-bulk-still-saving` (`bulkBusy`) in one place at a time: a restock started from Add from pantry, or any bulk run with nothing completed, shows it under Add from pantry; mark in stock, clear completed and put back show it in the completed header (`shopping-section-completed-header`); never both, so it is announced once | `tests/still-saving.test.cjs` (each screen: hint wired to the right busy state, Edit Item off while prompting, hint is the sibling directly before the footer and not inside it); `tests/components/shopping-still-saving.test.tsx` (add bar and bulk hint, separate, announced once; a restock with completed entries shows it under Add from pantry and not in the header; a restock with nothing completed shows it under Add from pantry; a mark run shows it in the header) | The form screens are checked with the footer and chips stubbed; the real layout above the keyboard is a device check. Not done (pending, controller): phone run with the hint visible above the footer and the keyboard open |
| UX-34-C | Accessibility: the hint is announced once each time it appears (`announce()`, Android) and its Text is not a live region, so it is not spoken twice; touch targets are unchanged (the hint is not interactive) | `tests/still-saving.test.cjs` (one announcement per appearance, none on re-render, second one on the next appearance; no `accessibilityLiveRegion`/role); `tests/components/shopping-still-saving.test.tsx` (one announcement for the add bar and for the bulk hint) | iOS announces nothing by design (VoiceOver not checked). Not done (pending, controller): TalkBack on the phone |

## KAN-161 coverage — a time limit on the session wait before writes (UX-32; package F2)

| ID | Observable outcome | Automated coverage | Limit |
| --- | --- | --- | --- |
| UX-32 | A write whose wait for the session does not end within 20 s (`awaitSessionBeforeWrite`) fails as a confirmed "not sent" (coded `PF_SESSION_WAIT_TIMEOUT`, no request made, the per-item lock released), so the screen leaves its busy state with its existing error text for a failed write (no unconfirmed message, no forced re-read). Covers the pantry status write, the pantry add, update and delete writes, and the shopping insert, update, delete and clear-completed writes. The restock, reopen-all and mark runs end at the first timeout (one wait, not one per item) and count it as failed | `tests/session-wait-timeout.test.cjs` (each write path rejects at 20 s with no request and maps to its existing error key; a quick session makes one request; a retry after a timeout makes one insert; bulk runs stop at the first timeout); `tests/pantry-shopping.test.cjs` (`endsMarkRun` ends the mark run on the timeout); `tests/pantry-list-status.test.cjs` (a timed-out status change shows the existing status error); `tests/shopping-screen.test.cjs` (the restock, mark, clear and put-back runs end at the first timeout with their existing errors) | Fake timers stand in for the 20 s. Only the first session wait of a write is bounded: a status write's follow-up read or retry still goes through supabase-js's internal session wait, which is not bounded (the same residual as pages 2+ of a read, UX-14). Maestro passed at 1080x1920 and 1080x2400 (2026-12-02, (APK from b82a4af, run on e57f62b)). Not done: the largest font scale in EN and DE; TalkBack |

## KAN-160 coverage — a failed shopping add reaches the user after leaving the screen (UX-31; package F2)

| ID | Observable outcome | Automated coverage | Limit |
| --- | --- | --- | --- |
| UX-31 | Once Add was tapped in the low/out prompt and the add started, a failure shows one notice (`shopping_prompt_failed_title`, the item's name, a new line, then the error text) even if the Edit Item screen closed or lost focus, or the status was changed from the Pantry list and the user switched tab. A successful add after leaving stays silent. No notice after a sign-out, other account or household change (`scopeCheck` of the shopping provider, which stays false when the household changes and back). An Add answered after the screen closed, before the add started, still adds nothing | `tests/edit-item-prompt.test.cjs` (failed add after the screen closed or lost focus: one notice naming the item; success silent; scope ended gives no notice; each asserts the add started); `tests/shopping-prompt.test.cjs`; `tests/pantry-list-status.test.cjs` (pantry list status change, tab switch, failure notice, which since KAN-173 names the item); `tests/shopping-scope-check.test.cjs` (real ShoppingProvider: unchanged, household change and back, new checker after the change, unmount, identity change) | The native dialog is stood in for in the tests. Emulator with the fault proxy holding writes, font scale 2.0 in German (controller, 2026-12-02): after Add and Back, the notice appeared over the pantry list with the item name above the existing error text; its title then was "Nicht zur Einkaufsliste hinzugefügt", cut off after two lines at this font scale; KAN-174 (UX-37, package G) shortened the German title to "Nicht hinzugefügt"; with writes held the cart button shows "Hinzufügen nicht bestätigt" after 20 s at font scale 2.0 (see UX-37). Full Maestro suite 10/10 passed at 1080x1920 (APK from 0bcbe13, flows at 01b4feb) and 1080x2400 (APK from 0bcbe13, flows at 6dd2c9e), 2026-12-02. Not done: the German coded-failure title "Nicht hinzugefügt" on a device (the proxy produces no coded failure); the largest font scale in English; TalkBack |

## KAN-170 coverage — ask again after Keep editing (UX-33; package F2)

| ID | Observable outcome | Automated coverage | Limit |
| --- | --- | --- | --- |
| UX-33 | After Keep editing, or a dismissal of the "Discard this item?" question, the screen is no longer leaving: the next Back with new edits asks again, and Discard still leaves once. A clean form (the saved values) leaves without asking | `tests/edit-item-discard.test.cjs` (Keep editing after a save succeeded, then a new edit and Back asks again and Discard leaves once; a dismissal asks again; the KAN-147 and KAN-157 tests unchanged) | The guard is stood in for in the tests (see UX-20). Maestro passed at 1080x1920 and 1080x2400 (2026-12-02, (APK from b82a4af, run on e57f62b)). Not done: the largest font scale in EN and DE; TalkBack |

## KAN-172 coverage — item names in the bulk-action result dialogs (UX-35; package F2)

| ID | Observable outcome | Automated coverage | Limit |
| --- | --- | --- | --- |
| UX-35 | The Add from pantry and Mark as In Stock result dialogs list, under each non-zero count line, the item names in run order, five per line and then "and N more" (`result_names_more`, EN and DE); failed items sit in a "Please check" group (`shopping_result_check`, also for an unconfirmed write); items a run did not reach after an early end are not listed. Titles and the Done button are unchanged; since KAN-176 (UX-39) a clean Mark as In Stock result also offers Clear completed beside Done | `tests/pantry-shopping.test.cjs` (`summaryLines`: names under the right label, six names give five plus "and 1 more", empty groups left out); `tests/shopping-screen.test.cjs` (restock and mark dialogs with names, failed and unconfirmed items under the check label); `tests/i18n-catalogue.test.cjs` (EN and DE values); `.maestro/slice-2-shopping.yaml` (text assertions adjusted) | The Maestro steps run on the CI emulator only. Full Maestro suite 10/10 passed at 1080x1920 (APK from 0bcbe13, flows at 01b4feb) and 1080x2400 (APK from 0bcbe13, flows at 6dd2c9e), 2026-12-02. Emulator at font scale 2.0 in German (controller, 2026-12-02): a restock of 7 items shows "Hinzugefügt: 7", five names and "und 2 weitere" without clipping. Not done: TalkBack |

## Package G coverage — categories, shopping category and note, filters, row remove, finishing the trip (package G)

Maestro `.maestro/slice-3-categories.yaml` (seed and verify `slice-3-categories`) passed in the full Maestro suite (10/10) at 1080x1920 and 1080x2400 on 2026-12-02 (APK from 0bcbe13), and again after the FilterChips fix ba61938 (APK rebuilt from ba61938) at both sizes. Device checks that are not done are named per row (skipped, not passed).

## KAN-155 coverage — three new categories, migration 00006 (Jira DATA-03; package G)

| ID | Observable outcome | Automated coverage | Limit |
| --- | --- | --- | --- |
| DATA-03A | (Jira DATA-03, KAN-155) Pantry items accept the categories `meat_deli`, `ready_meals` and `bakery` besides the twelve before (15 values, fixed order `dairy, meat_deli, protein, produce, bakery, grains, canned, frozen, ready_meals, beverages, snacks, condiments, cleaning, personal, other`); the CHECK `pantry_items_category_valid` is replaced and still rejects any other value (`bread`). Shopping entries get a nullable `category` (same 15 values, CHECK `shopping_category_valid`) and `note` (1 to 80 characters, not blank, CHECK `shopping_note_valid`) with column-level INSERT and UPDATE grants for `authenticated`. The migration is additive and uses core functions only (hosted `db push` has no extensions on its search path). The EN and DE texts of the three categories are the approved wording | pgTAP `supabase/tests/database/slice_1_1.test.sql` (plan 25: bakery, meat_deli and ready_meals accepted, `bread` refused); `supabase/tests/database/shopping.test.sql` (plan 74: category null and the values accepted, `bread` refused on insert and update, note null, empty, blank and 81 characters, 80 multibyte code points accepted and 81 refused (counted in code points, not bytes), column privileges, a foreign household's note update changes nothing); `tests/i18n-catalogue.test.cjs` (approved texts and the pinned 15-value order); `tests/shopping-data.test.cjs` (parsing, note validation, insert and one-request details update); `tests/integration/shopping-data.integration.ts` (local stack, two households); `tests/unknown-values.test.cjs` and `tests/components/pantry-item-unknown.test.tsx` (the unknown value in these tests is now `spices`) | The pgTAP and integration tests run on the local stack only (`npm run test:db`, `test:integration`), not in `test:fast`. Not done: the hosted push of 00006 (after the merge, owner present; KAN-155 is Fertig only after it). Device 2026-12-02: slice-1-1 with the longer chip list passed in the full Maestro suite at 1080x1920 and 1080x2400; at font scale 2.0 in EN and DE the shopping item screen shows all 15 category chips wrapping without clipping (German incl. "Brot & Backwaren", "Fleisch & Wurst") and the footer stacks in German |

## KAN-153 coverage — shopping category and filter (UX-26; package G)

| ID | Observable outcome | Automated coverage | Limit |
| --- | --- | --- | --- |
| UX-26-A | A free shopping entry has a category, set on the shopping item screen with the 15 chips (most used by open entries first, "other" last; no chips for an entry linked to a pantry item); a name-only change keeps the stored category; a linked entry shows its pantry item's current category while the item is loaded and its stored copy otherwise; an unknown value shows as Other | `tests/shopping-edit.test.cjs` (15 chips in usage order, stored category kept, linked entry without chips and its copy kept); `tests/shopping-category.test.cjs` (linked follows pantry, unloaded uses the copy, free uses its copy, unknown is other); `tests/shopping-data.test.cjs` (completing and reopening send only `is_checked`) | Component level. Not done: largest font scale in EN and DE; TalkBack |
| UX-26-B | The Shopping tab shows a filter row (All and the categories present, in category order) when at least two categories are present; the shared `FilterChips` is one horizontally scrolling row of 48 dp radio chips named for screen readers, and the row starts at its beginning and scrolls only when the selection changes and the new chip is not fully visible (by the minimal amount; the first option scrolls back to the start), never on mount or on a layout pass, with a small top margin under the field above (fixed after the emulator check 2026-12-02: at font scale 2.0 the row opened and re-jumped scrolled to the selected chip). A category filters both sections; ticking off under a filter keeps the entry in Completed; a category that is no longer present resets to All; a household change resets to All; each change announces the visible count once (nothing when the list empties under a filter); a free add under a filter is stored with that category | `tests/filter-chips.test.cjs` (radio group, 48 dp, no scroll on mount, layout or re-render, none for a fully visible chip, minimal scroll to the right or left, back to the start for the first option, none for a toggle, EN and DE texts); `tests/shopping-screen.test.cjs` (row visibility, linked entry filed under its pantry category, both sections, tick under a filter, reset when absent and on household change, count announcement once, nothing when emptied, the add under a filter) | Device 2026-12-02: `.maestro/slice-3-categories.yaml` steps 1 and 2 passed at 1080x1920 and 1080x2400 (also after ba61938); at font scale 2.0 in EN and DE the shopping list shows only Dairy entries under the Dairy filter. TalkBack on the owner's phone (0.1.2 (4) from Google Play, German, 2026-12-03): the owner reported every step of the checklist as expected: the filter row reads All and the categories as radio buttons in the group "Nach Kategorie filtern", and a choice reads the count once |

## KAN-159 coverage — a note on shopping entries (UX-30; package G)

| ID | Observable outcome | Automated coverage | Limit |
| --- | --- | --- | --- |
| UX-30 | The shopping item screen has a Note field (label "Note" / "Notiz", placeholder "e.g. 250 g" / "z. B. 250 g", at most 80 characters); a blank note is saved as none, the note input stops at 80 characters (`maxLength`), and an 81-character note that gets past it is refused by `validateShoppingNote` with `PF_INVALID_SHOPPING` and sends no request; the saved note shows under the name in one muted line and is part of the row's TalkBack name; a row without a note is unchanged; completing and reopening keep the note | `tests/shopping-edit.test.cjs` (field label and placeholder, stored note shown, whitespace saved as null, the input's `maxLength` is 80, `validateShoppingNote` throws on 81); `tests/shopping-state.test.cjs` (`updateDetails` refuses an 81 code point note with `PF_INVALID_SHOPPING` and sends no request, accepts 80); `tests/shopping-item.test.cjs` (note line and TalkBack name, no note line without a note); `tests/shopping-data.test.cjs` (validation, trim, code points, completing and reopening send only `is_checked`); `tests/i18n-catalogue.test.cjs` (approved wording) | Device 2026-12-02: Maestro step 1 (note under the name) passed at both sizes; at font scale 2.0 in EN and DE the item screen shows the note field and the shopping list shows the note under the name (one line, ellipsis) with the remove button beside it. TalkBack on the owner's phone (0.1.2 (4) from Google Play, German, 2026-12-03): the owner reported every step of the checklist as expected: the Note field reads "Notiz" with the hint "z. B. 250 g", and the row reads "<name>, <note>" |

## KAN-93 and KAN-154 coverage — pantry filters (UX-03, UX-27; package G)

| ID | Observable outcome | Automated coverage | Limit |
| --- | --- | --- | --- |
| UX-03 / UX-27 | Under the search field the pantry shows one filter row: a "Low or out" toggle, a "Not on the list" toggle (hidden while the shopping list is loading, failed or failing to refresh) and All plus the categories present (when at least two); all combine with the search text and keep the newest-first order (no sort option, decision D-G-5, which closes the KAN-93 evaluation). A filter with no result shows its own state with "Show all", which clears the query and every filter; a query alone keeps the existing no-match state. Filters reset on a household change and when the pantry empties; a status change under "Low or out" removes the row without a crash; the filters never write; the count is announced once per change and nothing when everything is cleared (a hidden "Not on the list" is no filter) | `tests/pantry-search.test.cjs` (`filterPantryItems`: Low or out, with a category, not on the list, `onList` not consulted otherwise, search and category, unknown category as Other, the same array when no condition); `tests/pantry-search-screen.test.cjs` (filter row and group name, toggles, category chips and reset, not on the list hidden on a failed list, Show all, query-only no-match, resets, status change under the filter, announcements once, no writes); `tests/filter-chips.test.cjs` (checkbox toggles of 48 dp before the options; the row does not scroll at mount, on layout or on a toggle, so the toggles stay visible) | Device 2026-12-02: `.maestro/slice-3-categories.yaml` step 4 passed at both sizes (also after ba61938); `slice-3-search` passed too (it hides the keyboard before checking all rows after Clear search, 01b4feb, because the filter row moves the list down). At font scale 2.0, 1080x2400, EN and DE (APK from ba61938) the filter row starts at its beginning and stays put after a toggle tap, a gap separates it from the search field, and "Low or out" filters to Milk (device finding, emulator check 2026-12-02, font scale 2.0: the row opened scrolled to "All", hid both toggles, and jumped back after tapping "Low or out", and touched the search field. Fixed after the emulator check: no scroll on mount or layout, minimal scroll on a selection change, `spacing.sm` top margin; re-checked on the device with ba61938, see above). TalkBack on the owner's phone (0.1.2 (4) from Google Play, German, 2026-12-03): the owner reported every step of the checklist as expected: "Knapp oder leer" and "Nicht auf der Liste" read as checkboxes with their state, All and the categories as radio buttons, the group as "Vorrat filtern"; toggling and choosing a category read the count once |

## KAN-175 coverage — remove an entry from its row (UX-38; package G)

| ID | Observable outcome | Automated coverage | Limit |
| --- | --- | --- | --- |
| UX-38 | Each open and completed shopping row has a trailing remove button (`shopping-remove-<id>`, 48 dp, TalkBack name "<name>, Remove") that asks "Remove item?" first: Cancel keeps the entry, Remove deletes it once (a double tap sends one delete; the row is pending meanwhile). A fast double tap on the remove button opens one prompt; Cancel, Remove and a dismiss each release it. No prompt while the entry's toggle is pending, and a confirmed prompt deletes nothing if a toggle started meanwhile. A coded failure shows the inline error naming the entry; an unconfirmed delete shows the could-not-be-confirmed message; removing a linked entry does not write the pantry item. The name keeps two lines beside the button | `tests/shopping-item.test.cjs` (button on open and completed rows, 48 dp, name, no button without `onRemove`, disabled and busy states, two-line name); `tests/shopping-screen.test.cjs` (cancel keeps, confirm deletes once, double tap, one prompt on a fast double tap and released again by Cancel, Remove and dismiss, toggle pending, stale confirm, coded failure, unconfirmed, no pantry write) | Device 2026-12-02: `.maestro/slice-3-categories.yaml` step 3 (cancel, then confirm) passed at both sizes; `slice-2-shopping` reaches Remove on the shopping item screen by swiping inside the form's scrollable band (6dd2c9e); at font scale 2.0 in EN and DE the row shows the name with the remove button beside it. TalkBack on the owner's phone (0.1.2 (4) from Google Play, German, 2026-12-03): the owner reported every step of the checklist as expected: the button reads "<name>, Entfernen", and its question offers Abbrechen and Entfernen (Abbrechen kept the entry) |

## KAN-173 coverage — the cart notice names the item (UX-36; package G)

| ID | Observable outcome | Automated coverage | Limit |
| --- | --- | --- | --- |
| UX-36 | When the add from a pantry row's cart fails, the notice shows the item's name on its own line above the error text, as the prompt's notice already did (UX-31) | `tests/pantry-list-status.test.cjs` (cart failure notices carry `Milk`, a new line and the error key; an unconfirmed cart add names the item) | The native dialog is stood in for. Device 2026-12-02 (font scale 2.0, 1080x2400, EN and DE, APK from ba61938, writes held): the cart notice shows the item name above the message. Not done: TalkBack |

## KAN-174 coverage — titles of a failed or unconfirmed shopping add (UX-37; package G)

| ID | Observable outcome | Automated coverage | Limit |
| --- | --- | --- | --- |
| UX-37 | A failed add keeps the title `shopping_prompt_failed_title` (EN "Not added to the shopping list", DE now "Nicht hinzugefügt", was "Nicht zur Einkaufsliste hinzugefügt"); an unconfirmed add (answer lost) gets its own title `shopping_add_unconfirmed_title` ("Add not confirmed" / "Hinzufügen nicht bestätigt") with the item name and the existing message "The change could not be confirmed...", from the low/out prompt and from the cart | `tests/shopping-prompt.test.cjs` (an unconfirmed add gets the unconfirmed title with the name and message); `tests/pantry-list-status.test.cjs` (the cart: unconfirmed title and name); `tests/i18n-catalogue.test.cjs` (the approved EN and DE titles) | Device 2026-12-02 (font scale 2.0, 1080x2400, EN and DE, APK from ba61938, fault proxy holding writes): the cart button shows after 20 s the title "Add not confirmed" / "Hinzufügen nicht bestätigt" with the item name above the message (KAN-173, KAN-174). Not done: TalkBack; the German coded-failure title "Nicht hinzugefügt" on a device (the proxy produces no coded failure) |

## KAN-176 coverage — finish the trip from the In Stock result (UX-39; package G)

| ID | Observable outcome | Automated coverage | Limit |
| --- | --- | --- | --- |
| UX-39 | After a clean Mark In Stock run the result dialog offers Clear completed beside Done; it clears exactly the completed entries shown when the run started (not ones completed meanwhile) and reports a failure through the bulk error. A run with a failed item or one that ended early offers only Done. The Completed header puts Mark In Stock first, then Put all back, then Clear completed | `tests/shopping-screen.test.cjs` (clean run offers both buttons and clears the entries shown at the start; a failed clear reaches the bulk error; a failed item and an early end offer only Done; header order); `tests/shopping-state.test.cjs` (`clearCompleted(ids)` deletes only the given ids that are still completed and visible; ids not given and entries re-opened meanwhile stay) | `.maestro/slice-2-shopping.yaml` was adapted (in a native alert with two buttons Clear completed is the positive button `android:id/button1` and Done the negative `android:id/button2`); passed in the full Maestro suite at 1080x1920 and 1080x2400 on 2026-12-02 (APK from 0bcbe13). Not done: the dialog at font scale 2.0 in EN and DE; TalkBack |

## KAN-179 coverage — bulk actions hidden under a category filter (UX-42, option C; package G)

| ID | Observable outcome | Automated coverage | Limit |
| --- | --- | --- | --- |
| UX-42 | While a category filter other than All is active, the Completed header shows no Mark In Stock, Put all back or Clear completed button, so no bulk action can touch entries the filter hides; the completed entries stay listed; All shows the buttons again | `tests/shopping-screen.test.cjs` (buttons hidden under a filter, entries stay, back with All) | Device 2026-12-02: `.maestro/slice-3-categories.yaml` step 2 (buttons gone under Bakery, back with All) passed at both sizes (also after ba61938) |

## KAN-177 coverage — the Pantry list starts at the top (UX-40; package G)

| ID | Observable outcome | Automated coverage | Limit |
| --- | --- | --- | --- |
| UX-40 | Entering the Pantry tab from another tab scrolls the list to the top; pressing the active Pantry tab scrolls it to the top once; returning from Edit Item or Add Item (no tab press) keeps the position (D-G-7; Android back from another tab is no tab press and keeps it too); the tab listeners are removed on unmount | `tests/pantry-search-screen.test.cjs` (tab entered from another tab, active tab pressed, return from a pushed screen keeps the position: the stub re-fires the screen's focus effects on the return, so a scroll on every focus would fail it; listeners removed); `tests/pantry-list-status.test.cjs` and `tests/screens.test.cjs` (their router stubs gain the navigation hooks, no behavior asserted) | The tab navigator is stood in for. Device 2026-12-02: `.maestro/slice-3-categories.yaml` step 5 on a 15-row list (scroll down, Shopping, Pantry, first item visible) passed at 1080x1920 and 1080x2400. Not done: entering Pantry by Android back keeps the position (ruling G-7, documented) |

## Package H1 coverage — password recovery, local part (KAN-54, KAN-55, KAN-182, KAN-183)

Specification: [password recovery and session spec](../planning/2026-11-19-password-recovery-session-spec.md); plan: [package H1](../planning/2026-12-03-package-h1-plan.md).
H1 is local only: Auth v2.198.0 with Mailpit, the fault proxy and the Android emulator. Hosted evidence, real mail and the phone pass belong to H2.
"Device" cells read "pending, controller" until the controller's full-suite run at 1080x1920 and 1080x2400 and the phone pass are recorded in README.md.

## KAN-54 coverage — recovery lib, auth lock, credential marker, FinalSignOut (package H1)

No P rows: the password-policy rows P08 to P17 belong to the reset screen and `NewPasswordField` (KAN-55, package H1 task 5); KAN-54 is the lib, the lock, the marker and FinalSignOut.

| ID | Observable outcome | Automated coverage | Limit |
| --- | --- | --- | --- |
| R01 | Known and unknown addresses both show "sent"; Mailpit gets mail only for the known one | `tests/integration/password-recovery.integration.ts` (R01) | Local Auth |
| R02 | 200 and 429 are "sent"; network error and 5xx are "failed"; the request is aborted by the form timeout; an invalid address sends nothing | `tests/password-recovery.test.cjs` | The screen-side cooldown is KAN-55 |
| R02 cooldown (KAN-196 F2) | A sent request (200 or 429) stores a device-wide cooldown (`pf.auth.reset_cooldown_until`, 60 s); a request inside it sends nothing and returns `cooldown`. A failed request stores none; an ended or unreadable value is ignored; a value more than one cooldown away (clock set back) is capped to one cooldown from now and stored again (branch review N1) | `tests/password-recovery.test.cjs` (KAN-196 F2); `password-recovery.integration.ts` (TQ-1: request, restart, refused resend, foreground resolve, then the first link exchanges; removing the cooldown check fails it, checked 2026-12-04) | Why: a 429 makes auth-js 2.119.0 delete the shared PKCE verifier key, so the first email's link could no longer be exchanged. Residual: a 429 the cooldown does not cover (hourly email cap, a hosted per-user interval over 60 s, a kill between the answer and the write) still strands the earlier link and shows `sent` (spec NeutralSent). After the cooldown, a second accepted request replaces the first link by design (FV-A3) |
| R04 / R05 | Foreign, malformed, used and expired codes create no session; a signup code at the reset route is never a recovery | `password-recovery.integration.ts` (R04/R05, R04 expired); `tests/password-recovery.test.cjs` | Local Auth |
| R10, R10b | A lost 200 or a dropped request is "unknown", then proven; same_password with the answer dropped never claims "changed" | `password-recovery.integration.ts` (R10, R10b); `tests/password-recovery-update.test.cjs` | Fault proxy; no hosted run |
| R11, R12, R15b | A recovery reset ends every session including a copy of the recovery session; a rejection keeps all sessions | `password-recovery.integration.ts` (R11, R11/R15b, R12) | Local Auth |
| R18 | Logout evidence: only a raw 204 is proof; `session_not_found` is reauth_required; 5xx and network failures retry | `password-recovery.integration.ts` (R18 x4); `tests/auth-lifecycle.test.cjs`; `tests/password-recovery-update.test.cjs`; `tests/integration/auth-lifecycle.integration.ts` | |
| R19 | Restart in every marker phase resumes or blocks as specified; tabs stay closed | `tests/credential-restart.test.cjs`; `tests/auth-gate.test.cjs` | Mocked storage; the Android cold start is R03 below |
| R20 | Re-authentication: same account completes, the wrong account is ended, a lost replacement asks again | `password-recovery.integration.ts` (R20 cases 1-3); `tests/credential-restart.test.cjs` | |
| R20 + link (final review B, ruling H1-12, owner 2026-12-03) | A reset link opened in ReauthRequired with no session is exchanged inside the app lock. A recovery session of the marker's account (or any account for an unreadable marker, H1-6) runs the reauth cleanup (raw `scope=others`, only a 204 clears the marker): 204 shows RecoveryPending, an unproven cleanup keeps the recovery session with the marker in `reauth_cleanup` and resumes it, a lost session returns to `reauth_required`. A recovery session of another account is ended like a wrong-account sign-in with `reauth_wrong_account`, the marker stays. Any other marker phase, or a session on the device, means no exchange | `tests/password-recovery-reauth-link.test.cjs` (B1-B7, C4); `password-recovery.integration.ts` (R20 + link, same account; R20 + link, another account); `tests/components/reset-screen.test.tsx` (ReauthRequired describe block) | Local Auth. Device: not run (the controller's suite has no step for it) |
| R20 F1 (KAN-196) | With a `reauth_required` marker and no stored session, the restart rules (cold start, every foreground) sign nothing out, so a reset requested in ReauthRequired keeps its PKCE verifier; with a stored session it is still removed with `scope=local` | `tests/password-recovery.test.cjs` (KAN-196 F1); `password-recovery.integration.ts` (R20 + link, same account: a foreground resolve between the request and the exchange, real auth-js; removing the guard fails it, checked 2026-12-04) | auth-js removes all verifiers on a local sign-out even without a session. Device: not run |
| R07 | Active A opens A's own link: the same block plus a Change password pointer | Not done: the pointer is deferred to H3 (KAN-181) by D-H1-5. In H1 the block is the R06 block without a pointer; `tests/components/reset-screen.test.tsx` (R06 / R07, no Change-password pointer) pins its absence | Deferred to H3 |
| R10c | Late commit (V5-2): the update commits after the client gave up | Client side: `tests/password-recovery-late-commit.test.cjs` (real auth-js client: the PUT /user request is aborted at its deadline, body included, and aborted when the screen's wait ends, so a late 200, a late body or a late-started request answered after the wait is not saved over the revoked recovery session; before the fix the session came back). Residual: a request the SDK had not yet sent when the wait ended | Server side is a documented residual (V5-2, FV-A9): the held-transaction case (A commits after the user signed in with the previous password, S revoked, password is A's value) needs a held database transaction and is not run locally. Not done |
| R17 | Auth-operation race: operations serialize through the app lock | `tests/auth-lifecycle.test.cjs` (FIFO lock, failed operation does not block, bounded waiters); `tests/auth.test.cjs` (signIn and signOut one at a time; a stuck lock fails the waiters without a request); `tests/password-recovery.test.cjs` (concurrent exchanges serialize, no exchange while signed in); `tests/password-recovery-reauth-link.test.cjs` (C4: the exchange's lock wait is bounded and an abandoned waiter never runs) | Component level with a held lock. Not done: the native pause-and-release run (spec R17 Native part) and a real-Auth interleave of an exchange with a competing sign-in |
| R14 | No password, token or code in logs; the recovery modules import no Sentry; the app's crash scrubber removes a reset-link code, a JWT-shaped token and a password from a navigation breadcrumb and an error | `tests/password-recovery-update.test.cjs` (R14); `tests/crash-reporting.test.cjs` (final review C5: reset-link URL, token and password through `scrubBreadcrumb` and `scrubEvent`) | Review of the reset screens is KAN-55 |
| R08 / FV-A3 | An older link after a second accepted request: the server replaced the recovery token, so the older link's verify redirects to the reset route with `otp_expired` and no code; the app exchanges nothing and classifies it invalid. A request inside the send rate limit answers 429 and sends no mail. Another installation gives `missing_verifier` | `password-recovery.integration.ts` (FV-A3; R04/R05 for the other installation) | **Observed on local Auth v2.198.0, owner accepted 2026-12-03:** older link -> `otp_expired` redirect without a code -> LinkInvalid with `reset_link_expired`; the cause is the server replacing the recovery token. Hosted confirmation in H2. The in-app step is not a Maestro step: the integration test and the `reset_link_expired` step of the `recovery` flow together cover it, and the Maestro timing (request B inside the 5 s rate window and A's 60 s expiry) would be fragile |
| F3 flow-state lifetime (KAN-196) | A recovery link must be exchanged within 300 s of the **request**: verified at 50 s and exchanged at 315 s gives 422 `flow_state_expired` (shown as `reset_link_expired`); exchanged at 250 s works. `reset_sent` says "within 5 minutes" | Probe on local Auth v2.198.0, 2026-12-04 (not a suite test: it waits 5 min); `tests/password-recovery-texts.test.cjs` (text) | Auth source v2.199.0: default and minimum 300 s, counted from `flow_state.created_at` except for magic links. Hosted: H3 phone session (link opened ~6 min after the request) |
| RT-1 FinalSignOut identity (red team 2026-12-04) | FinalSignOut proves the logout only with the session the marker names (same user id and `session_id` claim), before and after a refresh; any other stored session is treated like a lost one: the marker moves to `reauth_required` and no logout is sent with it | `tests/password-recovery-update.test.cjs` (RT-1: another account's session and another session of the same account; another account's session found after a refresh); `password-recovery.integration.ts` (TQ-1: account A's marker beside account B's real session sends no global logout, B's other device and A's session stay; removing the identity check fails it, checked 2026-12-04) | Integration R11/R15b/R18 still pass with the check (2026-12-04). Deliberately strict (branch review N5): another session of the marker's own account is not used either, although its global logout would also end the marker's session; that case costs one same-account sign-in |
| RT-1 confirmation under the lock (red team 2026-12-04) | A confirmation link's code exchange runs inside the app auth lock; inside it, a stored session or a pending credential marker stops it before any exchange | `tests/email-confirmation.test.cjs` (RT-1: the exchange waits for a held lock; a reset that writes its marker first and a marker already stored both stop it) | Ends the confirmation half of residual FR-C10. Integration (TQ-1, real auth-js): a confirmation started during the cleanup's logout never reaches Auth while the lock is held, and afterwards fails on the device because the cleanup's local sign-out removed every PKCE verifier (pinned provider fact; nobody is signed in, the link can be sent again); after a cleanup that ended in ReauthRequired it is refused. Reverting RT-1 fails both (checked 2026-12-04). A lock wait that times out (`AUTH_FORM_TIMEOUT_MS`) is not tested; it and a pending marker show the callback's invalid-link screen (branch review N3) |
| RT-4 crash scrubber shapes (red team 2026-12-04) | Password-named fields (prefixed or suffixed: `new_password`, `password_confirmation`, `passwordConfirm`, `passphrase`; unquoted values with spaces) and token-named fields (`access_token`, `refresh_token`, `token_hash`, `secret`, auth-js's `auth_code` and `code_verifier`) are removed whole: escaped quotes, JSON escaped inside a string (with an escaped quote inside it), an unquoted value (to the end of its field, quotes and backslashes included), and a value cut before its quote closes (then to the end of the line). A quoted `code` value is kept only when it reads as an error code (an identifier, up to 5 digits, or up to 8 letters and digits with a letter such as `42P01`, `PGRST116`; a 6-digit one-time code is redacted). Text over 8 KB is cut before any pattern runs (and the e-mail, URL-scheme and field-name patterns are bounded), so 100 KB of letters, dotted letters, `a://` runs, nested `Key (` or repeated field names takes milliseconds | `tests/crash-reporting.test.cjs` (RT-4; TQ-2 pins the exact output, so a partly redacted value fails: leaving all but one character of a password fails 3 tests, checked 2026-12-04; the re-review cases and the 100 KB test fail on the previous scrubber) | Free text without a field name is still not recognised (FR-C5); prose after a password-named label is over-redacted (`Weak password: [redacted], got 3`), accepted; an RFC-invalid e-mail local part over 64 characters keeps its first characters; a field name with more than 32 letters around the keyword is not recognised; text after a properly closed quoted value, a token value with a space in it, and a letter-led random `code` value (kept as an identifier) are not redacted; text past 8 KB is dropped |

## KAN-55 coverage — Forgot password, reset screen, ActiveSessionBlock, sign-in messages (package H1)

| ID | Observable outcome | Automated coverage | Limit |
| --- | --- | --- | --- |
| R02 | Double submit sends one request; neutral text, 60 s cooldown that outlives the screen and a restart (KAN-196: a stored cooldown shows the wait line and keeps the button disabled; a `cooldown` result shows and announces the wait line, no sent text; a `cooldown` whose wait ended before the screen read it shows the failure text, branch review N2), failure text without cooldown | `tests/components/forgot-password.test.tsx` | |
| R03 | Valid link -> RecoveryPending -> confirmed; kill after the exchange -> restart opens RecoveryPending | Maestro `recovery` flow (`.maestro/recovery-request.yaml`, `.maestro/recovery-reset.yaml`); `tests/credential-restart.test.cjs` (R03); `tests/auth-gate.test.cjs` (R09) | Emulator; device pending, controller |
| R04 | An expired link (error fragment, no code) shows `reset_link_expired` and no recovery UI | Maestro `recovery` flow (expired-link step: a hand-built link in the shape the FV-A3 and R04 integration tests observed from local Auth, a redirect with an `error_code=otp_expired` fragment and no code); `tests/components/reset-screen.test.tsx` | Emulator; device pending, controller. A link with a bogus code while signed out and with no stored verifier is `missing_verifier`, not expired (unit and integration) |
| R06 | Signed in plus a reset link: ActiveSessionBlock, no exchange; Stay signed in returns to the tabs unchanged | Maestro `recovery` flow (R06 step); `tests/components/reset-screen.test.tsx`; `tests/password-recovery.test.cjs` (no exchange while signed in) | The flow shows the tabs unchanged but does not compare session ids; same-session-id proof is the controller's phone pass (R16). Device pending, controller |
| R09 | Background or kill before submit restores RecoveryPending; nothing routes to the tabs | `tests/components/reset-screen.test.tsx` (R09); `tests/auth-gate.test.cjs` | Android kill is covered by R03 |
| P08-P13 | Policy line, remaining count, met line, refused submit, exact value sent once | `tests/components/reset-screen.test.tsx`; `tests/new-password-field.test.cjs`; Maestro `recovery` flow (too-short policy and count, then a valid password) | |
| P15 | Sign-in shows no policy or length feedback | `tests/components/login-recovery.test.tsx`; `tests/screens.test.cjs` | |
| H1 notices | Sign-in shows `reset_done_changed`, `reset_done_unknown`, `reset_request_new`, `reauth_required`; the "other devices signed out" notice only after a re-authentication sign-in | `tests/components/login-recovery.test.tsx`; `tests/components/reauth-done-notice.test.tsx`; Maestro `recovery` flow (`reset_done_changed`, then a sign-in with the new password); `tests/password-recovery-texts.test.cjs` (EN and DE) | |
| Verify | After the flow the old password is rejected, the new one works, Alice's data and Bob's password are unchanged, and only reserved accounts were touched; Alice's password is restored | `verify:recovery` in `scripts/e2e-fixtures.ts`; pins in `tests/run-e2e-flows.test.cjs`, `tests/e2e-fixtures-lock.test.cjs` | Local reserved accounts only |
| TalkBack | Names and announcements of the new screens and controls | Not done: phone pass | Not done until H2 or the phone pass |
| OD-A5 to OD-A9 | Decision rows (legacy-password hint, compromised-password check, CAPTCHA, token lifetime window, sign-up reveals accounts) | Documented: the overview's decision table carries the dated owner lines (2026-12-03). Not done: hosted settings read-back in H2 | Hosted read-back not done until H2 |

## KAN-182 coverage — eye button inside every password field (UX-43; package H1)

| ID | Observable outcome | Automated coverage | Limit |
| --- | --- | --- | --- |
| UX-43 | An eye icon inside the password field (not a text button) shows and hides the password without changing the value; it is on sign-in, registration and reset | `tests/new-password-field.test.cjs` (icon names `eye-outline` / `eye-off-outline`); `tests/components/login-recovery.test.tsx` (KAN-182); `tests/screens.test.cjs` (one host toggle per field) | Touch target and TalkBack name on the phone: pending, controller / not done until the phone pass |

## KAN-183 coverage — sign out in the Account section (UX-44; package H1)

| ID | Observable outcome | Automated coverage | Limit |
| --- | --- | --- | --- |
| UX-44 | Sign out is a secondary button in the Account section (Delete account is a plain text link in LegalLinks, not a red button); the testID `settings-signout` is unchanged | `tests/screens.test.cjs`; `tests/session-wait-timeout.test.cjs`; Maestro: `confirmation` flow signs out through `settings-signout`, and the `recovery` flow does the same before its expired-link step | Device pending, controller |

## Package H1 final review fixes (opus whole-branch review, 2026-12-03)

| ID | Observable outcome | Automated coverage | Limit |
| --- | --- | --- | --- |
| FR-A | A PUT /user answer that arrives after the update timeout does not restore the revoked recovery session | `tests/password-recovery-late-commit.test.cjs` (real auth-js; RED before: session back after the late answer); `tests/auth-timeout.test.cjs` unchanged | Server-side late commit stays the R10c residual |
| FR-B | A reset link opened in ReauthRequired | see the R20 + link row above | |
| FR-C1 | Retry on the Finishing view is available again after a short bound while offline | `tests/components/reset-screen.test.tsx` (C1) | |
| FR-C2 | A slow update does not leave for sign-in twice | `tests/components/reset-screen.test.tsx` (C2) | |
| FR-C3 | `loading` ends only after the first marker read, so a signed-in cold start never shows the tabs for an unread `reauth_cleanup` or `complete` marker | `tests/credential-restart.test.cjs` (C3, two tests) | |
| FR-C4 | The reset exchange's wait for the app lock is bounded and checks the marker inside the lock | `tests/password-recovery-reauth-link.test.cjs` (C4) | The confirmation-callback exchange is under the lock too since RT-1 (2026-12-04, row RT-1 confirmation under the lock) |
| FR-C5 | The crash scrubber lets no reset-link code, token or password through | `tests/crash-reporting.test.cjs` (C5) | Free-text passwords are redacted only in named shapes (`password=`, `"password":`, and since RT-4 any `*password`/`*passphrase` field) |
| FR-C10 | Residuals recorded: refreshSession unbounded inside FinalSignOut (still open, red-team RT-5, KAN-197 AUTH-REC-02); confirmation exchange outside the lock (closed by RT-1, 2026-12-04) | Comments in `lib/password-recovery.ts` and `lib/email-confirmation.ts`; spec 3.4 and 4.3 (residuals) | The refresh half: no code change (RT-5 is open). The confirmation half: code change in RT-1 |

## TEST-08 coverage — large-font regression flow (KAN-192)

Contract: `.maestro/large-font.yaml` (flow `large-font`, last in `FLOWS`, `fontScale: 2`) runs at 1080x1920 with the device font at 2.0; the runner sets `font_scale` before it and restores 1.0 in a `finally` around the flow and again in the outer `finally`. The flow signs in with its own steps (exactly one `hideKeyboard`, after the register proof and before leaving registration; none between `tapOn login-email` and `tapOn login-submit`; not the shared login helper). Device RED/GREEN by the controller (ruling H2-3): RED against the pre-fix H1 APK, GREEN against the H2 APK.

| ID | Observable outcome | Automated coverage | Limit |
| --- | --- | --- | --- |
| LF-01 | At font 2.0 the focused field stays above the keyboard on the register screen (`register-email` asserted visible with its text after typing), and on sign-in `login-password` and `login-submit` are reachable by scrolling with the keyboard open (KAN-184) | `.maestro/large-font.yaml` (size 1080x1920, font 2.0); `tests/run-e2e-flows.test.cjs` (flow registered with `fontScale` 2, runner sets and restores the font; the register-email assertion precedes the one `hideKeyboard`, none between `login-email` and `login-submit`, `visibilityPercentage` only at the `scrollUntilVisible` level, no shared login helper) | Device RED (H1 APK fails at the register-email assertion) and GREEN (H2 APK passes the whole flow) by the controller on 2026-12-03; not run by Node tests; 1080x2400 and German are not covered |
| LF-02 | "Create one" (`go-register`) is reachable at font 2.0, opens registration (`register-email`) and `go-login` returns to sign-in (KAN-187) | `.maestro/large-font.yaml` (1080x1920, font 2.0) | Maestro proves reachability only (it taps the clipped link on the pre-fix app too); the screenshot is the proof of the unclipped link |
| LF-03 | Edit Item scrolled to its end: `edit-item-delete` is fully visible and tappable at font 2.0, "Delete this item?" opens and Cancel leaves the item (UI-01 guard); `verify:large-font` reads back Milk and Rice unchanged | `.maestro/large-font.yaml` (1080x1920, font 2.0); `scripts/e2e-fixtures.ts` `seed:large-font` and `verify:large-font` (checked by the every-flow seed and verify pin in `tests/run-e2e-flows.test.cjs`) | Device RED/GREEN by the controller (ruling H2-3); Edit Item's Delete is reachable today, so this is a guard, not a fix |
| LF-04 | The pantry list shows the Filters button (`pantry-filter-open`) at font 2.0 (KAN-191) | `.maestro/large-font.yaml` (1080x1920, font 2.0; the seed has two categories) | Device RED/GREEN by the controller (ruling H2-3) |
