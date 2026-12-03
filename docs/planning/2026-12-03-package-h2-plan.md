# Package H2 (font 2.0 and small screens) Analysis and Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development. Steps use checkbox (`- [ ]`) syntax.

**Status: APPROVED by the owner on 2026-12-03 (~21:59): filter option (b) (D-UI-1), all new EN/DE texts as proposed (D-UI-3), D-UI-2/4/5/6 as recommended, the Jira changes in §3, execution subagent-driven. Package name H2 (owner): the password-recovery split's former H2 (KAN-56, hosted + phone) is now H3 and its former H3 (KAN-181, Change password) is now H4.** Analysis on branch `pantryflow/package-h2` in worktree `C:/pf20`, from main `7043fcd` (PR #165 merged).

**Goal:** the signed-out and signed-in screens stay usable at Android font scale 2.0 on 1080x1920 and 1080x2400, in English and German: focused fields above the keyboard, whole links and names readable, tab labels clear of the gesture bar, and pantry filters that show what is active.

**Architecture:** layout fixes in the shared hook and components (`useKeyboardOverlap` callers, `PantryItem`, the tab layout, the sign-in link rows, the shopping add bar). The filter change replaces part of the package-G row with a Filters sheet only if the owner chooses option (b) or (c). One large-font Maestro flow guards the class.

**Tech Stack:** React Native 0.88 / Expo 58, Jest with React Native Testing Library (`tests/*.test.cjs`), Maestro on the API 35 emulator, the H1 screenshot-tour pattern for screenshots. No golden-image infrastructure (owner decision 4).

**Sources:**
- **Owner decisions 2026-12-03** (memory `ui-remediation-package-pending`): H1 first (done, #165); fresh session from main; analysis and plan only; the real stack; reconcile with KAN-184..188 and KAN-153/154; verify Edit Item's Delete with Maestro before calling it a defect; compare three filter options without replacing D-G-4.
- **Screenshots:** `pantryflow-h1-screenshots-2026-12-03.zip` (sha256 `8cd3c093…c754`, 248 shots: `en-f1-2400`, `en-f2-2400`, `en-f2-1920`, `de-f1-2400`, `de-f2-2400`). Taken from the H1 branch with `C:/pf9/pantry-flow/.verification/screenshot-tour/part0-3.yaml`.
- **Tickets** (read 2026-12-03, all Backlog subtasks of KAN-45): KAN-184 (UX-45 keyboard), KAN-185 (UX-46 pantry rows), KAN-186 (UX-47 gesture bar), KAN-187 (UX-48 "Create one"), KAN-188 (UX-49 reset title and cooldown). Fertig: KAN-93, KAN-153, KAN-154 (package G filters, D-G-4/D-G-5). Related open: KAN-63, KAN-64, KAN-74, KAN-108, KAN-178.

---

## 1. Findings

### 1.1 Not a defect: Edit Item's Delete (UI-01)

The tour shot `40-edit-item-scrolled-more` shows only Delete's red top edge under the Cancel/Save footer. The tour took exactly two fixed `scroll` steps before that shot (`part3.yaml:122-125`), so the form was not at its end.

By construction Delete is the last child inside the `ScrollView`, and `FormFooter` is a sibling below it, not an overlay (`app/edit-item/[id].tsx:166-250`). The check below confirmed it.

**Maestro check, 2026-12-03 21:38–21:49** (H1 test APK `57c0926c…`, installed 18:11; no layout file changed after its build; emulator `pf_kan131_api35`; seed `slice-3-categories`):
- **Steps:** sign in, open Milk, six full swipes to the scroll end, then `uiautomator dump`, comparing Delete's bounds with `form-footer`'s. Then tap `edit-item-delete`, expect the confirmation, and cancel.
- Flow and runner: scratchpad `delete-check/` (not committed).

| Variant | Delete bounds (px) | Footer top | Visible | Tap → dialog |
|---|---|---|---|---|
| DE, font 2.0, 1080x1920 | 1186–1340 | 1424 | 100 % | "Artikel löschen?" shown, cancelled |
| EN, font 2.0, 1080x1920 | 1370–1524 | 1608 | 100 % | shown, cancelled |
| EN, font 2.0, 1080x2400 | 1850–2004 | 2088 | 100 % | shown, cancelled |
| DE, font 2.0, 1080x2400 | 1666–1820 | 1904 | 100 % | shown, cancelled |

**Conclusion:** Delete is reachable and tappable at font 2.0 in both languages and sizes. No ticket.

**What is real:**
- **The form is long.** In German at 1080x1920, 20 category and location chips wrap into about nine rows, so Delete is about five screens down. That belongs to UI-05.
- **The stacked German footer is tall.** It takes 496 px, 26 % of a 1920 px screen. With the keyboard open there is even less room for the form. That is a design question under KAN-184.
- **Delete has a regression guard (TEST-08).** No flow asserts its reachability today, and the tour shots misled once already.

### 1.2 Confirmed defects

| # | Finding | Evidence | Root cause | Files |
|---|---|---|---|---|
| KAN-184 | Keyboard covers the focused field and the buttons at font 2.0 | tour `en-f2-2400/08`; reproduced tonight: the shared `.maestro/helpers/login.yaml` fails at font 2.0 on 1080x1920 (`login-password` not found, behind the keyboard) | **Two patterns** (checked in code):<br>(1) Auth screens (`login.tsx:86`, `register.tsx:98`, `forgot-password.tsx:79`, `reset.tsx:277`) and the pantry list (`index.tsx:317`) add the overlap only to the ScrollView **content** padding. The ScrollView's frame still reaches under the keyboard, so Android's focus scroll treats the field as visible. Hypothesis; Task 1 proves it RED first.<br>(2) Item forms (`add-item.tsx:179`, `edit-item/[id].tsx:240`, `shopping-item/[id].tsx:187`) lift `FormFooter`, a sibling, so their frame does shrink. The problem there is the little room left between keyboard and footer at 2.0 (D-UI-4), not focus scrolling | `hooks/useKeyboardOverlap.ts`; `app/(auth)/login.tsx`, `register.tsx`, `forgot-password.tsx`, `app/auth/reset.tsx`, `app/(tabs)/index.tsx`, `app/add-item.tsx`, `app/edit-item/[id].tsx`, `app/shopping-item/[id].tsx` |
| KAN-185 | Pantry rows cut names to "Cheese .." | `en-f2-1920/30`, `de-f2-2400/30` | Name and meta are `numberOfLines={1}`. The status control's width is set by the badge text at font scale, inside a 1 dp-bordered box (`minWidth 48`, padding, margins) around an already framed pill. The 48 dp cart takes the rest. At 2.0 that is about 60 % of the row | `components/PantryItem.tsx:59-123` |
| KAN-186 | Gesture bar on the tab labels | `en-f2-2400/49`, `de-f2-2400/41` | No `tabBarStyle.height` or label sizing. expo-router's vendored tab bar sets a fixed height of 49 dp plus the bottom inset (`expo-router/build/react-navigation/bottom-tabs/views/BottomTabBar.js:91,142-157`) while the label scales with the font | `app/(tabs)/_layout.tsx:25-31` |
| KAN-187 | "Create one" runs off the screen | tour sign-in shots at f2 | `switchRow` is `flexDirection: 'row'` without `flexWrap`, and the link's `Pressable` has no 48 dp target. The resend row under it was already fixed this way (`resendRow`, `resendTarget`). The same unwrapped row exists in `register.tsx:196` and `forgot-password.tsx:128` | `app/(auth)/login.tsx:148-154,185-189`; `register.tsx`; `forgot-password.tsx` |
| KAN-188 | Reset title breaks inside the address; "s." alone on a line | `en-f2-2400/19`, `/15` | `reset_new_password_title` embeds `{email}` in the title. `reset_resend_wait` uses a normal space before the unit in EN ("in {seconds} s.") and DE ("in {seconds} s anfordern") | `lib/i18n/en.ts:234,241`, `de.ts:238,245`; `app/auth/reset.tsx`; `app/(auth)/forgot-password.tsx:100,107` |
| UI-04 (new) | German shopping add field cut to "Artikel hinzu…" beside "Hinzufügen" | `de-f2-2400/41` | `addBar` is a fixed row: the compact Add button keeps its label width (`minWidth 72`) and the field gets what is left, about 45 % at 2.0 in German | `app/(tabs)/shopping.tsx:365-394,521-524` |

### 1.3 Design improvements (not defects)

| # | Finding | Evidence | Cause |
|---|---|---|---|
| UI-03 | At font 2.0 the pantry filter row shows only "Knapp oder leer" and "Nicht auf der Li…". No category chip and no "Alle" is visible. An active category can be scrolled out of view, and the list then looks filtered for no visible reason | `de-f2-2400/30`, `en-f2-1920/30` | The D-G-4 design: one horizontally scrolling row mixing checkbox toggles and category radios (`components/FilterChips.tsx`, `app/(tabs)/index.tsx:253-266`). It works as specified; the issue is discoverability at large sizes |
| UI-05 | Category (15) and location (6) chips wrap into about nine rows at 2.0 in the item forms. Usage order (KAN-156) helps the first tap but not the length | tour shots 38-40, 33-35, 43-45 | `components/OptionChips.tsx` (`flexWrap`) in Add Item, Edit Item and the shopping item screen |
| UI-02 extra | The floating add button covers the status control of the row under it while scrolling. The last row scrolls clear | `en-f2-1920/30` | Already in KAN-185 "also check" |

---

## 2. Pantry filters: three options

Mockups (EN and DE, half scale, proportions from the font-2.0 shots, illustrative): `C:/pf20/pantry-flow/.verification/ui-f2/filter-options-en.png` and `filter-options-de.png` (source `mockups.html`). Each sheet shows today's row, (a), (b) with its sheet, and (c) with its sheet.

**Shared facts:**
- `filterPantryItems` (`lib/pantry-search.ts`) and its tests stay as they are in every option. All three change only the presentation.
- The shopping list's category row (KAN-153) is a separate decision. It has only categories, and one tap at the shelf matters there. Recommendation: leave it as it is in this package.

### Copy (new keys only; everything else reuses `pantry_filter_restock`, `pantry_filter_not_on_list`, `filter_all`, `pantry_filter_label`, `item_category`, `item_status`, `common_done`, `cat_*`)

| Key | Option | EN | DE |
|---|---|---|---|
| `filter_reset` | a | Reset | Zurücksetzen |
| `filter_reset_a11y` | a | Reset filters, {count} active | Filter zurücksetzen, {count} aktiv |
| `filter_open` | b, c | Filters | Filter |
| `filter_open_a11y` | b, c | Filters, {count} active | Filter, {count} aktiv |
| `filter_remove_a11y` | b, c | Remove filter {name} | Filter {name} entfernen |
| `filter_section_list` | b, c | Shopping list | Einkaufsliste |
| `filter_clear_all` | b, c | Clear all | Alle zurücksetzen |

With 0 active, `filter_open_a11y` is not used and the button reads "Filters" / "Filter". The count badge is visual; TalkBack gets the a11y string.

### Comparison

| | (a) Improved chips | (b) Hybrid (owner's current preference) | (c) One Filters control |
|---|---|---|---|
| **What changes** | Same single row (D-G-4 kept). A leading "✕ Reset (n)" chip while any filter is on; an edge fade with "›" while the row can scroll | Visible: "Low or out" + "Filters (n)" button + the active category as a removable chip. Sheet: category (radio list) + "Not on the list" | Visible: "Filters (n)" + every active filter as a removable chip. Sheet: status, list, category |
| **"What do I need?"** (Low or out) | 1 tap | 1 tap | 3 taps (open, tick, Done) |
| **Pick a category** | 1 tap + 0–3 swipes at 2.0 | 3 taps (open, pick, Done); 2 if the sheet closes on pick | 3 taps |
| **See what is active** | Count only; an active category can be off-screen | Always: toggle state + category chip + count | Always: chips + count |
| **Clear everything** | 1 tap | 1 tap per chip, or open + "Clear all" | same as (b) |
| **Height at 2.0** | 1 chip row | 1 row; a 2nd row only while a category is active | 1 row + a row of active chips |
| **Accessibility** | Unchanged semantics; reset chip gets a name with the count | New modal: focus moves into it, Back closes, the count is announced on close (the existing announcement), radio/checkbox roles | as (b) |
| **Decision impact** | None (D-G-4 kept) | New decision replacing D-G-4 for the pantry only; KAN-154 stays Fertig; new ticket | Replaces D-G-4 and D-G-5's one-tap "Low or out" |
| **Effort (estimate)** | ~35 min | ~70 min | ~80 min |
| **Regression risk** | Low: `FilterChips` gains an optional leading chip, so shopping is unchanged unless opted in. Tests: `filter-chips`, `pantry-search-screen`; Maestro `slice-3-categories` unchanged | Medium: new `FilterSheet` (RN `Modal`, the `StatusSelector` pattern, no new dependency). `slice-3-categories` pantry steps (`pantry-filter-dairy`, lines 153-172) move into the sheet. Screen tests for categories rewritten; `pantry-list-status` and `screens` tests touched | Medium-high: as (b), plus "Low or out" moves; every restock step and test changes |

**Recommendation: (b).**
- It keeps the most frequent question at one tap, which is the KAN-93 finding behind D-G-5.
- It always shows what is filtering the list, and it scales to more categories (DATA-03 added three) without a longer row.
- (a) is a cheap fallback if the owner wants to keep D-G-4. It does not fix the hidden active category.
- (c) is consistent but makes "Low or out" three times slower.

**Owner decisions needed:** the option (D-UI-1); with (b), whether picking a category closes the sheet (D-UI-2; recommended: no, apply at once and close with Done or Back, so category and list can be combined in one visit); the copy above (D-UI-3).

---

## 3. Jira coverage and proposed changes (previews only; nothing applied)

| Draft | Jira | Proposal |
|---|---|---|
| UI-01 Delete behind footer | none | **No ticket**: not a defect (§1.1). Regression guard in TEST-08 |
| UI-02 pantry card layout | KAN-185 | **Comment** extending it: the double frame (bordered box around the pill), the DE evidence `de-f2-2400/30`, the proposed rule (Task 5), the FAB overlap check |
| UI-03 filter redesign | KAN-93/153/154 Fertig | **New subtask UX-52 under KAN-87** after D-UI-1, only for (b) or (c). Option (a) fits as a new subtask as well (it changes Fertig work) |
| UI-04 DE shopping input | none (KAN-174 is a dialog title) | **New subtask UX-50 under KAN-45**: "UX-50: The shopping add field is cut to a few letters beside Add at large font sizes" (labels like KAN-184: accessibility, p3, pantryflow, screenshot-tour-2026-12-03, slice-3, usability) |
| UI-05 chip evaluation | none | **New discovery subtask UX-51 under KAN-87**: "UX-51: Discover a shorter category and location choice in the item forms at large font sizes" (discovery, p3) |
| UI-06 regression coverage | KAN-108 related, KAN-74 related | **New subtask TEST-08 under KAN-88**: "TEST-08: Large-font Android regression flow (font scale 2.0)" (engineering, p2) |
| — | KAN-184 | **Comment**: tonight's reproduction (login helper fails at 2.0/1920) and the footer-plus-keyboard space question (D-UI-4) |
| — | KAN-187 | **Comment**: the same unwrapped row in `register.tsx:196` and `forgot-password.tsx:128`; the link has no 48 dp target |
| — | KAN-188 | **Comment**: the German cooldown string has the same unit break |
| — | KAN-186 | none |

**Keys:** the next free key was KAN-189 (404 at 2026-12-03 21:35). New keys are assigned at creation, so the UX/TEST IDs above are the record.

**Board rules:** parent set at creation, issueTypeId 10007, priority as a pN label.

**No duplicates:** the full open list (64 Backlog and In Progress tickets) was checked. KAN-63 (audit), KAN-64 (TalkBack acceptance) and KAN-74 (matrix and fixtures) are broader and stay as they are.

---

## 4. Order and release classification

**Beta:** the supervised beta is GO, and B7 was met on Android at the phone's maximum of 1.45. None of this blocks the running beta.

**Font 1.45:** the tour did not check 1.45. Spot check 2026-12-03 ~21:50 (same APK and emulator, 1080x2400):

| Area | Result at 1.45 |
|---|---|
| Sign-in (EN) | With the keyboard up, the password field and Sign In stay visible |
| "Create one" (EN) | Fits on screen (`go-register` right edge 986/1080), but its target is 78 px tall, under 48 dp |
| Pantry (DE) | Names are readable; only the meta line truncates ("Milchprodukte · S…"). The category chips are still off-screen ("Al…" edge only) |
| Shopping add field (DE) | Whole |
| Tab labels | Clear of the gesture bar |

**So the defects are a font-2.0 class.** Android 14+ phones (Pixel, Samsung) offer 200 %; the owner's POCO X6 stops at 145 %. Beta testers on such phones are affected, which is why KAN-184/187 are proposed as public-release blockers and not beta blockers.

| Order | Item | Release class (proposal) |
|---|---|---|
| 1 | KAN-184 keyboard | **Blocking for public release**: sign-in and registration need a workaround at 2.0 |
| 2 | KAN-187 link rows | **Blocking for public release**: registration is not reachable from sign-in at 2.0 |
| 3 | KAN-185 pantry rows | Recommended before public release (names unreadable) |
| 4 | KAN-186 tab bar | Optional (cosmetic, still tappable) |
| 5 | KAN-188 reset texts | Optional |
| 6 | UX-50 shopping add bar | Optional |
| 7 | UX-52 filters (after D-UI-1) | Optional; design improvement |
| 8 | TEST-08 large-font flow | With the fixes: it is their RED/GREEN proof |
| later | UX-51 discovery | Not in this package (separate decision) |

The order puts shared infrastructure first. Task 1 changes five screens (and the pantry list layout), so later screenshots depend on it. The filter task comes last because it waits for D-UI-1 and should not block the defect fixes.

---

## 5. Estimates and measurement (metrics pilot)

**Estimates (recorded 2026-12-03T21:55+01:00, before implementation; source: agent proposal, calibrated from G and F2, for the owner to accept or change):**

| Ticket | Task | Estimate |
|---|---|---|
| KAN-184 | 1 | ~35 min |
| KAN-187 | 2 | ~12 min |
| KAN-188 | 3 | ~12 min |
| KAN-186 | 4 | ~15 min |
| KAN-185 | 5 | ~30 min |
| UX-50 | 6 | ~10 min |
| UX-52 (option b) | 7 | ~70 min ((a) ~35, (c) ~80) |
| TEST-08 | 8 | ~40 min |
| package | final review (sonnet: UI/texts/layout/tests only), fix wave, e2e build, Maestro at 1920 and 2400 plus the new flow, emulator check EN/DE at 2.0 and 1.45, PR, CI | ~110 min |
| **package total** | tasks 1–8 without planning | **~5¾ h** (range 4½–7 h); without Task 7 ~4¾ h |

**Calibration basis:**
- G: tasks took 3–9 min from dispatch to an approved review. Active work was 3 h 28 min against ~4¼ h, of which local Maestro and the e2e builds were ~1 h 45 min.
- Layout fixes are smaller per task but need device proof. The keyboard and filter tasks are the uncertain ones.
- Expected owner time: ~25–35 min (decisions D-UI-1..5, texts, the 1.45 phone check if wanted).

**Measurement:**
- **Analysis window:** 2026-12-03 21:30–~21:58 (this session: Jira reconciliation, code, Maestro check, 1.45 spot check, mockups, plan), counted in the package row's notes, not in a ticket.
- **A ticket's cycle:** from the implementer dispatch to a clean task review. Runtime is summed from the subagent reports.
- **The package cycle:** from the first dispatch to merge or Fertig. Usage-limit waits are logged as pauses (`excluded_wait_min`). Owner minutes are asked at the end.
- **Rows:** one per ticket plus `package-H2` in `docs/metrics/ticket-effort.csv`, in a metrics PR after the merge, as for F1, F2 and G.
- **Gap found:** package H1 has no CSV rows yet. Proposal: add them in the same metrics PR, from the H1 ledger in `C:/pf9/.superpowers/sdd/2026-12-03-package-h1-plan/progress.md`, after asking the owner for H1's minutes.

---

## Global Constraints
- **Branch and commits:**
  - One branch `pantryflow/package-h2` from current main, app root `pantry-flow/`.
  - One commit per task (plus fix commits), one PR.
- **Gate before every commit:** `npm run test:fast` with no suppressions. No database change in this package, so `test:local` runs once before the PR.
- **Texts:** only owner-approved EN/DE texts, pinned in `tests/i18n-catalogue.test.cjs`. The reset text change (Task 3) and the filter copy (§2) need approval before their task starts.
- **Accessibility:**
  - Touch targets stay at least 48 dp.
  - Every new control has a TalkBack name.
  - Font scaling is never disabled or capped (no `maxFontSizeMultiplier`; D-UI-5 chose a growing tab bar).
- **No change at font 1.0:** each task's screen test also asserts the font-1.0 layout. iOS behaviour stays: the `Platform.OS === 'ios'` branches are untouched.
- **Maestro:**
  - Existing testIDs stay.
  - The controller runs the full suite at 1080x1920 and 1080x2400 before the PR.
  - Flows that sign in at the default font keep using `helpers/login.yaml`.
- **Models (global rule):** implementers and task reviewers run on sonnet; the final review runs on sonnet (UI, texts, layout and tests only).

## Review Focus
1. **Keyboard on a short screen at 2.0 with the German stacked footer** (Edit Item, 1080x1920): the focused name field must stay visible above keyboard plus footer. Test: Task 1 Maestro step on Edit Item; D-UI-4 decides whether the footer collapses while typing.
2. **Rotation or window-size change while the keyboard is up:** the overlap re-measures and nothing stays lifted after the keyboard closes. Test: Task 1 unit test (hide after resize resets to 0, which the existing hook tests cover; extend for the new frame inset).
3. **A long German category name in the new row layout** ("Milchprodukte · Kühlschrank", "Gewürze & Soßen"): the stacked row shows the name on up to two lines and the meta line on one, with no overlap with status or cart. Test: Task 5 screen test at fontScale 2.0 and 1.0.
4. **The filter sheet open while the list changes** (an item deleted elsewhere, or the household changes): the sheet closes, or stays consistent with the category reset rule (`activeCategory` falls back to All). Test: Task 7 screen test.
5. **Typing in the shopping add field when the button wraps under it:** submit on Return still works, and the error text stays under the field. Test: Task 6 screen test.

---

## Tasks

### Task 1: The keyboard never covers the focused field (KAN-184)
**Files:**
- Modify: `hooks/useKeyboardOverlap.ts` (unchanged API) and the eight callers listed in §1.2.
- Tests: `tests/keyboard-overlap*.test.cjs` (existing hook tests, extended); one screen test per layout pattern (auth form, item form).

**Interfaces:** Produces `useKeyboardOverlap(ref): number`, unchanged.
- **Pattern (1) callers** (login, register, forgot-password, reset, pantry list) apply it to the ScrollView's **frame** on Android: `marginBottom` on the ScrollView, or `paddingBottom` on its wrapper, instead of the content padding. The pantry FAB keeps its `bottom` lift.
- **Pattern (2) callers** (Add Item, Edit Item, shopping item) change only if D-UI-4 decides that the footer collapses while the keyboard is up.

- [ ] **Step 1: RED on the emulator first.** At font 2.0, 1080x1920, EN: sign-in, focus email, and assert `login-password` is visible without `hideKeyboard`. The same on register and on Add Item's name. Expected: FAIL (reproduced 2026-12-03 with the login helper).
- [ ] **Step 2:** If the RED does not match the hypothesis (frame vs content), stop and report to the controller with the uiautomator bounds before changing code (systematic debugging).
- [ ] **Step 3: Failing screen test.** With the keyboard overlap mocked at 300, the auth ScrollView's frame style (not `contentContainerStyle`) carries the overlap on Android, and nothing on iOS.
- [ ] **Step 4:** Implement it in the callers.
- [ ] **Step 5:** `npm run test:fast` passes; the Maestro steps from Step 1 pass at 2.0 (1920 and 2400) and at 1.0.
- [ ] **Step 6:** Commit `fix(a11y): keep the focused field above the keyboard at large font sizes (KAN-184)`.

### Task 2: Link rows wrap with a 48 dp target (KAN-187)
**Files:**
- Modify: `app/(auth)/login.tsx`, `register.tsx`, `forgot-password.tsx`.
- Test: the auth screen tests.

- [ ] **Step 1: Failing tests.** Each `switchRow` style has `flexWrap: 'wrap'` and `alignItems: 'center'`. The link `Pressable` (`go-register` and its counterparts) has `minHeight: 48`.
- [ ] **Step 2:** Implement it by reusing the `resendRow`/`resendTarget` styles. Move them to a shared style if the auth screens share one (`lib/theme.ts` `formLayout`); otherwise keep them per file.
- [ ] **Step 3:** Gate; commit `fix(a11y): sign-in and register link rows wrap at large font sizes (KAN-187)`.

### Task 3: Reset texts break only where they must (KAN-188)
**Needs owner approval of the texts first.** Proposal:
- Title `reset_new_password_title` becomes "Set a new password" / "Neues Passwort festlegen".
- New `reset_new_password_for`, "For {email}" / "Für {email}", in body size under the title.
- `reset_resend_wait` uses U+00A0 between `{seconds}` and "s" in EN and DE.

**Files:** `lib/i18n/en.ts`, `de.ts`, `app/auth/reset.tsx`, `tests/i18n-catalogue.test.cjs`, the reset screen test.
- [ ] **Step 1: Failing tests.** The catalogue pins the three texts. The title `Text` does not contain the address; a separate `Text` (`reset-email`) does. `reset_resend_wait` contains `\u00A0s` in both languages.
- [ ] **Step 2:** Implement; gate; commit `fix(a11y): reset screens keep the address and the cooldown unit together (KAN-188)`.

### Task 4: Tab labels clear of the gesture bar (KAN-186)
**Decision D-UI-5:**
- (i) The bar height follows the label: `height = 49 * min(fontScale, 2) + insets.bottom`, measured, not guessed. **Recommended.**
- (ii) Labels capped with `maxFontSizeMultiplier: 1.5`.

**Files:** `app/(tabs)/_layout.tsx`; test `tests/tabs-layout.test.cjs` (new) or the existing navigation test.
- [ ] **Step 1: Failing test.** With fontScale 2 and a bottom inset of 24, `tabBarStyle.height` is at least the label line height plus the icon plus the inset. With fontScale 1 it is the library default (no style height set).
- [ ] **Step 2:** Implement; gate; screenshot at 2.0 and 1.0 (controller); commit `fix(a11y): tab bar grows with the label size (KAN-186)`.

### Task 5: Pantry rows keep names readable (KAN-185)
**Rule:** when `width / fontScale < 300` (dp; 411 dp at 2.0 gives 205), the row stacks. Above the threshold nothing changes.
- **Stacked row:** the name on up to two lines and the meta on one, full width; under them the status control and the cart, right-aligned.
- **Status control:** keeps its frame but drops the extra outer box padding when stacked.

**Files:** `components/PantryItem.tsx`; tests `tests/pantry-item*.test.cjs` or `pantry-list-status.test.cjs`.
- [ ] **Step 1: Failing tests.**
  - At fontScale 2 and width 411: name `numberOfLines` is 2, and status and cart sit in a second row (`pantry-item-actions-<id>`).
  - At fontScale 1: one row, `numberOfLines` 1, exactly as today.
  - The 48 dp targets and the accessibility labels are unchanged.
- [ ] **Step 2:** Implement; gate; controller screenshots at 2.0 (1920 and 2400, EN and DE) and 1.0; confirm the last row scrolls clear of the add button.
- [ ] **Step 3:** Commit `fix(a11y): pantry rows stack at large font sizes so names stay readable (KAN-185)`.

### Task 6: The shopping add field keeps its width (UX-50)
**Files:** `app/(tabs)/shopping.tsx` (`addBar`, `addField`); test `tests/shopping-screen.test.cjs`.
- [ ] **Step 1: Failing test.** `addBar` has `flexWrap: 'wrap'`; `addField` has `flexGrow: 1` and `flexBasis: 200` (dp). So the button moves under the field when the two don't fit, and stays beside it at font 1.0.
- [ ] **Step 2:** Implement; gate; screenshot DE 2.0 and EN 1.0; commit `fix(a11y): the shopping add field keeps a usable width at large font sizes`.

### Task 7: Pantry filters, option per D-UI-1 (UX-52)
**Starts only after the owner chooses.** Spec for (b):
- **New component:** `components/FilterSheet.tsx`, an RN `Modal` like `StatusSelector`.
- **Sheet title:** `pantry_filter_label`.
- **Category section:** `item_category`, a radio list of `all` plus the present categories, with testIDs `pantry-filter-<key>` (moved from the row).
- **List section:** `filter_section_list`, a "Not on the list" checkbox (`pantry-filter-not-on-list`), shown only while the cart is visible, as today.
- **Sheet buttons:** `filter_clear_all` and `common_done`.
- **Row:** the toggle `pantry-filter-restock`, a `pantry-filter-open` button with a count, and the active category as a removable chip `pantry-filter-active-category`.
- **State and filtering:** unchanged (`index.tsx` state, `filterPantryItems`).

**Files:** `components/FilterSheet.tsx` (new), `app/(tabs)/index.tsx`, `lib/i18n/en.ts`, `de.ts`, `.maestro/slice-3-categories.yaml` (pantry steps); tests `tests/filter-sheet.test.cjs` (new), `pantry-search-screen.test.cjs`, `i18n-catalogue.test.cjs`.

- [ ] **Step 1: Failing tests.**
  - Open, pick Dairy, Done: the list is filtered, the chip shows, and the count is announced once.
  - The chip's ✕ clears the category.
  - Clear all resets the category and Not on the list, and keeps the search.
  - Back closes the sheet.
  - The sheet closes when the household changes.
  - The count is in `filter_open_a11y`.
- [ ] **Step 2:** Implement; update the Maestro pantry steps; gate; commit.

### Task 8: Large-font regression flow (TEST-08)
**Files:**
- `scripts/run-e2e.cjs`: optional `PANTRY_E2E_FONT_SCALE` sets `settings put system font_scale` before the flows and restores 1.0 in cleanup.
- `.maestro/large-font.yaml`, new, run with font 2.0 at the CI size.
- `docs/testing/coverage-matrix.md`: rows LF-01..LF-04.

**The flow covers:**
- Sign-in with the keyboard open reaches password and submit without `hideKeyboard` (KAN-184).
- "Create one" is visible and opens registration (KAN-187).
- Edit Item scrolled to its end: Delete is tappable and the confirmation opens; cancel (UI-01 guard).
- The pantry list shows `pantry-filter-open` or the filter row's first control (Task 7 dependent).

**Decision D-UI-6:** run it in the CI Android job (+~3 min) or as a local pre-PR gate only. Recommended: CI, because the class is invisible at font 1.0.

- [ ] **Step 1:** The flow fails on main's behaviour (run it against the Task 0 APK before Tasks 1–2 land, or prove RED by reverting Task 1 locally).
- [ ] **Step 2:** It passes on the branch; the matrix rows are added; commit `test(e2e): large-font regression flow at font scale 2.0 (TEST-08)`.

---

## 6. Owner decisions (answered 2026-12-03 ~21:59)
- **D-UI-1:** (b) hybrid.
- **D-UI-2:** picking a category leaves the sheet open; it closes with Done or Back.
- **D-UI-3:** all texts in §2 (the (b)/(c) rows; `filter_reset*` is not used) and Task 3 approved as proposed.
- **D-UI-4:** decided after Task 1's GREEN screenshots (the controller shows them to the owner).
- **D-UI-5:** (i) the tab bar grows with the label.
- **D-UI-6:** TEST-08 runs in the CI Android job.
- **Jira (done 2026-12-03 22:02-22:04, read back):** UX-50 = KAN-189 (KAN-45), UX-51 = KAN-190 (KAN-87, discovery, post-beta, not in H2), UX-52 = KAN-191 (KAN-87), TEST-08 = KAN-192 (KAN-88); comments KAN-184 10108, KAN-185 10109, KAN-187 10110, KAN-188 10111.
- **Estimates:** §5 as recorded (no change given).
- **Names:** this package is H2; KAN-56 becomes H3, KAN-181 becomes H4. H1's CSV rows are added with 20 owner minutes.
