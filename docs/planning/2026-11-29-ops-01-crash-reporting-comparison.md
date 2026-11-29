# OPS-01 comparison note: crash and error reporting for the supervised Android beta (B2, KAN-104)

**Status:** decision brief, 2026-11-29. **Owner decision 2026-11-29: option A, Sentry with EU storage, selected.** The selection does not authorize the integration: it needs the owner's separate approval (critical-path step 6 in the [beta checklist](../release-readiness/2026-11-21-beta-entry-checklist.md#critical-path-and-approval-gates-2026-11-29)). **Nothing is integrated.** No vendor account, SDK, key or upload exists. The owner selects (decision record [§3](2026-11-19-slice-3-decision-record.md#3-s3-q6--ops-01--crash-and-error-reporting-conditional-approval), S3-Q6); integration starts only after that, under KAN-104's acceptance criteria. Not legal advice: the DPA and the transfers need the same legal review as the privacy notice (B5).

**Sources:** the vendors' own pages, read on 2026-11-29. Each fact used for the decision was read on the vendor page itself, and checked a second time on that page. Facts that could not be confirmed are marked **unverified**.

## What the beta needs (fixed by the decision record and KAN-104)

- Crashes and unhandled errors only: no analytics, session replay, performance tracing or release-health sessions.
- No automatic paid overages.
- Events carry no pantry or shopping contents, item names, email addresses, tokens, recovery URLs or credentials; scrubbing is configured and tested.
- Test builds (`com.pantryflow.test`) and release builds are kept apart, or reporting is off in test builds.
- JavaScript and native Android crashes from a release-configured build, with readable stack traces (Hermes source maps, R8 mapping).
- The upload token stays in secret handling (never in the repository or a command line).
- The processing is never described as EU-only just because an EU storage region is chosen.

## Options

| | **A. Sentry, EU storage** (preferred in §3) | **B. GlitchTip, hosted EU** | **C. Bugsnag / SmartBear** | **D. No service for the supervised beta** |
|---|---|---|---|---|
| **Where events are stored** | Frankfurt, chosen when the organization is created; cannot be changed later ([Data Storage Location](https://docs.sentry.io/organization/data-storage-location/)) | Frankfurt, DigitalOcean FRA1, separate EU instance `eu.glitchtip.com` ([Hosted Architecture](https://glitchtip.com/documentation/hosted-architecture)) | **No EU region named** on the pricing page or the React Native guide; third-party claims of an EU endpoint are unverified | Nothing leaves the phone |
| **What is processed outside the EU** | Stored in the US whatever the region: user accounts, organization settings, audit logs, project metadata, DSN keys, usage data, among others (same page) | Cloudflare routing and WAF, Stripe (billing), Chatwoot (US, support), Burke Software (US operator) (same page) | Unknown | — |
| **Transfer mechanism, DPA** | EU-US Data Privacy Framework, with Standard Contractual Clauses if it is invalidated; DPA accepted electronically ([DPA](https://sentry.io/legal/dpa/)) | Standard Contractual Clauses in GlitchTip's DPA (architecture page); the DPA PDF did not load: **how it is concluded is unverified** | DPA and subprocessor pages not found: **unverified** | — |
| **Free tier** | Developer: 5k errors, 1 user; the [pricing](https://sentry.io/pricing/) page states a "30-day lookback", which is not the deletion period. Event retention for this organization: **at most 90 days** (billing API, 2026-11-29; see the correction under Recommendation) | 1,000 events per month, 30 days ([pricing](https://glitchtip.com/pricing)); uploaded release and debug files count as one event per megabyte (research note, **unverified** on a second read) | Free: 7 days' retention; the event quota on the page is not clearly tied to the free tier ([pricing](https://www.bugsnag.com/pricing)) | Free |
| **Overage** | The Developer plan has no spend threshold and no on-demand spend ("Set maximum spend threshold: No"), so nothing is billed; events beyond the quota are dropped | Throttling by default; on-demand billing is opt-in with a cap, so nothing is billed by default | Per-project setting; "capture every event" can move the account to a paid tier after repeated daily overruns (research note, **unverified** on a second read) | — |
| **Cheapest paid plan** | Team, $29 a month ($26 annual), 50k errors, 90-day retention | Small, $15 a month, 100k events, 90 days | Unclear on the page | — |
| **React Native / Expo** | `@sentry/react-native` with an Expo config plugin; Hermes source maps and R8 mappings uploaded by a Gradle plugin, no EAS needed; recent releases name RN 0.88 and the New Architecture. Native crash capture on Android is documented through a test call; the Java/Kotlin and NDK coverage is not stated as a matrix | Uses the Sentry SDK; GlitchTip's own React Native page says native crashes and JS errors are captured, but sessions are not supported (`autoSessionTracking: false`), and R8 mapping and Hermes source-map support are **not stated** | `@bugsnag/react-native` / `@bugsnag/expo`; Hermes, NDK and New Architecture **not stated** | — |
| **SDK footprint** | Not published; to be measured in the preliminary build (APK size, native modules) | Same SDK as A | Unknown | None |
| **Operational overhead** | Hosted; one organization (EU), separate projects or environments for test and release; an auth token for uploads | Hosted; same shape as A, with the less mature GlitchTip CLI for uploads | Hosted | Testers report by the feedback channel (B8); reproduction from their description |

**Dropped before comparison:** Firebase Crashlytics (a global service with no EU-only storage choice, and it adds Firebase and Google Play services); self-hosted Sentry or GlitchTip (a server to run and secure for a handful of testers); Rollbar, Raygun and Embrace (no EU storage on their free tiers was found, and no reason to prefer them over A or B).

## Recommendation

**Correction 2026-11-29:** this note first gave Sentry's retention as 30 days, taken from the pricing page's "30-day lookback", which says how far back the data can be seen, not when it is deleted. Sentry's billing API for the organization shows `retentionDays` 90 and a Business trial until 2026-12-13. B4 and B5 now say "at most 90 days" (owner decision 2026-11-29).

**Option A, Sentry with EU storage, on the free Developer plan**, configured as below. It matches the decision record's preference and is the option where the vendor documents the most of the requirements above: EU event storage, no possible overage on the free plan, a DPA with a named transfer mechanism, and source-map and R8 upload without EAS. Its native Android coverage (Java/Kotlin and NDK) is not stated as a matrix, so the forced-crash test under KAN-104 has to show it. The 5k errors a month are far beyond what a handful of testers can produce. Event retention is at most 90 days (corrected; see above), which the owner accepted for the supervised beta on 2026-11-29.

**Residual points the owner accepts with A:**
- account, organization and project metadata and usage data are stored in the US, under the Data Privacy Framework (SCCs as fallback); the privacy notice must say so and must not call the processing EU-only;
- the SDK sends some data by default that has to be switched off (below); the scrubbing is only as good as its tests;
- the SDK's size and native modules are not published; the preliminary build measures them.

**B is the fallback** if the owner prefers a smaller vendor with SCC-only transfers and no US data storage; its gaps (DPA conclusion, R8 and Hermes source maps, session support) would have to be closed first. **C is not recommended** without a verified EU region. **D** is possible only as a reasoned waiver (B2 is waivable "with reason"): defects on testers' phones would then be visible only when testers report them.

## Configuration if A is selected (to be implemented and tested under KAN-104, not now)

- **Capture:** crashes and unhandled errors only. No tracing (`tracesSampleRate` unset), no profiling, no session replay, no release-health sessions (`enableAutoSessionTracking: false`), no user feedback widget, no AI features in the Sentry organization.
- **Personal data off by default:** `sendDefaultPii: false`; no `setUser` with an email or name; the project setting "prevent storing IP addresses" on, plus an Advanced Data Scrubbing rule for derived geo data.
- **Breadcrumbs:** console breadcrumbs off; HTTP breadcrumbs dropped or reduced to method, host and status, because Supabase request URLs carry filters (household and item ids, and query values).
- **`beforeSend` scrubbing**, with unit tests first: drop request bodies; strip query strings; redact email-like strings, JWT-like strings and Supabase keys; and drop the **database error details and hints**, which can quote stored values (a unique violation's details name the duplicate item's name).
- **Environments:** reporting off in `com.pantryflow.test`, or a separate `test` environment; the release build reports as `production-beta`.
- **Secrets:** the DSN is not secret but is configured per build; the upload token only in CI secrets or a git-ignored local file, never printed.
- **Verification (KAN-104):** a forced JS error and a forced native crash from a release-configured build, the received payloads inspected for the fields above, and a phone smoke test.

## Effect on the other beta lines

- **B5** (privacy notice) gets a crash-reporting paragraph: the service, the EU storage of events, the US-stored metadata and the transfer mechanism, retention of at most 90 days, what an event contains and what is scrubbed.
- **B4** (deletion): crash events are a new data class. They are kept for at most 90 days and are not deleted by an account deletion. Because no user identifier is attached, a specific tester's events cannot be found on request; this goes into the retention limits the owner accepts.
- **B6** (advisories): the SDK changes the lockfile, so the final reassessment comes after the integration.
- **B10** (release build): the integration must be in the final release candidate; a preliminary build may come first.
