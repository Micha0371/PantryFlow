# PantryFlow market research baseline

Reconciled **2026-12-07** against repository revision `57df8b1089d4313b97a77432ef0bf1f39520780a`. Research preparation and evidence audit only. No product implementation, roadmap amendment, Jira write, purchase, recruitment or gate approval.

Start with the [baseline and gate assessment](baseline-2026-12-07.md). Existing [R-GEO-001](r-geo-001/README.md) and [R-BRAND-001](r-brand-001/README.md) remain the geographic usability and brand concept study kits. Their identifiers, dated protocols, consent drafts and existing gates are preserved.

| Artifact | Purpose |
| --- | --- |
| [Source register](sources.json) | Stable S IDs, URL, retrieval/publication dates, access depth, locator and bounded paraphrase |
| [Competitor register](competitors.json) | Fifteen named products and one adjacent acquisition benchmark; partial fields explicit |
| [User evidence](user-evidence.json) | Traceable favorable, mixed and unfavorable reports; historical relevance and counterevidence |
| [User problems](user-problems.json) | Fifteen new provisional UP clusters; not recovered historical clusters |
| [Competitive Excellence](competitive-excellence.json) | Supplied CE-01–20 candidates, evidence, metrics, dependencies and validation limits |
| [Benchmark protocol](benchmark-protocol.md) and [synthetic data](benchmark-dataset.json) | Eight Android workflows for four applications; no device results |
| [Benchmark results](benchmark-results.json) | Empty until actual execution |
| [Gaps and contradictions](gaps.json) | Missing originals, source conflicts, access and sampling limits |
| [MR-08 engineering assessment](mr-08-engineering-feasibility-2026-12-07.md) | Read-only architecture findings, feasibility classes and future technical decisions at `0feb0f9` |
| [BR-01 beta research readiness](br-01-beta-research-readiness-2026-12-07.md) | Readiness gaps, draft tester materials, manual measurement and proposed BR-G0–G3 at `0feb0f9` |

## Method and evidence rules

This is a purposive desk-research baseline, not a systematic/exhaustive review. Search terms combined each named application with official site, Play/App Store, pricing and release terms; user searches combined pantry/inventory with upkeep and shopping lists. Official sites and store records were preferred for product claims. Community threads and visible store reviews were read for reported experiences. Search-result excerpts are explicitly weaker than page reads. Retrieval through the web tool may use cached/indexed pages; a retrieval date is not a guarantee of server freshness or local storefront eligibility.

Claims are classified as provider/store declarations, user reports, audit hypotheses or measured results. There are **no new measured results**. Store privacy declarations are not technical audits. Public price symbols without currency/region are not normalized. Missing documentation is unknown, not absent functionality. Provider-selected testimonials, founder promotion, syndicated press articles and repeated/localized page renderings are not independent user evidence.

Source register summaries are bounded paraphrases, not full-page archives. Reproduce by reopening URL and locator, comparing date/wording, retaining a new dated revision and noting conflicts; identical content is not guaranteed. Before a decision, re-read price/release/entitlement information and capture approved redacted evidence. No claim is made that deleted reviews can be reconstructed from these locators alone.

Stable IDs are append-only. A later source refresh preserves the earlier observation and records the change. Deduplicate reviews by app/platform plus stable review link where available; otherwise public locator, date and text fingerprint. Deduplicate community evidence by thread and disclosed affiliations, not by number of comments. Multiple complaints within one review remain one record. Missing original records cannot yet be deduplicated against this seed. Do not infer publication dates from relative labels or ratings from sentiment/aggregate stars.

Confidence has two axes: confidence a source actually makes the statement, and confidence it describes current general behavior. A visible report can have moderate traceability yet low current-performance confidence. Historical complaints require current reproduction before being called current defects; responses and reported fixes remain attached. Source selection overrepresents visible store reviews, English pages and people who post publicly. Counts never estimate prevalence.

Future sampling target is 150 unique competitor store reviews and 30 independent community discussions. Collect recent and historical, favorable/mixed/unfavorable, DE/UK where established, across all priority apps; record the actual sampling window/filter and missing metadata. Do not fill quotas with promotional posts or fabricate balance. Usernames are retained only as public locators, not identity research; private household/contact data and research participant data stay out of Git.

## Scope and maintenance

The owner's brief supplies research principles: useful Free, shopping assistance without complete inventory, financial help without complete price maintenance, learning from normal activity, understandable/optional/reversible automation, reinforcing capabilities and validated Warm Everyday positioning. These constrain hypotheses here; they do not amend existing approved product scope. Research should run alongside stable-release work and create no new release gate. Financial research is exploratory where the historical PRD excludes price tracking.

Follow [documentation ownership](../README.md), [risk/review rules](../process/risk-tiers.md) and [approved product decisions](../planning/2026-11-19-slice-3-decision-record.md). This is a Tier L documentation package. Required independent Sonnet diff review remains outstanding; source checks and self-review are not that review. No external publication or gate transition is implied.

Run `python docs/market-research/validate.py` for structural references, counts, dataset arithmetic and file hashes. It does not verify external truth or device behavior. JSON null means unknown/not established; source access depth and row limitations qualify verification. `docs/market-research.zip` remains a historical export of the older two kits, not the maintained baseline.
