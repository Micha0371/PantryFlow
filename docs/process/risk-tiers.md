# Risk tiers, PR evidence and review rules

KAN-113 (GOV-01). Records the practice as of 2026-12-06; it does not redesign it (owner decision D-6, 2026-12-01). Applies to every agent, Claude or Codex, and to human contributors.

## Tiers

| Tier | What the change touches | Design and plan | Reviews | Test gates |
| --- | --- | --- | --- | --- |
| **L** | Docs, tests (`pantry-flow/tests/`), `pantry-flow/scripts/` or `tools/` only | None written; the PR description states the scope. A large tooling change may get M's design, plan and task reviews, as PR #188 did | A sonnet review of the diff (the final review for a small change) | The local gate when a test or guard reads the change, otherwise recorded as skipped; no Maestro run; Android CI only if `android-relevance` says so |
| **M** | Everything else under `pantry-flow/`: app code, assets, dependencies and lockfile, build and bundler config | Design and written plan approved by the owner; subagent-driven tasks | Sonnet review per task, sonnet whole-branch final review; no Critical or Important finding left open | Local gate before every push; one local Maestro run at the end of the package; aim for one Android CI run per PR |
| **H** | Auth, data access (queries, RLS, data layer), database migrations or security configuration, wherever they live (for example `pantry-flow/lib/`, `pantry-flow/supabase/`); H wins over M | As M | As M, but the final review runs on opus | As M, plus the owner's go for each hosted step |

- **Models:** implementers run on sonnet. Haiku only for a scoped re-review of one fix round (diff under about 20 KB), single-file mechanical edits whose content is given, and a first task review of a diff under about 10 KB that touches no app logic. Fix rounds 4 and 5 run on opus. The model is always named explicitly. This rule replaces the older wording "Opus only for final reviews of app-code branches" (KAN-113 Jira comment, 2026-12-01) and "Opus only for app code" in earlier plans (owner decision, 2026-12-06).
- **SDK or native dependency upgrades**, whatever the tier: their own branch, the full harness, a fresh Android build and a physical-device smoke test ([testing guide](../testing/README.md)).
- **Android reruns:** after a green run, rerun only if `node scripts/android-relevance.cjs --since <green> --head <head> --base origin/main` says so.
- **Design depth (owner decision D4, 2026-11-20):** a technical design stops at the first review without a High finding, unless the owner asks for more.

## Who decides the tier

The tier follows from what the change touches (table above); a branch that touches several takes the highest tier (L, then M, then H). A change the table does not place, such as `.github/` workflows or root configuration, is placed by the owner with the plan. For M and H, the plan or handoff names the review models that result. The owner approves the plan and settles unclear cases.

## Rules that never relax

- Push only after the local test gate passed, chained on its exit code; a failed gate never allows a push. A change no test or guard reads (L) may be pushed with the gate recorded as skipped, with the reason. A gate not run is reported as skipped, never as passed.
- Branch from `main` and open a PR back to it; never push to `main`.
- Never print a secret. Jira and GitHub credentials are used only through `tools/jira` and `tools/github` ([AGENTS.md](../../AGENTS.md)).
- Jira and GitHub writes are previewed first and applied with `--apply` only when authorized. Creating a PR is a standing owner approval; it is still previewed first.
- The owner's explicit go is required for each of these, and an approval in one context does not extend to the next: merging a PR (named, pinned to the reviewed head), Jira status changes, release AAB builds, hosted-environment actions, paid or macOS CI, and any spending.
- Tests are independent ([test independence](../testing/test-independence.md)).
- Review the full diff before committing, and stage named paths only.

## Mandatory PR description fields

1. **Why and what changes**, with the ticket by number and subject.
2. **Behavior and coverage:** coverage-matrix IDs, or why there are none.
3. **Validation:** the gates run and their results (commands, test counts, CI and Android run links, the `android-relevance` result after a head moved).
4. **Checks not run**, each with its reason.
5. **Reviews:** who reviewed (role and model) and what is still open.
6. **Residual risks and open questions** for the owner.

The [PR template](../../.github/pull_request_template.md) covers fields 2 and 3. Fields 1 and 4 to 6 are the author's to add; recent PRs (#187, #188) put the checks not run and the reviews inside their Validation or Verification sections.

## Independent review versus self-review

- **Self-review** is the implementer checking their own work: tests, a re-read of the diff. It is evidence, not review.
- **Independent review** is done by someone other than the implementer: a reviewer subagent started with a fresh context and no stake in the change, on the model its tier requires, or a Codex review or assessment. Findings are fixed or answered in the PR before it is handed to the owner.
- **Not enforced by GitHub:** branch protection requires the `fast`, `database` and `SonarCloud Code Analysis` checks but no approving review (Codex QA-09, 2026-11-18; confirmed by Codex Q26-08, 2026-12-05). The owner's merge go, given per PR, is the gate.

## Review of this page

KAN-114 (GOV-02) is folded into this page (owner decision D2, 2026-11-20): after the first packages that use these tiers, the tiered process is reviewed and adjusted, and the changes are recorded here with their date.

## Open questions

- **Credential-handling tooling:** PR #188 (the GitHub CLI, which reads the stored token and can merge) was reviewed as tooling (L, sonnet final review). Does tooling that handles credentials or merges count as security configuration (H, opus final review)?
