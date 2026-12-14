# KAN-59 V03: external deletion request with the identity challenge, local (2026-12-12)

**Status:** PASS. The correct code was accepted and the account was deleted through guide section 7. A request from a forged sender without a code, a wrong code, an expired code and the accepted code presented a second time were each rejected. The second fixture user's row counts are unchanged.

## Run details

- **Date and times:** 2026-12-12, 18:15 to 18:27 UTC (CET = UTC+1): the fixture seed at 18:15:20, challenge C issued at 18:22, step 5 at 18:25:48, the control read after case 5 at 18:26:59 and `e2e:prepare` at 18:27:11 (command output and file times).
- **Ticket:** KAN-59 (Verify deletion isolation, retention disclosures and external requests), acceptance criterion 3; plan Task 21, V03 bullet with its corrections (run after Task 18, before Task 19c).
- **Code under test:** `main` at `423f2b00f77b6156b3b7c235a3cea2f46951490d`. The procedure is section 7 of `docs/release-readiness/2026-12-06-in-app-deletion-operator-guide.md` at that commit: identity challenge C1 to C8, then execution steps 1 to 9. The step 5 file is the guide's `DO` block, copied verbatim, with only its two placeholders filled in.
- **Stack:** the local Supabase test stack, used by this run alone. `node scripts/run-edge-local.cjs session --paused` served the function with admission paused (G8). Section 7 never calls the function. Every SQL step ran through the local psql form (`docker exec -i supabase_db_pantryflow-tests psql -U postgres -d postgres -X -At -v ON_ERROR_STOP=1`).
- **Roles:** the owner played operator and requester. The owner generated the codes and computed the hashes in the owner's own terminal, never in an agent session (C2), kept the scratch support record outside the repository, and ran the ledger sends as dry runs. The agent ran the fixture, the session and every SQL step, and never saw a code or a hash value. The owner reported only the comparison results (`True` or `False`) and the record's challenge, reference, UUID, state, g and case columns, never the hash column. The owner also played the forged sender of case 1.
- **Fixture:** `seed:account-deletion` gives the reserved account Alice one household, two pantry rows and one shopping row. The UUID under test is Alice's (a random value of this local seed; it is in the session ledger, not here; the record writes it as `<alice>`). The second fixture user is Bob, in his own household. Before the run, the agent added one pantry row and one linked shopping row to Bob's household. Without them, Bob had no item rows, so an over-deleting cascade on item rows would not have shown in his counts.
- **Support reference:** `V03-2026-12-12`. Challenges A, B and C belong to this one case (C6: a new challenge in the same case voids the old one).
- **Hash rule:** `sha256("<reference>:<uuid>:<code>")` in lower-case hex (C3). The code is 128 random bits written as 26 base32 characters (RFC 4648 alphabet). The support record holds the reference, the UUID, the hash, the issue time, the expiry (issue + 7 days) and the state. It never holds the code or an address.

## Results

| # | Challenge | Requester presents | Check (owner's terminal) | Outcome |
|---|---|---|---|---|
| 1 | none | a request from a forged sender, no code | nothing to verify. A sender or subject line alone is never accepted (C5) | **Rejected.** No execution step ran |
| 2 | A (`open`, valid expiry) | a different code | hash match: `False` | **Rejected (mismatch).** A set to `rejected` and void |
| 3 | B (written to the record back-dated: issued 8 days before the run, expiry 1 day before the run) | B's own code | hash match: `True`; expired: `True` | **Rejected (expired).** B set to `expired` |
| 4 | C (`open`, valid expiry) | C's exact code | hash match: `True`; unexpired: `True`; state before use: `open` | **Accepted.** C set to `used`; reference and state read off the record (C7). Order deviation: see Deviations. Execution below |
| 5 | C again | C's code a second time | hash match: `True`; state: `used` | **Rejected (used).** No execution step ran |

A control read counted the rows of `auth.users`, `public.profiles`, `public.pantry_households`, `public.pantry_household_members`, `public.pantry_items`, `public.pantry_shopping_items` and `public.account_deletion_requests` that do not belong to Alice, plus all rows of `private.account_deletion_call_slots`. It ran four times:

| Read | Rows not Alice's (users, profiles, households, members, pantry, shopping, requests; call slots) | Alice's rows | `paused` |
|---|---|---|---|
| Before case 1 | 1, 1, 1, 1, 1, 1, 0; 0 | 1, 1, 1, 1, 2, 1, 0 | t |
| After cases 1 to 3 | identical to before | identical to before | t |
| After case 4 | identical to before | all 0 | t |
| After case 5 | identical to after case 4 | all 0 | t |

### Execution for case 4 (section 7 steps 1 to 9)

1. **Read the state:** account count 1; `paused` = `t` (noted as P); no request row; `private.deletion_eligibility` returned NULL (eligible).
2. **Fence:** `pf_deletion_operator_fence` returned NULL, so no `pending` generation was replaced. The request row was created in the resting state `fenced`, with `attempts = 0`.
3. **Generation:** g = `88385326-24de-44b2-895b-dd7b7572060a`, recorded on challenge C's row before the intent.
4. **Intent (dry run):** key `intent-88385326-24de-44b2-895b-dd7b7572060a`; the body carries the UUID, g and `"kind":"intent"`; the output said "dry run: nothing sent".
5. **Transaction:** the step 5 file differs from the guide's block only in the UUID and g lines, and it is one `DO` statement. The owner compared both values with challenge C's row before the run: both matched. The `outcome-<g>` mailbox and Resend check did not apply, because no ledger mail exists for a dry-run send. The file ran once, as one file: `DO`, exit code 0. Step 6 was not needed.
6. Not needed.
7. **Verify in a new session (entry B):** no `pf-operator-<g>` backend; `paused` = `t` (equal to P); account 0; request row 0; profile 0; owned household 0; guard trigger count 1.
8. **Outcome (dry run):** `committed` with key `outcome-88385326-24de-44b2-895b-dd7b7572060a`, and `account_deleted` with key `account-deleted-<alice>`, whose body carries the UUID only. Both said "dry run: nothing sent". The keys and bodies match the UUID and g.
9. **Record:** case `completed` on challenge C's row. The completion notice was simulated.

**Teardown:** the session was ended with `taskkill /T`, then `run-edge-local.cjs stop` (exit 0). `paused` read `t` afterwards. `PANTRY_TEST_TARGET=device npm run e2e:prepare` restored the reserved accounts (2 users, no item rows); it also removed Bob's added rows.

## Deviations

- **C1 stand-in:** local Studio is disabled (`supabase/config.toml`, `[studio] enabled = false`), so the dashboard lookup by email could not run. The UUID came from the fixture's `.verification/deletion-state.json`. No address was used anywhere in V03.
- **C4 simulated:** the challenge mail was not sent. The owner handed the code to themself as the requester. The completion notice of step 9 was simulated as well.
- **Hosted shell checks N/A:** the CLI version check, the `SUPABASE_*` check and the `Target:` line apply to hosted commands only. Every step here ran on the local psql path.
- **Ledger sends:** dry run only; key and body checked against g and the UUID. The real send path was exercised on hosted in the Task 17 addendum, the section 7 run on X (2026-12-11). The mailbox and Resend checks of steps 4, 5 and 8 were not exercised in V03.
- **Restart of cases 2 and 3:** in the owner's first terminal session, the line that updates the record's states ran before the case 2 and 3 commands. The record file did not exist yet, so the line failed and changed nothing. The owner then continued in a new terminal session, where the first session's variables were gone. The results of cases 2 and 3 from the first session were never reported, and its challenges were void. Cases 2 and 3 were run again from the start in the new session, with new challenges A and B, and the support record was written anew. Cases 1 to 3 change nothing in the database (the control read after them is identical to the one before).
- **Case 4 order (C6):** the first check of C's code failed on a date parse in the owner's terminal helper: the record's German date format, read with the invariant culture. The next command then set C to `used`, and the C7 read of the record followed, both before a check result had been seen. The check was run again with the local culture, against C's row as captured before that update (state `open`): hash match `True`, unexpired `True`. Only then did the execution steps start. The guide's support log is a Sheet, so the CSV helper is a run-sheet tool, not part of the procedure.

## Not claimed

- The dashboard lookup by email (C1) and the real challenge mail (C4) were not exercised.
- Real ledger sends were not exercised in V03.
- The hosted write path (the CLI prompt and the `Target:` line) was not exercised.
- The support log was a local CSV, not the Sheet of section 3. C8 retention, the 3-day reply period and the reply texts (the completion notice, "Nothing deleted" and the neutral no-match reply) were not exercised.
- The forged sender, the wrong code, the expired challenge and the replay were played by the owner against a scratch record. They are not real mail.
- "Unchanged" for the second user means the row counts of the tables in the control read, not a comparison of row contents.
- Step 6 and entry A did not run, because step 5 succeeded.
- One run on the local stack, under a paused barrier. With the barrier open after activation, the guide's dated note on entry B applies.
