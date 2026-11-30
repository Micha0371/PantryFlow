# Supervised Android beta — entry checklist (BETA-01, KAN-106)

**Status: NO-GO.** Drafted 2026-11-21 from KAN-106 and the owner's decisions. Two lines are met (B1, B12); the rest are open. B6 needs a reassessment before it counts as met again, and B4 was reopened on 2026-11-26 ([reassessment](#reassessment-2026-11-26-b4)).

## What this is

**The gate:** the owner signs this checklist before inviting anyone to the **supervised, invited Android beta**. Each line points to its evidence, or carries an explicit owner waiver with a reason. Any line without either keeps the beta at NO-GO.

**Rules from the [Slice 3 decision record](../planning/2026-11-19-slice-3-decision-record.md)** (S3-Q7 and §7), which rank above the ticket text:
- **No waiver can cover a mandatory security, privacy or artifact-trust line** (marked "no" in the table).
- **English and German localization must be complete before the beta.** This replaces the ticket's "English only unless KAN-44 is done".
- **Interim reset and deletion paths must be secure, documented and genuinely operational.**
- **The beta does not wait for** Slice 3 acceptance, French, Italian or iOS.

**What signing does not do:** it does not authorize invitations, uploads or distribution; each needs separate owner authorization (KAN-106 exclusions, S3-Q7). The decision is recorded against KAN-79.

## Checklist

Status as of 2026-11-21; B5, B6, B7, B10 and the Jira statuses of the open lines were updated on 2026-11-24, B4 on 2026-11-26, B7 and B10 on 2026-11-27, B13 added on 2026-11-27 and met on 2026-11-28, B7 met on 2026-11-29. "Waivable" says whether an owner waiver may close the line.

| # | Line | Source | Waivable | Evidence required | Status | Next step |
|---|---|---|---|---|---|---|
| B1 | Hosted database baseline re-verified, read-only | KAN-106 line 1; SEC-02 (KAN-103) | No (security) | A dated SEC-02 record against the hosted project | **Met 2026-11-21:** [SEC-02 record](../testing/2026-11-21-sec02-hosted-drift-check.md): match against 00001–00004; documented exceptions only | Re-check at sign-off only if a migration lands before then |
| B2 | Crash and error reporting active and disclosed to testers | Line 2; OPS-01 (KAN-104); decision record §3 | Yes, with reason; disclosure is required if active | An OPS-01 record: the service configured with EU storage and scrubbing, and the disclosure text | **Open:** KAN-104 Backlog. The [OPS-01 comparison note](../planning/2026-11-29-ops-01-crash-reporting-comparison.md) is written (2026-11-29): it recommends Sentry with EU storage on the free plan, with GlitchTip as fallback. **Owner selected option A (Sentry, EU storage) on 2026-11-29.** Integrated and verified on the owner's phone on 2026-11-29 (PRs #109 and #110; coverage matrix CRASH-PHONE): errors only, scrubbed, EU storage, readable stack traces. The disclosure is drafted in B5 (owner and legal review) | The B5 disclosure: owner and legal review, and publication. The crash-reporting verification on the exact release-candidate commit (critical-path step 11) |
| B3 | Password reset: KAN-42 delivered, **or** an interim support path that is secure, documented and operational | Line 3; §7 | No (security) | Either KAN-42 accepted, or a runbook covering: support contact, stated response time, how the requester's ownership of the account is verified (for example a request from the registered address), the reset steps, and one rehearsed request | **Open:** interim path decided (option A, delete and re-register; [runbook](2026-11-21-interim-reset-deletion-runbook.md)); its deletion half rehearsed 2026-11-21, on an account without items (see the [B4 reassessment](#reassessment-2026-11-26-b4)); re-registration rehearsal waits for the hosted-configured beta build (B10) | Rehearse re-registration with the B10 build |
| B4 | Account deletion: KAN-43 delivered, **or** an interim support path that is secure, documented and operational | Line 3; §7 | No (privacy) | Either KAN-43 accepted, or a runbook covering: support contact, response time, ownership verification, the deletion steps on the hosted project, a confirmation to the requester, and one rehearsed request on a test account | **Conditionally accepted 2026-11-29; not met** until its conditions are resolved (owner acceptance of the remaining retention limits, items a to d in the [retention boundaries](2026-11-26-deletion-retention-boundaries.md#owner-decisions-2026-11-29-b4-acceptance)). Open conditions, tracked on the critical path: **verification**, the flow-state observation in the hosted smoke test (step 11); **legal**, the review of the support-record retention; **legal and B5**, Resend's terms obtained and reflected in the privacy notice before it is published. Reopened 2026-11-26 (owner); populated-data deletion **rehearsed on hosted 2026-11-26: PASS** ([record](2026-11-26-populated-deletion-rehearsal-record.md)). It was recorded as Met on 2026-11-21: [runbook](2026-11-21-interim-reset-deletion-runbook.md) written; deletion rehearsed on the hosted project with a test account (all rows removed). That account held no pantry or shopping items, and the closing confirmation was not recorded | The conditions above. If the step-11 observation shows flow-state rows that persist, the owner decides then between a reviewed hosted deletion step (its own approval) and asking Supabase |
| B5 | Minimum privacy notice and support contact published | Line 4; KAN-72 (beta subset) | No (privacy) | Published URL or in-app text: what is collected, where it is stored, retention, deletion on request, the contact | **Open:** KAN-72 Backlog. Facts now known ([FV-A1](../testing/2026-11-21-hosted-auth-read-fv-a1.md)): EU storage (Frankfurt); no backups on the Free plan; Auth audit entries not stored in the database. The project's Site URL is still `http://localhost:3000` (no real page yet) | [Draft notice](2026-11-21-beta-privacy-notice-draft.md) (EN/DE) written; needs the remaining placeholder filled (web address; the person responsible, log retention and, on 2026-11-26, the email provider Resend, confirmed by the owner, are filled in), owner and legal review (including how the person responsible is named), and a publication channel; an Impressum for the Play Store presence and any web page, with the legal check confirming its content and place ([IHK Düsseldorf](https://www.ihk.de/duesseldorf/recht-und-steuern/recht/internetrecht/impressum-5109750) counts business presences on the Google Play Store); the trader declaration in the Play Console, which can make the address and phone number public; a real Site URL once the page exists. **2026-11-30:** the website is drafted (privacy policy EN/DE, Impressum, account-deletion page EN/DE, in [`b5-website/`](b5-website/)), with the gap analysis, legal-review checklist and acceptance matrix in the [readiness record](2026-11-30-b5-website-legal-readiness.md). Decided by the owner on 2026-11-30: `householdkit.app` on Cloudflare Pages (no project yet), with separate EN and DE pages (website workstream KAN-48, KAN-71 and KAN-72). Also decided that day (KAN-71): plain HTML, in the public repository `householdkit-site`, and "Send feedback" deferred. Later that day: the phone number is in the Impressum draft; the VAT ID is applied for; the full address stays, because § 5 DDG requires it; and the in-app links go into the release candidate. **Published on 2026-11-30** at `https://householdkit.app` ([readiness record](2026-11-30-b5-website-legal-readiness.md) section 11); the in-app links are merged (#122). The legal review is replaced for the supervised beta by the owner's risk acceptance, and due before Google Play's closed test. The Supabase Site URL was changed to `https://householdkit.app/pantryflow` the same day (owner, read back from a screenshot). Open: the flow-state sentence after step 11, the mailbox round trip, and the business registration confirmation |
| B6 | Advisory register current | Line 5; SEC-01 (KAN-102) | No (security) | [`docs/security/tooling-advisories.md`](../security/tooling-advisories.md) within its review window on the sign-off date | **Final reassessment 2026-11-29** ([register](../security/tooling-advisories.md#final-reassessment-2026-11-29-b6)) against the dependency baseline after the B2 integration: main `a546416`, 24 moderate from the same two root advisories (glob, minimatch), now also reached through Sentry's build-time `@sentry/bundler-plugins`; none in the production bundle; dispositions unchanged, pending owner merge. The [interim reassessment](../security/tooling-advisories.md#interim-reassessment-2026-11-29-b6) (main `2ef4d51`, 22 moderate) came first. **Scheduled review for 2026-12-01, run on 2026-11-30** ([register](../security/tooling-advisories.md#scheduled-review-2026-12-01-b6)): lockfile unchanged, the same 24 moderate entry by entry, no upstream fix yet, picomatch still withdrawn; dispositions unchanged (proposed; takes effect when the owner merges) | The next scheduled review on 2027-01-01; a reassessment on any lockfile change before the final release-candidate build; re-check at sign-off |
| B7 | English and German complete | §7, S3-Q7 (replaces line 6's "English only") | No: a decision-record gate, changed only by a new owner decision | KAN-44 accepted for Android (Amendment 3): KAN-60, 61 and 62, the completeness test, and native layout checks on Android; KAN-119 (catalogue encoding guard) | **Met 2026-11-29** (owner decision 2026-11-29): KAN-44 Fertig, accepted by the owner for Android. KAN-60, KAN-61, KAN-62 and KAN-119 are Fertig; the completeness and encoding tests are on `main`, the language selection passed its Android phone check on 2026-11-23 (LANG-PHONE-01), and the Android layout, font-scaling and native-message checks passed on 2026-11-26 (KAN-62 section of the [coverage matrix](../testing/coverage-matrix.md); two layout defects fixed in PR #80; the back-arrow system label accepted by the owner as a language limitation on 2026-11-27). The German form screens at the largest font and display size passed on 2026-11-28/29 (coverage matrix DATA-TO-PHONE and L10N-PHONE-F; the footer buttons fixed in PR #103). KAN-44 and KAN-62 also ask for iOS checks, which stay with KAN-69; for this line, Android evidence is enough ([Amendment 3](../planning/2026-11-19-slice-3-decision-record.md#amendment-3--2026-11-24-beta-line-b7-and-android-distribution)) | — |
| B8 | Testers know how to give feedback | Line 6; KAN-73 or the support contact | Yes | Feedback channel named in the tester instructions (B9) | **Met (2026-11-30):** the [tester pack](2026-11-29-beta-tester-pack-draft.md), confirmed by the owner, names the channel: email to contact@mwsoftworks.com, subject "PantryFlow beta", reply within 3 days. "Send feedback" in Settings (KAN-73) is deferred | — |
| B9 | Tester instructions, eligibility, stop criteria and data handling written | Line 7 | No for data handling (privacy); yes for the rest | A tester pack document; proposals below | **Confirmed by the owner on 2026-11-30** ([tester pack](2026-11-29-beta-tester-pack-draft.md), English and German): eligibility, Google Play install steps, what to try, feedback, crash reports, data handling with the published privacy and deletion links, stop criteria | The number of testers, set by the owner before the invitations |
| B10 | Android beta artifact prepared | Line 7; KAN-77 | Yes, with reason | A signed release-configured APK or test-track build, its version and SHA-256, plus a smoke test against the hosted project that includes signup confirmation (magic links and OTP are off since 2026-11-21) | **Open:** KAN-77 In Arbeit. The owner named a Play Store account and an upload key as needed and chose a personal account (2026-11-24, Amendment 3). The account exists, and the Play app was created as `com.householdkit.pantryflow` (owner, 2026-11-27). Step 1, the release configuration (version code, no backup of the saved session, unused permissions blocked, merged-manifest inspection), merged in PR #82 (`8f98164`) after the Android job passed on its exact head (KAN-77 section of the [coverage matrix](../testing/coverage-matrix.md)). The upload key exists (owner, 2026-11-27). Step 3, the signed-build script and its artifact inspection, merged in PR #84 (`8cd0862`; [runbook](2026-11-27-android-release-build.md)). **Two kinds of build (owner instruction 2026-11-29):** a **preliminary build validation** (the 4-ABI signed build of a current commit, inspected; it validates the build path and measures the artifact, and is not distributed), and the **final release candidate**, built only after the B2 integration and the final B6 reassessment, from the commit that is signed off. Only the final release candidate is uploaded and smoke-tested, and its evidence counts for this line | Preliminary build validation (owner approval for the build); the final release candidate (its own build approval); its upload (separate approval); then the hosted smoke test on that artifact. KAN-80 (B13) is done, so the smoke test runs under the final password policy |
| B11 | Artifact trust: DIST-01 done, with the owner's distribution-trust decision | Line 8; KAN-116 | No (artifact trust) | DIST-01 record (the antivirus warning investigated) and the owner's decision on the distribution channel | **Open:** KAN-116 Backlog | The DIST-01 record on the final release candidate. The preliminary build was checked on 2026-11-29: signature and SHA-256 match, and the AVG scan found no threats ([preliminary check](2026-11-29-dist-01-preliminary-scan.md)). The "dismiss it" guidance was replaced on 2026-11-29 (item 4): the [testing guide](../testing/README.md) now says to record a warning before acting on it. **Channel decided (owner, 2026-11-30, KAN-116 comment):** Google Play's Internal testing track, not APK files by email, messenger or download. The decision covers the strategy only; the upload, activating the test release and inviting testers stay separately authorized. The final record is one document: a pre-upload section (release commit, AAB SHA-256, signing identities, antivirus results) and a post-install section (the Play-delivered artifact and the phone observations, including any AVG or Play Protect warning with its detection details). **Original warning recovered (item 1, 2026-11-30, [record](2026-11-30-dist-01-original-warning.md)):** AVG called the test app "PantryFlow Tests" (`com.pantryflow.test`, APK from `ed07f54`, SHA-256 `edd34a47…`) suspicious on 2026-11-18. The detection name was not recovered, and the APK no longer exists. AVG's history on the phone describes it as "behavior associated with malware". **Item 2 closed by owner decision (2026-11-30):** not investigated further. The owner trusted the test app in AVG on the phone; this does not show the warning was harmless. The trust covers `com.pantryflow.test` only, and the release app must not be trusted in advance. Still open: the phone check on install (step 11), where an AVG warning on the release app from Google Play blocks B11, and the final record. Production access later needs a separate closed test (at least 12 testers opted in for 14 consecutive days, new personal account); internal testing doesn't replace it |
| B12 | Externally deleted pantry records handled | Line 9; KAN-115 | Yes | Fixed in PR #43 (`90a70b9`), KAN-115 Fertig | **Met** | — |
| B13 | Owner additions: password policy, no hung requests, confirmation-callback test | Owner decision 2026-11-27 ([Amendment 4](../planning/2026-11-19-slice-3-decision-record.md#amendment-4--2026-11-27-beta-line-b13)) | No: a decision-record gate, changed only by a new owner decision | **KAN-80** for the beta scope: the policy approved (KAN-81), enforced by hosted Auth and the sign-up screen with EN/DE messages (KAN-82), and a weak password rejected when the app is bypassed, locally and on hosted (KAN-83); the reset and update screens follow with KAN-42. **KAN-127**: reads and writes end after a timeout with a message; a write with an unknown outcome is not shown as failed or lost and is re-read, and no retry adds a duplicate silently; checked on the phone. **KAN-124**: a getSession() error in the confirmation callback rejects without exchanging the code, pinned by a test that a mutant fails | **Met 2026-11-28** (owner decision 2026-11-28): **KAN-80** Fertig with KAN-81, KAN-82 and KAN-83: policy approved ([options paper](../planning/2026-11-27-kan-81-password-policy-options.md)), hosted Auth set to a 15-character minimum and read back, with a weak password refused on hosted ([hosted Auth record](../testing/2026-11-28-hosted-auth-password-15.md)), app-bypass and Auth-layer tests P01–P17 green, and TalkBack check P13b passed on the phone (coverage matrix PW-PHONE, PW-A11Y). **KAN-127** Fertig: checked on the phone in two rounds; round 2, on the fix from PR #101, ended each hung read after about 20 s ([phone checklist](../testing/2026-11-27-kan-127-phone-checklist.md), coverage matrix DATA-TO-PHONE, DATA-TO-10). **KAN-124** Fertig ([evidence](KAN-124-GETSESSION-ERROR.md)). Follow-ups outside B13: KAN-42 (reset and update screens), KAN-132 (UX-11) | — (KAN-80 is done, so KAN-77 step 5 and the B3 re-registration rehearsal now run under the final password policy) |

## Reassessment 2026-11-26: B4

**Decision:** the owner reopened B4 on 2026-11-26, following the [independent review](RELEASE-ASSURANCE-INDEPENDENT-REVIEW-25499a6.md) (F06) and [remediation plan](BETA-REMEDIATION-PLAN-25499a6.md) Priority 2.

**Historical result:** the 2026-11-21 rehearsal stands as recorded. It shows that an account without items is removed (account, profile, household, membership). It does not show that a household with pantry and shopping data is removed, and the closing confirmation to the requester is not recorded.

**Until B4 can count as met again:**
- populated-data deletion is **PENDING** until an authorized [rehearsal](2026-11-26-populated-deletion-rehearsal-protocol.md) passes (passed 2026-11-26, see the update below);
- the owner then accepts the [retention limits](2026-11-26-deletion-retention-boundaries.md) that remain: `auth.flow_state` rows, provider logs, email-provider records, support records.

**Update 2026-11-26:** the authorized rehearsal ran the same day and **passed** ([record](2026-11-26-populated-deletion-rehearsal-record.md)). Populated-data deletion is therefore shown for the dashboard-and-SQL fixture path. Sessions, refresh tokens and flow states were not exercised, because the test accounts were created in the dashboard. B4 stays open until the owner accepts the remaining retention limits.

**Owner decisions 2026-11-26:**
- **Rehearsal:** PASS accepted for its tested scope: a populated, single-member household created in the dashboard. It does not show the removal of sessions or flow states, which the test accounts did not have. No repeat is needed.
- **OD-B7, Auth flow states:** no additional privileged deletion. Unknown, possibly indefinite retention is **not accepted** as the final disposition. It needs confirmation of the hosted cleanup behaviour, or a separately authorized observation with an account created in the app, as part of the planned hosted sign-up work (KAN-77).
- **OD-B4, support correspondence:** recommended retention is **90 days after case closure** for the support thread and the minimal log (UUID, date, outcome), followed by deletion. This is **subject to legal review** and to any documented legal hold.
- **Supabase provider logs:** the distinction from application records is accepted. The provider's retention terms are verified before the privacy notice is published.
- **Resend delivery records:** retention and processing details are unverified. The applicable terms are obtained and reflected in B5.

**B4 therefore stays OPEN.** Its populated-application-data deletion subclaim is accepted; OD-B7, OD-B4's legal review and the provider terms remain.

**No other line changes:**
- B3 still waits for its re-registration rehearsal;
- B5 still needs its placeholders, review and publication.

## Proposals for B9 (owner to confirm or change at sign-off)

These are drafted defaults, not decisions.

- **Eligibility:**
  - adults invited personally by the owner, with an Android phone;
  - a small group, with the number set by the owner;
  - each tester agrees to the instructions and the privacy notice (B5) before installing.
- **Instructions:**
  - how to install the beta build (B10) and what the antivirus warning means (B11);
  - the language scope (English and German);
  - what to try;
  - how to report problems and feedback (B8);
  - not to store sensitive personal information in item names;
  - that the beta runs on a free hosting plan without backups (data can be lost) and may pause after inactivity (owner decision 2026-11-21).
- **Stop criteria:** pause the beta and stop new invitations on any of:
  - data loss;
  - data visible across households;
  - a security finding;
  - repeated crashes in the same place;
  - a reset or deletion request not handled within the stated response time.
- **Data handling** (facts from the [FV-A1 read](../testing/2026-11-21-hosted-auth-read-fv-a1.md): EU storage in Frankfurt, Free plan without backups):
  - **stored:** account email, display name, household, pantry and shopping items;
  - **access:** the owner only;
  - **removal:** on request through B4, and, if the beta ends without a product launch, deletion of tester accounts at the end;
  - **logs:** crash reports per B2, with scrubbing.

## Critical path and approval gates (2026-11-29)

Owner instruction of 2026-11-29: no rebuild or re-check that a later step would invalidate, and no expansion of the beta's functional scope. Each step needs the approval named; none of them authorizes the next.

1. **B6 interim reassessment:** done ([register](../security/tooling-advisories.md#interim-reassessment-2026-11-29-b6)).
2. **B2 selection:** done; the owner selected option A, Sentry with EU storage, on 2026-11-29 ([comparison note](../planning/2026-11-29-ops-01-crash-reporting-comparison.md)).
3. **In parallel, drafts:** B5 (privacy notice; its crash-reporting paragraph follows the B2 choice; legal review), B8 (feedback channel) and B9 (tester pack). *Gate: owner review; B5 also legal review.* **B5 published on 2026-11-30**, with the owner's risk acceptance in place of the legal review for the beta. B8 and B9 confirmed by the owner on 2026-11-30; the number of testers is set before the invitations. **Step 3 is done.**
4. **B4 acceptance:** done; the owner accepted the remaining retention limits on 2026-11-29, including the crash-event class, with the conditions listed in B4.
5. **Preliminary build validation (KAN-77):** a signed 4-ABI build of a current commit, inspected, not distributed; it validates the build path and gives B11 an artifact to start on. *Gate: build approval.* Done on 2026-11-29 from main `a546416` (owner GO): [record](2026-11-29-kan-77-preliminary-build.md), SHA-256 `d6474db1…`. Its inspection found the Sentry SDK's `ACCESS_NETWORK_STATE`, which the owner accepted; CI now inspects the release manifest.
6. **B2 integration (KAN-104):** SDK, scrubbing with tests, separate environments, payload inspection. *Gate: integration approval; no vendor account or key before it.* Done on 2026-11-29 (PRs #109 and #110); the B5 paragraph follows the verified payload.
7. **B6 final reassessment** against the final dependency baseline. Done on 2026-11-29 ([register](../security/tooling-advisories.md#final-reassessment-2026-11-29-b6), PR #113).
8. **Final release candidate (KAN-77):** built from the commit to be signed off. *Gate: its own build approval.* Also check that its native libraries support 16 KB memory pages on 64-bit devices. Google Play requires this for updates from 2027-02-01, so it isn't a beta blocker.
9. **B11 record** on the final release candidate.
10. **Upload** of the final release candidate. *Gate: separate upload approval.*
    **Google Play requirements for the internal test** (checked 2026-11-30 in Play Console Help: [internal test setup](https://support.google.com/googleplay/android-developer/answer/9845334?hl=en), [prepare a release](https://support.google.com/googleplay/android-developer/answer/9859348?hl=en), [Data safety](https://support.google.com/googleplay/android-developer/answer/10787469?hl=en), [User Data policy](https://support.google.com/googleplay/android-developer/answer/10144311?hl=en), [target API level](https://support.google.com/googleplay/android-developer/answer/11926878?hl=en)):
    - **Setup and review:** an internal test can start before the app setup is complete. An app that is only on internal testing is exempt from the Data safety form, and internal tests "might not be" reviewed.
    - **Play App Signing** is set up at the first release (owner decision at the upload). Google's app-signing key then signs the APKs testers receive, and the upload key only signs the upload. So the B11 record names both certificates.
    - **Privacy policy:** Play's User Data policy expects every app to link a privacy policy in its store listing and inside the app. The help pages don't say whether an internal-only release is blocked without one. B5 is published before the invitations in any case (step 12).
    - **Target API level:** new apps must target API level 36. The app does.
    - **Entries at the upload** (proposed 2026-11-30, [B5 readiness record](2026-11-30-b5-website-legal-readiness.md) section 8):
      - the privacy-policy URL in the store listing and under App content;
      - the Impressum, linked from the listing's website field;
      - the internal-testing tester list (testers' Google account emails, which the privacy policy covers);
      - the developer name, which must match the deletion page.
    - **In-app links:** Play's policy requires a link to the privacy policy inside the app, and an in-app path to account deletion. A link to the deletion web page is accepted as that path. The app has neither yet. **Owner decision 2026-11-30:** the release candidate (step 8) includes both links, in Settings, in EN and DE. Their pages must be live before the release candidate is tested.
11. **Hosted smoke test** on that artifact, including sign-up confirmation; with it the B3 re-registration rehearsal and the OD-B7 flow-state observation. *Gate: hosted approval for any hosted step beyond normal app use.*
    **Crash-reporting verification** (owner decision 2026-11-29). It uses a dedicated verification APK built from the exact release-candidate commit, with the verification-only crash trigger enabled. It confirms receipt of a JavaScript error and a native crash, readable stack traces, and the expected privacy scrubbing. The record names the source commit, the APK's SHA-256, the event evidence and the results.
    - **The production artifact is checked separately:** the release AAB contains the intended Sentry configuration and does not register or expose the verification crash trigger.
    - **No forced crash from the production build:** no trigger is added to it, and the check does not depend on an accidental production crash.
    - **The verification APK is not a distributable beta artifact.** A successful run doesn't certify the final signed AAB on its own.
12. **Sign-off**, then the owner's separate authorization for invitations.
    **Later, for the closed test** that production access needs: at least 12 testers opted in for 14 consecutive days, a requirement for new personal developer accounts ([testing requirements](https://support.google.com/googleplay/android-developer/answer/14151465?hl=en)). Internal testing doesn't replace it. Play then also requires:
    - the Data safety form;
    - a public privacy-policy URL (an https page, not a PDF);
    - because the app creates accounts, a web page where users can request deletion of their account and its data;
    - sign-in instructions or a test account for Google's review, under App content.

    B5's web page and its legal review feed the first three. The closed test also needs the deletion page's URL in the Data safety form, the in-app links, and the trader declaration (DSA), which can make the address and phone number public.

**Gate classes** (owner instruction 2026-11-29): **met** (no open condition); **provisional** (met in substance, its evidence not yet merged); **conditionally accepted** (accepted by the owner with conditions still open; it does not count as met at sign-off until every condition is resolved). Lines this path does not touch: B1, B7, B12 and B13 are met. B7 was provisional until [PR #105](https://github.com/Micha0371/PantryFlow/pull/105) was merged with its required checks green; it was merged on 2026-11-29 after every check on its head `0d8770b` passed. B4 is conditionally accepted.

## Physical-device acceptance: reconciliation (2026-11-29)

What the work of 2026-11-28/29 settled on the owner's phone (POCO X6, Android 16), and what is still open. All of it was against the local stack; nothing here ran against hosted.

| Item | Device acceptance | Status |
|---|---|---|
| **PR #100** (accessible field names; the password policy read on Android) | TalkBack recheck 2026-11-28 (APK from `dd39b51`): the owner heard the names of the registration fields (name, e-mail, password with the policy) and of Add Item's name field; the sign-in fields' names were read from the accessibility tree, not heard | **Accepted** (coverage matrix PW-A11Y) |
| **KAN-83 / P13b** (screen-reader announcements of the password status) | 2026-11-28: each of the five state changes spoken once; toggle and largest-size layout checked | **Accepted** (PW-PHONE); KAN-83 Fertig |
| **KAN-127** (hung requests) | Two rounds; round 2 on the fix from PR #101: every hung read ended after about 20 s; writes ended unconfirmed after 22 to 24 s | **Accepted** (DATA-TO-PHONE); KAN-127 Fertig |
| **KAN-44** (English/German layout) | German KAN-127 messages at the largest size (2026-11-28); the form footers after PR #103 (2026-11-29, APK from `2ef4d51`) | **Accepted** (DATA-TO-PHONE, L10N-PHONE-F); KAN-44 Fertig; B7 provisional (PR #105) |

**Device acceptance still open for the beta** (all on the final release candidate against hosted, step 11 above): the signed release artifact installed on a phone (B10), with sign-up confirmation; the B3 re-registration rehearsal; the OD-B7 flow-state observation (B4); the KAN-104 crash-reporting verification with the verification APK from the exact release-candidate commit, plus the release AAB check (step 11); and the antivirus record (B11). Not open for the beta: iOS (KAN-69, Amendment 3), and the UX-11 loading state (KAN-132, outside the beta's scope).

## Broader, unassisted beta (not covered here)

A broader beta needs, in addition (KAN-106 refinement):
- KAN-42 and KAN-43 delivered, not only the interim paths;
- KAN-72 published;
- OPS-01 monitoring reviewed after the supervised phase;
- the UX-08B findings triaged.

## Sign-off

| Field | Value |
|---|---|
| Decision | GO / NO-GO |
| Date and commit | |
| Waivers (line, reason) | |
| Signed by | Owner |

Invitations then still need the owner's separate authorization.
