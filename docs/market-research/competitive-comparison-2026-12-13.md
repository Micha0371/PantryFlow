# Competitive comparison (MR-01B, MR-06A summary, MR-07A shortlist): 2026-12-13

Dated desk comparison of the fifteen requested profiles in [competitors.json](competitors.json), built on the MR-P1 profiles and the 2026-12-13 page reads S-090 to S-126 in [sources.json](sources.json). Repository basis: `main` at `1ee43e5`. Tickets: KAN-239 (MR-01B), KAN-254 (MR-06A), KAN-258 (MR-07A); the change-recording rule (KAN-240, MR-01C) is in the [README](README.md#recording-competitor-changes-mr-01c-2026-12-13).

This document is a snapshot. It is not edited in place. Later changes follow the README rule: new dated S records, `previous_observations`, and a dated addendum or a new comparison. It authorizes no feature, ticket, purchase or gate change. PantryFlow itself is not a column: a positioning claim against PantryFlow needs the comparative measurements of MR-P8, and there is no superiority claim here.

## How to read the cells

| Mark | Meaning |
| --- | --- |
| `V` (verified) | A listing fact observed directly on a page the research read: the app's store listing exists on that platform, or the listing shows the app as free to download. `V` never covers how a feature behaves. Android `V` cells rest on Play listing reads of 2026-12-07 (the 2026-12-13 Play re-reads returned only titles, S-054, S-058). |
| `A` (advertised) | The provider's or store's own text states the capability (a page read unless marked *search excerpt*). `A: no` means that text says the capability is not offered. Advertised is not verified usability. |
| `U` (unknown) | No source read states it. Not evidence that the capability is absent. |

**No functional cell is `V`.** Verifying behaviour needs installed builds and the benchmark runs of MR-P8 (MR-BENCH-001; free accounts only, D3). Independent user reports (UE records) are not used to upgrade a cell. They appear in the CE dispositions below and in the profiles' `user_strengths` and `user_weaknesses`.

Each cell names one source that states it; other sources may agree. Store descriptions differ by storefront (the German Listonic text is richer than the US one, for example), and a provider page can omit what its store listing says. Short notes in brackets qualify the claim (tier, limit, manual or automatic).

## Capability by app

### Availability and access

| App | Android app | iOS app | Web or desktop | Use without account | Free download |
| --- | --- | --- | --- | --- | --- |
| APP-01 Pantrist | V S-004 | V S-090 | A S-092 | A (guest, local only) S-092 | V S-090 |
| APP-02 pon | A: no (in development) S-007 | V S-094 | U | U | V S-094 |
| APP-03 Listonic | V S-010 | V S-098 | A S-101 | A S-101 | V S-098 |
| APP-04 KitchenPal | V S-011 | V S-125 | A (beta) S-044 | U | V S-125 |
| APP-05 Pantry Check | A: no (in progress) S-124 | V S-102 | U | U | V S-102 |
| APP-06 Bring! | V S-017 | V S-106 | A S-106 | U | V S-106 |
| APP-07 AnyList | V S-021 | V S-059 | A (Complete) S-109 | U | V S-108 |
| APP-08 NoWaste | V S-023 | V S-069 | A (Pro) S-121 | U | A (free tier) S-121 |
| APP-09 Out of Milk | V S-025 | V S-110 | A S-113 | U (FAQ says to create an account, S-113) | V S-110 |
| APP-10 OurGroceries | A (official Play link) S-120 | V S-061 | A S-026 | U | A (free with ads) S-027 |
| APP-11 Fango | A (official Play link) S-122 | V S-073 | U | A S-117 | V S-116 |
| APP-12 Running Low | U | V S-047 | U | A S-047 | V S-047 |
| APP-13 SeePantry | V S-033 | V S-072 | A (shared-list web link only) S-049 | A (guest, 50 items) S-032 | V S-114 |
| APP-14 Google Keep | V S-035 | V S-118 | A S-118 | U | V S-118 |
| APP-15 Apple Reminders | U | V S-119 | U | A: no (iCloud for groceries) S-036 | V S-119 |

### Inventory and replenishment

| App | Pantry inventory | Quantities or stock levels | Low/out to shopping list | Expiry dates | Suggestions (learned or personalised) |
| --- | --- | --- | --- | --- | --- |
| APP-01 Pantrist | A S-093 | A (minimum stock) S-093 | A (automatic below minimum) S-093 | A S-092 | A (Premium, account) S-092 |
| APP-02 pon | A (estimated, no exact inventory) S-094 | A (quantities; 'running low' only) S-094 | A (suggested, not automatic) S-097 | A S-094 | A S-094 |
| APP-03 Listonic | U | A (quantities) S-100 | U | U | A S-101 |
| APP-04 KitchenPal | A S-125 | A S-125 | A (recommended; manual move) S-125 | A S-125 | A S-125 |
| APP-05 Pantry Check | A S-102 | A S-014 | A (usage-based lists) S-102 | A S-102 | A (usage-based lists) S-102 |
| APP-06 Bring! | U | A (quantities) S-106 | U | U | A (personalised; learning not stated) S-106 |
| APP-07 AnyList | U | A (quantities) S-108 | U | U | A (personalised; learning not stated) S-108 |
| APP-08 NoWaste | A S-121 | U | U | A S-121 | U |
| APP-09 Out of Milk | A S-113 | A (quantities) S-113 | U | U | A (history) S-113 |
| APP-10 OurGroceries | U | A (quantities) S-026 | U | U | U |
| APP-11 Fango | A S-117 | U | A (one tap; running low) S-116 | A S-117 | A (from receipts) S-117 |
| APP-12 Running Low | U | U | U | U | U |
| APP-13 SeePantry | A S-114 | A (sub-units) S-114 | A (alerts; meal-plan gaps to list) S-114 | A S-114 | A (Pro) S-114 |
| APP-14 Google Keep | U | U | U | U | U |
| APP-15 Apple Reminders | U | U | U | U | U |

### Entry and shopping

| App | Shared household list | Barcode scan | Receipt or photo capture | Voice entry | Store or aisle order |
| --- | --- | --- | --- | --- | --- |
| APP-01 Pantrist | A S-093 | A S-093 | A (receipt) S-093 | A S-093 | A (manual; learned in Premium) S-090 |
| APP-02 pon | A S-097 | A S-094 | U | A (on device) S-094 | A (learned) S-094 |
| APP-03 Listonic | A S-098 | U | A (AI photo to list) S-101 | A S-098 | A (automatic) S-100 |
| APP-04 KitchenPal | A S-125 | A S-125 | U | A S-125 | U |
| APP-05 Pantry Check | A S-102 | A S-102 | U | U | U |
| APP-06 Bring! | A S-106 | U | U | A S-106 | A (manual categories) S-106 |
| APP-07 AnyList | A S-108 | A S-108 | U | A (Siri, Alexa) S-108 | A (manual categories) S-108 |
| APP-08 NoWaste | A S-121 | A S-121 | A S-121 | U | U |
| APP-09 Out of Milk | A S-113 | A S-113 | U | U | A (categories, store lists) S-113 |
| APP-10 OurGroceries | A S-026 | A S-026 | U | A (Alexa) S-027 | A (aisle grouping) S-026 |
| APP-11 Fango | A (up to four people) S-117 | A: no S-116 | A (receipt) S-116 | U | A (walking order) S-117 |
| APP-12 Running Low | A (iCloud) S-047 | A: no S-047 | A: no S-047 | A (search excerpt) S-030 | A (manual per store; search excerpt) S-030 |
| APP-13 SeePantry | A (Family) S-114 | A (free, unlimited) S-114 | A (limited on Free) S-114 | A S-114 | A (aisle grouping) S-114 |
| APP-14 Google Keep | A S-118 | U | U | A (voice memo) S-118 | U |
| APP-15 Apple Reminders | A S-119 | U | U | A (Siri) S-119 | A (automatic sections) S-119 |

### Planning and recovery

| App | Prices or totals | Recipes or meal plan | Offline use | Undo or restore |
| --- | --- | --- | --- | --- |
| APP-01 Pantrist | A S-092 | A S-093 | A S-093 | A (14 days, signed-in) S-092 |
| APP-02 pon | A (prices, offers) S-097 | U | A S-094 | U |
| APP-03 Listonic | A S-100 | A (AI assistant) S-098 | A S-098 | U |
| APP-04 KitchenPal | U | A (meal plan Premium) S-125 | U | U |
| APP-05 Pantry Check | A S-102 | A ('plan meals' only) S-102 | U | U |
| APP-06 Bring! | U | A (recipes) S-106 | U | U |
| APP-07 AnyList | A (Complete) S-109 | A (Complete) S-109 | U | U |
| APP-08 NoWaste | A (prices, Pro) S-121 | A S-121 | U | U |
| APP-09 Out of Milk | A S-110 | U | U | U |
| APP-10 OurGroceries | U | U | U | U |
| APP-11 Fango | A (budget) S-116 | U | A (except receipt scan) S-117 | U |
| APP-12 Running Low | A (manual prices) S-047 | U | A S-047 | U |
| APP-13 SeePantry | A S-114 | A (Pro) S-114 | U | A (5 seconds) S-114 |
| APP-14 Google Keep | U | U | U | U |
| APP-15 Apple Reminders | U | U | U | U |

## Counts per capability

Counts of the fifteen profiles, not shares of users or of the market. A high `A` count says many providers document the capability, nothing about how well it works.

| Capability | V | A | A: no | U |
| --- | ---: | ---: | ---: | ---: |
| Android app | 9 | 2 | 2 | 2 |
| iOS app | 15 | 0 | 0 | 0 |
| Web or desktop | 0 | 10 | 0 | 5 |
| Use without account | 0 | 5 | 1 | 9 |
| Free download | 13 | 2 | 0 | 0 |
| Pantry inventory | 0 | 8 | 0 | 7 |
| Quantities or stock levels | 0 | 10 | 0 | 5 |
| Low/out to shopping list | 0 | 6 | 0 | 9 |
| Expiry dates | 0 | 7 | 0 | 8 |
| Suggestions (learned or personalised) | 0 | 10 | 0 | 5 |
| Shared household list | 0 | 15 | 0 | 0 |
| Barcode scan | 0 | 9 | 2 | 4 |
| Receipt or photo capture | 0 | 5 | 1 | 9 |
| Voice entry | 0 | 11 | 0 | 4 |
| Store or aisle order | 0 | 11 | 0 | 4 |
| Prices or totals | 0 | 10 | 0 | 5 |
| Recipes or meal plan | 0 | 8 | 0 | 7 |
| Offline use | 0 | 5 | 0 | 10 |
| Undo or restore | 0 | 2 | 0 | 13 |

### What the comparison shows (documented, not measured)

1. **Shared lists are parity.** All fifteen profiles advertise a shared household list. A difference here could only come from measured sync behaviour (B07), not from having the feature.
2. **Replenishment from stock is documented by few.** Eight profiles advertise a pantry inventory, and six describe a way from low or out-of-stock items to the shopping list. Only Pantrist documents an automatic addition below a set minimum (S-093). pon, KitchenPal, SeePantry, Pantry Check and Fango describe suggestions, alerts, one-tap moves or usage-based lists.
3. **Suggestions are widely advertised, rarely explained.** Ten profiles advertise learned or personalised suggestions; most do not state what they learn from, and Bring! and AnyList describe only personalised search or ideas. Pantrist puts them behind Premium and an account (S-092).
4. **Inventory apps cap the free tier.** Free tiers are capped by items (KitchenPal 100, Pantry Check 200, SeePantry 200, NoWaste 500, Fango 20 after the trial), by lists (Pantrist two at a time) or by scans. Ads in the free tier are documented for Pantrist, Listonic, Bring!, Out of Milk and OurGroceries.
5. **Undo and offline use are rarely documented.** Undo is advertised by two profiles (Pantrist: 14 days for signed-in users; SeePantry: 5 seconds). Offline use is advertised by five. Thirteen and ten cells stay unknown; that is missing documentation, not proven absence.
6. **Receipt and photo capture** is advertised by five profiles (Pantrist, Listonic's AI photo-to-list, NoWaste, Fango, SeePantry). Fango deliberately has no barcodes, and Running Low has no scanning at all (provider statements).

### Apparent gaps (unknown across the profiles)

No profile in these reads documents how fresh an inventory record is, or separates an estimate from a recorded fact. pon and SeePantry estimate or predict stock, but the reads do not show how they present the uncertainty. This is the evidence basis of CE-18 below: an unknown across the profiles, to be checked on installed builds, not a confirmed market gap.

## Monetization (MR-06A summary)

The record is the `monetization` field of each profile in [competitors.json](competitors.json): every price observation names its page-read S record, storefront, region, currency code and retrieval date, and `unknown_prices` says what could not be read and why. The table below summarises those observations; ranges span every listed purchase on a storefront, including promotions and legacy items, so they are not a "price of the app". Amounts are not converted between currencies.

| App | Model class | Ads in free tier | Trial | App Store price lists (storefront, source) | Unknown (see `unknown_prices`) |
| --- | --- | --- | --- | --- | --- |
| APP-01 Pantrist | `subscription_freemium` | yes | none stated (S-090, S-092) | US USD 1.99-36.99 (6 items, S-090); GB GBP 1.69-31.99 (6 items, S-055); DE EUR 1.99-37.99 (6 items, S-091) | Google Play any; Apple App Store US/GB/DE |
| APP-02 pon | `voluntary_support` | no | not applicable | US USD 2.99-14.99 (4 items, S-094); GB GBP 2.99-14.99 (4 items, S-095); DE EUR 2.99-17.99 (4 items, S-096) | Google Play any |
| APP-03 Listonic | `ad_supported_paid_removal` | yes | none stated | US USD 0.99-19.99 (10 items, S-098); GB GBP 0.99-19.99 (10 items, S-099); DE EUR 0.99-22.99 (10 items, S-100) | Google Play any; Apple App Store US/GB/DE |
| APP-04 KitchenPal | `subscription_freemium` | unknown | none stated | provider site no code 3.99-39.99 (4 items, S-126); US USD 1.99-39.99 (7 items, S-125); GB GBP 1.99-34.99 (7 items, S-067); DE EUR 1.99-39.99 (7 items, S-068) | Google Play any |
| APP-05 Pantry Check | `subscription_freemium` | no | 'risk-free trial' mentioned; length not stated (S-105) | US USD 1.99-29.99 (8 items, S-102); GB GBP 1.99-29.99 (8 items, S-103) | Google Play any; Apple App Store DE; Apple App Store US/GB |
| APP-06 Bring! | `ad_supported_paid_tier` | yes | none stated | US USD 1.99-8.99 (2 items, S-106); GB GBP 1.79-8.99 (2 items, S-064); DE EUR 1.99-9.99 (2 items, S-065) | Google Play any |
| APP-07 AnyList | `subscription_freemium` | unknown | none stated | provider site no code 9.99-14.99 (2 items, S-109); US USD 9.99-14.99 (2 items, S-059); GB GBP 9.99-14.99 (2 items, S-060); DE EUR 9.99-17.99 (2 items, S-108) | Google Play any |
| APP-08 NoWaste | `subscription_freemium` | no | none stated | provider site no code 6.99-29.99 (2 items, S-121); US USD 6.99-44.99 (6 items, S-069); GB GBP 6.99-44.99 (6 items, S-070); DE EUR 7.99-49.99 (6 items, S-071) | Google Play any |
| APP-09 Out of Milk | `ad_supported_paid_tier` | yes | none stated | US USD 9.99-12.99 (2 items, S-110) | Google Play any; Apple App Store GB/DE |
| APP-10 OurGroceries | `ad_supported_paid_removal` | yes | not applicable | US USD 0.99-19.99 (3 items, S-061); GB GBP 0.99-9.99 (3 items, S-062); DE EUR 0.99-9.99 (3 items, S-063) | Google Play any |
| APP-11 Fango | `trial_then_subscription` | no | one month, all features (S-116, S-117, S-123) | US USD 4.99-34.99 (2 items, S-073); FI EUR 4.99-34.99 (2 items, S-074); GB GBP 4.49-29.99 (2 items, S-075); DE EUR 4.99-34.99 (2 items, S-116) | Google Play any; provider website any |
| APP-12 Running Low | `free_no_paid_offer_seen` | no | not applicable | none | Apple App Store DE; Google Play any |
| APP-13 SeePantry | `subscription_freemium` | no | 7 days on paid plans (S-050, S-114) | US USD 7.99-54.99 (5 items, S-072); GB GBP 7.99-49.99 (5 items, S-114); DE EUR 8.99-59.99 (5 items, S-115) | Google Play any; provider website any |
| APP-14 Google Keep | `free_no_paid_offer_seen` | unknown | not applicable | none | Apple App Store GB/DE; account storage any |
| APP-15 Apple Reminders | `free_no_paid_offer_seen` | unknown | not applicable | none | account storage any |

- **Google Play prices are unknown for every app.** Play listing pages return only their title to the research tool (S-054, S-058). Android is PantryFlow's first platform, so this is the main remaining part of GAP-09.
- **Many purchases carry no interval.** Pantrist lists six identically named "Pantrist Premium" purchases per storefront, Pantry Check eight unlabelled storage plans, and Out of Milk two undescribed "Premium" purchases. Which offer a new user sees needs a checkout or an installed build, which is out of scope here (D3).
- **Provider and store statements can disagree.** Out of Milk's site says "completely free" while the US App Store lists Premium purchases (S-113, S-110). AnyList's site says $14.99/year for a household, while the German storefront lists 17,99 € (S-109, S-108). The Bring! site does not mention the Premium sold on all three storefronts.
- **One change was observed during the package.** NoWaste's own pricing changed from $9.99/year or $44.99 once (S-022, 2026-12-07) to $6.99/year or $29.99 once (S-121, 2026-12-13). Both records are kept.
- **Trader status differs on the German storefront.** pon is not identified as a trader, and the page says EEA consumer rights do not apply (S-096). KitchenPal is not identified as a trader either (S-068). Pantrist, Listonic, Bring!, AnyList, SeePantry and Fango are identified as traders (S-091, S-100, S-065, S-108, S-115, S-116).

## Competitive Excellence shortlist (MR-07A)

Each CE record in [competitive-excellence.json](competitive-excellence.json) now has a dated `mr07a_disposition` with its reasons and evidence IDs. Criteria: **keep** when user evidence (at least one UE record) exists and a benchmark scenario can measure it; **merge** when another CE asks the same question with the same measurement; **needs evidence** when the user evidence is thin, the capability depends on an undecided product direction, or no measurement route exists; **drop** when the evidence contradicts the candidate. Many UE IDs cited are not yet coded to UP clusters; coding and grading belong to MR-02B (KAN-242). `validation_status` is unchanged: every candidate stays unvalidated, with no superiority claim and no implementation authorization.

- **CE-01 Progressive learning: merge into CE-03.** Same question as CE-03 (are learned suggestions useful?) with the same evidence need. Learned suggestions are advertised by pon, Listonic, SeePantry, Fango and Pantrist Premium, so only measured quality could differ. CE-01's trips 1/3/6 acceptance metric becomes the longitudinal part of CE-03. Evidence: S-094, S-100, S-101, S-114, S-116, S-092, UE-015.
- **CE-02 Low-maintenance inventory: keep.** Inventory upkeep fatigue is reported in several store and DE/UK community records (not yet coded or graded, MR-02B), while UE-013 shows a sustained manual routine; the owner's brief asks for help without a complete inventory. Competitors document either full inventory (Pantry Check, NoWaste, KitchenPal) or other routes (pon estimates, Fango receipts); none documents partial tracking with stated uncertainty. Measurable with the B04 partial-stock fixture and maintenance seconds per trip. Not a superiority claim. Evidence: UE-013, UE-017, UE-080, UE-081, UE-082, UE-083, S-007, S-105, S-117.
- **CE-03 Recommendation quality: needs evidence.** Duplicate-buy reduction appears only as self-reports, and no comparative accuracy evidence exists. B04 can only diagnose five fresh observable states; it cannot show real-world recommendation quality. Absorbs CE-01. Needs measured suggestion acceptance over repeated trips (MR-P8 or the beta). Evidence: UE-048, UE-054, UE-072, S-094, S-114.
- **CE-04 Shopping-list input efficiency: keep.** Entry effort is reported across apps (clunky entry, items not found, voice/AI repair cost). Fast entry is advertised everywhere (voice, AI assistants, catalogs), so only measured effort can differ. B02 and the B03 reuse arm measure it. Absorbs CE-08. Evidence: UE-001, UE-009, UE-031, UE-046, S-098, S-100.
- **CE-05 Household synchronization: keep.** Kept as a parity requirement, not a differentiator: all 15 profiles advertise shared lists. The cited reports cut both ways: favourable OurGroceries records against sync complaints for pon (historical) and NoWaste. A defect here would be disqualifying, and only B07 convergence and loss measurements can separate the apps. Evidence: UE-030, UE-035, UE-036, UE-037, UE-039, UE-016, UE-064, S-106, S-113, S-117.
- **CE-06 Adaptive store ordering: needs evidence.** Learned or automatic store ordering is advertised by pon, Pantrist (Premium), Listonic and Fango. User evidence is thin (one coded record, a few uncoded requests), and whether learned beats manual ordering is unmeasured. B05 exists; keep it in the benchmark, but there is no case for prioritising it yet. Evidence: UE-015, UE-025, UE-028, S-090, S-094, S-100, S-117.
- **CE-07 Error recovery: keep.** Accidental deletion, cross-off and loss are reported for Listonic, OurGroceries, Bring! and NoWaste. Undo is documented by only two profiles (Pantrist: 14 days for signed-in users; SeePantry: 5 seconds). B06 and B07 measure recovery. Absorbs CE-16. Evidence: UE-002, UE-031, UE-034, UE-047, UE-061, S-092, S-114, S-027.
- **CE-08 Product memory: merge into CE-04.** Shares CE-04's integrated B03 outcome and metric family; remembered quantities and items are one part of entry effort. Evidence: UE-029, UE-041, S-098.
- **CE-09 Cross-platform entitlement: merge into CE-14.** Same user problem (UP-08) as CE-14, and both need a PantryFlow paid offer, which does not exist (G8 HOLD). Evidence: UE-003, UE-059.
- **CE-10 Accessibility: needs evidence.** No user record supports it: only Pantrist documents accessibility work (large-text fixes, S-003), and no accessibility user study exists. B08 stays in the benchmark protocol as a quality check; whether accessibility separates the apps needs evidence first. Evidence: S-003.
- **CE-11 Privacy-preserving learning: needs evidence.** No-account or local-first use is advertised by several profiles (Listonic, Fango, Running Low, pon, Pantrist guest mode). Privacy claims are declarations, and the only coded user record is adjacent. Separating apps would need an egress measurement, which B01 to B08 do not include. Evidence: UE-015, S-047, S-092, S-094, S-101, S-117.
- **CE-12 Purchase capture: needs evidence.** Receipt or photo capture is advertised by Pantrist, NoWaste, SeePantry and Fango (Listonic via AI photo-to-list). User reports are mixed (unreadable receipts versus working scans; UE-014 is an adjacent panel app, outside the competitor target), PantryFlow has no capture route, and no benchmark scenario exists. Evidence: UE-014, UE-062, UE-078, S-093, S-114, S-117, S-121.
- **CE-13 Financial assistance: merge into CE-17.** Same user problem (UP-10) and metric family as CE-17, which is the incomplete-data variant the owner's brief asks for. Evidence: UE-021, S-100.
- **CE-14 Monetization transparency: needs evidence.** Opaque storefront presentation is observable (identically named purchases without intervals; provider 'free' versus store Premium), and payment complaints exist. But PantryFlow has no paid offer and Premium is HOLD (G8). Absorbs CE-09. Revisit only with G8. Evidence: UE-003, UE-059, UE-069, S-090, S-102, S-110, S-113.
- **CE-15 Progressive onboarding: keep.** Fits the brief's useful-Free principle and the upkeep evidence. Several competitors advertise starting without an account or in a shopping-only mode, so time to first useful action is comparable in B01. Evidence: UE-013, UE-080, S-005, S-101, S-117.
- **CE-16 Automation confidence: merge into CE-07.** Shares UP-06 and the undo/provenance dependency with CE-07. The confidence-display part is covered by CE-18. Evidence: S-092, S-114.
- **CE-17 Financial assistance with incomplete data: needs evidence.** Totals are advertised by many profiles, but most depend on entered prices (Pantrist records prices from receipts, S-092), and no coded user record exists for UP-10. The historical PRD excludes price tracking. Absorbs CE-13. Needs user evidence before any priority. Evidence: UE-021, UE-029, S-092, S-100, S-102, S-110.
- **CE-18 Information freshness and uncertainty: needs evidence.** No profile in the reads documents observation age or estimate-versus-fact display. That is an unknown across the profiles, not proven absence. User signals are indirect (forgotten updates, stale lists). B04's freshness contract tests only part of it. Evidence: UE-083, UE-085, S-094, S-114.
- **CE-19 Non-intrusive intelligence: needs evidence.** Intrusion complaints are historical and unreplicated. AI assistance is now advertised by Listonic, Pantrist and SeePantry. No benchmark scenario measures obstruction. UE-001 and UE-009 also count as entry friction under CE-04; as evidence of intrusion they stay unreplicated. Evidence: UE-001, UE-009, UE-047, S-090, S-098, S-114.
- **CE-20 Resilient product identification: needs evidence.** Barcode and catalog misses are reported for KitchenPal, NoWaste and Grocy. Relevance to PantryFlow depends on whether a catalog route is ever adopted, and no benchmark scenario exists. Evidence: UE-006, UE-056, UE-057, UE-060, UE-068, UE-085, S-125.

Result: 5 keep, 5 merge, 10 needs evidence, 0 drop. No candidate was contradicted by the evidence, so none was dropped. The keep set is the input for MR-P8 (KAN-259 to KAN-261). No implementation ticket follows from it.

## Limits

- Retrieval dates are the dates of the reads; the web tool may serve cached pages, and a storefront page is not proof of local eligibility.
- App Store pages showed only some reviews; Play details pages were unreadable; three App Store pages answered HTTP 404 (S-104, S-111, S-112) and are recorded as access failures, not as unavailability.
- Relative dates ("3d ago") and year-less dates are kept as displayed and not converted.
- Provider pages are selective and change; testimonials and savings claims (Fango's "up to $60 a month") are not evidence.
