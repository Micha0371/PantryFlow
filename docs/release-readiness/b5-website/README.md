# B5 website drafts

**Draft, not published.** These are the reviewable drafts of the public pages for the supervised beta (B5) and Google Play. The analysis, the hosting recommendation, the legal-review checklist and the acceptance matrix are in the [B5 website and legal readiness](../2026-11-30-b5-website-legal-readiness.md) record.

**Decided 2026-11-30:** `https://householdkit.app` on Cloudflare Pages (no project yet), with separate English and German pages, built as plain HTML in the public repository `householdkit-site` (not created yet). The paths below are proposals, not live pages.

| File | Proposed path |
|---|---|
| `index.html` | `/` (HouseholdKit) |
| `pantryflow/index.html` | `/pantryflow` |
| `pantryflow/de.html` | `/pantryflow/de` |
| `impressum.html` | `/impressum` |
| `pantryflow/privacy.html` | `/pantryflow/privacy` |
| `pantryflow/datenschutz.html` | `/pantryflow/datenschutz` |
| `pantryflow/delete-account.html` | `/pantryflow/delete-account` |
| `pantryflow/konto-loeschen.html` | `/pantryflow/konto-loeschen` |
| `styles.css` | `/styles.css` |

**Source of the text:** the [B5 privacy notice draft](../2026-11-21-beta-privacy-notice-draft.md). The pages add the items listed in section 4 of the readiness record. If the reviewed text changes, change both, the notice draft and these pages.

**Open the drafts locally:** open `index.html` in a browser. The pages need no server and load nothing from the internet.

**Before publication:**
- fill or remove every highlighted placeholder (`class="placeholder"`);
- remove the draft box (`class="draft"`) and `<meta name="robots" content="noindex">` from every page;
- set the publication date;
- after deployment, check that the live site sends no `Set-Cookie` header and loads no third-party resource.
