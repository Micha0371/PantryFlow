# Package B (first beta update) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The app changes for the first beta update, 0.1.1 (version code 3):
- a structured Settings page that shows the signed-in email (KAN-139);
- no shopping prompt for an item that is already on the list (KAN-138);
- the unused `VIBRATE` permission blocked.

**Architecture:**
- **Branch:** `pantryflow/package-b` from main after #137, one commit per task, one PR.
- **No AAB build:** the build, the version bump to code 3 and the upload each need the owner's explicit go (owner rule 2026-12-01). This package stops at the PR.

**Tech Stack:** Expo SDK 58 / React Native 0.88, expo-router, `expo-constants` (already a dependency); Node `node:test` screen tests through `tests/helpers.cjs` `load()` with `react-test-renderer`; Maestro flows in `.maestro/` (run by CI's Android job).

**Spec:**
- **KAN-138 (UX-15)**, finding L-03: "After a pantry status change to Low or Out, the 'Add to shopping list?' prompt is offered even when a linked or same-name entry is already open on the list; accepting then fails with the duplicate message (hooks/useShoppingPrompt.ts:66-85; pinned in .maestro/slice-3-status.yaml step 1). Correction: Skip the prompt (or say the item is already on the list) when a linked or same-name open shopping row exists; adjust the Maestro flow accordingly. Required test: hook test: no prompt when a linked or same-name open row exists."
- **KAN-139 (UX-16)**, finding L-11: "Registration requires a name, but no screen ever shows or uses it, and Settings does not show which account is signed in. … show the signed-in email in Settings either way."
- **Owner decisions of 2026-12-01:**
  - keep the name field, for multi-user households later;
  - Settings layout "Sections + Help": Account (signed-in email), Language, Privacy, Help (contact support by email, app version), then Sign Out at the bottom;
  - texts approved as listed (below);
  - block `VIBRATE` (no vibration code in the app).

## Global Constraints

- **Working directory:** `C:/pf9` (own `node_modules`), branch `pantryflow/package-b`; app root `pantry-flow/`.
- **Gate before every commit:** `npm run test:fast` in `pantry-flow/`, exit 0, non-zero counts.
- **Test independence:** each test has its own fixture.
- **No suppressions or skipped tests.**
- **No hosted operation, Jira write, push, AAB or APK build.** The real merged-manifest check (`node scripts/release-config.cjs inspect`, JAVA_HOME = Android Studio's `jbr`) is local and allowed.
- **Approved texts** (`lib/i18n/en.ts` / `de.ts`, exactly):
  - `settings_account`: "Account" / "Konto"
  - `settings_signed_in_as`: "Signed in as" / "Angemeldet als"
  - `settings_help`: "Help" / "Hilfe"
  - `settings_contact_support`: "Contact support" / "Support kontaktieren"
  - `settings_opens_email`: "Opens your email app" / "Öffnet deine E-Mail-App"
  - `settings_version`: "Version" / "Version". The screen renders `${t('settings_version')} ${version}`; the catalogue has no placeholders.
  - Existing and unchanged: `settings_language` ("Language" / "Sprache"), `settings_privacy`, `settings_privacy_policy`, `settings_delete_account`, `settings_opens_browser`, `auth_logout`, `err_open_link`, `err_signout`.
- **Support mail:** `mailto:contact@mwsoftworks.com?subject=PantryFlow%20beta`. If opening fails, show the existing `err_open_link`.
- **Version:** `Constants.expoConfig?.version` plus ` (${Constants.expoConfig?.android?.versionCode})` when a version code exists, e.g. "0.1.0 (2)". Omit the row if there is no version.
- **Keep:** testIDs `settings-screen`, `settings-scroll`, `settings-signout`, the `settings-language-*` IDs and the `legal-*` IDs (Maestro flows and tests use them). New IDs: `settings-account-email`, `settings-contact-support`, `settings-version`.
- **Accessibility:**
  - link-like rows use `accessibilityRole="link"` with a hint, and are at least 48 dp high (as `LegalLinks` does);
  - section headings use `accessibilityRole="header"`;
  - the email is read as one text.
- **Coverage matrix:** `docs/testing/coverage-matrix.md`, one row per new test ID; check cell counts.

## Review Focus

1. **The shopping list hasn't loaded yet, or failed to load,** when the status changes. Expected: the prompt is still offered, because the app can't know; the server's duplicate check and its notice remain the fallback. Task 1 tests it.
2. **A same-name entry that differs only in case or surrounding spaces** ("milk " vs "Milk"). Expected: it counts as the same entry, as the existing duplicate check (`normalizedName`) does. Task 1 tests it.
3. **A completed (ticked) entry with the same name.** Expected: the prompt is offered (only open entries block it). Task 1 tests it.
4. **A very long email address with large text.** Expected: the email wraps and is never cut off. Task 2 uses no `numberOfLines` and is checked in the phone pass.
5. **No email app on the phone.** Expected: `err_open_link` is shown, and nothing crashes. Task 2 tests it.

---

### Task 1: No shopping prompt for an item already on the list (KAN-138)

**Files:**
- Modify: `pantry-flow/lib/shopping-data.ts`: export `hasOpenShoppingEntry(items: ShoppingItem[], entry: { name: string; pantryItemId: string }): boolean`. It is true when any item has `!is_checked && (pantry_item_id === entry.pantryItemId || normalizedName(item.name) === normalizedName(entry.name))`, using the existing private `normalizedName`.
- Modify: `pantry-flow/hooks/useShoppingPrompt.ts`, in `offer()`: return before `ask(...)` when the shopping list is loaded (`!loading && !error` from `useShoppingItems()`) and `hasOpenShoppingEntry(items, { name: saved.name, pantryItemId: saved.id })`.
- Test: `pantry-flow/tests/shopping-data.test.cjs` (or the existing shopping-data unit test file) and `pantry-flow/tests/shopping-prompt.test.cjs`.
- Modify: `.maestro/slice-3-status.yaml`, step 1: the open linked Milk now means **no** prompt. Assert `assertNotVisible: Add to shopping list?` after choosing Out, and update the step comment. Check `.maestro/slice-2-shopping.yaml` lines ~130-170 (duplicate notice) and change it only if it goes through the pantry status prompt. Its own add-form duplicate path stays.

**Interfaces:** Produces `hasOpenShoppingEntry` (above).

- [ ] **Step 1: Failing unit tests** for `hasOpenShoppingEntry`:
  - a linked open row returns true;
  - a same-name open row returns true for `' milk '` vs `'Milk'`;
  - a same-name row with `is_checked: true` returns false;
  - another name and another link returns false;
  - an empty list returns false.
- [ ] **Step 2: Failing hook tests** in `shopping-prompt.test.cjs`, using its existing fixture:
  - `'no prompt when the item is already open on the shopping list (linked)'`: `Alert.alert` is never called, and `addItem` is not called;
  - the same for a same-name unlinked row;
  - `'the prompt is still offered while the shopping list is loading or failed'`.
- [ ] **Step 3: Run** both files. Expected: FAIL (function missing; prompt still shown).
- [ ] **Step 4: Implement** both changes.
- [ ] **Step 5: Run** both files: PASS. Then the Maestro edit. Maestro can't run locally here; CI's Android job runs it. Say so.
- [ ] **Step 6: Gate**, matrix row `UX-15`. Commit `fix: no shopping prompt for an item already open on the list (KAN-138)`.

### Task 2: Structured Settings page (KAN-139)

**Files:**
- Modify: `pantry-flow/app/(tabs)/settings.tsx`. In this order, inside the existing `ScrollView`/`settings-screen` view:
  1. `InlineError` for sign-out errors (unchanged).
  2. **Account:** heading `settings_account`, the label `settings_signed_in_as`, and the email from `useAuth().user?.email` (`settings-account-email`). Omit the email line when there is no email.
  3. **Language:** the existing block, unchanged in behaviour.
  4. `<LegalLinks />`, unchanged.
  5. **Help:** heading `settings_help`; a link row `settings_contact_support` (`settings-contact-support`, hint `settings_opens_email`) that opens the mailto URL, with an `err_open_link` InlineError on failure; and a text row `settings_version` plus the version (`settings-version`).
  6. The Sign Out button (unchanged).
  - Section headings share one style: the existing `typography.label` heading style of `LegalLinks`.
- Create: `pantry-flow/components/SettingsSection.tsx`. A `SettingsSection({ title, children, testID? })` with a header-role title and the shared spacing, used by Account, Language and Help. Leave `LegalLinks` untouched; it already has its own heading.
- Create: `pantry-flow/lib/app-version.ts`: `appVersionLabel(config: { version?: string; android?: { versionCode?: number } } | null | undefined): string | null`, returning "0.1.0 (2)", "0.1.0", or null. Settings calls it with `Constants.expoConfig`.
- Modify: `pantry-flow/lib/i18n/en.ts`, `de.ts`: the six approved keys.
- Tests: an `app-version` unit test; Settings screen tests in the existing settings test file (`tests/screens.test.cjs` or `tests/legal-links.test.cjs`; reuse the shared `renderSettings()` helper):
  - the email is shown for a signed-in user;
  - the section order is Account → Language → Privacy → Help → Sign Out (by testID order in the rendered tree);
  - contact support calls `Linking.openURL` with exactly the mailto URL;
  - a rejected `openURL` shows `err_open_link`;
  - the version row renders "Version 0.1.0 (2)" with a stubbed `expo-constants`;
  - the existing sign-out and language tests still pass.
  - The i18n catalogue tests (EN/DE parity) pass with the new keys.

- [ ] **Step 1: Failing tests:** `appVersionLabel` (three cases) and the Settings screen cases above.
- [ ] **Step 2: Run:** FAIL.
- [ ] **Step 3: Implement** `app-version.ts`, `SettingsSection.tsx`, the Settings order and the strings.
- [ ] **Step 4: Run:** PASS. Gate. Matrix rows `UX-16` (email, order) and `SETTINGS-HELP-01` (support mail, version). Commit `feat: structured Settings with account email, help and version (KAN-139)`.

### Task 3: Block the unused VIBRATE permission

**Files:**
- Modify: `pantry-flow/app.json`: add `"android.permission.VIBRATE"` to `expo.android.blockedPermissions`.
- Modify: `pantry-flow/scripts/release-config.cjs`: remove `'android.permission.VIBRATE'` from `ALLOWED_PERMISSIONS`, so a VIBRATE permission that comes back fails the inspection.
- Test: `pantry-flow/tests/release-config.test.cjs` (existing). Add or adjust: `ALLOWED_PERMISSIONS` excludes VIBRATE, `app.json`'s `blockedPermissions` includes it, and a manifest fixture that declares VIBRATE is reported as a problem.

- [ ] **Step 1: Failing test(s)** as above. Run: FAIL.
- [ ] **Step 2: Implement** both edits. Run: PASS.
- [ ] **Step 3: Real merged-manifest check:** `node scripts/release-config.cjs inspect` (JAVA_HOME = `C:\Program Files\Android\Android Studio\jbr`, about 1.5 min). Expected: PASS, and the merged permissions no longer contain `android.permission.VIBRATE`. Record the output lines in the report.
- [ ] **Step 4: Gate**, update matrix row REL-CONFIG (permissions list), commit `chore: block the unused VIBRATE permission`.

### Task 4: Final whole-branch review and PR

- [ ] **Final review** of `origin/main..pantryflow/package-b`.
  - **Model:** the branch changes app code, so Opus under the owner's subagent rule. Opus is limited until 2026-12-03 09:00; if it's still unavailable, Sonnet runs it and the PR says so.
- [ ] **One PR.** The body names:
  - the Android run (Maestro flows changed);
  - the phone pass to do after a build: Settings in EN and DE, at default and maximum font size; the email wraps; contact support opens the mail app; no prompt for Milk already on the list;
  - the owner-gated next steps: the version code 3 bump, the AAB build, the upload, the Jira closures for KAN-138 and KAN-139.
- [ ] **Stop.** The merge, the build and Jira need the owner's go.
