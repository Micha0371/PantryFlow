# KAN-66 redaction and sender review — 2026-12-18

Ticket: [KAN-66](https://michaelwuerthner.atlassian.net/browse/KAN-66) (Reassess dependencies, logging and sender operational risks; parent KAN-46, public-release gate). Code read at `4ab1a2906529fb7eb0eab5bb4ab3970dd9e9cc4f`. Reviewer: agent, with owner decisions on 2026-12-18.

Scope:
- **Covered:** the two parts KAN-66 still holds after the 2026-11-18 refinement: log and artifact redaction, and the sender review.
- **Not covered:**
  - The advisory reassessment, which moved to KAN-102 (SEC-01, Fertig); see the [advisory register](tooling-advisories.md).
  - DNS, SMTP, DMARC policy, Resend and hosted Supabase settings. Nothing was changed, and every change below needs separate authorization.
  - App code that is not on main yet. KAN-181 (in-app password change) was still in progress, so its new auth files are not covered. This review repeats for them after it merges.

## Part 1: redaction

The criteria come from KAN-66 and KAN-46:
- diagnostic artifacts redact secrets;
- no user list contents are logged;
- no reset URLs are logged;
- no account identifiers appear in public logs.

| Path (at `4ab1a29`) | What it logs or writes | Verdict | Evidence |
| --- | --- | --- | --- |
| Edge function `delete-account`: `index.ts:8`, `handler.ts:19`, `:48`, `:72`, `:154` | One JSON line per request: `request_id` (random request UUID, when known), `code` and `ms`. Config refusals log `config_<problem>`; a failed release logs `release_failed`. | Meets the criteria | `deletion-edge-handler.test.cjs`: "logging: only request_id, code and ms are logged, and no token, email, user id or ticket text is"; "refuseConfig: ... never a key"; "gate: a failed release is logged by code only" |
| Deletion ledger messages: `ledger.ts:21-22`, `protocol.ts:137`, `:142` | Mail, not a log. The body holds `user_id`, `request_id` and `kind`, and the subject is the idempotency key. Recipient: the operator mailbox, not a public log. The operator guide and the privacy text describe this. | By design, no finding | Read; the published privacy text (site, version of 18 December 2026) discloses it: a random identifier of the account and the request |
| Crash and error reports: `lib/crash-reporting.ts:27`, `:38-39`, `lib/crash-scrub.ts` | Errors only (`sendDefaultPii: false`). `scrubEvent` removes user, extra data, request body, cookies, headers and query. URLs keep only origin and path (`:18`, `:59`); `code=` and named secrets are masked (`:31-32`). Breadcrumbs: only navigation, lifecycle, orientation and Sentry events are kept, with scrubbed URLs (`:66`). | Meets the criteria for JS events. **Limit:** native (Java/Kotlin/NDK) crash reports bypass `beforeSend` (`crash-scrub.ts:4`). Its comment points to the KAN-104 verification of that path. | `crash-reporting.test.cjs`, incl. "R14: a reset-link code, a JWT-shaped token and the password do not survive scrubBreadcrumb or scrubEvent", TQ-2, RT-4 |
| App code (`app/`, `lib/`, `components/`) | No `console.*` call and no explicit Sentry call (only `crash-verification.ts:23`, a test crash in verification builds). The recovery path (`lib/password-recovery.ts`, `app/auth/reset.tsx`) and the deletion path (`lib/account-deletion.ts`, `deletion-session.ts`) log nothing. | Meets the criteria | Read (grep for console and Sentry calls) |
| Local Edge log: `scripts/run-edge-local.cjs:31`, `:78` | The raw serve log stays local. Only `serve.log` and `container.log`, redacted for JWTs and `sb_secret_` keys, are written for upload (`database-test-diagnostics`). | Meets the criteria | `deletion-edge-local.test.cjs`: "the publish-log command redacts the raw log into serve.log, prints nothing from it ..." and four more |
| Supabase startup log: `scripts/redact-startup-log.cjs` | `db-start.sanitized.log`, uploaded only when the stack fails to start | Meets the criteria | `startup-diagnostics.test.cjs` (5 tests: secret labels, URL userinfo, linear time) |
| E2E ledger sink: `scripts/e2e-ledger-sink.cjs:4-5`, `:10` | `.verification/edge/ledger-sink.jsonl`: key, kind, user id, request id and time of local dummy accounts; no address, no body | Meets the criteria (local stack, not uploaded) | Read; not in any upload path of `pantryflow-tests.yml` |
| Owner-run send scripts: `scripts/send-ledger-message.cjs:147-148`, `check-ledger-replay.cjs` | `send-ledger-message.cjs` prints the message key and body (account UUID and request id) to the owner's terminal on every run, dry runs included, plus the status of each attempt. `check-ledger-replay.cjs` prints status codes and verdicts only. Neither prints the API key or an address. | Meets the criteria: owner-run, local terminal, not a public log (the owner must not paste that output into public logs or tickets) | Read; `check-ledger-replay.test.cjs` (17 pass, 0 fail, 0 cancelled, 2026-12-18) |
| Other uploaded CI files: `fast-tests.log`, `database-tests.log`, `.verification/rls-write-mutations/`, `coverage-report`, Maestro screenshots in `.verification/maestro` | Test output and screenshots of local fixture data (fixture item names, fixture accounts) | Meets the criteria (synthetic data, local stack) | Read: upload steps in `pantryflow-tests.yml`; no secret or link code found in what these steps write |
| **CI artifact `android-e2e-diagnostics`**: `.github/workflows/pantryflow-tests.yml` (uploads all of `pantry-flow/.verification/maestro`, `include-hidden-files: true`, 7 days); `scripts/run-e2e.cjs:61` (`--debug-output`), `:101` (`MAESTRO_RESET_URL`), `:116-117` (`android-logcat.txt`) | Two places record the links a flow opens:<br>- Maestro's debug output (`commands.json`, `maestro.log`, and `logs/device-logcat.txt` under `<flow>/.maestro/tests/...`);<br>- the runner's full `adb logcat -d` dump, `.verification/maestro/android-logcat.txt`, which nothing scrubs (`logcatProblem` only matches native asset failures).<br>The links include the one-time confirmation link and, in `recovery-reset.yaml:9`, the reset link of the e2e fixture account. | **Finding F1** (below) | Local copies checked with a masked count; no code was printed:<br>- the debug output of 2026-11-09 and 2026-11-23 holds confirmation codes;<br>- `android-logcat.txt` of 2026-11-23 holds one.<br>The reset case follows from the same mechanism (code read; no local recovery run was present). |

**F1: link codes in the uploaded Maestro debug output and logcat.** Confirmation codes were observed; the reset link is expected by the same mechanism but was not observed.
- **Why there is little risk:**
  - The codes are PKCE authorization codes for synthetic fixture accounts on the runner's temporary local Supabase stack. The job stops that stack.
  - Exchanging a code needs the verifier, which exists only in the emulator's app storage (`lib/supabase.ts` sets `flowType: 'pkce'`). Each code is also one-time, and the flow already used it during the run.
  - No real user, hosted project or production link is involved.
- **Why it is still a finding:** the artifact is kept for 7 days and, as an Actions artifact of a public repository, can be downloaded by GitHub users who can view the repository's runs (platform behaviour, not re-verified here), and the criterion says no reset URLs are logged.
- **Owner disposition (2026-12-18):** record it here and create a follow-up ticket to scrub link codes (`code=`, `token=`, fragments) from `.verification/maestro` (Maestro debug output and `android-logcat.txt`) before upload. No code change in KAN-66.

**Provider-side logs (not checked; owner items):**
- Resend stores the sent emails, including the Auth emails with their links and the ledger messages. The privacy text says it deletes them after 30 days; whether the Resend setting matches was not checked.
- The hosted Auth log shows request paths. Whether it keeps verification query strings was not read.

No agent reads either one. Their settings are the owner's to check.

**Rule for future log lines:** KAN-221 (Deferred) would add a log line for refused ledger sends. That line may carry the refusal class only, never an address or a body.

## Part 2: sender review

### Public DNS state (read 2026-12-18 15:03Z, resolvers 1.1.1.1 and 8.8.8.8, identical answers; owner go)

| Name | Type | Answer |
| --- | --- | --- |
| `_dmarc.auth.householdkit.app` | TXT | `v=DMARC1; p=none;` (no `rua`, no `ruf`; alignment defaults to relaxed) |
| `resend._domainkey.auth.householdkit.app` | TXT | DKIM public key published; RSA 1024-bit (key prefix `MIGfMA0...`) |
| `send.auth.householdkit.app` | CNAME | `send.forge.rmta.net` (SPF `v=spf1 include:_spf.forge.rmta.net ~all`) |
| `rsend.auth.householdkit.app` | CNAME | `rsend-euw1.forge.rmta.net` (SPF `v=spf1 include:amazonses.com ~all`; MX `feedback-smtp.eu-west-1.amazonses.com`) |
| `auth.householdkit.app` | TXT | none |
| `_dmarc.householdkit.app` | TXT | NXDOMAIN: **no DMARC record on the root domain** |
| `householdkit.app` | TXT, MX | none: **no SPF and no MX on the root domain** |

The auth subdomain is unchanged from the [2026-11-10 record](../release-readiness/2026-11-10-email-authentication.md). That record stays as historical evidence. The root domain still has no DMARC record, as on 2026-11-10, and today it also shows no SPF and no MX.

### Sender inventory

| Sender | Path | From domain | Key | Flows |
| --- | --- | --- | --- | --- |
| Supabase Auth | Custom SMTP on Resend (since 2026-11-10) | `auth.householdkit.app` (`noreply@`) | Auth SMTP key | Sign-up confirmation (and resend), password recovery (KAN-54/55/56) |
| Deletion ledger | Resend API from the Edge function (live since 2026-12-15) | `auth.householdkit.app` (owner, 2026-12-08) | Separate sending-only key, limited to that domain (owner-reported, 2026-12-08) | `intent`, `committed`, `not_committed`, `account_deleted` to the operator mailbox. **A send that is not accepted blocks the deletion dispatch.** |
| Support contact | Not an app sender | The website's contact address is on another domain | n/a | Not part of this DNS read; that domain's records were not read |

Alignment:
- **Auth SMTP** (2026-11-10, receiver headers): SPF passes on the `rsend.auth.householdkit.app` envelope and aligns under relaxed alignment. DKIM passes with `d=auth.householdkit.app` and aligns exactly. DMARC passes.
- **Ledger API:** same Resend domain, so the same signing is expected. **Not verified by headers.** An owner item: read "Show original" of one ledger message already in the mailbox. No new send is needed.

### Staged enforcement plan (proposal; each step needs the owner's separate go)

Before every stage:
- read the DNS records again;
- check that a confirmation, a recovery and a ledger message still arrive in the inbox (not spam): one test sign-up and one recovery on a fixture account at the owner's own mailboxes, preferably Gmail plus one other provider;
- have a rollback ready: restore the previous TXT value in Cloudflare. Read the TXT record's own TTL before stage 0 (not read here): a rollback takes up to that long to reach receivers.

| Stage | Record change on `_dmarc.auth.householdkit.app` | Entry condition | Exit condition |
| --- | --- | --- | --- |
| 0: reporting | `v=DMARC1; p=none; rua=mailto:<owner-chosen address>`. If the address is on another domain, that domain publishes `auth.householdkit.app._report._dmarc.<that domain>` TXT `v=DMARC1` (external report authorization). | The owner chooses a report mailbox or a report service. The address stays out of this public repo. | At least 2-4 weeks of aggregate reports. Every legitimate source (Resend / Amazon SES eu-west-1) passes with aligned DKIM. No unknown legitimate source. |
| 1: quarantine | `p=quarantine`, optionally ramped with `pct=25` → `100` (some receivers ignore `pct`) | Stage 0 exit met; the three mail checks pass | 2 weeks at full quarantine: reports show no aligned failure for legitimate mail; the mail checks pass; no ledger send failure in the deletion records |
| 2: reject | `p=reject` | Stage 1 exit met | Steady state; the KAN-66 sender part is enforced |

Root domain option R (independent of stages 0-2, recommended once the owner confirms that nothing sends from `householdkit.app` or its other subdomains):
- `householdkit.app` TXT `v=spf1 -all`;
- `_dmarc.householdkit.app` TXT `v=DMARC1; p=reject; sp=reject` (optionally with the same `rua`).

The auth subdomain keeps its own record, so option R does not affect it.

Option R protects the website domain, which appears in app links, against spoofed mail. A null MX (`0 .`) is optional.

Other notes:
- **DKIM key length:** 1024-bit RSA works but is the weaker common size. Use a 2048-bit key if Resend offers it for the domain; this is an owner item and doesn't block any stage.
- **`send.auth.householdkit.app`:** the 2026-11-10 receiver check saw only the `rsend` envelope, so whether `send` is still used is unknown. Leave it until the stage 0 reports show the sources.

## Open items

- **Owner:** choose the report destination (stage 0).
- **Owner:** check the ledger message headers once.
- **Owner:** check the Resend and hosted Auth log retention settings.
- **Owner:** confirm that the root domain is unused for mail (option R).
- **Owner:** a go for each DNS stage.
- **Ticket:** F1 follow-up (scrub link codes from the uploaded Maestro debug output and logcat).
- **Repeat:** this redaction review for the KAN-181 auth files after that work merges. Done 2026-12-19: [KAN-181 auth redaction review](2026-12-19-kan181-auth-redaction-review.md) (no redaction finding; two Minor and three Info security notes).
