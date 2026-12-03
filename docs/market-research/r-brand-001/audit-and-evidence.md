# Brand audit and evidence register

Checked 2026-12-04. Separate observations, vendor claims and design interpretation. Official product pages are marketing evidence, not independent usability studies or current Android screen recordings. No national adoption or market-share inference is made here.

## PantryFlow audit

Inputs: direct visual inspection of the existing transparent in-app logo; `lib/theme.ts`, `components/EmptyState.tsx`, pantry screen source and brand provenance record. Current native UI screenshots were not supplied in this request, so this is a source/asset audit, not a screenshot-based judgment of every screen.

| Observation | Preserve or investigate |
|---|---|
| Rounded green mark combines roof, pantry jar and sprout; off-white and honey already appear in the asset. | Preserve the mark, name and green recognition. Extend its domestic forms into original illustrations without redrawing the logo. |
| Theme uses `#5B8C6A`, background `#F6F5F1`, text `#1F2A24`, primary dark `#416B4E`; radii 6/10/14 and pill. | Keep token lineage and readable hierarchy. Honey is also a Low stock signal, so decorative use must be spatially distinct. |
| EmptyState supplies centered title, explanatory copy and a real CTA, with no illustration. | Keep action prominence and truthful state explanations; test whether small art earns its space. |
| Pantry already has search, category/restock filters and status actions. | Keep artwork out of dense lists and error/loading states; no additional visual hierarchy competing with stock state. |
| Brand assets have documented origin but public-distribution rights/trademark disposition remains open. | Preserve the evidence chain and resolve it before a public brand rollout. |

Risks to investigate: cramped small screens with German text; font-scale 2.0; decorative accents confused with status; repeated helper fatigue; motion discomfort; a cheerful completion message before a save succeeds. Warmth must include truthful persistence and recovery behavior.

## Four-product comparison

| Product and primary source | Supported observation | Interpretation for PantryFlow | Evidence limit |
|---|---|---|---|
| [Bring! personalization](https://www.getbring.com/en/features/personalized) | Promotes light/dark mode, tiled/list presentation and list themes. | Personal expression already exists in this category; a calmer domestic direction needs testing rather than a uniqueness claim. | Public web descriptions; linked illustration fetch was unavailable. No hands-on animation review. |
| [Pantrist press kit](https://www.pantrist.com/en-GB/press) | Presents pantry/list/recipe functionality, household sync and an ecosystem of integrations. | Capability breadth alone is weak differentiation; a narrow, forgiving experience could be a positioning hypothesis. | Vendor copy; icon fetch unavailable. Its current visual atmosphere and empty states remain unverified. |
| [KitchenPal official page](https://kitchenpalapp.com/en/) | Presents an integrated kitchen platform with pantry, shopping, recipes and published interface images. | Positioning competes on breadth and assistance; keep PantryFlow's illustration language focused on everyday household clarity. | Marketing imagery may differ from current Android builds; no motion or usability measurement. |
| [AnyList](https://www.anylist.com/) and [feature comparison](https://www.anylist.com/features) | Promotes organized/shared lists and theme customization; its page frames the service around reducing shopping/planning stress. | Calm and reduced effort are not exclusive territory. Test recognizable PantryFlow forms and actual workflow reliability. | Public pages, not an installed-app visual audit; themes and availability can differ by tier/platform. |

This is a comparative brand/positioning desk review. A full competitor visual-pattern audit remains a Stage 1 follow-up: capture the same empty pantry/list, populated list, completion and return states where available in each current Android app; log version, locale, date, theme/tier, illustration use, action hierarchy and reduced-motion behavior. Mark unsupported states not applicable. Do not copy their illustrations or treat marketing images as hands-on findings.

## Research and technical sources

| ID | Primary source | What it supports | What it does not establish |
|---|---|---|---|
| E1 | [Google Design: Expressive design research](https://design.google/library/expressive-material-design-google-research) | Google reports 46 studies and over 18,000 participants behind its expressive design system. | No direct evidence that B or C improves PantryFlow; no reason to copy its entire system. |
| E2 | [NN/G: Empty states](https://www.nngroup.com/articles/empty-state-interface-design/) | Empty states can communicate status, guide action and provide contextual help. | Does not establish that every empty state needs art or that more illustration is better. |
| E3 | [React Native AccessibilityInfo](https://reactnative.dev/docs/accessibilityinfo) | Provides initial reduced-motion query and change events, including Android animation-scale behavior described in the documentation. | A browser mockup does not verify native implementation or accessibility compliance. |

The proposal's broader emotional-delight and calmer-design assertions remain background hypotheses unless linked to specific supporting material. No unverified effect size or causal claim is used for acceptance.
