# Package F1 (first use and the item form) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development. Steps use checkbox (`- [ ]`) syntax.

**Goal:** a first-time user sees what PantryFlow is and where to start, and the item form shows every choice, puts the common ones first and says what is optional.

**Sources:**
- **Owner decisions 2026-12-02:** F1 before F2; landing tab stays Pantry (option a); no card redesign of sign-in/registration; KAN-128's remaining work (KAN-130) goes into F1.
- **Findings:** the usability re-run ([report](../quality/2026-12-01-usability-rerun.md) §4 items 3, 4, 8; finding 8 of the pilot), the auth-screen review of 2026-12-02 (items 1–5), and the [form layout evaluation](../quality/2026-11-19-form-layout-evaluation.md) §3 for KAN-120.

**Approved by the owner on 2026-12-02 (~01:35 CET):** the nine texts below, D-F1-1 to D-F1-4 as recommended, D-F1-5 answered (the v2 package is held in the owner's HouseholdKit brand folder; SHA-256 checked), and the estimates.

**Estimates (metrics pilot; recorded 2026-12-02 ~01:20 CET before implementation; source: agent proposal, accepted by the owner ~01:35):**

| Ticket | Task | Estimate |
|---|---|---|
| KAN-120 (UX-06B) | 1 | ~60 min |
| KAN-156 (UX-28) | 2 | ~40 min |
| KAN-130 (KAN-128 remainder) | 3 | ~45 min |
| KAN-97 (UX-07, first-use part) | 4 | ~50 min |
| package | final review, fixes, Maestro, PR, CI wait | ~45 min |
| **package F1 total** | tasks 1–5 without planning | **~4 h** |

**Measurement:** as in package E: ticket cycle from the implementer dispatch to a clean task review; ticket runtime summed from the subagent reports; package cycle from branch creation to merge or Fertig; usage-limit waits logged as pauses and reported in `excluded_wait_min`; owner minutes asked at the end. Rows: one per ticket plus `package-F1`.

**Out of scope:** F2 (KAN-161, KAN-160, KAN-170, names in result dialogs); categories and filters (package G); KAN-128 item 6, the rights and trademark disposition (package L, before public distribution); dark mode; any build or Play change (separate go).

## Global Constraints
- Branch `pantryflow/package-f1` from main; app root `pantry-flow/`; one commit per task (plus fix commits), one PR.
- Gate before every commit: `npm run test:fast`; no suppressions; no hosted operation, push or Play change by implementers.
- Texts: only the approved ones below (EN and DE, added to `lib/i18n/en.ts` and `de.ts` with the i18n pin tests). Everything else reuses existing keys. German strings in KAN-120 must not grow.
- Touch targets stay at least 48 dp; every new text reaches TalkBack once (no duplicate spoken labels); EN/DE at the largest font scale must not clip.
- Existing testIDs stay. Maestro: the controller runs the full suite at 1080x1920 and 1080x2400 before the PR (package D rule R7).

## Review Focus
1. **Largest font scale, German:** the brand header, the sign-in hint and the wrapped chips must not clip or push the primary button off a 1080x1920 screen without scrolling to it. Task 3 and Task 4 screen tests render with `fontScale` 2 where the test setup supports it; the controller checks it on the emulator.
2. **A household with no items, or with every item in Other:** the chip order falls back to the fixed order and Other stays last (Task 2 unit tests).
3. **Chip order while choosing:** Add Item stays open for several items (KAN-145); the order must not move between items or after a save (Task 2 screen test).
4. **Signed-out first launch in German:** every new text has a DE value and the encoding guard passes (Task 4 i18n test).
5. **TalkBack:** the logo is decorative (not focusable); "PantryFlow" is read once as the header; the disabled-button hint is read with the button (Task 3 and 4 screen tests assert accessibility props).

---

## Tasks

### Task 1: Form spacing and chips that wrap (KAN-120 / UX-06B)
**Files:** `components/OptionChips.tsx`, the auth screens in `app/(auth)/`, `app/auth/` (callback), `app/add-item.tsx`, `app/edit-item/[id].tsx`, `app/shopping-item/`, `lib/theme.ts` (shared form styles if needed); their screen tests.
- Apply the evaluation's §3 convention for the eight open findings M1, M2, M4, M5, M6, M8, L4, L8. Check each against the current code first; one already fixed by a later package gets a one-line note in the commit message, not a change.
- **Chips wrap (D-F1-1):** `OptionChips` lays its chips out in wrapping rows instead of a horizontal ScrollView, so no choice is hidden at the right edge (re-run §4 item 4). Roles `radiogroup`/`radio`, labels and 48 dp targets unchanged. Affects Add Item, Edit Item and the Settings language row.
- No new texts. Tests: screen tests assert the spacing values per role (evaluation §3) and that every chip of a 12-option group renders without a horizontal scroll container; existing testIDs unchanged.

### Task 2: Chips ordered by use (KAN-156 / UX-28)
**Files:** create `lib/chip-order.ts` + `tests/chip-order.test.cjs`; modify `app/add-item.tsx`, `app/edit-item/[id].tsx`.
**Produces:** `orderByUsage(options: readonly string[], values: readonly string[]): string[]`. It counts how often each option appears in `values` (the household's loaded pantry items' categories or locations), sorts by count descending, keeps the fixed order on ties and when `values` is empty, puts `'other'` last always, and ignores values not in `options`.
- Add Item and Edit Item compute the order once when the form opens (memo on mount, not on every pantry change), so it doesn't move while the user chooses or between items in Add Item.
- No new texts. Tests: unit (ordering by count, ties, empty pantry, Other last even when most used, unknown values ignored); screen (order fixed across two saves in Add Item; Edit Item shows the item's current value selected).

### Task 3: PantryFlow header on sign-in and registration (KAN-130, the remainder of KAN-128)
**Prerequisite (D-F1-5):** the owner provides the path of the approved brand package v2 (`PantryFlow_HouseholdKit_Android_Brand_Assets_v2.zip`, SHA-256 `04b0ef4b3c0e20b81f053ca2ba0d35f530ac42b945afe68591b75a5c37100583`). The controller verifies the checksum before copying anything.
**Files:** add `assets/brand/in-app/pantryflow-logo.png` (from the package's `in_app/pantryflow_logo.png`, byte-identical); extend `assets/brand/README.md` (file, size, use, SHA-256, provenance); create `components/BrandHeader.tsx` + screen test; modify `app/(auth)/login.tsx`, `app/(auth)/register.tsx`; extend `tests/launcher-icons.test.cjs` or a new brand-asset test (file present, checksum matches the README).
**Produces:** `BrandHeader()`: the logo (decorative: `accessible={false}`, ~64 dp, aspect ratio kept), "PantryFlow" as real text (`accessibilityRole="header"`), and the tagline `brand_tagline` below it.
- Placement (D-F1-4): above the title on sign-in and registration only. The raster wordmarks are not used: the name is text, so it scales, stays sharp and is read by TalkBack.
- Text: `brand_tagline` (below). "PantryFlow" is a name and is not translated.
- Tests: header renders logo + name + tagline; the logo is not accessible; the name has the header role; both auth screens include it.

### Task 4: First use (KAN-97 / UX-07, first-use part)
**Files:** `app/(auth)/login.tsx`, `app/(auth)/register.tsx`, `app/(tabs)/index.tsx`, `components/EmptyState.tsx`, `app/add-item.tsx`, `lib/i18n/en.ts`, `lib/i18n/de.ts`; their screen tests; the KAN-97 rows in `docs/testing/coverage-matrix.md`.
- **Sign-in title (D-F1-2):** `auth_login_title` becomes "Sign in" / "Anmelden", because first-time users land on this screen.
- **Disabled button hints:** while Sign In is disabled, `auth_login_hint` shows below it; while Create Account is disabled, `auth_register_hint`. The hint is linked to the button for TalkBack (`accessibilityHint`), and disappears once the button is enabled.
- **Resend in its own row:** the resend link moves out of the "Create one" row into a separate row with `auth_resend_prompt` before it; 48 dp target; existing testID `login-resend-confirmation` kept.
- **Name hint (D-F1-3):** `auth_name_hint` below the Name field on registration.
- **Pantry empty state:** subtitle becomes `empty_pantry_subtitle` (new value), and a second, secondary button `empty_pantry_shopping_cta` switches to the Shopping tab. `EmptyState` gets optional `secondaryLabel` and `onSecondaryPress` props. The title "Your pantry is empty" is unchanged (Maestro asserts it).
- **Optional fields:** Add Item shows `item_optional_hint` once, below the Category label (not on Edit Item).
- Tests: each hint appears and disappears with the button state; the resend row is separate and keeps its testID; the empty state's second button navigates to Shopping; EN and DE values present (i18n pin tests); matrix rows updated.

### Task 5: Final review, Maestro, PR
- Opus whole-branch review (app code), one fix wave if needed, haiku/sonnet re-review per the global rule.
- Controller: Maestro full suite at 1080x1920 and 1080x2400; emulator check of Review Focus 1 and 5 (largest font, German, TalkBack spot check).
- One PR; merge only on the owner's go. Jira Fertig after the merge (standing instruction). No version bump or build (separate go).

## Approved texts (EN / DE, 2026-12-02)

| Key | EN | DE |
|---|---|---|
| `brand_tagline` (new) | Your pantry and shopping list in one place. | Dein Vorrat und deine Einkaufsliste an einem Ort. |
| `auth_login_title` (changed) | Sign in | Anmelden |
| `auth_login_hint` (new) | Enter your email and password to sign in. | Gib deine E-Mail und dein Passwort ein, um dich anzumelden. |
| `auth_register_hint` (new) | Fill in all fields to create your account. | Füll alle Felder aus, um dein Konto zu erstellen. |
| `auth_resend_prompt` (new) | Registered but not confirmed yet? | Registriert, aber noch nicht bestätigt? |
| `auth_name_hint` (new) | Saved with your account. Other users don't see it. | Wird mit deinem Konto gespeichert. Andere Nutzer sehen ihn nicht. |
| `empty_pantry_subtitle` (changed) | Add what you have at home, or start with your shopping list. | Füge hinzu, was du zu Hause hast, oder fang mit deiner Einkaufsliste an. |
| `empty_pantry_shopping_cta` (new) | Go to shopping list | Zur Einkaufsliste |
| `item_optional_hint` (new) | Category and location are optional. | Kategorie und Lagerort sind optional. |

## Decisions for the owner
- **D-F1-1 Chips wrap** instead of scrolling sideways (all choices visible; the form gets taller). Recommended.
- **D-F1-2 Sign-in title** "Sign in" instead of "Welcome back" (first-time users land there). Recommended.
- **D-F1-3 Name field:** keep it required with the hint above (recommended), or make it optional (changes sign-up validation; the profile keeps an empty name).
- **D-F1-4 Brand placement (D-9, in-app part):** PantryFlow logo + name as text + tagline above the title on sign-in and registration only. No HouseholdKit mark or attribution in the app for now (the site and Impressum carry it). Recommended.
- **D-F1-5 Brand package v2:** the path of the approved v2 package, so Task 3 can copy `in_app/pantryflow_logo.png` with its checksum. Without it, Task 3 waits and F1 ships Tasks 1, 2 and 4.

## Jira
- KAN-120 (task 1), KAN-156 (task 2), KAN-130 (task 3; KAN-128 stays In Arbeit until item 6 is settled in package L), KAN-97 (task 4: first-use part only; the ticket stays open for its remaining acceptance criteria — the full first-use walkthrough in EN/DE and the external study, KAN-99). Fertig after the merge, per ticket, with read-back.
