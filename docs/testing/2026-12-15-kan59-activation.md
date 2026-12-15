# Activating in-app account deletion on hosted — record (2026-12-15, IN PROGRESS)

**Status:** IN PROGRESS. KAN-59 I-c Task 20 (risk tier H). The admission barrier reads `paused = t` until the
owner's un-pause (Part C). Step lines are written as each step happens.

Labels only: accounts are E (deleted in this run) and S (control, never changed); no UUID, email, token, project
ref or code value appears in this record. Raw outputs are in the ignored evidence folder
`pantry-flow/.verification/hosted-00007-00008/` of the main checkout (`t20-<step>-<file>.out`).

## Go

- **Go 6, 2026-12-15 01:56 local (owner):** "Go for Task 20 as in `go-request-task20.r1.md` (SHA-256
  `04cdef1acc41ff96c157effdf2c5563833f44fd63c3778fc13a6f70e8c7dbeea`)." The go request is a local working file;
  its SHA-256 pins the reviewed text (sections 1-14).
- **Short go form (owner decision 2026-12-14 23:52):** this sentence replaces the go request's section 9 wording;
  no step, abort rule or re-pause changed. The go applies to 2026-12-15 and lapses at midnight. No fixed un-pause
  time: the agent reports Part A done and the owner un-pauses when ready (the gap rule applies); hard clock = the
  un-pause time + 45 minutes. By naming the request, the go includes: the covered steps (Parts B to E), the known
  consequences (E is deleted for good; three real ledger mails are sent; after E's run deletion stays open for every
  account on a build with the deletion entry), the acceptance of the eight Task 17 rows and the four owner
  statements below, and the answers Q1 yes, Q2 (b), Q3 yes. The agent asks the owner once, right before the
  un-pause, to confirm the re-pause statement is staged.
- **Build:** `pantryflow-0.1.4-6-dffbce3.aab`, SHA-256
  `44f576518910fe69859b931ec546ebc7e5acede14e49f41b1e962e6c7b0913b1`, `com.householdkit.pantryflow` 0.1.4 (6),
  deletion entry on (release record `docs/release-readiness/2026-12-14-release-0.1.4-6.md`), side-loaded on the
  owner's phone in Task 19b. Not uploaded to Play.
- **Deployed function tree:** `delete-account` `976ed19d99fa04701c09d5d71d455676255c6362` (Task 16 record).

## The eight Task 17 rows, accepted by name (owner, 2026-12-15)

Labels verbatim from the Task 17 result table of `docs/testing/2026-12-07-hosted-00007-00008.md`. This acceptance
is the owner's waiver of the overview §5 activation gate "every post-deploy check above has passed" for these rows.

1. FV-B6 rate-limit keying: "not run (the owner named no method)"
2. FV-B8 pool check: "not run (needs a lock held on hosted, which needs direct database access)"
3. FV-B8 long invocation: "not run (same reason); the printed `ms` values are recorded (phase 8)"
4. FV-B10 `details`: "not run on hosted (no safe hosted trigger; the local proof stands)"
5. FV-B4 other-project token: "not run (the script holds none)"
6. FV-B4 `is_anonymous`: "not run; not applicable: anonymous sign-ins OFF (Task 14 script false)"
7. FV-B7 retention: "not run (only the documented 24 hours is recorded, nothing is observed)"
8. FV-B7 sender domain: "passed, deviation recorded per owner decision 4"

## Owner statements (2026-12-15, with the go)

1. **Daily ledger check:** run by the owner, logged on tab 2 of the support log.
2. **Disclosure follow-up:** the site pages state Confirming disclosures 1 and 3 and the support address, but not
   disclosure 2 (other devices lose access within an hour; offline copy until they reconnect) nor the in-app route.
   Accepted as a site follow-up once the build is available through Play.
3. **Function version basis:** the Task 16 record holds no function version or updated-at. A11's basis is
   "1 deployment, deployed 2026-12-08, Verify JWT on", plus A2's tree hash. Any second deployment stops the run.
4. **C1 disposition (owner decision 2026-12-14 19:37):** until the operator guide fix is merged, a guide section 7
   operator case runs only after a re-pause, so entry B keeps its paused "account gone" reading. The guide fix goes
   into the records PR of this task, which then checks the deploy-gate item "Section 7 entry B before activation".

## Steps

Times are local (CET) unless marked Z.

| Time | Step | Result | Output |
|---|---|---|---|
