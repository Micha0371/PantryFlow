# MR-02B: grading of the 15 provisional problem clusters

Dated **2026-12-13**, from `origin/main` `feb0742`. Ticket KAN-242 (MR-02B). Desk research on the existing corpus: no participant, no app installation, no purchase. The record is the dated `mr02b_grading` field of each cluster in [user-problems.json](user-problems.json); this page explains the method and summarises it. **Counts describe this convenience sample. They never estimate how many users or households have a problem.**

## What changed in the registers

- **Coding.** MR-P1 added UE-020 to UE-088 without problem links ("coding belongs to MR-02B"). Each of the 69 records was read and coded: 59 link to one or more clusters, 10 link to none, and their `problem_coding` says why (very brief praise, a platform request, a device-specific defect, or the expiry theme below). Links are reciprocal (`problem_ids` on the UE record, `evidence_ids` on the cluster). The 2026-12-07 links are kept, and each cluster's earlier `evidence_ids` list stays in `previous_observations`.
- **Roles.** A link is either supporting evidence or counterevidence. `mr02b_grading` holds the two lists separately (`supporting_evidence_ids`, `counterevidence_ids`); together they equal the cluster's `evidence_ids`. Seed links keep the role that the 2026-12-07 counterevidence text gives them (for example UE-013 counts against UP-01 and for UP-03). One seed link was removed: UE-006 concerns product lookup, not payment, so its UP-08 link is gone; both records keep the earlier links in `previous_observations`.
- **CE crosswalk.** The validator requires each CE's `supporting_evidence_ids` to equal the union of its clusters' evidence (owner decision 2026-12-13: full links). Nineteen CE records therefore list more IDs now, with the earlier list in `previous_observations`; CE-11 is unchanged. The union includes counterevidence, as it did before: read the roles in `mr02b_grading`, not in the CE list. **No CE disposition was changed.**
- **Status fields.** The 2026-12-07 `status` of each cluster is unchanged. UP-10 keeps "no user record": the two records now linked ask for price data, not for advice on incomplete prices.

## Method

**Strength** has four levels. `validate.py` recomputes the counts from the links and rejects a rating above the ceiling the counts allow (a lower rating is a judgement and is allowed):

| Strength | Ceiling rule (supporting records only) |
| --- | --- |
| none | No supporting user record |
| weak | One or two records, or all from one app or thread |
| limited | Three or more records from two or more apps or threads |
| moderate | Six or more records from four or more apps or threads, at least one store review and one discussion, with UK and DE signals |

"Strong" is not used: it needs evidence beyond a convenience corpus, such as participant sessions or measurements.

**Impact** (low, medium, high) rates the consequences the records report: high for abandoning a tool, losing data or money and trust; medium for repeated effort, wrong data or self-reported duplicate buying; low for wishes and requests. **Region** is the storefront or forum location of a record, never the author's residence; a record whose stated location conflicts with its URL (UE-014: a GB Play URL, reviewer reports Germany) counts as unknown. Each grading also names competing solutions and workarounds, the counterevidence, a PantryFlow opportunity stated as a hypothesis (no product decision), and open questions for MR-05 or BR-01 (collected in the [MR-02C note](mr-02c-low-maintenance-behaviour-2026-12-13.md#open-questions)).

## Result

"Supp." counts supporting records, "Src." distinct apps or threads among them, "Disc." community discussions among them, "Ctr." counter-records. Regions: supporting records by storefront or forum location.

| Cluster | Strength | Impact | Supp. | Src. | Disc. | Ctr. | Regions | Main limit |
| --- | --- | --- | ---: | ---: | ---: | ---: | --- | --- |
| UP-01 Keeping inventory current costs effort | moderate | high | 12 | 12 | 10 | 2 | UK 5, DE 2, unknown 5 | Discussions mostly 2020-2023; no measured upkeep |
| UP-02 List entry, editing and reuse effort | moderate | medium | 14 | 9 | 2 | 1 | US 6, UK 4, DE 3, unknown 1 | Heterogeneous mechanisms, not one defect |
| UP-03 Stale stock causes duplicate buying | limited | medium | 8 | 7 | 3 | 0 | UK 4, US 3, unknown 1 | Store records are solution reports; no DE record |
| UP-04 Shared state households can trust | weak | medium | 3 | 3 | 1 | 24 | UK 2, US 1 | Failure reports 2019-2021; sharing widely praised |
| UP-05 Store order versus shopping route | weak | low | 2 | 2 | 0 | 2 | UK 1, US 1 | Requests only |
| UP-06 Accidental actions hard to undo | limited | medium | 4 | 3 | 0 | 0 | US 2, UK 1, DE 1 | Two cases resolved or configurable |
| UP-07 Connectivity resilience and readable controls | weak | medium | 4 | 3 | 0 | 0 | US 3, DE 1 | Old or adjacent; no accessibility report |
| UP-08 Payment boundaries undermine trust | limited | high | 4 | 3 | 0 | 4 | DE 3, US 1 | Few, partly historical; paid value also praised |
| UP-09 Purchase capture shifts work | limited | medium | 7 | 6 | 1 | 1 | US 3, UK 1, DE 1, unknown 2 | Two 2019 reviews of one app |
| UP-10 Financial advice lacks current prices | weak | low | 2 | 2 | 1 | 1 | US 1, UK 1 | Adjacent records only; hypothesis has no user report |
| UP-11 Broad feature sets help or burden | limited | medium | 8 | 5 | 0 | 9 | US 2, UK 3, DE 3 | Both sides attested; neither dominates |
| UP-12 Products hard to find or identify | limited | medium | 9 | 4 | 2 | 1 | US 4, DE 3, unknown 2 | Two apps only; no UK supporting record |
| UP-13 Assistance interrupts the task | limited | medium | 4 | 4 | 0 | 3 | US 3, DE 1 | Suggestions also praised |
| UP-14 Uncertain inventory and estimates | limited | medium | 5 | 3 | 2 | 1 | US 2, DE 1, UK 1, unknown 1 | Communication of estimates untested |
| UP-15 Account and data minimisation | weak | low | 1 | 1 | 0 | 0 | US 1 | One record; design hypothesis |

Reading the table: the two moderate clusters (upkeep effort, entry and reuse effort) are the best-attested problems in this sample. They are also the ones the owner's brief targets ("shopping assistance without complete inventory"). UP-04 shows the opposite pattern: 24 records praise working sync or shared lists (18 mention sharing or name a partner, family or household), and failures are rare and old. Payment trust (UP-08) has few records but the strongest reported consequences. None of this ranks problems for the population.

## A theme without a cluster: expiry and waste

Ten records concern expiry dates or food waste. Five of them fit no cluster: UE-051, UE-053, UE-066, UE-076 and UE-077 (expiry reminders praised or requested, self-reported less waste). Five more are coded elsewhere: UE-060, UE-062 and UE-068 (wrong expiry data from scans, UP-12/UP-14), UE-067 (reminder setting not found, UP-11) and UE-086 (missed expiry dates, tracking given up, UP-01). Expiry is a frequent reason for praise in these store reviews, and the UK context sources frame household food management around waste and cost (S-127, S-128, S-131). The 15 clusters have no expiry cluster, and R-GEO-001 has no expiry task. Adding a cluster is a new append-only UP ID, and `validate.py` currently pins 15. **Owner decision:** add an expiry/waste cluster in a later package, or keep expiry out of scope. This page does not decide it.

## CE candidates that now link user evidence

MR-07A (2026-12-13) set 10 CEs to `needs_evidence`; the [comparison](competitive-comparison-2026-12-13.md) gives each one's reasons. After the coding, nine of them gained supporting user records: CE-03, CE-06, CE-10, CE-12, CE-14, CE-17, CE-18, CE-19 and CE-20. CE-11 gained none; its only link is the 2026-12-07 record UE-015 (praise for restrained prompts). Caveats: CE-10's new records are offline and crash reports, not accessibility evidence, and CE-17's are adjacent price wishes. Changing a disposition is not MR-P4 scope. It needs the owner's request; this list is input for that decision.

## Limits

- The corpus is purposive: Apple-selected App Store reviews (3-4 per storefront page), forum threads found by search, English over-represented, no Google Play or Reddit reads since 2026-12-07 (S-054, S-058, S-087).
- Coding and role assignment are one author's reading of bounded paraphrases. No second coder; the independent review checks a sample.
- Self-reported savings and duplicates are not measurements. Historical complaints are not current defects.
- The open questions go to studies that have not run (MR-05, BR-01). Nothing here authorises a feature or changes a gate.
