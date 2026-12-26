# PantryFlow PR queue

Order for the single PR slot. Rules: "PR queue" in `docs/process/risk-tiers.md` on `main`. The first entry whose PR has not merged has the turn; check GitHub for open PRs first. Ready docs-only branches may go ahead of branches with a long CI, as those rules say. An entry is never a go to open or merge. No personal data, local paths or private links.

| Branch | Ticket | Last required review finished (UTC) | Note |
| --- | --- | --- | --- |
| `feat/kan97-settings-resend` | KAN-97 | 2026-12-25 06:33 | Ready: local gate and full Maestro run green; KAN-347 waits for it |
| `claude/kan-347-encoded-email` | KAN-347 | 2026-12-26 15:03 | Waits for KAN-97 (`feat/kan97-settings-resend`) to merge first; until then later entries may take the slot |
