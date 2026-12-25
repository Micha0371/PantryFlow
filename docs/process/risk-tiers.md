# Risk tiers, PR evidence and review rules

KAN-113 (GOV-01). Records the practice as of 2026-12-06; it does not redesign it (owner decision D-6, 2026-12-01). Applies to every agent, Claude or Codex, and to human contributors.

## Tiers

| Tier | What the change touches | Design and plan | Reviews | Test gates |
| --- | --- | --- | --- | --- |
| **L** | Docs, tests (`pantry-flow/tests/`), `pantry-flow/scripts/` or `tools/` only | None written; the PR description states the scope. A large tooling change may get M's design, plan and task reviews, as PR #188 did | A sonnet review of the diff (the final review for a small change); an opus final review when the diff meets the credential and irreversible-action criterion below | The local gate when a test or guard reads the change, otherwise recorded as skipped; no Maestro run; Android CI only if `android-relevance` says so |
| **M** | Everything else under `pantry-flow/`: app code, assets, dependencies and lockfile, build and bundler config | Design and written plan approved by the owner; subagent-driven tasks | Sonnet review per task, sonnet whole-branch final review (one review for a one-task branch, see "Single-task branches"); no Critical or Important finding left open | Local gate before every push; one local Maestro run at the end of the package; aim for one Android CI run per PR |
| **H** | Auth, data access (queries, RLS, data layer), database migrations or security configuration, wherever they live (for example `pantry-flow/lib/`, `pantry-flow/supabase/`); H wins over M | As M | As M, but the final review runs on opus | As M, plus the owner's go for each hosted step |

- **Models:** implementers run on sonnet. Haiku only for a scoped re-review of one fix round (diff under about 20 KB), single-file mechanical edits whose content is given, and a first task review of a diff under about 10 KB that touches no app logic. Fix rounds 4 and 5 run on opus. The model is always named explicitly. This rule replaces the older wording "Opus only for final reviews of app-code branches" (KAN-113 Jira comment, 2026-12-01) and "Opus only for app code" in earlier plans (owner decision, 2026-12-06).
- **Review subagents (KAN-309, 2026-12-19):** four read-only definitions in [`.claude/agents/`](../../.claude/agents/) carry the model and checklist of the reviews they cover: `pf-task-reviewer` (sonnet: task reviews, a tier L review, the final review of a tier M branch), `pf-fix-rereviewer` (haiku: a scoped re-review of one fix round, not for fix rounds 4 and 5 and never for a diff that meets the credential and irreversible-action criterion), `pf-final-reviewer-h` (opus: the tier H final review and the opus reviews that criterion requires) and `pf-refute-pass` (opus: refute passes, only where the review-rounds rule allows them). They add no review round or tier; this page decides which review runs. A dispatch still names the model explicitly, and the named model wins over the definition's.
- **Credential and irreversible-action tooling (owner decision, 2026-12-07):** tooling stays tier L by path. A diff that adds or changes code which reads a non-public secret, or which performs an irreversible action on a hosted or external system (a merge, a hosted deletion, real mail), gets its final review on opus and no haiku review; a later fix to such code gets an opus review of the fix diff. The criterion is what the code does, not which script it is.
- **Review rounds (owner decision, 2026-12-12):** tier L documents (records, run sheets, go requests and other docs) get one sonnet review. A re-review follows only when that review leaves a Critical or Important finding. Opus refute passes are reserved for tier H work and for diffs that meet the credential and irreversible-action criterion above. This changes neither tier H's opus final review nor that criterion's opus reviews; the model rule above still picks the re-review model, except that a diff meeting the credential and irreversible-action criterion gets opus, never haiku. Reason: the 2026-12-12 quality assessment graded 12.7 (efficiency) C+ (78): review and documentation loops are heavy for the product size.
- **Workflow changes (owner decision, 2026-12-07):** a change under `.github/workflows/` that only adds or edits `run:` steps or timeouts follows the tier of the PR that carries it, with M as the minimum. A change to `permissions`, triggers or secrets, or a new or re-pinned third-party action, is tier H.
- **SDK or native dependency upgrades**, whatever the tier: their own branch, the full harness, a fresh Android build and a physical-device smoke test ([testing guide](../testing/README.md)).
- **Android reruns:** after a green run, rerun only if `node scripts/android-relevance.cjs --since <green> --head <head> --base origin/main` says so.
- **Design depth (owner decision D4, 2026-11-20):** a technical design stops at the first review without a High finding, unless the owner asks for more.
- **Single-task branches (owner decision, 2026-12-14):** when a tier M branch carries one task, its sonnet task review also serves as the whole-branch final review, provided it reviewed the complete branch diff against the acceptance criteria. Fix rounds after it follow the review-rounds and model rules above. Tier H keeps its separate opus final review, and so does a diff that meets the credential and irreversible-action criterion above. Reason: in the KAN-293 + KAN-294 package the task review and the final review of the one-task KAN-294 branch read the same diff on the same model, and neither found a Critical or Important issue.
- **Estimate first (owner decision, 2026-12-13):** every package, whatever its tier or kind (docs, research and tooling included), gets a time estimate before its first implementation dispatch or edit: "~X h, range A-B h of active agent runtime" with the time it was written. The agent proposes it and the owner approves it with the plan. It goes in the plan; tier L, which writes no plan, puts it in the message that asks the owner to start. A size label (S, M, L) is not an estimate. The metrics README (MWSoftworks `PantryFlow/docs/metrics/README.md`) records how a late or missing estimate is treated (`calibration_sample = no`). Since 2026-12-19 (owner decision) the proposal is calibrated, for every package: the agent sizes the work (the raw figure), then writes X = 0.3 times raw and the range A-B = 0.15 to 0.6 times raw, with the raw figure in brackets. 0.3 is the median ratio of agent time to estimate over the 72 calibration tickets recorded up to 2026-12-19. The factor stays fixed until the owner revisits it, because recomputing it from rows with calibrated estimates would pull it toward 1.
- **Tickets to do first (owner decision, 2026-12-15):** before work on a ticket starts, the agent searches the open and deferred tickets and the owner's recorded ticket placements for tickets better done before it: tests that pin behaviour before a refactor, prerequisites and pending decisions, tickets touching the same files, and tickets whose criteria name it. The result goes where the estimate goes, as "Tickets to do first: ..." or "none found" with the statuses searched and the time, with a recommendation for each hit (do first, fold in or leave). The owner decides; no ticket is pulled in or ruled out silently.

## Who decides the tier

The tier follows from what the change touches (table above); a branch that touches several takes the highest tier (L, then M, then H). Workflow changes are placed by the workflow rule above (2026-12-07). Any other change the table does not place, such as root configuration, is placed by the owner with the plan. For M and H, the plan or handoff names the review models that result. The owner approves the plan and settles unclear cases.

## Rules that never relax

- Push only after the local test gate passed, chained on its exit code; a failed gate never allows a push. A change no test or guard reads (L) may be pushed with the gate recorded as skipped, with the reason. A gate not run is reported as skipped, never as passed.
- Branch from `main` and open a PR back to it; never push to `main`, and never force-push without the owner's go. Pushing your own work branch after the gate needs no separate go (owner decision, 2026-12-22).
- Never print a secret. Jira and GitHub credentials are used only through `tools/jira` and `tools/github` ([AGENTS.md](../../AGENTS.md), which also says what cloud sessions use instead). Confluence has no credentials of its own: `tools/confluence` reuses the Jira credentials only through the `tools/jira` helper.
- Jira, Confluence and GitHub writes are previewed first and applied with `--apply` only when authorized. A remote Confluence mutation needs the owner's explicit authorization of the named pages and actions (or a clearly scoped batch); having the CLI grants no remote write. Opening a PR in this repository, docs-only included, needs the owner's go (owner decision, 2026-12-22; it replaces the earlier standing approval). The go is already given when the owner asked for that PR, or when the ticket automation the owner approved opens it in queue order. It is still previewed first. Exception to both (standing go, owner decision, 2026-12-25): the weekly Saturday documentation run may update existing pages of the PantryFlow wiki space and open at most one docs PR here per run, in queue order, each previewed first; new, renamed, moved or deleted pages and every merge still need their own go.
- The owner's explicit go is required for each of these, and an approval in one context does not extend to the next: merging a PR (named, pinned to the reviewed head), Jira status changes, release AAB builds, hosted-environment actions, paid or macOS CI, and any spending. A merge go that names a close bundle (see "Package close") covers the writes listed there, and only those. The one standing go among these is the ticket close after a merge ("Standing close go" under "Package close"). Every merge in this repository needs its own go, docs-only PRs included.
- Tests are independent ([test independence](../testing/test-independence.md)).
- Review the full diff before committing, and stage named paths only.

## Mandatory PR description fields

1. **Why and what changes**, with the ticket by number and subject.
2. **Behavior and coverage:** coverage-matrix IDs, or why there are none.
3. **Validation:** the gates run and their results (commands, test counts, CI and Android run links, the `android-relevance` result after a head moved).
4. **Checks not run**, each with its reason.
5. **Reviews:** who reviewed (role and model) and what is still open.
6. **Residual risks and open questions** for the owner.

The [PR template](../../.github/pull_request_template.md) has all six fields, each under its own heading, and the `B1:` line of experiment B1. The `pr-description` job (`.github/workflows/pr-description.yml`) checks that each is present and not empty, not whether it is true. To fix a red run, edit the description, then the owner reruns the failed job in the GitHub UI ("Re-run failed jobs"; `github.py` has no rerun command). No push is needed: the rerun reads the current text. After a close and reopen, rerun the older red run too. Editing the text alone starts no run, so a green result can be older than the text. It is not a required check for now (owner decision, 2026-12-22; revisit after about ten PRs), but `github.py merge` refuses any red check, so there it blocks. When experiment B1 ends, drop its part of the check and of the template.

## Independent review versus self-review

- **Self-review** is the implementer checking their own work: tests, a re-read of the diff. It is evidence, not review.
- **Independent review** is done by someone other than the implementer: a reviewer subagent started with a fresh context and no stake in the change, on the model its tier requires, or a Codex review or assessment. Findings are fixed or answered in the PR before it is handed to the owner.
- **Quality assessments (owner decision, 2026-12-12):** a quality assessment of the project runs in a fresh context with no work history (a Codex assessment or a fresh read-only opus session), never in a session that did the work it grades.
- **Not enforced by GitHub:** branch protection requires the `fast`, `database`, `changes`, `android` and `SonarCloud Code Analysis` checks (`changes` and `android` since 2026-12-22, KAN-108) but no approving review (Codex QA-09, 2026-11-18; confirmed by Codex Q26-08, 2026-12-05). The owner's merge go, given per PR, is the gate.

## Package close

Owner decision, 2026-12-12, after the 2026-12-12 quality assessment graded 12.7 (efficiency) C+ (78): token and cost data were not verifiable, and review and documentation loops are heavy for the product size.

- **Fold the plan.** When a package closes, its plan is folded: correction and supersession blocks become one short final text per task, and the full history is archived. A new package rewrites an affected task instead of appending correction blocks.
- **Record the cost.** At package close, after the merge, the agent adds the package's rows to `ticket-effort.csv` (MWSoftworks `PantryFlow/docs/metrics/ticket-effort.csv`) under the rules in the metrics README (MWSoftworks `PantryFlow/docs/metrics/README.md`): `agent_runtime_min` filled, and the session cost in `notes` where available. Package I-c is the first.
- **One metrics PR a day (owner decisions, 2026-12-14 and 2026-12-25).** Effort rows get no PR per package. At most one metrics PR is open at a time, in the private documentation repository (since 2026-12-19, KAN-304); it collects the rows of every package that closes, from local and cloud sessions alike, and the dashboard refresh follows its merge. The rows cannot ride in a package's own last PR, because `cycle_done` is that PR's merge time.
  - **Look first:** fetch that repository and check `main`, its open PRs and its pushed branches. If the row is already there, do not add it again.
  - **A metrics PR is open:** push the row to its branch, whichever session opened it. **None is open:** open one from the branch `claude/metrics-<YYYY-MM-DD>` (local date), which every session may push to. Never force-push it; if a push is rejected because another session was faster, fetch, merge and push again.
  - **Leave it open.** The session that adds a row does not ask for the merge go. The owner is asked once, in the daily closing message in the evening, together with the open `human_effort_min` values; the go covers the rows that message names. A go the owner gives earlier, naming the PR, counts as well.
  - Reason: 23 of the 56 PRs merged on main from 2026-12-12 to 2026-12-14 were metrics PRs, each with its own CI run and merge go. The first version of this rule let a session open a new PR once the day's PR had merged, and because each was merged at once, 25 of the 47 PRs merged in the private repository from 2026-12-21 to the morning of 2026-12-25 were metrics PRs again.
- **Close bundle (owner decision, 2026-12-19).** A merge go may also name the package's close bundle, as one scoped authorization: the close-out comment on the named ticket and its transition to the named status, notes on named related tickets, adding the package's metrics row to the day's metrics PR (whose merge needs its own go), the deletion of the merged head's remote branch, and the removal of the package's worktrees. Each write is still previewed first. Anything not on the named list needs its own go. A general phrase such as "do all clean out" does not name a bundle: the go names each item, or says "close bundle" for a list the agent gave in its go request, and the target status comes from the go, never from the agent. Precedent: the owner's "merge #N and do all clean out" gos on 2026-12-19, after which the Jira close still asked for a separate go.
- **Standing close go (owner decision, 2026-12-22).** After a ticket's PR has merged, the agent posts the close-out comment, moves that ticket to Fertig and adds its metrics row to the day's metrics PR without a further go, when every acceptance criterion is met. If anything from the owner is missing, for example a device test, the ticket stays open and the agent says what is missing. The owner's own working time is asked for or marked open, never estimated. Every other status change, and every other item of a close bundle, still needs its go.

## Migrations that widen a value (KAN-338, 2026-12-24)

Owner decision, 2026-12-24. An installed build reads the hosted database as it is now. A migration that adds a status value or lengthens a name can therefore break a build that was released before it.

- **Order.** Such a migration goes to the hosted database only once the oldest build that is still allowed to run tolerates the change. "Allowed to run" means every build the owner has not yet declared obsolete, at minimum what each Play track (internal, closed) currently serves.
- **Check.** Play shows the tolerant build as fully rolled out in every track, and the owner confirms it is installed on the test devices.
- **Older builds.** There is no forced minimum version yet. Until there is one, the owner decides when older builds stop counting, and that decision is recorded in the migration's plan.
- **What tolerates.** Builds that contain KAN-338 read an unknown item status and a longer pantry or shopping name. Builds up to 0.1.5 reject them, and only this rule protects them. Any other widened value needs its own check against the build's read code.

## Merge order across parallel sessions

Owner decision, 2026-12-19. After any merge into `main`, every other open PR is behind. When `github.py merge` later merges one of them, it first updates that branch (at most 3 times per merge run), and each update reruns that PR's whole CI (about 40 minutes with Android). Precedent: #304 reran its full CI after the docs PR #305 merged during its wait.

- Before pushing a new PR and before asking for a merge go, list the open PRs (`python tools/github/github.py list`) and tell the owner the proposed order and the expected wait.
- A PR whose CI skips `database`, `isolated` and Android (`test-relevance` gives `tests=false` and `android-relevance` gives `android=false`; Markdown under `pantry-flow/` gives `tests=true`, though not Android) waits while a PR that runs them is open, unless the owner names another order. The cheap PR merges after it and takes the one update, a short CI run.
- When another PR will merge first (the order the owner named or accepted), hold the push of a new PR, merge `main` in once after it, then push: one CI run per PR.
- Since 2026-12-19 (KAN-304) dated records, metrics rows and register updates go to the private documentation repository, whose merges do not move this repository's `main`. The rule therefore covers the docs PRs that remain here (this page, the docs README, specs, runbooks, test-read docs) and code PRs among themselves.

## No PR until ready (experiment B1)

Owner decision, 2026-12-20. A bounded experiment that replaces the three bullets of the merge-order rule above while it runs (the rule's last bullet, on what it covers, still applies). It runs for the next 30 PRs merged into `main` after this section merges, then the owner decides whether it stays. It changes no workflow, branch protection, required check or tool (the `pr-description` check of its line came later, 2026-12-22), and relaxes none of the "Rules that never relax". Reason: from 2026-11-23 to 2026-12-20, 110 of 459 PR heads were branch updates or local merges of `main` after another PR merged, about 15 % of the runner-minutes in that period, with a median of about 16 minutes of waiting each. The design, the baseline and the success criteria are in the owner's private records.

- **Work on a pushed branch, without a PR.** A push to any branch other than `main` starts no workflow here (every `push` trigger is limited to `main`). Pushes still follow the gate rule under "Rules that never relax". A draft PR is an open PR: it runs the full CI, so it is not used for early feedback; the local gate is.
- **Open the PR only when the branch is ready to merge:** the local gate is green, the reviews its tier requires are done, and the description is final except the CI and Android run links, which are added after the first run.
- **One open PR at a time.** Before opening, list the open PRs (`python tools/github/github.py list`). If one is open, wait until it has merged or closed, then merge `main` in once and open yours: one CI run per PR. This includes PRs that were already open when this section merged. When several branches are ready, the one whose last required review finished first goes first.
- **A CI failure on the open PR is fixed on that PR,** which keeps the slot unless the owner closes it.
- **If two PRs open at once** (both sessions saw none open), the session whose PR was created later (`created` in `github.py list`) tells the owner, who closes it in the GitHub UI (the tool cannot close PRs); it reopens after the other has merged.
- **Exceptions come only from the owner:** another order, or a second open PR (for example a hotfix). The PR description records it.
- **Record admission in the PR description:** one line, `B1: ready <UTC time the last required review finished>; open PRs at opening: none` (or the PR number and the owner's exception). The `pr-description` job checks its form ("Mandatory PR description fields").

## PR queue

Owner decision, 2026-12-22. While experiment B1 runs, all sessions share one list of the branches that wait for the single PR slot. It changes too often for a PR of its own, so it lives outside `main`: the file `PR-QUEUE.md` on the branch `claude/pr-queue`, an orphan branch that holds nothing else, is never merged and starts no workflow. The session that merges the PR adding this section creates it with the order that is valid then.

- **Read it** with `git fetch origin claude/pr-queue` and `git show FETCH_HEAD:PR-QUEUE.md`. No token or CLI is needed.
- **Add your branch** as soon as it is ready to merge in the sense of B1, whichever session made it, with the UTC time its last required review finished. Entries are sorted by that time, earliest first, as in B1, not by when they were pushed. A new entry never goes ahead of an open PR or of an entry the owner placed. Only the owner changes the order or skips an entry; note the date of that decision in the entry.
- **Whose turn it is:** the first entry whose PR has not merged. Open your PR only when that is your branch and `python tools/github/github.py list` (in the cloud: the GitHub API) shows no open PR. GitHub decides what is open or merged; the list only gives the order.
- **After your PR merged,** remove its entry. A PR closed without a merge keeps its place until the owner says otherwise.
- **Change it** in a detached worktree of the fetched commit: edit, commit, then `git push origin HEAD:refs/heads/claude/pr-queue`. If the push is rejected as "fetch first" or "non-fast-forward", another session was faster: fetch, redo the edit on the new version and push again. On any other refusal stop and tell the owner. Never force-push it. No test or guard reads the file, so the local gate is recorded as skipped for these pushes.
- **It grants nothing.** The list is public and any session can write to it. An entry is never a go to open or merge a PR, and a go written there does not count. It holds only branch, ticket number, review time and a short note: no personal data, local paths or private links.
- **If it cannot be read,** follow B1 alone (list the open PRs, then ask the owner about the order).

When B1 ends, the owner decides whether the list stays.

## Deletion operator guide edits

Owner decision, 2026-12-15 (KAN-280, after the 2026-12-12 quality assessment finding Q27-07 on governance and documentation overhead). None of these relaxes a tier, a review rule or a hosted authorization gate.

- **Guide only.** New live deletion guidance goes into the [operator guide](../release-readiness/2026-12-06-in-app-deletion-operator-guide.md), whose "Deletion states at a glance" section is the map. Records, plans and READMEs link to it instead of restating it. Approved decisions and dated evidence stay where they were recorded.
- **Mutation proof for touched pins only.** The guide's prose pins are the tests in `pantry-flow/tests/operator-guide-procedure.test.cjs`; a mutation proof edits the guide in a scratch copy so that each pin must fail, and records that it did. A guide edit that changes no sentence a test pins needs no mutation proof. An edit that changes pinned text proves each changed pin by a mutation (delete, negate, reorder); unchanged pins only need to stay green.
- **Finished checklists are frozen.** A rollout checklist whose rollout has ended is dated evidence, whether each item is ticked or not (for example the guide's hosted rollout checklist, I-c Tasks 13 to 17: some items stay unticked, and the run record and the activation record hold their outcomes). Later edits do not rewrite it; a change of procedure goes into the live sections and links back if needed.

## Review of this page

KAN-114 (GOV-02) is folded into this page (owner decision D2, 2026-11-20): after the first packages that use these tiers, the tiered process is reviewed and adjusted, and the changes are recorded here with their date.

- **2026-12-07 (package I-c, KAN-59; owner decisions at Task 0):** the workflow rule and the credential and irreversible-action criterion were added under "Tiers", "Who decides the tier" was edited, the L row points to the criterion, and the open question on credential-handling tooling was closed.
- **2026-12-12 (quality assessment follow-up; owner decision):** the review-rounds rule was added under "Tiers".
- **2026-12-12 (quality assessment follow-up, second part; owner decision):** the "Package close" section and the quality-assessment rule under "Independent review versus self-review" were added.
- **2026-12-13 (KAN-289 close; owner decision):** the estimate-first rule was added under "Tiers" and the metrics README aligned with it. The research packages MR-P3, MR-P4 and MR-P6 had recorded only a size label, and KAN-289 no estimate, so none of their rows can calibrate.
- **2026-12-14 (KAN-293 + KAN-294 package; owner decisions after a proportionality sweep):** the single-task branch rule was added under "Tiers" and the batching rule under "Package close"; the metrics README aligned with the batching.
- **2026-12-15 (KAN-280; owner decision):** the "Deletion operator guide edits" section was added.
- **2026-12-19 (workflow rules after the repo slimming, KAN-304; owner decisions):** the close-bundle rule was added under "Package close" (with a pointer in "Rules that never relax"), the "Merge order across parallel sessions" section was added, and the estimate-first rule now asks for proposals scaled by a fixed factor of 0.3.
- **2026-12-19 (KAN-309):** the review-subagents bullet was added under "Tiers"; it names the four definitions in `.claude/agents/` and changes no round, tier or model rule.
- **2026-12-20 (owner decision):** the "No PR until ready (experiment B1)" section was added; self-admission, one open PR at a time, for 30 merged PRs.
- **2026-12-22 (owner decision):** the PR template got all six mandatory fields and the `B1:` line, and the `pr-description` job checks that they are filled in; it is not a required check.
- **2026-12-22 (owner decisions; same rules for local and cloud sessions):** the "PR queue" section and the standing close go under "Package close" were added; "Rules that never relax" now says when pushing and opening a PR need a go, and names force-pushes. `CLAUDE.md` was added so that Claude Code always loads `AGENTS.md`.
- **2026-12-24 (KAN-338; owner decision):** the "Migrations that widen a value" section was added.
- **2026-12-25 (owner decision):** the standing go for the weekly Saturday documentation run (existing PantryFlow wiki pages, at most one docs PR per run) was added under "Rules that never relax".
- **2026-12-25 (owner decision):** the batching rule under "Package close" became "One metrics PR a day": one open metrics PR shared by all sessions, and one merge go, asked for in the evening.

## Open questions

None.

- **Closed, 2026-12-07 (owner decision): credential-handling tooling.** The question was whether tooling that handles credentials or merges counts as security configuration (H, opus final review); PR #188 (the GitHub CLI, which reads the stored token and can merge) had been reviewed as tooling (L, sonnet final review). Answer: such tooling stays tier L by path, and the criterion under "Tiers" decides when its final review runs on opus.
