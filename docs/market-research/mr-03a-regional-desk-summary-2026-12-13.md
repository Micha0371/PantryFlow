# MR-03A: DE/DACH and UK regional desk summary

Dated **2026-12-13**, from `origin/main` `feb0742`. Ticket KAN-244 (MR-03A). It reconciles the regional desk evidence in the registers for [R-GEO-001](r-geo-001/README.md) (study kit unchanged). It separates, per region, what the sources verifiably state, what is unknown and what limits the evidence. Desk research only: no participant, no purchase, no country recommendation. **Country selection (R-GEO G7) stays HOLD.**

## Evidence base and its status

- **The December 2 workbook is lost.** GAP-01 to GAP-03 are `superseded` since 2026-12-13 (owner decision; earlier status in `previous_assessments` in [gaps.json](gaps.json)). Its 35 sources and 50 observations are unverified statements and are not used here. This summary rests only on S and UE records in the registers.
- **Kinds of evidence**, kept apart below:
  - *survey or statistic*: a stated method and population;
  - *provider research*: a company's study, often about its own users;
  - *listing fact*: what a store page shows on the retrieval date;
  - *user report*: a UE record.

  A listing fact is not proof of local eligibility. A user report is not prevalence.
- **New reads on 2026-12-13:** S-127 (WRAP UK 2022), S-128 (WRAP Wales 2024), S-130 (Umweltbundesamt food-waste statistics) and S-131 (FSA consumer tracker). S-129 (Thünen working paper on German household food waste) failed with too many redirects; no workaround was tried. Only summary pages were read where a page links to a full report.

## DE / DACH

### Verified findings

| Kind | Finding | Source, date |
| --- | --- | --- |
| Survey (purchase panel) | GS1/YouGov public sample: over 5,200 German households and about 26,500 purchases in October 2024; planning and spontaneous buying context for selected channels and categories | S-040 (read 2026-12-07) |
| Survey summary | YouGov DACH article (27 June 2025): budget control, smaller baskets, planned yet flexible shopping; full method not on the page | S-039 (read 2026-12-07) |
| Provider research | Bring! Shopper Guide: app activity March 2025 to March 2026 and 21,139 surveyed DACH Bring! users; describes users of one app, published with an advertising purpose | S-038 (read 2026-12-07) |
| Statistic | German household food waste 4.74 million t in 2024, 56.7 kg per person (64.1 kg the year before); households cause somewhat over half of food waste. Waste statistics, not behaviour | S-130 (page last updated 07.12.2026) |
| Listing facts | All ten DE storefront pages read show EUR prices (for example AnyList Household 17,99 € on the DE storefront, S-108, while the provider site quotes '$14.99 / year' without a currency code or region, S-109). Several apps have German titles (S-063, S-068, S-071). SeePantry shows its English description on the DE storefront (S-115) | S-063 to S-116, read 2026-12-13 |
| Listing facts | Trader status differs: pon and KitchenPal are not identified as traders, and the pon page says EEA consumer rights do not apply to contracts with its developer (S-096, S-068). Pantrist, Listonic, Bring!, AnyList, SeePantry and Fango are identified as traders (S-091, S-100, S-065, S-108, S-115, S-116) | read 2026-12-13 |
| Listing fact | Rating counts differ widely between storefronts, for example Bring! 162,860 ratings on the DE page against 6.6k on the GB page (S-065, S-064). Ratings are not users or market share | read 2026-12-13 |
| User reports | 18 records with a German signal: 16 DE storefront reviews of four apps (OurGroceries, Bring!, KitchenPal, NoWaste; four each) and two German-language discussions (UE-087, UE-088). Themes: translation complaints (UE-069, UE-071), incomplete food databases (UE-056, UE-058), a cancellation complaint (UE-059), sync and sharing praise (UE-036 to UE-039), a list that does not feed stock (UE-087), migration after an app shutdown (UE-088) | user-evidence.json |

### Unknowns

- National adoption of list or pantry apps, and the share of households that keep any stock record.
- Demand for inventory assistance among non-users, and willingness to pay for it.
- Causes of household food waste from a consumer study: the Thünen paper could not be read (S-129). The UBA page gives amounts, not causes.
- Google Play listings and reviews for the DE storefront (Play pages return only their title; S-054, S-058). Reddit r/de could not be read (S-087).
- Whether Pantry Check and Out of Milk are offered on the DE App Store: the pages returned 404 (S-104, S-112), which does not prove absence.
- Acquisition channels, distribution cost and retention for a German launch.

### Limitations

- DE store reviews come from four apps and are the reviews Apple selects for the page, so their mix of sentiment (8 unfavourable, 6 favourable and 4 mixed among the 18 German-signal records) says nothing about German users in general.
- The planning evidence predates the current year (S-040, October 2024) or is a summary without its full method (S-039). The Bring! study describes Bring! users.
- A DE storefront review may be written by someone outside Germany, and vice versa.

## UK

### Verified findings

| Kind | Finding | Source, date |
| --- | --- | --- |
| Survey (tracker) | FSA Consumer Insights Tracker, YouGov online panel, about 2,000 adults a month in England, Wales and Northern Ireland: in March 2026, 91% concerned about food prices, 23% worried about affording food next month, 52% cut down on food bought in the last month | S-131 (published 16 July 2026) |
| Survey (summary page) | WRAP UK tracking 2022: food prices as a top-five concern rose from 52% (Nov 2021) to 74% (Nov 2022); 71% changed how they buy, store, manage or use food because of the cost of living. The page gives no sample size or mode | S-127 (9 March 2023) |
| Survey (Wales) | WRAP Wales 2024: 1,006 adults online, June-July 2024. Not overbuying is a key weakness; checking the fridge, freezer and cupboards before shopping and sticking to the list are popular ideas for reducing waste. Self-reported, Wales only | S-128 (27 February 2025) |
| Listing facts | GB storefront pages show GBP prices for the apps read (S-055, S-060, S-062, S-064, S-067, S-070, S-075, S-095, S-099, S-103, S-114); Fango and Running Low show no ratings on GB (S-075, S-048) | read 2026-12-13 |
| User report | AnyList's automatic store ordering is unavailable in the UK, according to one GB reviewer (UE-025) | user-evidence.json |
| User reports | 25 records with a UK signal: 20 GB App Store reviews of five apps (four each) and five Mumsnet discussions (UE-080 to UE-084). UE-014, a Play review of the adjacent YouGov panel app on a GB URL whose reviewer reports Germany, counts as unknown. Themes: partial stock lists and whiteboards, forgotten updates, duplicate buying, set-up effort, sharing praise | user-evidence.json |

### Unknowns

- National adoption of list or pantry apps and demand for inventory assistance; willingness to pay.
- Whether UK households check stock before shopping, measured for the UK as a whole: S-128 covers Wales only, and the WRAP UK full report was not read.
- Google Play data for the GB storefront and Reddit r/unitedkingdom (S-054, S-058, S-087); a MoneySavingExpert thread answered 403 (S-085).
- Out of Milk on the GB App Store: the page returned 404 (S-111), which does not prove absence.
- Acquisition channels, distribution cost and retention for a UK launch.

### Limitations

- The UK survey sources answer food-waste and food-price questions, not app questions. The FSA tracker excludes Scotland. The WRAP 2022 page states no method.
- The 25 UK-signal records lean favourable (13 favourable, 10 mixed, 2 unfavourable). That reflects the apps and the reviews Apple shows, not UK sentiment.
- Mumsnet is a parenting forum; its posters are not a cross-section of UK households.

## Across regions

- **No like-for-like comparison is possible.** The German context is a purchase panel on planning and spontaneity (S-040). The UK context is food-waste and food-price surveys (S-127, S-128, S-131). They measure different things in different years.
- **The reviews are not comparable either.** German and UK records cover different apps (AnyList only on GB, for example) and are page-selected. Their different sentiment mixes must not be read as a regional difference.
- **What both regions show is limited:** cost pressure on food is documented for the UK (S-131, S-127) and budget-aware shopping for DACH (S-039). User reports in both regions describe the same upkeep and entry problems (UP-01, UP-02; see [MR-02B](mr-02b-problem-grading-2026-12-13.md)).
- **What R-GEO-001 still needs:** comparable DE and UK evidence on demand, distribution and retention. The planned six-plus-six usability sessions can reveal usability problems but cannot estimate adoption (R-GEO README). The questions for MR-03B and MR-03C are the unknowns above. G7 stays HOLD, and the lost workbook (GAP-01) is no longer a route to lifting it.

## Limits of this summary

The retrieval dates are the dates of the reads. The web tool may serve cached pages. Paraphrases are bounded extractions, not archives. Summary pages were read where full reports exist. Counts come from the registers on 2026-12-13 and are snapshots; the [README totals table](README.md#current-register-totals) is the current statement.
