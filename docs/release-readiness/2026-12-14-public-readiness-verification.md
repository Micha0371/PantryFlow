# Public readiness verification (KAN-78)

**Date:** 2026-12-14. **Checked against:** origin/main `59723ee`; the live website fetched read-only (GET) on 2026-12-14 at 03:24 UTC. **Status:** verification record for review. It authorizes no publication, website change, hosted action, DNS or SMTP change, or purchase. Not legal advice.

KAN-78 asks that the public documents match what the app collects, keeps and does; that the external deletion route, support ownership, incident response and backup/recovery are verified; and that website extras are not confused with mandatory information or with telemetry. This record checks each public claim against its source of truth. Where a claim rests on a dated record or a provider statement and was not re-read, it says so. Names, addresses and phone numbers on the public pages are not repeated here.

## 1. Pages fetched

Each page answered HTTP 200. Hash = SHA-256 of the raw HTML received (first 16 hex digits). The pages contain no script, no external resource and no cookie-setting element (checked in the HTML; response headers and cookies were not inspected in this session).

| URL (https://householdkit.app…) | SHA-256 (16) |
|---|---|
| `/pantryflow/privacy` (EN, "Version of 2 December 2026") | `ad81f85094c8…` |
| `/pantryflow/datenschutz` (DE, "Stand: 2. Dezember 2026") | `95909c95bbbe…` |
| `/pantryflow/delete-account` (EN) | `e0cf91a99e08…` |
| `/pantryflow/konto-loeschen` (DE) | `07ea7ce41659…` |
| `/impressum` (DE with an English section) | `416e89e2283b…` |
| `/` (home) | `215f34f52d25…` |

The same four paths are the ones the app opens (`pantry-flow/lib/legal-links.ts`). A path `/imprint` returned the home page's bytes (identical hash), so it is not a separate page.

## 2. Claim-by-claim

Verdicts: **Match** (checked at the source now), **Match, record** (supported by a dated record that was not re-read, named), **Drift** (public text and the delivered product differ), **Gap** (no evidence recorded), **Owner** (only the owner can check).

| # | Public claim | Source of truth | Verdict |
|---|---|---|---|
| C1 | Stored: email and password hash, profile name and language, household, pantry items (name, status, category, location), shopping list | `supabase/migrations` tables `profiles`, `pantry_households`, `pantry_household_members`, `pantry_items`, `pantry_shopping_items`; the deletion tables hold request state only | **Match** |
| C2 | No advertising, tracking, analytics, selling or sharing | `pantry-flow/package.json` dependencies contain no analytics or advertising SDK; the only telemetry SDK is Sentry | **Match** |
| C3 | Crash reports only; no items, household, email, name, account or phone identifier; IP not stored; no screenshot, replay or tracing | `lib/crash-reporting.ts` (`sendDefaultPii: false`, session tracking, screenshots, view hierarchy, tracing, replay, failed-request capture off; integrations filtered) and `lib/crash-scrub.ts` (`scrubEvent` deletes `user`, `extra`, `server_name`, keeps only `app`, `device`, `os`, `runtime` contexts, scrubs texts and breadcrumbs) | **Match** for the app side. "IP not stored, location removed" is a Sentry project setting, not code: **Match, record** (OPS-01 / KAN-104, beta-entry checklist B2) |
| C4 | Sentry storage in the EU (Frankfurt); deleted after at most 90 days | [deletion-retention-boundaries](2026-11-26-deletion-retention-boundaries.md), amendment 2026-12-13: Developer plan, 30-day retention now; "up to 90 days" kept as the upper limit by owner decision | **Match, record** (true as an upper limit) |
| C5 | Permissions: internet and network state (0.1.0 also vibration) | `app.json` blocks storage, overlay and `VIBRATE`; `scripts/release-config.cjs` lists INTERNET and ACCESS_NETWORK_STATE as the reviewed set | **Match** for the current manifest. The "0.1.0 also vibration" remark is historical and rests on the beta-entry record, not on today's source |
| C6 | Supabase hosts database and sign-in in Frankfurt; logs about one day | Beta-entry checklist B5 and the hosted record (Frankfurt, Free plan); log period is a provider fact | **Match, record**; the one-day log period was not re-read |
| C7 | Confirmation emails through Resend; Resend keeps copies 30 days | Retention record class 5 and the 2026-12-07 review (Resend's 30 days is a provider claim read from its public documentation) | **Match, record**, provider claim not re-read. See D1 for the other mail the app now sends |
| C8 | Beta runs on a free plan; no backups; deleted data cannot be restored; may pause after about a week | Retention record class 7 (FV-A1 2026-11-21: Free plan, no backups, no point-in-time recovery); checklist B5 | **Match, record** |
| C9 | External deletion route: email from the registered address; reply within 3 days; confirmation; deletion of account, profile, household, items, list; confirmation | [Interim reset and deletion runbook](2026-11-21-interim-reset-deletion-runbook.md) (line quoting the 3-day wording) and the operator guide's period (3 days, owner 2026-12-12); the B3 rehearsal of 2026-11-30 | **Match, record**. A fresh round-trip is an owner action (section 4) |
| C10 | After deletion, an hourly job removes the sign-in-flow record within about an hour | Retention record, amendment 2026-12-13: job `pf_purge_orphan_flow_states` applied on hosted 2026-12-08; read on hosted by the owner 2026-12-13: 0 orphan rows, 123 successful runs, 0 failed; the record states that no single removal time was observed | **Match, record** ("normally", as the page says) |
| C11 | Households cannot be shared during the beta | No invitation or household-management UI in `app/` | **Match** |
| C12 | Support, privacy and deletion contact is one address | `lib/support.ts` `SUPPORT_EMAIL` is the address on all four pages (compared) and is shown in Settings and on the delete-account screen | **Match** |
| C13 | The app links the privacy policy and the deletion page | `lib/legal-links.ts` and the `LegalLinks` component in Settings; privacy link on sign-in and registration (KAN-193); all four target URLs answered 200 | **Match** |
| C14 | DE and EN say the same | Compared the key facts line by line in both languages (3 days, 90 and 30 days, Frankfurt, no backups, forgotten-password handling, version date) | **Match** |
| C15 | The website sets no cookies, uses no analytics or tracking, loads nothing from third parties | HTML of all six pages: no `<script>`, no external `src` or `href` to another host. Headers and cookies not inspected here; the 2026-12-13 amendment records no cookie and the security headers | **Match** for the HTML; **Match, record** for headers |
| C16 | An Impressum exists | `/impressum` answers 200 and carries the § 5 DDG block in German and English | **Match** (content adequacy is for the legal review) |
| C18 | Other privacy-page statements: support correspondence kept 90 days after closure; Sentry account and project metadata stored in the USA under the EU-US Data Privacy Framework; Supabase may process some service metadata outside the EU; crash reports cannot be found or deleted for one tester; some technical records remain after deletion; Cloudflare processes request logs for the website | Retention record (class 6 support correspondence, class 8 crash events, amendment 2026-12-07 and the Sentry processor review); Cloudflare logs are a provider fact | **Match, record**; provider terms not re-read |
| C17 | Email to the mailbox is processed by Google Workspace; Play tester list holds testers' Google addresses | Policy text only; Play Console and the Workspace terms are owner-side | **Owner** |

## 3. Differences and gaps

- **D1 (Drift, privacy text understates delivered behaviour).** The policy says: "During the beta, a forgotten password is handled the same way: we delete the account … Your beta data is lost in that case." The app code already has a forgot-password screen, reset route and a "Forgot password" link on sign-in (added 2026-12-03, KAN-55; link `login-forgot-password`), and the 0.1.3 (5) AAB, which the owner reported as published to Google Play on 2026-12-05 (owner statement, no independent Play Console inspection), was built from main `7e42161`, whose `login.tsx` carries the link (`f9f3871` is an ancestor; checked 2026-12-14). A tester on 0.1.3 can request a reset email. Consequences if recovery is live for testers: (a) the sentence about deleting the account no longer describes the product, (b) the policy names Resend only for "confirmation emails", but the reset email is also sent through Resend. Hosted/device qualification of recovery remains KAN-56 and KAN-67 is open, so whether recovery is reachable end to end for testers is **not shown by this record**. Two older documents still say "no password recovery" (beta-entry checklist line 180; `docs/quality/2026-11-30-quality-assessment.md` line 396); they predate the feature. Needs an owner decision: correct the policy, or keep recovery unavailable to testers. A website change is, per the standing rule, an owner decision (the website follows what Play delivers); this is not done here.
- **D2 (Expected, not a gap).** The in-app deletion route is absent from the public pages. The 0.1.3 (5) source (`7e42161`) has no `app/delete-account.tsx` at all (checked 2026-12-14); on main the screen exists and its Settings entry is gated by the build flag `EXPO_PUBLIC_ACCOUNT_DELETION`, off in release builds unless built with `--deletion-entry=on`. That is consistent: the deletion pages describe the email route, which is what is delivered. In-app deletion text waits for Play availability.
- **D3 (Date).** The policy still carries "2 December 2026", while the deletion pages were rewritten on 2026-12-13 (site PR #8). The retention record states that the privacy pages' wording still holds. A re-dated version is only needed if D1 is corrected.
- **G1 (Gap, incident response).** No written incident-response or personal-data-breach procedure exists for the app or its operator. The only "incident" rules in the repository are stop-rules for hosted rehearsals. Single operator; contact address as above. Needs an owner-authored short procedure (who decides, notification route, supervisory-authority and tester notice, the 72-hour clock under the GDPR) or a recorded risk acceptance for the closed test. The quality assessment of 2026-12-05 (`docs/quality/2026-12-05-codex-quality-assessment.md` line 201) lists incident response as not established, which corroborates this. Not written here, because the content is a legal and operational decision.
- **G2 (Gap, support ownership).** The support owner is the single operator and the response period is 3 days (policy, operator guide). No cover or absence arrangement is written down. Consider whether to state one.
- **G3 (Backup and recovery).** The position is disclosed and accurate: no backups on the Free plan. The restore ledger (OD-B5, the account-lifecycle overview) and the populated restore rehearsal (KAN-67) are still open. Not verified, because the work is not done.
- **G4 (Play listing text and data-safety answers).** The listing texts (EN/DE) were given in chat and are not saved in the repository; the Data safety answers, the deletion-URL field and the trader declaration are Play Console content. Nothing to compare in the repository. See section 4.

## 4. Owner checks and sends (not done here)

1. **Play Console:** open the Data safety form and compare it with C1–C3, C5–C8 (data types collected: account, app activity, crash logs and diagnostics; encrypted in transit; deletion available); confirm the deletion-URL field holds the delete-account page; confirm the trader declaration is filed and what it makes public; compare the saved listing text with this record.
2. **Round-trips:** a deletion request mail from a throwaway tester address, to confirm the mailbox answers within 3 days and the steps match the page. The 2026-11-30 B3 rehearsal is prior evidence for the runbook; a fresh round-trip is recommended because the mailbox and the pages changed on 2026-12-13.
3. **D1:** decide whether password recovery is available to testers, and whether to correct the privacy text before the closed test.
4. **G1 and G2:** write or accept the incident procedure and the cover position.
5. The legal review, or the written risk acceptance for it, and the section 11 checks of the legal readiness record, remain with the owner (see the private legal-readiness record).

## 5. What this record does not show

KAN-59 (deletion isolation, retention disclosures and external requests) and KAN-43 (T3) are still open. KAN-46 (T6), including KAN-66 (sender operational risks) and KAN-67 (backup and restore rehearsal), are still open. Provider statements (Resend 30 days, Supabase log period, Sentry settings) rest on dated records and were not re-read. No hosted system, Play Console or mailbox was touched.

## 6. Update 2026-12-18: D1 and D3 resolved

- **D1 resolved.**
  - KAN-56 (Fertig) qualified password recovery on Android with app 0.1.4 (6) from Google Play internal testing ([record](../testing/2026-12-16-kan-56-hosted-recovery.md), #299 `d35d30c`). Reset emails go through Resend.
  - The site PR `householdkit-site` #10 (merge `0012ca0`) changed the privacy pages (EN/DE):
    - (a) the forgotten-password paragraph now describes the reset in the app from app version 0.1.4: "Forgot password?" on the sign-in screen, a link valid 5 minutes, opened on the same phone. Deleting the account on request is kept as the fallback.
    - (b) the Resend bullet names password reset emails next to the confirmation emails.
  - The deletion pages (EN/DE) now say that each reset request also creates a sign-in flow record, and which records remain until the account is deleted.
  - Owner question 3 of section 4 is answered (owner go for the page texts, 2026-12-18): recovery is available to testers. Testers on 0.1.3 (5) could already request reset emails from 2026-12-05 (publication on that date per owner statement, see D1), so the pages lagged the app until this change; they now match.
  - C7's pointer to D1 is covered: the Resend bullet now names the password reset emails.
- **D3 resolved.** The privacy pages carry "Version of 18 December 2026" / "Stand: 18. Dezember 2026". The interim date of 15 December came with site #9.
- **Live check, 2026-12-18 14:42:**
  - All 9 addresses on `householdkit.app` and `householdkit-site.pages.dev` return 200 and are byte-identical to site main `0012ca0`.
  - No `Set-Cookie`. The content security policy, `Referrer-Policy: no-referrer` and `nosniff` are present.
- **Still open (owner):**
  - Tell the testers about the policy change, as the policy promises.
  - The legal review before the closed test now also covers this text.
  - The private legal-readiness record has the matching update note.
