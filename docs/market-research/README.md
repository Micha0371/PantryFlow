# PantryFlow market research baseline

Reconciled **2026-12-07** against repository revision `57df8b1089d4313b97a77432ef0bf1f39520780a`. Research preparation and evidence audit only. No product implementation, roadmap amendment, Jira write, purchase, recruitment or gate approval.

Start with the [baseline and gate assessment](baseline-2026-12-07.md), including its dated MR-BASELINE-R1 amendment. The original audit is preserved; benchmark v2 and corrected registers supersede their v1 methodology/relationship/status fields for future preparation. Existing [R-GEO-001](r-geo-001/README.md) and [R-BRAND-001](r-brand-001/README.md) remain the geographic usability and brand concept study kits. Their identifiers, dated protocols, consent drafts and existing gates are preserved.

| Artifact | Purpose |
| --- | --- |
| [Source register](sources.json) | Stable S IDs, URL, retrieval/publication dates, access depth, locator and bounded paraphrase |
| [Competitor register](competitors.json) | Fifteen named products and one adjacent acquisition benchmark; partial fields explicit; monetization fields with per-storefront prices (MR-06A, 2026-12-13) |
| [User evidence](user-evidence.json) | Traceable favorable, mixed and unfavorable reports; historical relevance and counterevidence |
| [User problems](user-problems.json) | Fifteen new provisional UP clusters; not recovered historical clusters; dated MR-02B gradings (2026-12-13) |
| [MR-02B problem grading](mr-02b-problem-grading-2026-12-13.md) | Coding of UE-020 to UE-088, strength and impact per cluster with evidence IDs, the expiry theme without a cluster, CE candidates that now link user evidence (2026-12-13) |
| [MR-02C low-maintenance behaviour](mr-02c-low-maintenance-behaviour-2026-12-13.md) | Reported upkeep behaviour linked to UP clusters; open questions for MR-05 and BR-01 (2026-12-13) |
| [MR-03A regional desk summary](mr-03a-regional-desk-summary-2026-12-13.md) | DE/DACH and UK verified findings, unknowns and limitations; no country recommendation (2026-12-13) |
| [Competitive Excellence](competitive-excellence.json) | Supplied CE-01–20 candidates, evidence, metrics, dependencies and validation limits; dated MR-07A dispositions (2026-12-13) |
| [Competitive comparison](competitive-comparison-2026-12-13.md) | MR-01B capability-by-app comparison marked verified, advertised or unknown, with evidence IDs; monetization summary; MR-07A shortlist (2026-12-13) |
| [Benchmark protocol](benchmark-protocol.md) and [synthetic data](benchmark-dataset.json) | Eight Android workflows for four applications; no device results |
| [Benchmark results](benchmark-results.json) | Empty until actual execution |
| [Gaps and contradictions](gaps.json) | Missing originals (lost and superseded since 2026-12-13), source conflicts, access and sampling limits |
| [MR-05 concepts and test materials](mr-05-concepts-and-test-materials-2026-12-13.md) | Twelve concepts with their UP problem and MR-02B strength, testable hypotheses, evaluation criteria fixed before any test, and neutral concept cards building on the Beta C cards; no test has run (2026-12-13) |
| [MR-08 engineering assessment](mr-08-engineering-feasibility-2026-12-07.md) | Read-only architecture findings, feasibility classes and future technical decisions at `0feb0f9`; dated MR-P6 addendum (2026-12-13) re-checking the classes at `287a1e5`, the section 9 decisions, the minimal architecture elements and six validation experiments |
| [BR-01 beta research readiness](br-01-beta-research-readiness-2026-12-07.md) | Readiness gaps, draft tester materials, manual measurement and proposed BR-G0–G3 at `0feb0f9`; dated MR-P2 addendum (2026-12-13) with the blocker status and the owner decisions for BR-G0 |

## Current register totals

This table is the one current statement of the register totals. `validate.py` derives each count from the JSON registers and fails when a row is missing, extra, repeated or different. Totals in dated documents, such as the [baseline](baseline-2026-12-07.md) tables and the R1 boundary below, are snapshots at their date and are not updated. Counts never estimate prevalence.

<!-- register-totals:start -->
| Key | Count | Unit |
| --- | ---: | --- |
| `sources` | 131 | Source records (S IDs), not independent studies |
| `page_reads` | 116 | Source records read as page or PDF text |
| `search_excerpts` | 5 | Source records seen only as search excerpts |
| `access_failures` | 10 | Recorded access failures (no source text read; never cited as evidence) |
| `competitor_profiles` | 15 | Requested product profiles |
| `adjacent_profiles` | 1 | Adjacent profiles (not competitors) |
| `competitor_reviews` | 75 | Competitor store reviews (UE records) |
| `adjacent_reviews` | 1 | Store reviews of adjacent profiles, outside the review target |
| `community_discussions` | 12 | Independent community discussions (UE records), one per thread |
| `problem_clusters` | 15 | Provisional user-problem clusters (UP IDs) |
| `ce_candidates` | 20 | Competitive Excellence candidates (CE IDs) |
| `gap_records` | 21 | Gap records (GAP IDs) |
| `gaps_open` | 8 | Gap records with status `open` |
| `gaps_resolved_by_disposition` | 2 | Gap records with status `resolved_by_disposition` |
| `gaps_superseded` | 4 | Gap records with status `superseded` |
| `gaps_accepted_limitation` | 1 | Gap records with status `accepted_limitation` |
| `gaps_closed_with_evidence` | 6 | Gap records with status `closed_with_evidence` |
| `benchmark_runs` | 0 | Executed benchmark runs |
| `review_target_remaining` | 75 | Competitor store reviews short of the future target of 150 |
| `discussion_target_remaining` | 18 | Community discussions short of the future target of 30 |
<!-- register-totals:end -->

## Method and evidence rules

This is a purposive desk-research baseline, not a systematic/exhaustive review. Search terms combined each named application with official site, Play/App Store, pricing and release terms; user searches combined pantry/inventory with upkeep and shopping lists. Official sites and store records were preferred for product claims. Community threads and visible store reviews were read for reported experiences. Search-result excerpts are explicitly weaker than page reads. Retrieval through the web tool may use cached/indexed pages; a retrieval date is not a guarantee of server freshness or local storefront eligibility.

Claims are classified as provider/store declarations, user reports, audit hypotheses or measured results. There are **no new measured results**. Store privacy declarations are not technical audits. Public price symbols without currency/region are not normalized. Prices (MR-06A, 2026-12-13) live only in the `monetization` field of `competitors.json`: each price observation names its page-read S record, storefront, region, currency code (the App Store storefront's currency, or null with the reason) and the retrieval date, and amounts are never converted between currencies. A price that could not be read is listed under `unknown_prices` with the reason. No purchase, checkout or sign-up (D3). Missing documentation is unknown, not absent functionality. Provider-selected testimonials, founder promotion, syndicated press articles and repeated/localized page renderings are not independent user evidence.

Source register summaries are bounded paraphrases, not full-page archives. Reproduce by reopening URL and locator, comparing date/wording, retaining a new dated revision and noting conflicts; identical content is not guaranteed. Before a decision, re-read price/release/entitlement information and capture approved redacted evidence. No claim is made that deleted reviews can be reconstructed from these locators alone.

Stable IDs are append-only. A later source refresh preserves the earlier observation and records the change: it is a new S record whose `refreshes` field names the earlier ID of the same URL. A page that cannot be read is recorded as an `access_failed` S record and is never cited as user evidence. User evidence not yet coded to a UP cluster carries `problem_coding` instead of guessed links. A changed profile field keeps its earlier value in `previous_observations`, and a changed gap keeps its earlier status in `previous_assessments`; `closed_with_evidence` names its `assessment_evidence`. Deduplicate reviews by app/platform plus stable review link where available; otherwise public locator, date and text fingerprint. Deduplicate community evidence by thread and disclosed affiliations, not by number of comments. Multiple complaints within one review remain one record. Missing original records cannot be deduplicated against this seed (GAP-01 to GAP-03: lost and superseded on 2026-12-13). Do not infer publication dates from relative labels or ratings from sentiment/aggregate stars.

Confidence has two axes: confidence a source actually makes the statement, and confidence it describes current general behavior. A visible report can have moderate traceability yet low current-performance confidence. Historical complaints require current reproduction before being called current defects; responses and reported fixes remain attached. Source selection overrepresents visible store reviews, English pages and people who post publicly. Counts never estimate prevalence.

Future sampling target is 150 unique competitor store reviews and 30 independent community discussions. Collect recent and historical, favorable/mixed/unfavorable, DE/UK where established, across all priority apps; record the actual sampling window/filter and missing metadata. Do not fill quotas with promotional posts or fabricate balance. Usernames are retained only as public locators, not identity research; private household/contact data and research participant data stay out of Git.

## Recording competitor changes (MR-01C, 2026-12-13)

A competitor change is recorded as a new dated observation; the earlier one stays. Material changes are changes to a capability cell of the dated comparison, a free/paid boundary, a price or plan, a platform or identifier, the seller identity or a store privacy declaration. Wording-only changes need no record.

1. **Trigger.** The owner's weekly market-monitoring routine runs on Dot (owner decision D5, 2026-12-12). It is the only recurring check: this repository adds no second routine, job or schedule. A Dot report, or a change noticed during other research, is a lead, not evidence. Dot reports are not copied into Git; the PR or commit names the report date as its trigger.
2. **Re-read.** The changed page is read again. Each read is a new S record with its retrieval date. A read of the same URL on a later date names the earlier record in `refreshes`; a second read on the same day gets its own record without `refreshes` and says so. A page that cannot be read becomes an `access_failed` record. The earlier record is never edited.
3. **Profile.** A changed field in `competitors.json` keeps its earlier value in `previous_observations`. Prices are appended to `monetization.price_observations` and never edited; a price that disappears is recorded by a new observation or an `unknown_prices` entry, not by deleting the old one.
4. **Comparison.** A dated comparison document is not rewritten. A material change adds a dated addendum, or a new dated comparison that names the cells it supersedes.
5. **Gaps.** A change that affects a gap updates its status with `previous_assessments`, as for any gap.

Example: NoWaste's provider page showed Pro at $9.99/year or $44.99 once on 2026-12-07 (S-022) and $6.99/year or $29.99 once on 2026-12-13 (S-121). Both records are kept, and the profile's monetization cites the later one.

## Scope and maintenance

The owner's brief supplies research principles: useful Free, shopping assistance without complete inventory, financial help without complete price maintenance, learning from normal activity, understandable/optional/reversible automation, reinforcing capabilities and validated Warm Everyday positioning. These constrain hypotheses here; they do not amend existing approved product scope. Research should run alongside stable-release work and create no new release gate. Financial research is exploratory where the historical PRD excludes price tracking.

Follow [documentation ownership](../README.md), [risk/review rules](../process/risk-tiers.md) and [approved product decisions](../planning/2026-11-19-slice-3-decision-record.md). This is a Tier L documentation package. Each package PR gets an independent sonnet diff review; the R1 review is recorded in GAP-19 (PR #208). Source checks and self-review are not that review. No external publication or gate transition is implied.

Run `python docs/market-research/validate.py` for structural references, reciprocal UE/UP links, CE crosswalks, fixture/mutation oracles, gap dispositions, empty results, local Markdown links, counts and arithmetic, retrieval dates and refresh links, the date and rating notes of every evidence record (GAP-17), the D1 floor before GAP-08 can close, evidence for closed gaps, the source, storefront, region, currency and date of every price observation (MR-06A), the dated CE dispositions and merge targets (MR-07A), the dated UP gradings, whose counts it recomputes from the links and whose strength may not exceed what the counts allow (MR-02B), and the [current register totals](#current-register-totals) table against the JSON registers. It prints the SHA-256 value of each file (it does not compare them with stored values). Totals stated elsewhere in the Markdown prose are not compared; check any you change by hand. Run `python docs/market-research/test_validate.py` for positive and deliberately invalid negative controls. The `market-research` job of the PantryFlow behavioral regression workflow runs both on every pull request and push to `main` (Linux, the runner's `python3`); it is not a required check. It does not verify external truth or device behavior. JSON null means unknown/not established; source access depth and row limitations qualify verification. `docs/market-research.zip` remains a historical export of the older two kits, not the maintained baseline.

## MR-BASELINE-R1 boundary (2026-12-07)

Remediation began at `7e6d8e53a1663ef85ed21875c71679575272adaf`, after `0feb0f950b970e58fafcfc8f6ec6fd4867ecbf43` was adversarially rechecked. The intervening commit only persisted MR-08/BR-01 and index links; those dated assessments are preserved. R1 changes documentation, synthetic fixtures and validators only. No external sources were refreshed or added. The same-author recheck is not an independent review.

At R1 (this dated boundary; MR-P1 changes are in the [baseline MR-P1 amendment](baseline-2026-12-07.md#mr-p1-amendment---2026-12-13) and the current totals above), there were **21 gap records**, not 21 unresolved actions: **14 open action records, 2 resolved by disposition, 1 superseded, 4 accepted limitations**. The owner accepted the `resolved_by_disposition` and `accepted_limitation` statuses for now (2026-12-12). The four accepted limitations (GAP-08, GAP-10, GAP-14, GAP-17) must be closed before the closed-test gate (KAN-226, MR-GAP), or re-accepted by the owner with reasons before that gate. Accepted limitations remain evidence limits with future follow-up before affected decisions; they are not resolved facts. GAP-08 sampling and GAP-19 independent review remain visible. B04 is a controlled fresh-stock diagnostic plus separate manual task, not a claim of predictive usefulness; unknown/stale hidden needs are unscorable. All benchmark and participant results remain empty. Country selection, Premium investment and brand implementation remain HOLD.

The corrected revision is prepared for genuinely independent Sonnet assessment; it has no integration approval. Use the full R1 commit SHA supplied in the handoff, review its diff from the starting SHA, and include the original baseline and preserved MR-08/BR-01 context. Do not review a moving branch name alone.
