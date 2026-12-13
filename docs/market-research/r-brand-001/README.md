# R-BRAND-001 — Brand identity and experience differentiation

Discovery draft, 2026-12-04. Independent of Slice 3 remediation. No production code, logo replacement, purchased assets or feature commitments.

**Version (MR-GOV, 2026-12-13):** discovery draft of 2026-12-04 (`955bbec`), unchanged since; no participant evaluation has run. Feeds: MR-04B participant validation of concepts A, B and C (KAN-248), the MR-04D brand-direction decision record (KAN-249, Deferred), and the identity-approval and implementation-pilot holds below. The asset-rights and trademark disposition is BRAND-01 (KAN-194).

## First deliverable: three visual directions

Open [concepts.html](concepts.html) in a browser. It contains original moodboard palettes and six screen concepts: the same empty pantry and empty shopping list in A, B and C. Switch the screen and EN/DE language, try the illustrative Add action, and inspect 200% concept text. Navigation labels are static; Add reveals a synthetic item rather than implementing a form. No data leaves the page. These are discovery sketches, not native screenshots or implemented features.

| Direction | Visual hypothesis | Tradeoff |
|---|---|---|
| A Calm & Minimal | Sparse green linework keeps attention on the next action. | Lowest asset burden; may feel generic. |
| B Warm Everyday | Domestic objects, warm paper surfaces and small terracotta/honey accents make starting feel welcoming. | Recommended for testing, not approved for implementation; consistent illustration craft is needed. |
| C Household Companion | A recurring, quiet person in a rounded vignette creates recognition. | Test whether this adds warmth or feels childish; more poses and representation decisions to maintain. |

The main comparison holds copy, functionality, logo, navigation and action color constant. C is intentionally a stronger human presence, not merely B with another accent. This isolates an atmosphere hypothesis more usefully than mixing different feature sets.

Read the [audit and comparative review](audit-and-evidence.md), [provisional design specification](design-spec.md), and [evaluation protocol](evaluation.md).

Browser inspection on 2026-12-04: rendered in headless Edge and visually inspected the [English pantry comparison](concepts-preview.png) and [German shopping view at 200% concept text](large-text-preview.png). The inspected views show the unchanged logo, distinct directions, readable wrapping and visible Add actions; decorative art disappears in the enlarged-text view. Local document links, logo path and JavaScript syntax were checked. Interactive controls and native behavior still need a moderator rehearsal. These snapshots are evidence of concept rendering, not accessibility certification or user validation.

## Recommendation and gates

Take B forward as a hypothesis. Do not introduce a mandatory recurring character yet. Keep C as a test condition; an occasional varied household vignette may provide warmth without a mascot personality. No invented name, dialogue, unsolicited advice, streaks or guilt.

1. Audit: source/asset review complete at initial level; current native screenshot and competitor hands-on visual audit still open.
2. Concept exploration: three original directions available on two matched screens, EN/DE; browser visual check recorded separately below.
3. User evaluation: not started; recruit 6–8 adults after information/privacy readiness. Results from R-GEO must not be presented as brand evidence without the brand tasks.
4. Identity approval: HOLD until evaluation and asset-rights disposition. Existing logo retained.
5. Implementation pilot: HOLD. Later scope can be two empty states plus one optional completion motion, with native accessibility and release checks.

## Provenance and limitations

The existing logo is referenced directly from `pantry-flow/assets/brand/in-app/pantryflow-logo.png`, unmodified; its provenance and outstanding rights/trademark work remain in the [brand asset record](../../../pantry-flow/assets/brand/README.md). New artwork is simple SVG geometry authored for these concepts, not traced from competitor assets. No external fonts, stock art, image-generation assets or illustration library are used. That records provenance, not a legal clearance or guarantee of uniqueness. Record owner approval and rights disposition before public distribution.

This package is an HTML/CSS visual study, not a native Expo implementation. Enlarged text is a browser stress view, not proof of Android font-scale 2.0 support. No participant results, preference claims or verified conversion effects exist yet. The user-provided proposal is retained through this scoped interpretation; external claims below are grounded in the linked primary sources rather than its favicon references.
