# Hosted operations with Supabase CLI 3

**Status:** guide, 2026-11-28. Written after the local and CI pin moved to CLI 3.2.0 (#94). This guide authorizes no hosted operation. Every hosted read or change still needs the owner's approval for that exact operation. KAN-82 is now Fertig (Jira checked 2026-12-04); the password-policy procedure below records the completed rollout and is not a standing authorization to repeat it.

Hosted project: `PantryFlow_Emergent`, `oiqteedkfwmcertgxqga`.

## 1. What changed for hosted commands

- **Local by default.** `db query`, `db push`, `db pull`, `migration list` and `migration repair` target the **local** stack unless you pass `--remote`. A command copied from a CLI 2 runbook without its target flag silently reads or changes the local stack.
- **One target flag.** `--remote=<ref>` replaces `--linked --project-ref <ref>` and `--db-url`. The old flags still run in 3.2.0, print a deprecation warning, are hidden from help, and will go in a later major version.
- **Consent for every hosted change.** `db push`, `migration repair` and every other command that changes a hosted project now asks first. The default answer is **No**, and an unattended run fails unless `--yes` is passed. A `y` piped on stdin no longer counts.
- **Read-only queries need no confirmation.** `db query --read-only` runs in a read-only transaction, and a hosted target then needs no consent.
- **Environment overrides.** Flags, `SUPABASE_*` shell variables and project `.env` files now override `config.toml`. Keep hosted work in an isolated workdir with no `.env` file, and set no `SUPABASE_*` variables.

## 2. Rules for every hosted command

1. **Isolated workdir.** Use `--workdir <isolated workdir>`, never the repository's `pantry-flow/` folder. Never run `supabase link`; the rule from the baseline procedure still holds.
2. **Explicit target.** Always pass `--remote=oiqteedkfwmcertgxqga`. Never use bare `--remote`, which means "the linked project".
3. **Check the target line before trusting any output.** CLI 3 prints `Target: …` once on stderr. If it doesn't name `oiqteedkfwmcertgxqga`, stop: the output isn't hosted evidence.
4. **Reads are `--read-only`.** Every hosted query that should not write carries `--read-only`, so a mistaken statement fails instead of changing data.
5. **Changes are confirmed in person.** The owner answers the consent prompt for each hosted change. Don't pre-supply `--yes`. The CLI 2 runs of 00004 (`hosted-shopping-migration.md`) passed `--yes`; with CLI 3 the prompt is the last check before a hosted change, so keep it. CLI 3.2.0 defaults to text output (`db query --help`); a write with `--output-format text` prompted (observed 2026-12-11). With `--output-format json`, a write through `db query` refuses at the consent step and nothing is changed (observed 2026-12-11). A hosted write uses `--output-format text`, in the terminal itself.
6. **Never `supabase config push`.** It would push this repository's local test configuration to hosted, including localhost URLs, local mail and the confirmation settings, plus any `SUPABASE_*` variables. Hosted Auth settings change only through the dashboard (section 4).

## 3. Command forms

| Purpose | CLI 2 form (historical records) | CLI 3 form |
|---|---|---|
| Read-only query | `db query --linked --project-ref oiqteedkfwmcertgxqga --workdir <wd> --file <f> --output-format json` | `db query --remote=oiqteedkfwmcertgxqga --read-only --workdir <wd> --file <f> --output-format json` |
| Migration ledger | `migration list --linked --project-ref oiqteedkfwmcertgxqga --workdir <wd>` | `migration list --remote=oiqteedkfwmcertgxqga --workdir <wd>` |
| Push plan only | `db push --linked --project-ref … --dry-run` | `db push --remote=oiqteedkfwmcertgxqga --workdir <wd> --skip-vault --dry-run` |
| Apply migrations (owner-approved, confirmed at the prompt) | `db push --linked --project-ref … --skip-vault --yes` | `db push --remote=oiqteedkfwmcertgxqga --workdir <wd> --skip-vault` |
| Repair the ledger (owner-approved, confirmed at the prompt) | `migration repair … --linked --project-ref …` | `migration repair <versions> --status applied --remote=oiqteedkfwmcertgxqga --workdir <wd>` |
| Local query | `db query --local --file <f>` | `db query --file <f>` (`--local` only warns now) |

Checked against `--help` of the pinned CLI 3.2.0; no hosted command was run for this guide.

**Learned on 2026-12-03 (00006 push, [record](https://github.com/Micha0371/PantryFlow/blob/6a3fd08d0b907418722d8aa6f496acac9e276769/docs/testing/2026-12-03-hosted-00006.md)):** `db query --file` resolves relative paths against `--workdir`, so pass absolute paths. `scripts/catalog-snapshot.sql` and `scripts/baseline-inventory.sql` open their own `BEGIN READ ONLY;` transaction, which `--read-only` refuses; run copies without the `BEGIN READ ONLY;` and `COMMIT;` lines. Run them through `node node_modules/supabase/dist/supabase.js` from `pantry-flow/`, as before.

**Historical records stay as executed.** `hosted-baseline-adoption.md`, `profile-baseline-reconciliation.md`, `hosted-shopping-migration.md` and `2026-11-21-sec02-hosted-drift-check.md` record CLI 2 commands that ran on their dates. They aren't templates. Use the CLI 3 forms above for any new run.

## 4. Hosted Auth password policy (KAN-82)

**Completed rollout:** KAN-82 and KAN-83 are Fertig (Jira checked 2026-12-04); see [beta B3](../release-readiness/2026-11-21-beta-entry-checklist.md) for the recorded acceptance. The procedure below is retained for audit and future separately authorized changes. It set the hosted minimum to the approved policy, 15 characters with no character rules (KAN-81). The rollout paired the app's 15-code-point validation (#95) with server enforcement and read-back before distribution (password spec §2.6). FV-A1's Auth version/counting observation remains dated November 21; it is not a fresh provider-version check.

| Step | Who | Action | Check |
|---|---|---|---|
| 1 | Owner | Approve the exact change: minimum password length 15, no required characters; leaked-password protection unavailable on Free (B2 deviation) | Approval recorded on KAN-82 |
| 2 | Owner | **Before** read-back in the dashboard (Authentication, password settings): minimum length, required characters, leaked-password protection, plus the Auth version and the "require current password" setting (spec P07) | Cropped screenshots, no keys or user data, attached to KAN-82 |
| 3 | Owner | Set the minimum to **15** and required characters to **none**. Nothing else changes | — |
| 4 | Owner | **After** read-back, the same screens as step 2 | Only the two values changed |
| 5 | Agent, with approval | Rejected-only check through the public sign-up API with the anon key: 14 ASCII characters and 8 × `ä` (16 bytes), each with a new reserved `pf.test.kan82.hosted.*` address | Both **422 `weak_password`, reason `length`**. A rejected sign-up creates no account and sends no email: in Auth v2.198.0 the password check runs in `validateSignupParams`, before the transaction that creates the user and sends the confirmation (`internal/api/signup.go`) |
| 6 | Owner decision | Accepted-side check, a 15-character sign-up. It creates an unconfirmed account and sends a confirmation email, so it runs only if the owner wants it, and the owner deletes that account in the dashboard afterwards | Account deleted; recorded on KAN-82 |
| 7 | Agent | Record the result on KAN-82: date, values before and after, step 5 outcomes, no passwords and no addresses beyond the reserved pattern | — |

**Rollback:** set the values back to the step 2 read-back in the dashboard, then repeat step 4.

**Stop if:**
- the step 2 read-back differs from FV-A1, for example a different Auth version
- step 5 returns anything other than 422 `weak_password` with reason `length`

Report to the owner before going further.

## 5. Failed migration: stop, roll back, forward-fix

**The file that fails rolls back; files earlier in the same push stay applied.** The KAN-67 rehearsal showed this locally for the refusal cases N1 to N5, each with one pending file per push: the ledger, the catalog and the inventory were unchanged after each refusal (record: `MWSoftworks: PantryFlow/docs/testing/2026-12-19-kan67-populated-migration-rehearsal.md`). A push with several pending files can stop part way, so read the ledger to see where it stopped before anything else. On hosted, the 2026-11-11 attempt at 00004 failed and rolled back ([hosted-shopping-migration.md](hosted-shopping-migration.md), "Attempt record"); its cause was the push role's search path, not the data.

1. **Stop. Do not retry.** A second push of the same file fails the same way.
2. **Read, change nothing.** Read the migration ledger (which files applied) and the read-only snapshots of the affected tables.
3. **Decide the cause, with the owner.**
   - **Data conflict** (a constraint or check refused existing rows): correct the conflicting rows explicitly, and only with the owner's decision. Never merge rows, rename them silently or delete user data to make a migration pass.
   - **Not a data failure** (for example the push role's search path, a missing extension or privilege, a statement error): the fix is an owner-decided new or corrected migration file that has not been applied anywhere persistent. Never edit an applied file.
4. **Push again with its own approval.** The earlier approval does not carry over (section 2, rule 5).

A migration that applied but turns out wrong is fixed by a **new** forward migration, never by editing an applied file. A restore is only for data loss, and always goes into a new project ([operator guide](../release-readiness/2026-12-06-in-app-deletion-operator-guide.md), section 5).

## 6. Local rehearsal before a hosted push

`node scripts/rehearse-migrations.cjs --all`, run from `pantry-flow/`, runs the populated upgrade (migrations applied one at a time over synthetic rows), the refusal cases and the restore rehearsal on a disposable second local stack (`pantryflow-kan67`, ports 554xx). It never touches the shared test stack or any hosted project. Its evidence goes to `pantry-flow/.verification/kan67/<run>/`.

Limits to know before running it:

- **Each new migration needs a seed step and fingerprint columns in the harness.** The step count is fixed and the run refuses an unknown migration count, so a new file means harness work first.
- **Do not run two rehearsals at once.** They share the stack `pantryflow-kan67`.
- **After an interrupted run**, clean up by hand from `pantry-flow/`: `node node_modules/supabase/dist/supabase.js stop --no-backup --project-id pantryflow-kan67 --workdir .verification/kan67/stack`, then delete `.verification/kan67/<run>/dump/` (it holds synthetic data).

This is available, not a mandatory gate. Whether a rehearsal must precede each hosted push is an owner decision.
