# Package H2 follow-up Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development. Steps use checkbox (`- [ ]`) syntax.

**Status: APPROVED scope (owner, 2026-12-04 ~00:16 and ~00:30).**
- **Sources:** the owner's H2 review, the UI/UX review decisions G1–G5, and the rule "one Maestro regression run at the end of every package/follow-up".
- **Branch:** `pantryflow/package-h2-followup` (worktree `C:/pf22`) from the H2 head `4b89e38`. It is rebased onto main after PR #167 merges, and its PR opens only then, so CI runs Android once.

**Goal:** finish the H2 refinements and the release-relevant UX fixes the owner approved, with no new texts.

**Tech stack:** React Native 0.88 / Expo 58, Jest + RNTL, Maestro, as in H2.

## Scope (owner decisions, verbatim intent)
| # | Ticket | Change |
|---|---|---|
| 1 | KAN-188 | Reset screen: "For" / "Für" alone on line 1, the address on line 2 (bare label, no Unicode joiners, no new text). |
| 2 | KAN-191 | Filters sheet "Clear all" also resets "Low or out". It keeps the search. |
| 3 | UX-08 (no ticket; traced in this plan) | Shopping rows: the name button gets `accessibilityHint` = existing `item_edit_hint` ("Edit item" / "Artikel bearbeiten"). No visual change. |
| 4 | UX-03 (no ticket; traced in this plan and KAN-185's "also check") | The pantry Add button hides while the list scrolls down and shows again on scroll up. |
| 5 | UX-13 (no ticket; traced in this plan) | Compact sign-in header on short screens at large fonts: the brand tagline is hidden when `height / fontScale < 480` dp. |
| 6 | KAN-193 (UX-53) | "Privacy policy" link (existing `settings_privacy_policy`) under Create Account on registration and on sign-in. It opens the same localized URL as Settings; a failed open shows `err_open_link`; 48 dp; link role. |
| 7 | KAN-191, KAN-192 | SonarCloud: S6759 (FilterSheet read-only props), S2681 (braces in the run-e2e signal handler), S7723 (`new Error`). |
| 8 | KAN-191, KAN-192, KAN-189 | Parked H2 items:<br>- the coverage-matrix TEST-08 contract line;<br>- the `returnFocusTo` screen test gets a distinct node per button;<br>- pins for the sign-in email assertion, the two scroll steps and the register assertion order;<br>- the `visibilityPercentage` pin works on CRLF checkouts;<br>- the `shopping.tsx` comment at about line 98;<br>- the `shopping-screen` test comment. |

## Rulings for unspecified details
- **F-1 (scope 4, Add button hide):**
  - **Hide:** after the list has scrolled down by at least 24 dp in one direction.
  - **Show:** on any upward scroll of at least 8 dp, at the top (offset < 24), and whenever the list does not scroll (content shorter than the frame).
  - **Screen reader:** while TalkBack is on (`AccessibilityInfo.isScreenReaderEnabled` + change listener), the button never hides, so it never moves under the user's focus.
  - **Animation:** a translateY slide (`Animated`, native driver). With reduce motion (`AccessibilityInfo.isReduceMotionEnabled`), the position switches without animation.
  - **Hidden state:** `pointerEvents="none"` and `accessibilityElementsHidden` / `importantForAccessibility="no-hide-descendants"`.
  - **Keyboard:** the existing keyboard lift stays.
  - **Maestro:** flows that tap `pantry-fab-add` (`slice-1-1`, `slice-3-entry`) must still pass. If a flow scrolls down before a tap, it scrolls up first or waits for the button.
  - **Cost if wrong:** a flow step or a TalkBack path needs adjusting.
- **F-2 (scope 5, header):**
  - At 1080x1920 (731 dp) the header compacts at fontScale > 1.52. At 1080x2400 (914 dp) it compacts at fontScale > 1.9. At 1.45 (the owner's phone) and at 1.0 nothing changes.
  - The logo and the app name stay; only the tagline goes.
  - **Cost if wrong:** the threshold number moves.
- **F-3 (scope 6, placement):**
  - The link sits under the primary button area, as a row like the existing link rows, wrapping, centred, 48 dp, link role.
  - On sign-in it goes below the resend row. On registration it goes below Create Account and above the switch row.
  - Reuse `LegalLinks`' open logic (one helper, not a copy).
  - **Cost if wrong:** a placement tweak.

## Estimates (metrics pilot; recorded 2026-12-04T00:31+01:00 before implementation; agent proposal calibrated from H2's measured task times, 2–5 min each)
| Task | Scope | Estimate |
|---|---|---|
| 1 | scopes 1 + 2 + 3 (small screen changes) | ~10 min |
| 2 | scope 4 (Add button hide) | ~15 min |
| 3 | scopes 5 + 6 (auth header + privacy link) | ~12 min |
| 4 | scopes 7 + 8 (Sonar + parked tests/docs) | ~12 min |
| package | final review (sonnet), fix wave, APK build, ONE Maestro regression run at 1080x1920 (owner rule), PR after #167 merges, CI | ~75 min |
| **total** | | **~2 h** (range 1½–3 h) |

**Measurement:**
- All times are taken from `date`, git commit times or file mtimes, never typed by hand (H2 lesson).
- Agent runtimes come from the subagent notifications.
- One CSV row per ticket touched plus `package-H2-followup`, after the merge.

## Global constraints
- **No new texts.** Existing keys only: `item_edit_hint`, `settings_privacy_policy`, `err_open_link`; the KAN-188 label comes from the existing `reset_new_password_for` text split at `{email}`.
- **Gate:** `npm run test:fast` exit 0 before every commit. Stage explicit paths only.
- **Unchanged:** at font 1.0, except the new privacy link rows (scope 6) and the Add button behaviour (scope 4). iOS branches untouched. Touch targets at least 48 dp; no `maxFontSizeMultiplier`.
- **Implementers** never run the emulator or Maestro. The controller runs the one regression run at the end.
- **Models:** implementers and reviews on sonnet, small diffs on haiku. The final review is sonnet (UI/tests/docs branch).

## Tasks
### Task 1: Small screen changes (KAN-188, KAN-191, UX-08)
**Files:** `app/auth/reset.tsx`, `components/FilterSheet.tsx` or `app/(tabs)/index.tsx` (Clear all handler), `components/ShoppingItem.tsx`; tests in the existing reset, filter-sheet / pantry-search-screen and shopping tests.
- [ ] RED: the reset screen renders `reset-email-label` = the text before `{email}`, trimmed ("For" / "Für"), and `reset-email` = the address, as two Texts.
- [ ] RED: Clear all sets restock off and keeps the query.
- [ ] RED: the shopping name button has `accessibilityHint` = `item_edit_hint`.
- [ ] Implement; gate; commit `fix(h2): reset address on its own line, Clear all resets Low or out, shopping row edit hint (KAN-188, KAN-191)`.

### Task 2: Add button hides while scrolling down (UX-03)
**Files:** `app/(tabs)/index.tsx` (or a small `hooks/useHideOnScroll.ts` with a pure reducer), tests.
- [ ] RED:
  - the pure scroll-direction logic per ruling F-1 (thresholds, top, short list);
  - screen: the button hidden after a simulated down-scroll and shown after an up-scroll;
  - never hidden with the screen reader on;
  - hidden state not focusable or tappable.
- [ ] Implement; gate; check the `.maestro` flows that tap `pantry-fab-add` (no change expected); commit `feat(pantry): the Add button gets out of the way while scrolling down (UX-03, KAN-185)`.

### Task 3: Compact auth header and privacy link (UX-13, KAN-193)
**Files:** `components/BrandHeader.tsx`, `app/(auth)/login.tsx`, `register.tsx`, `components/LegalLinks.tsx` (extract the open helper), tests.
- [ ] RED:
  - the tagline is hidden at height/fontScale < 480 and shown otherwise;
  - the privacy link exists on both screens, opens `legalUrl('privacy', locale)`, shows `err_open_link` on failure, has the link role and minHeight 48.
- [ ] Implement; gate; commit `feat(auth): privacy link on sign-in and registration, compact header on short screens (KAN-193)`.

### Task 4: Sonar and parked test/doc items (KAN-191, KAN-192)
**Files:** `scripts/run-e2e.cjs`, `components/FilterSheet.tsx` (Readonly props), `tests/run-e2e-flows.test.cjs`, `tests/pantry-search-screen.test.cjs`, `tests/shopping-screen.test.cjs`, `app/(tabs)/shopping.tsx` (comment), `docs/testing/coverage-matrix.md`.
- [ ] Each changed pin RED on a broken copy, then GREEN; gate; commit `chore(h2): Sonar findings and parked test/doc fixes (KAN-191, KAN-192)`.

### Final
- [ ] Final review (sonnet) and one fix wave if needed.
- [ ] APK build.
- [ ] ONE full Maestro regression run at 1080x1920, animations off.
- [ ] Rebase on main after #167 merges.
- [ ] PR; CI; owner merge.
- [ ] Then Jira Fertig per ticket with the owner's go: KAN-188, KAN-191, KAN-192, KAN-193.
