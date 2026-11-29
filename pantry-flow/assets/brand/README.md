# PantryFlow brand images for the Android build (KAN-129)

The inputs `app.json` gives `expo prebuild`, which generates the launcher icons for every density from them. The display name in `app.json` is **PantryFlow**, by owner decision on 2026-11-29; it was "Pantry Flow" before.

| File | Size | Used for | SHA-256 |
|---|---|---|---|
| `icon.png` | 1024 × 1024, opaque | `expo.icon`. Prebuild makes the legacy square and round icons (Android 7, API 24 to 25) from it. | `17556e40308ef8bd578bf3570eaa46178ad72521ea64b679bfc18d7876a81c62` |
| `adaptive-foreground.png` | 1024 × 1024, transparent | `android.adaptiveIcon.foregroundImage`, the adaptive icon on Android 8 and later. The mark sits within 27.8 of the 33-unit safe radius. | `6b54df782956e7c8368b3a2d5d63ae55ca31bc89b01e999e96f93690bb9243da` |
| `adaptive-monochrome.png` | 1024 × 1024, white on transparent | `android.adaptiveIcon.monochromeImage`, the themed icon on Android 13 and later | `5a3e5cd4e96f450e47ffc67304c36fcf84248aa92f3b369f47072576c6162943` |
| `play-store-icon.png` | 512 × 512, opaque | The Play Console listing (uploaded by hand under KAN-77; not part of the app) | `f72ef1f4784d8dfc9f01e23476ced36e72e3eb746c3a7d79768f6ec1cdc3db6f` |

The adaptive background is the colour `#5B8C6A`, the app's `colors.primary`.

**Checks:**
- `tests/launcher-icons.test.cjs` checks these files and the configuration: the name, the background colour, opacity, the safe zone, and that the monochrome image is white only.
- `node scripts/release-config.cjs inspect` checks what a real prebuild generated: every density, the v26 XML with the monochrome layer, the colour, the manifest icon references and the app name.

## Provenance

- **Source:** brand package v2, `PantryFlow_HouseholdKit_Android_Brand_Assets_v2.zip` (38 files; SHA-256 `04b0ef4b3c0e20b81f053ca2ba0d35f530ac42b945afe68591b75a5c37100583`). The owner approved the PantryFlow icons on 2026-11-29.
- **Held by the owner** in the HouseholdKit brand folder, with its preview sheet and generator scripts. It replaces the v1 package of 2026-11-27 (SHA-256 `72f2c6c7…`, KAN-128), whose concept images are not used.
- `adaptive-foreground.png` is byte-identical to the package's `android/masters/ic_launcher_foreground.png`, and `play-store-icon.png` to its `android/play_store_icon.png`.
- `icon.png` and `adaptive-monochrome.png` are rendered at 1024 px from the package's SVG masters: `source/play_store_icon.svg` and `source/pantryflow_monochrome.svg`. They were rendered with the package's generator, the same way as its other images.
- **The drawings** are written by hand as SVG; they are not traced or generated from images.
- **Not here:** the in-app logos and wordmarks (KAN-130), which are not part of the beta.
- **Before public distribution:** the rights and trademark disposition (KAN-128 item 6).
