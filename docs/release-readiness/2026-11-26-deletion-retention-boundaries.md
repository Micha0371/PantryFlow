# What an account deletion removes, and what remains (beta line B4)

**Status:** analysis, 2026-11-26. When written, nothing here was checked on the hosted project. **Update, same day:** the authorized rehearsal checked class 1 and part of class 2 on hosted ([record](2026-11-26-populated-deletion-rehearsal-record.md)); everything else is still unchecked there. No retention period is invented: a period appears only with its source, everything else is marked **unknown**. Not legal advice.

**Sources:**
- the migrations 00001–00004;
- the local feasibility rounds FV-B3 and FV-B9e ([round 1](../testing/2026-11-19-account-lifecycle-feasibility.md), [round 2](../testing/2026-11-19-account-lifecycle-feasibility-round2.md)), local Auth v2.198.0, 2026-11-19;
- the [hosted Auth read FV-A1](../testing/2026-11-21-hosted-auth-read-fv-a1.md), 2026-11-21, owner-performed: hosted Auth v2.198.0, Free plan, no backups;
- the Supabase Auth source at tag [v2.198.0](https://github.com/supabase/auth/tree/v2.198.0): `internal/models/cleanup.go`, `internal/models/flow_state.go`, `internal/api/middleware.go`, `internal/api/admin.go`, `internal/conf/configuration.go`, read 2026-11-26.

## How a deletion reaches each record

The support path deletes the Auth user in the Supabase dashboard ([runbook](2026-11-21-interim-reset-deletion-runbook.md), B4 step 2). The migrations then remove the application rows:

| Record | Foreign key (migration) | Effect of deleting the Auth user |
|---|---|---|
| `public.profiles` | `id → auth.users`, `ON DELETE CASCADE` (00001) | Deleted |
| `public.pantry_households` owned by the user | `owner_id → auth.users`, `CASCADE` (00001) | Deleted, **including any other member's data in it** |
| `public.pantry_household_members` | `user_id → auth.users`, `CASCADE`; `household_id → pantry_households`, `CASCADE` (00001) | Deleted |
| `public.pantry_items` of that household | `household_id → pantry_households`, `CASCADE` (00001) | Deleted |
| `public.pantry_shopping_items` of that household | `household_id → pantry_households`, `CASCADE`; link to a pantry item `ON DELETE SET NULL (pantry_item_id)` (00004) | Deleted |
| Rows in **other** households with `created_by` = the user | `created_by → auth.users`, `ON DELETE SET NULL` (00002, 00004) | Kept; attribution cleared |

**A shared household would lose its data:** a household is deleted with its owner, even if other members exist. Today's beta has no invitations, and the [protocol](2026-11-26-populated-deletion-rehearsal-protocol.md) and the corrected runbook check that the household has one member before deleting.

## Data classes

| Class | What it holds | Removed by the deletion? | Established | Unknown, and how to settle it |
|---|---|---|---|---|
| **1. PantryFlow application tables** | Profile, household, membership, pantry and shopping rows | Yes, by the cascades above | Migrations; pgTAP author and household deletion (`shopping.test.sql`); local FV-B9e with 2 items and 1 shopping row; hosted rehearsal 2026-11-21 **without items** (account, profile, household, membership removed) | Hosted removal of a populated household: **shown 2026-11-26** ([record](2026-11-26-populated-deletion-rehearsal-record.md)) |
| **2. Auth account and session records** | `auth.users`, identities, sessions, refresh tokens, MFA factors and claims, one-time tokens | Yes, by Auth's foreign keys | Local FV-B3 and FV-B9e (v2.198.0): all cascade; the Admin API deletes the user row (`tx.Destroy(user)`) unless a soft delete is requested | The 2026-11-26 rehearsal showed the dashboard's **Delete user** as a hard delete, cascading to `auth.identities` ([record](2026-11-26-populated-deletion-rehearsal-record.md)). Still open on hosted: sessions, refresh tokens and the other Auth keys, because the test account had none |
| **3. Auth flow states** (`auth.flow_state`) | One row per PKCE flow, for example sign-up confirmation: user id, sign-in method, PKCE code challenge, auth code, timestamps; provider token columns are for OAuth sign-in, which PantryFlow does not use | **No**: no foreign key, no deletion in Auth's user-delete code. Locally the row survived (FV-B3, FV-B9e) | Auth v2.198.0 has a cleanup that deletes flow states older than **24 hours**, at most 100 at a time; each successful write request runs one of its cleanup statements in turn, and only if `DB.CleanupEnabled` is set (**default false**) (`cleanup.go`, `middleware.go`, `configuration.go`) | Whether hosted Supabase enables that cleanup: not stated in the source or in documentation found. **The hosted retention of these rows is therefore unknown.** Settle by asking Supabase support, or by an authorized hosted read of the target's rows a day after the rehearsal |
| **4. Provider logs** | Auth and API request logs: account events, IP addresses | No; the provider keeps them for its log period | FV-A1 (dashboard setting): hosted Auth audit entries are not written to the database. Auth v2.198.0 writes a `user_deleted` audit entry with the user's email on deletion (`admin.go`), to the database unless database storage of audit entries is disabled (`DisablePostgres`); the rehearsal counts entries naming T to confirm the setting. Supabase's pricing page (fetched 2026-11-21): on Free, API and database logs are kept 1 day and Auth audit logs 24 hours | Whether other provider-side records exist (for example billing or abuse records): unknown, part of Supabase's data processing terms; legal review |
| **5. Email-provider records** | Recipient address, subject, delivery events of confirmation mails | No | Resend is the custom SMTP sender, confirmed by the owner on 2026-11-26 ([2026-11-09 record](2026-11-09.md); DKIM selector `resend` in the [sender check](2026-11-10-email-authentication.md)) | How long Resend keeps delivery records: unverified (Resend plan and terms); owner and legal review |
| **6. Support communications** | The request thread at the support mailbox; the support log (date and user UUID) | No; kept by the owner as proof of the request | Runbook steps 1, 5 | How long they are kept: owner decision OD-B4 / R-8 in the [deletion spec](../planning/2026-11-19-account-deletion-spec.md), open |
| **7. Backups and other copies** | Managed database backups; copies on testers' phones | Managed backups: **none exist** (FV-A1: Free plan, "No backups", no point-in-time recovery) | No backup can bring deleted data back, and none can restore data after a fault | Phones keep their own session and settings until sign-out or uninstall; whether Android device backups include them is unverified (SP-9). No other export or copy is known; none was searched for on hosted |

## What can be said to a tester today

- **Supported:** the account, profile, household, pantry items and shopping list are deleted (shown on hosted on 2026-11-26 for a single-member household, [record](2026-11-26-populated-deletion-rehearsal-record.md)). There are no backups from which they could be restored.
- **Not supported:** "all data is deleted" or "deleted at once". Flow-state rows in the app's own database, provider logs, mail delivery records and our own support correspondence remain for periods that are partly unknown.

## Owner decisions

**Owner decisions 2026-11-26:**
- **Rehearsal:** PASS accepted for its tested scope: a populated, single-member household created in the dashboard. It does not show the removal of sessions or flow states, which the test accounts did not have. No repeat is needed.
- **OD-B7, Auth flow states:** no additional privileged deletion. Unknown, possibly indefinite retention is **not accepted** as the final disposition. It needs confirmation of the hosted cleanup behaviour, or a separately authorized observation with an account created in the app, as part of the planned hosted sign-up work (KAN-77).
- **OD-B4, support correspondence:** recommended retention is **90 days after case closure** for the support thread and the minimal log (UUID, date, outcome), followed by deletion. This is **subject to legal review** and to any documented legal hold.
- **Supabase provider logs:** the distinction from application records is accepted. The provider's retention terms are verified before the privacy notice is published.
- **Resend delivery records:** retention and processing details are unverified. The applicable terms are obtained and reflected in B5.

**Originally listed as open:**

- **OD-B7, flow states:** accept until hosted cleanup is confirmed, or delete the user's `auth.flow_state` rows as a reviewed extra step (a hosted write, needing its own authorization).
- **OD-B4 / R-8:** retention of support records.
- **Email provider:** Resend, confirmed by the owner on 2026-11-26; its retention still needs recording.

## Owner decisions 2026-11-29 (B4 acceptance)

The owner accepted the remaining retention limits for the supervised beta on 2026-11-29, as presented item by item:

| Item | Record | Accepted as |
|---|---|---|
| **a** | Supabase provider logs (class 4); support correspondence (class 6); the tester's phone (session and settings until sign-out or uninstall; the release configuration excludes the saved session from device backups, other app data in Android backups unverified, SP-9); the manual deletion process (owner in the dashboard, per the runbook, with the single-member check) | Accepted as stated. Support correspondence: 90 days after case closure, **still subject to legal review** and any documented legal hold |
| **b** | Auth flow states (class 3), retention unknown on hosted | Accepted as an **interim** limit, on condition that the flow-state observation in the hosted smoke test (critical-path step 11) shows whether the cleanup runs. If the rows persist, the owner decides then between a reviewed hosted deletion step (its own authorization) and asking Supabase. Indefinite retention stays not accepted as the final disposition (decision of 2026-11-26) |
| **c** | Resend delivery records (class 5), retention unverified | Accepted on condition that Resend's terms are obtained and reflected in the privacy notice **before it is published** (B5) |
| **d** | Crash events (new class 8, since the owner selected Sentry with EU storage for B2 on 2026-11-29) | **Re-accepted 2026-11-29 with the corrected limit:** kept by the service for **up to 90 days**; not linked to an account, so a specific tester's events cannot be found or deleted on request. The limit covers crash events, not necessarily every category of Sentry account, project or operational metadata. The setting is checked again when the Business trial ends on 2026-12-13, or sooner if the plan changes. B5 still needs legal review before publication. (The first acceptance earlier the same day said 30 days; see class 8) |

**Class 8, crash events** (added with item d): error reports from the app to Sentry (EU storage, Frankfurt), integrated under KAN-104 and verified on 2026-11-29. Contents: the error, the app version, the app state and permissions, and technical device details (model, Android build, memory, storage, battery, locale, time zone, connection type); native crashes also carry recent system events (network, battery, activity lifecycle). They are scrubbed of pantry and shopping contents, email addresses, names, tokens and user and device identifiers; no IP address or derived location is stored. They aren't removed by an account deletion.

**Retention: up to 90 days** (corrected and re-accepted by the owner on 2026-11-29; it was first recorded as 30 days, Developer plan). **Re-check** when the Business trial ends on 2026-12-13, or sooner if the plan changes. Sentry's billing API shows the organization on a 14-day Business trial until 2026-12-13, with `retentionDays` 90. The pricing page states only a "30-day lookback" for the Developer plan, and no Sentry page found says whether events from the trial keep the longer retention. Organization and project metadata are stored in the USA ([OPS-01 comparison note](../planning/2026-11-29-ops-01-crash-reporting-comparison.md)).

**Item b, flow-state observation (step 11, 2026-11-30; [record](2026-11-30-step-11-device-acceptance.md), section 3):** a flow-state row is removed at once when the app redeems the confirmation code. An unredeemed row (link opened elsewhere or never clicked) persists: the oldest of the project's 8 rows was 21 days old, all 8 belong to deleted accounts, and an account deletion doesn't remove them. A row holds the user's UUID, timestamps, method and the code fields; no email address. **Owner disposition 2026-12-01, option (a), "for now":** accepted and documented for the supervised beta; the privacy notice (B5) mentions these records. This is not the final disposition (the decision of 2026-11-26 stands); the permanent handling is decided with KAN-43. Option (b), a reviewed hosted deletion step per account deletion, was not chosen.

With these decisions, beta line B4 is **conditionally accepted** (2026-11-29). Item d's owner decision is closed with the re-acceptance of 2026-11-29; its retention re-check on 2026-12-13 remains. B4 does not count as met at sign-off until the open conditions are resolved: the flow-state observation (item b; resolved 2026-12-01, above), the legal review of the support-record retention (item a) and Resend's terms in the published privacy notice (item c).

## Amendment 2026-12-06 (I-b, owner decision OD-1): flow states, class 3 and R-2b

The wording above, including the interim limit of item b, is kept as the dated record. Since then the owner decided (OD-1, 2026-12-05) on an orphan purge for the residual that deletion-time cleanup cannot cover: a scheduled job deletes `auth.flow_state` rows whose `user_id` no longer exists in `auth.users` ([spec errata 2026-12-06](../planning/2026-11-19-account-deletion-spec.md)). I-b implemented it **locally only** (`private.purge_orphan_flow_states()`, hourly pg_cron job when the extension is available, created when the migration is applied). Nothing is enabled on hosted until the migration is applied there; a missing job on hosted is a deploy-gate item in the [in-app deletion operator guide](2026-12-06-in-app-deletion-operator-guide.md). Until then the hosted retention of flow states is as stated above.

## Amendment 2026-12-07 (I-c, owner review decisions): class 9, the deletion ledger, and the support-record split

The earlier text stays as the dated record. Not legal advice; no period is invented here, and every open point is marked.

**Class 9, deletion ledger** (new): the mails the `delete-account` function sends through Resend to the owner's ledger mailbox (`intent`, `committed`, `not_committed`, `account_deleted`). Contents: the user's UUID, the request id and the kind; no email address and no pantry content.

| Question | Answer | Source |
|---|---|---|
| Removed by an account deletion? | No. The UUID stays by design: it is the restore boundary (spec §7). | spec §7 |
| Retention in the mailbox | An intent and its outcome are kept for the longest backup or PITR retention plus 30 days after the outcome; with no backups that is 30 days. Unresolved intents are kept until resolved. The daily ledger check deletes the resolved pairs that are past this rule ([operator guide](2026-12-06-in-app-deletion-operator-guide.md) section 3). An `account_deleted` message is kept 90 days after it arrived, or the longest backup or PITR retention plus 30 days after it arrived if that is later; an intent that only it resolves is purged with it (owner decision, 2026-12-12; guide section 3). The check also deletes the purged messages from the trash, so the periods hold exactly (owner decision, 2026-12-12). | spec §7 "Retention"; guide §3 |
| Resend's own copy | Resend keeps a copy of sent mail for 30 days. This is a provider claim read from public provider documentation by the independent review of 2026-12-07 (part C); not re-read here. The terms in force on the current plan are not yet checked. | review of 2026-12-07 |
| Idempotency-key window | 24 hours (provider claim; the check is FV-B7 in I-c). This is not a retention period and is not listed as one. | spec §7; FV-B7 |
| Legal basis for keeping a UUID after an erasure, and whether the privacy notice must name the ledger and the Resend copy | **[OPEN: legal question 2 of the review; not decided]** | review of 2026-12-07 |
| Plan-change trigger | Enabling backups or point-in-time recovery changes the retention rule above and the statements "no backups", "logs for about one day" and the Sentry retention. Any plan change re-opens this document and the privacy notice. | review C-7 |

**Class 6, support communications, split** (owner decisions, 2026-12-07): case records (the case mail thread and its structured row) are kept 90 days after closure, still subject to legal review and any legal hold. Operational notes (fenced-row and restore decisions) are a separate record and follow the ledger rule of class 9, so the 90-day deletion does not remove them. Both live in the support mailbox's Google Workspace (labelled threads, one owner-only Sheet with two tabs; see the operator guide, section 3). The Google Workspace data-processing terms for this use are an **[OPEN owner check]** (review legal question 6).

## Amendment 2026-12-13 (MR-P2 follow-up): crash-event recheck and the hosted orphan purge

The earlier text stays as the dated record.

**Item d, crash events: recheck done.** A read-only call to Sentry's customer endpoint on 2026-12-13 shows the Business trial ended on 2026-12-13 (`lastTrialEnd`, `onTrialPlan` false). The organization is on the **Developer** plan with an event retention of **30 days** (`planDetails.retentionDays`). The published "up to 90 days" stays as the upper limit (owner decision, 2026-12-13): it remains true and also covers a later plan change. No change to the privacy notice. The plan-change trigger above still applies.

**Class 3, flow states: hosted orphan purge verified.** The hourly job `pf_purge_orphan_flow_states` (migration 00007, applied on hosted on 2026-12-08; see the [hosted record](../testing/2026-12-07-hosted-00007-00008.md)) was read on hosted on 2026-12-13 by the owner. The read was a read-only query run as `supabase_read_only_user` (`bypassrls` true, so row-level security on `auth.flow_state` hides nothing). It returned counts and timestamps only, no identifiers:

- `auth.flow_state`: 2 rows in total, **0 orphan rows** (rows whose `user_id` no longer exists in `auth.users`) and 0 rows without a user;
- the job: 123 successful runs, 0 failed, last success 2026-12-13 03:00 UTC.

The 8 orphan rows of 2026-11-30 (item b) are gone. Since 2026-12-08, the flow-state row of a deleted account is normally removed by the next hourly run, within about an hour, while the project is running. The evidence is one orphan count of 0 plus the job's run status; no purge return values and no single row's removal time were observed. A row of an existing account whose confirmation link was not redeemed in the app stays while the account exists. The interim limit of item b ("not deleted automatically during the beta") no longer describes hosted. The public deletion pages (EN/DE) were updated in the website repository `Micha0371/householdkit-site` (site PR #8, merged as `d9a73ce`) and were live on 2026-12-13: both URLs answered HTTP 200 in their language with the new wording, set no cookie and carried the security headers of `site/_headers`; the privacy pages' "stay for a time" still holds. The query file and its hash are kept in the owner's local package ledger, not in Git.
