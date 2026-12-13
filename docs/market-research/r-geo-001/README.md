# R-GEO-001A/B validation setup

Prepared 2026-12-03. Status: operational draft; no participants recruited and no sessions run.

**Version (MR-GOV, 2026-12-13):** operational draft of 2026-12-03 (`db5ec60`), unchanged since; [gates.csv](gates.csv) statuses as of that date, and the protocol is not yet frozen as version 1 (run order step 2). Feeds: MR-03B readiness (KAN-245), the MR-03C study (KAN-246), the MR-03D launch-market recommendation (KAN-247, Deferred), and the G7 country-selection and G8 Premium-commitment holds. Gates G3 to G5 share their owner decisions with BR-G0; the [BR-01 MR-P2 addendum](../br-01-beta-research-readiness-2026-12-07.md#a4-owner-decisions-for-br-g0-collected-for-mr-p5) lists them once.

Decision: GO for structured validation preparation; HOLD country selection and Premium commitments. Twelve purposively recruited participants can reveal usability problems, not estimate national adoption or willingness to pay.

## Kit

- [Session protocol and build checks](protocol.md)
- [Synthetic fixture cards](fixtures.csv)
- [Participant information and agreement drafts, EN/DE](participant-materials.md)
- [Results template](results.csv)
- [Readiness and decision register](gates.csv)

The December 2 research summary supplied in the conversation is the research input. Its workbook, 35 source records, 50 observations and ZIP were not available in this checkout. Those counts and competitor claims have not been independently verified by this kit. Attach the original evidence register before using it for a country decision; preserve source URLs, access dates, market, platform, observation method and limitations. Do not populate missing evidence from assumptions.

## Candidate build

Use the existing Google Play internal-test build **0.1.2 (4)**, package `com.householdkit.pantryflow`, as the candidate. The [release record](../../release-readiness/2026-12-03-release-0.1.2-4.md) records its build, release and owner installation. This preparation does not establish a fresh device pass. No rebuild or rollout was performed.

The app implements pantry stock states, categories, locations, shopping and purchase reconciliation. Household invitations and Premium are deferred ([app README](../../../pantry-flow/README.md)). Household coordination is a concept interview, not a functional pass. Expiry management is not a task in this kit.

## Run order

1. Complete gates G1–G5, including the review of the proposed expansion beyond the existing five-person beta. Resolve participant-document placeholders and approve EN/DE wording.
2. Run one moderator rehearsal with synthetic data; record evidence in a separate rehearsal file. Fix instructions before freezing protocol version 1.
3. Recruit six residents of Germany and six residents of the UK. Use the screening quotas in the protocol. Contact details and agreements stay outside Git.
4. Run sessions using fresh isolated accounts, record outcomes by participant ID, and carry out the return visit after 48–72 hours.
5. Review the prespecified criteria after all 12 sessions. Keep concept results separate from observed task results. Re-test substantial fixes before advancing.

Incremental spend target: EUR 0 using existing equipment, free tools and voluntary participation. No paid recruitment, subscriptions, purchases or recording tools are needed. Time is still a cost; track moderator and participant minutes. Stop and revise the plan if an expense is necessary.

No hosted data was seeded, accounts created, invitations sent, Jira changed or participant information collected during preparation.
