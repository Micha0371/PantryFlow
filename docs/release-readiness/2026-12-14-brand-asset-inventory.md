# Brand asset inventory (KAN-194, BRAND-01)

**Date:** 2026-12-14. **Checked against:** origin/main `59723ee`. **Status:** inventory for the owner's disposition; **no rights are confirmed here**.

This record lists every brand asset and text in the PantryFlow repository and the Play artwork, with the source the repository records and the rights status that follows from it. It is evidence, not legal advice. The trademark search record, the open risks and the disposition options are in the owner's private documentation repository (`PantryFlow/docs/release-readiness/2026-12-14-brand-rights-and-trademark-disposition.md`), because they name search results and legal positions. The owner's approval of the disposition is recorded on KAN-194.

## What the repository records about the source

All raster images come from one package: **brand package v2** (`PantryFlow_HouseholdKit_Android_Brand_Assets_v2.zip`, 38 files, SHA-256 `04b0ef4b…0583`; full hash and provenance in [assets/brand/README.md](../../pantry-flow/assets/brand/README.md)). The owner approved the PantryFlow icons on 2026-11-29 (KAN-129). The package is held by the owner. The README records that the drawings were written by hand as SVG and rendered by the package's own generator, and that three of the images were rendered from the package's SVG masters at 1024 px.

**What no record states:** who authored the package (a person, a studio or a tool), under which licence or assignment the owner holds it, and whether any element derives from a third-party source. The README says "drawn by hand"; it does not say by whom. These are owner questions Q1 and Q2 below. They are marked **unknown** in the table and are not guessed.

## Assets in the app and the build

| Asset | Used for | SHA-256 (first 12) | Source recorded | Rights status |
|---|---|---|---|---|
| `assets/brand/icon.png` (1024², opaque) | `expo.icon`, app-wide icon | `17556e403089` | Rendered from package v2 `source/play_store_icon.svg` | Unknown: author and licence of package v2 |
| `assets/brand/icon-android-legacy.png` | `android.icon` (Android 7 legacy and round icons) | `6f2d605b31b6` | Rendered from the package's symbol at legacy scale | Unknown: as above |
| `assets/brand/adaptive-foreground.png` | Adaptive icon foreground (Android 8+) | `6b54df782956` | Byte-identical to package `android/masters/ic_launcher_foreground.png` | Unknown: as above |
| `assets/brand/adaptive-monochrome.png` | Themed icon (Android 13+) | `5a3e5cd4e96f` | Rendered from `source/pantryflow_monochrome.svg` | Unknown: as above |
| `assets/brand/play-store-icon.png` (512²) | Play listing icon, uploaded by hand (KAN-77) | `f72ef1f4784d` | Byte-identical to package `android/play_store_icon.png` | Unknown: as above |
| `assets/brand/in-app/pantryflow-logo.png` | Logo in `BrandHeader` on sign-in and registration (KAN-130), 48 dp | `ca203ea07f08` | Byte-identical to package `in_app/pantryflow_logo.png` | Unknown: as above |

The hashes in this table match those in `assets/brand/README.md` and the files at `59723ee` (compared 2026-12-14). The adaptive background colour `#5B8C6A` is the app's own theme colour (`colors.primary`).

## Play artwork (owner's Documents, not in the repository)

Made 2026-12-04 from main `067790f` (memory-recorded session, files in the owner's `Documents\PantryFlow store listing 2026-12-04\`):

| Asset | SHA-256 (first 12) | Source | Rights status |
|---|---|---|---|
| `app-icon-512.png` | `f72ef1f4784d` | Identical to `play-store-icon.png` above | As `play-store-icon.png` |
| `en/feature-graphic-1024x500.png` | `dbd936b65d3d` | Rendered by the owner-side script `feature_graphic.py` from the in-app logo, theme colours and the app tagline; no R-BRAND-001 concept used | Own composition of the assets above; inherits their status. Any font the renderer used is **unknown** (Q3) |
| `de/feature-graphic-1024x500.png` | `46b12ffd923b` | As the English one | As above |
| `en/screenshot-01..05` (1080×1920) | `415de8c54be9`, `840043eba2ba`, `968e8d546767`, `d23875367bfb`, `e2b8f444456f` | Captured from the app on an emulator with local demo data | Own app UI; shows the logo and name. Screenshot 04 is to be retaken after KAN-195 (UX-54) |
| `de/screenshot-01..05` | `e558ad9d7753`, `649ec774f03d`, `1ff953ae8bbd`, `b1dc0ff3d445`, `666a7d3097d6` | As above | As above |

## Names and brand texts

| Item | Where | Note |
|---|---|---|
| **PantryFlow** (product name) | `app.json` `name`, `BrandHeader` (real text, not translated), store listing, website | Display name set by owner decision 2026-11-29 (was "Pantry Flow") |
| **HouseholdKit** (suite or publisher name) | Android package `com.householdkit.pantryflow` (app.json, `scripts/release-config.cjs`), website domain `householdkit.app` (`lib/legal-links.ts`), the brand package name | Not shown to users in the app UI (`grep` of `pantry-flow/` finds only these code and config uses). The package id is permanent once the app is published to Play |
| Tagline | `lib/i18n/en.ts` `brand_tagline`: "Your pantry and shopping list in one place."; `de.ts`: "Dein Vorrat und deine Einkaufsliste an einem Ort." | Written in the repository; no third-party source recorded |
| iOS bundle id | `com.pantryflow.app` | iOS is deferred; id not published |
| Sentry organisation `mw-software-solutions` | `app.json` plugin config | Operator name, not a user-facing brand |

**Fonts:** the app bundles none. `expo-font` is a dependency but no code loads a font (`fontFamily`, `useFonts` and `loadAsync` have no hits under `pantry-flow/lib`, `components` or `app`), so text uses system fonts. The brand package's raster wordmarks and the HouseholdKit mark are **not used** in the app.

## Not in this repository

The website (`householdkit-site`) may carry its own logo and images; this inventory did not read it. R-BRAND-001 concepts (private repository) are discovery drafts, not approved or shipped.

## Owner questions

- **Q1.** Who authored brand package v2 (person, studio or tool), and under which licence or assignment does the owner hold it? If an AI image or design tool produced any part, which tool and which terms of use apply?
- **Q2.** Does any element derive from a third-party source (stock, icon set, template, font)? The README says hand-written SVG.
- **Q3.** Which font, if any, did `feature_graphic.py` render, and under what licence?
- **Q4.** Which Nice classes should the trademark check cover (classes 9 and 42 assumed)?
- **Q5.** Disposition choice for each name: keep, keep under risk acceptance, rename, or register. Options and findings are in the private record.
