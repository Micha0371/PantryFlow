# B5 website and legal readiness (2026-11-30)

**Purpose:** prepare the minimal public website that the supervised Android beta (B5) and Google Play need, and make B5 ready for legal review (owner request 2026-11-30). It covers three pages: the privacy policy (EN/DE), the Impressum, and the account-deletion page (EN/DE).

**Jira:** this is the website workstream **KAN-48** ("Decide and prepare HouseholdKit website and privacy-safe feedback"). Its children are **KAN-71** (architecture, repository and feedback scope; section 3 is its decision brief) and **KAN-72** (approved public content and the deletion request path; sections 2, 4 and 7). The mapping is in section 10. All three tickets stay in Backlog; no status was changed.

**Published on 2026-11-30** at `https://householdkit.app` (owner decision; section 11). The legal review is replaced, for the supervised beta, by the owner's documented risk acceptance; the review is due before Google Play's closed test.

**Owner decisions 2026-11-30:**
- **`householdkit.app` on Cloudflare Pages** is PantryFlow's canonical product and legal website. **No Pages project exists yet.**
- **`mwsoftworks.com` stays on Squarespace** as the company website. Today it is only a parking page (section 1).
- **Separate English and German pages.**

**What this is:** drafts and analysis for review. Nothing is deployed. No hosted Supabase setting, app code or Play Console entry is changed. Nothing here is legal advice. Facts carry their source and date; everything else is marked as an open question.

**Sources read:**
- the [B5 privacy notice draft](2026-11-21-beta-privacy-notice-draft.md);
- the [B4 deletion and retention boundaries](2026-11-26-deletion-retention-boundaries.md);
- the [B8/B9 tester pack draft](2026-11-29-beta-tester-pack-draft.md);
- the [interim support runbook](2026-11-21-interim-reset-deletion-runbook.md);
- the [email sender check](2026-11-10-email-authentication.md);
- the [beta-entry checklist](2026-11-21-beta-entry-checklist.md), including the Google Play notes of PR #120;
- the owner facts in the HouseholdKit-Product repository (S-029, S-030);
- the vendor and legal pages linked below, all read on 2026-11-30.

## 1. Current state (verified 2026-11-30)

| Item | Finding | How verified |
|---|---|---|
| Website repository | **None.** The owner's public GitHub repositories are `PantryFlow` and `safe-qr-hash-artifact-mirror`, neither with Pages. No website folder in this repository or in `HouseholdKit-Product`. Private repositories were not checked | GitHub API (unauthenticated); local folders |
| Website | **None** (owner, 2026-11-30). `mwsoftworks.com` shows a Squarespace "Coming Soon" parking page on every path, including `/impressum` and `/privacy` | HTTP requests |
| `mwsoftworks.com` | DNS at **Squarespace** (`nsc1–4.squarespacedns.com`); mail at **Google Workspace** (MX `smtp.google.com`, SPF `include:_spf.google.com`). So the support mailbox `contact@mwsoftworks.com` is hosted by Google | Public DNS |
| `householdkit.app` | DNS at **Cloudflare** (`keira`/`sri.ns.cloudflare.com`), no website (no A record for the apex or `www`). Its subdomain `auth.householdkit.app` is the email sender | Public DNS; [sender check](2026-11-10-email-authentication.md) |
| Email sending | Resend, from `noreply@auth.householdkit.app`. The bounce domain points to `rsend-euw1.forge.rmta.net` and to the provider's **EU-West** feedback service, so the domain uses Resend's EU (Ireland) sending region. **That region doesn't decide where data is stored:** Resend stores sent emails and delivery logs in the USA (section 5, corrected 2026-11-30). Open and click tracking are off | [Sender check](2026-11-10-email-authentication.md), [2026-11-09 record](2026-11-09.md) |
| In-app links | The app shows **no** link to a privacy policy or to account deletion. Settings has only language and sign-out | `app/(tabs)/settings.tsx` at `86d1f1f` |
| Supabase Site URL | `http://localhost:3000` | [Checklist](2026-11-21-beta-entry-checklist.md) B5 row |

## 2. Proposed website structure

The base URL is `https://householdkit.app` (owner decision 2026-11-30). Live since 2026-11-30. The pages are in [`householdkit-site`](https://github.com/Micha0371/householdkit-site) under `site/`; the file names below are relative to that folder:

| Path | Page | Draft file |
|---|---|---|
| `/` | HouseholdKit start page: MW Software Solutions → HouseholdKit → PantryFlow, links, contact | `index.html` |
| `/pantryflow` | PantryFlow information (EN): delivered functionality only (KAN-72, decision S3-Q3), links | `pantryflow/index.html` |
| `/pantryflow/de` | PantryFlow information (DE) | `pantryflow/de.html` |
| `/impressum` | Impressum (DE, with a short English version) | `impressum.html` |
| `/pantryflow/privacy` | Privacy policy (EN) | `pantryflow/privacy.html` |
| `/pantryflow/datenschutz` | Datenschutzerklärung (DE) | `pantryflow/datenschutz.html` |
| `/pantryflow/delete-account` | Account deletion (EN), the URL for Play's deletion field | `pantryflow/delete-account.html` |
| `/pantryflow/konto-loeschen` | Konto löschen (DE) | `pantryflow/konto-loeschen.html` |

**Design:**
- **Files:** static HTML with one local stylesheet (`styles.css`) in the app's palette (sage `#5B8C6A`, deep green `#416B4E`, background `#F6F5F1`). It adapts to small screens and has a dark mode.
- **No third-party content:** no scripts, no cookies, no analytics, no web fonts and no external resources.
- **Language versions:** linked to each other (`hreflang`).
- **Draft markers:** a visible draft box, highlighted placeholders and `noindex` mark the drafts. All are removed at publication.
- **Products:** the `/pantryflow/` prefix leaves room for later HouseholdKit apps without moving URLs that Play already points to.

## 3. Hosting and domain

**Domain options:**

| Option | For | Against |
|---|---|---|
| **`householdkit.app`** (recommended) | It is the product brand and already sends the app's emails. Its DNS is at Cloudflare, under the owner's control. `.app` is HTTPS-only by design | The Impressum operator (MW Software Solutions) differs from the domain name, which is common and allowed |
| `mwsoftworks.com` | It matches the business name and the support email | Its DNS is at Squarespace. The parking page must be replaced, and a Squarespace website plan costs money |

**Hosting options (all static, no build step):**

| Option | Cost | Data processing for visitors | Notes |
|---|---|---|---|
| **Cloudflare Pages** on the existing Cloudflare account (recommended) | Free plan | Cloudflare processes IP addresses to deliver and protect the site. Retention: check under the legal review | DNS and hosting in one account; automatic TLS; deploy by direct upload or from a separate repository. Bot-fight or other cookie-setting features must stay off (check after deployment: no `Set-Cookie`) |
| GitHub Pages from a separate public repository, DNS at Cloudflare in DNS-only mode | Free | GitHub logs visitors' IP addresses "for security purposes" ([GitHub Pages docs](https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages)); retention not stated | No new account. GitHub's Pages documentation restricts sites mainly directed at commercial transactions or SaaS (not re-read on 2026-11-30); a legal-info page for a free app is probably fine, but that's a judgment |
| Squarespace site on `mwsoftworks.com` | Paid plan | Squarespace sets its own cookies; analytics on by default | Contradicts "no tracking cookies, no unnecessary dependencies" and the zero-cash rule (HouseholdKit-Product `strategy/CASH-CONSTRAINT.md`) |

**Decided by the owner on 2026-11-30:** `householdkit.app` on Cloudflare Pages. No Pages project exists yet. `mwsoftworks.com` stays on Squarespace as the company website.
- **Separate repository:** deploy from a small repository of its own (for example `householdkit-site`), as KAN-72 asks ("the selected independent website repository"). This keeps website changes out of the app's CI. The pages in this repository stay the reviewed drafts until then.
- **Repository, decided by the owner on 2026-11-30:** `householdkit-site`, **public**. It doesn't exist yet; creating it is a separate step.
- **Separate authorization:** creating the Pages project, connecting the domain (a DNS change) and the first deployment each need their own. KAN-48 excludes DNS and hosting changes until they are explicitly authorized.
- **Company website on Squarespace:** a separate, later project. It needs a paid plan, its own Impressum and privacy notice, because Squarespace sets cookies, and the same reviewed business details as `/impressum`. It doesn't block B5.

**Stack: plain HTML instead of the proposed Astro (KAN-71's comparison):**

| | Plain static HTML (drafts here) | Astro + TypeScript (KAN-48's proposal) |
|---|---|---|
| Fit for 8 pages that rarely change | Enough | More than needed |
| Build step and dependencies | None; files are deployed as they are | Node toolchain and npm dependencies, with their own advisory upkeep (like B6) |
| Cost | Free on Cloudflare Pages | Free on Cloudflare Pages |
| Cookies, scripts, tracking | None | None by default; depends on the integrations added |
| Later marketing site | Can move to a generator later; the paths stay the same | Ready for templates and more pages |

**Decided by the owner on 2026-11-30 (KAN-71):** plain HTML, as recommended. It's the smallest thing that meets B5 and Google Play. Astro is revisited if the site grows beyond the legal pages.

**Feedback, decided by the owner on 2026-11-30 (KAN-71):** "Send feedback" in Settings is **deferred**. During the beta, feedback goes to the B8 email. The ticket is **KAN-73** ("Implement approved Settings feedback with diagnostic consent", under KAN-48, Backlog). Its first criterion reads "Blocked until feedback behavior is approved; otherwise retain as explicitly deferred", so it stays in Backlog as explicitly deferred.

## 4. Page drafts: what changed against the B5 draft

The privacy pages carry the B5 text unchanged, except for these additions, each marked in the B5 draft as proposed on 2026-11-30:
1. **Resend:** company and country, the **30 days** Resend keeps sent emails and logs, and (corrected before publication) their storage in the USA with the transfer basis (section 5).
2. **Google Workspace** as processor for emails sent to the support address. This was missing from B5; the MX record shows the mailbox is at Google.
3. **"Taking part through Google Play":** testers' Google account emails go into the Play Console tester list. This is new data processing, a consequence of the channel decision of 2026-11-30.
4. **"When you write to us":** support correspondence and its retention, with the OD-B4 proposal of 90 days after closure as a placeholder pending legal review.
5. **"This website":** hosting logs; no cookies, analytics or third-party content.
6. **Account deletion:** a link from the privacy policy to the deletion page, which lists each remaining record with its period, as Google requires.

## 5. Gap analysis

"Verified" means read from the system or the vendor's own page on the date given. "Open" means a question for the owner or the legal review.

### Supabase (database and sign-in)
- **Verified:**
  - EU region Frankfurt, Free plan, no backups, Auth audit entries not stored in the database ([FV-A1](../testing/2026-11-21-hosted-auth-read-fv-a1.md), 2026-11-21).
  - API and database logs are kept **1 day** on Free ([pricing](https://supabase.com/pricing), read 2026-11-21 and 2026-11-30).
  - A [Data Processing Addendum](https://supabase.com/legal/customer-resources/data-processing-addendum) and a [transfer impact assessment](https://supabase.com/downloads/docs/Supabase+TIA+250314.pdf) exist.
- **Open:**
  - whether the DPA is in force for this organization (it may need signing in the dashboard; the owner checks);
  - which metadata Supabase processes outside the EU, and the transfer basis;
  - the hosted retention of `auth.flow_state`, settled by the step-11 observation (B4 item b).

### Resend (confirmation emails)
- **Verified:**
  - EU (Ireland) sending region, from DNS (section 1). Open and click tracking are off.
  - Email and log retention is **30 days** on the Free plan and every other self-serve plan ([security](https://resend.com/security), [pricing](https://resend.com/pricing)).
  - A [signed DPA](https://resend.com/static/documents/resend-dpa-signed.pdf), a [subprocessor list](https://resend.com/legal/subprocessors) and a [GDPR page](https://resend.com/security/gdpr) exist; on termination, data is deleted within 90 days.
- **Open:**
  - ~~where Resend stores logs and dashboard data~~ **answered 2026-11-30:** Resend's [GDPR page](https://resend.com/security/gdpr) says it "stores customer data in the United States, including message content, delivery logs, webhook payloads, and account records", and that the sending region "does not control where data is stored". The legal entity is Plus Five Five, Inc. (USA). Transfers: EU SCCs (DPA 6.2, Module Two) and the EU-US Data Privacy Framework (DPA 11.1). The DPA becomes binding on sign-up, with no countersignature. The published text says so;
  - the transfer basis (DPF certification or SCCs in the DPA);
  - whether the published DPA applies by accepting the terms, or needs a countersignature;
  - the owner confirms the region in the Resend dashboard.

### Sentry (crash reports)
- **Verified:**
  - The event fields, read field by field on 2026-11-29.
  - Scrubbing: the project's PII rules, the organization's settings read back through the API, IP address not stored, derived location removed.
  - EU storage in Frankfurt.
  - Retention up to **90 days**, accepted by the owner (B4 item d).
- **Open:**
  - the recheck when the trial ends on 2026-12-13;
  - the DPA, accepted per the owner's statement but not verifiable through the API;
  - Sentry's DPF certification, which the notice relies on (check the DPF list);
  - whether "legitimate interest" holds for device details without consent.

### Account deletion and remaining records
- **Verified:**
  - The manual process ([runbook](2026-11-21-interim-reset-deletion-runbook.md)).
  - Hosted removal of a populated household ([rehearsal](2026-11-26-populated-deletion-rehearsal-record.md)).
  - The remaining-record classes ([B4](2026-11-26-deletion-retention-boundaries.md)).
- **Open:**
  - **`auth.flow_state` retention on hosted:** a placeholder on the deletion page until step 11.
  - **No in-app path:** see the Google Play subsection.

### Support correspondence
- **Verified:**
  - The mailbox is at Google Workspace (MX).
  - The address is designated and monitored, per the owner (S-030, 2026-11-20). It has not been independently tested.
- **Open:**
  - the 90-days-after-closure proposal (OD-B4), subject to legal review;
  - the Google Workspace contracting entity (the Cloud Data Processing Addendum is accepted, owner, 2026-12-12);
  - a mailbox test before publication.

### Impressum (§ 5 DDG)
- **Verified (secondary sources):**
  - § 5 DDG replaced the TMG rule. It requires the full name, a serviceable postal address, an email address, and a second fast contact channel. A phone number is the common choice; whether it is mandatory is disputed ([IHK Dresden](https://www.ihk.de/dresden/hauptnavigation/recht-steuern/merkblaetter-von-a-bis-z/impressum--6697212), [e-recht24](https://www.e-recht24.de/impressum/1023-impressum-telefonnummer.html)).
  - A VAT ID must be given if one exists.
  - The EU ODR platform was shut down on 2025-07-20, so **no ODR link** is needed ([IHK Osnabrück](https://www.ihk.de/osnabrueck/recht-und-fair-play/recht/internetrecht/einstellung-os-plattform-6474562)).
  - A Play Store presence needs an Impressum too ([IHK Düsseldorf](https://www.ihk.de/duesseldorf/recht-und-steuern/recht/internetrecht/impressum-5109750), already in the checklist).
- **Owner facts (S-029/S-030, owner-supplied and not independently verified):**
  - Kleingewerbe, operated by Michael Würthner.
  - Business registration (Gewerbeanmeldung) submitted on 2026-11-18; the confirmation hasn't been supplied.
  - The address in the B5 draft is the owner's.
- **Open:** see the legal-review checklist, items 9 to 13.

### Google Play
- **Verified** (Play Console Help, 2026-11-30):
  - Apps with account creation must provide **an in-app path** and a **web resource** for deletion requests. Google accepts **a link in the app** to the web deletion page as the in-app path ([deletion requirements](https://support.google.com/googleplay/android-developer/answer/13327111?hl=en)).
  - The web resource must name the app or developer as on the store listing, make the request path prominent, need no reinstall, and disclose retained data. A customer-service email counts as a request path.
  - The privacy policy must be linked in the store listing and **inside the app** ([User Data policy](https://support.google.com/googleplay/android-developer/answer/10144311?hl=en)).
  - Internal-testing-only apps are exempt from the Data safety form (PR #120).
- **Open:**
  - whether Play enforces the in-app links for an internal-testing-only release (the help pages don't say);
  - trader status under the EU Digital Services Act (Play's trader declaration makes the address and phone public).

### Business contact information
- **Verified:**
  - The domain resolves and accepts mail through Google (MX).
  - The address and email are the same in the B5 draft, the runbook and S-029.
- **Open:**
  - **Contact:** a test mail to contact@mwsoftworks.com with a reply, the phone number or second channel, and the confirmation of the business registration.
  - **Developer name:** the developer name on the Play listing must match the deletion page.

## 6. Legal-review checklist

For the reviewer. Each item names the draft text it concerns.

**Privacy policy:**
1. Legal bases: Art. 6(1)(b) for the account and household data; Art. 6(1)(f) for the provider logs, crash reports (device details without consent), the website logs and the support correspondence.
2. **Supabase:** processor role, DPA in force, transfer basis for US metadata, and the wording "some service and account metadata may be processed outside the EU".
3. **Resend:** processor role, DPA (accepted or countersigned), storage location of logs, transfer basis, and the 30-day statement.
4. **Sentry:** DPF certification of Functional Software, Inc.; the DPA; the 90-day statement and the 2026-12-13 recheck.
5. **Google Workspace** as processor for the support mailbox: contracting entity, DPA, transfer basis.
6. **Google Play tester list:** the roles of the operator and Google, the legal basis, and whether this needs its own notice before testers send their Google account email.
7. **Support correspondence:** 90 days after closure (OD-B4), and any statutory retention that could apply (for example commercial or tax rules, probably not for a free beta).
8. **Completeness of the remaining-records list** on the deletion page, and how to word the `auth.flow_state` placeholder before step 11 settles it.

**Impressum:**

9. The form of the name for a Kleingewerbe: "Michael Würthner" with the business name "MW Software Solutions". Is the business name allowed without a register entry, and in this order?
10. Whether a phone number is needed, or another second fast channel is enough.
11. The VAT ID or business identification number (Wirtschafts-ID): what to state when none has been issued.
12. Whether a statement on consumer dispute resolution (VSBG) is needed or advisable. The draft has it as optional, because § 36 VSBG exempts businesses with up to 10 employees.
13. Placement: one Impressum on the website, linked from the Play listing (website field), is that enough for the Play Store presence?

**Play and DSA:**

14. Trader status under the DSA for a free app run by a Kleingewerbe, and the consequence of making the address and phone public.
15. Whether the beta needs terms of use for testers, or whether the tester pack (B9) and the privacy policy are enough.

**Publication:**

16. Whether publishing the home address is acceptable to the owner, and the alternatives (for example a business address service). This is the owner's decision, informed by the review.
17. **Cloudflare (Pages)** as processor for the website's request logs, chosen on 2026-11-30: whether its DPA applies under the self-serve terms, how long it keeps the logs, and the transfer basis. Also, whether "no cookies" holds with the account's security settings; this is checked on the live site.

## 7. B5 acceptance matrix

B5's acceptance criterion (checklist): "Published URL or in-app text: what is collected, where it is stored, retention, deletion on request, the contact". **PASS** means met, with evidence. **PENDING** means drafted, waiting for a decision or review. **BLOCKED** means it cannot proceed until another item is done.

| # | Criterion | Status | Evidence or blocker |
|---|---|---|---|
| 1 | What is collected: app data | PASS (content) | The draft matches migrations 00001–00004 and the on-device storage |
| 2 | What is collected: crash reports | PASS (content) | Field-by-field payload read, 2026-11-29 (CRASH-PHONE) |
| 3 | What is collected: website, support mail, Play tester list | PASS (risk accepted) | Published 2026-11-30; owner-approved wording; legal review deferred by the owner's risk acceptance |
| 4 | Where stored: Supabase Frankfurt | PASS | FV-A1, 2026-11-21 |
| 5 | Where stored: Sentry EU | PASS | Organization region and project settings read back, 2026-11-29 |
| 6 | Where stored: Resend | PASS (risk accepted) | Published: stored in the USA (Plus Five Five, Inc.), DPF and SCCs, from Resend's DPA and GDPR page (2026-11-30) |
| 7 | Where stored: Google Workspace mailbox | PASS (risk accepted) | Published: Google may process in the USA and other countries; SCCs in Google's data processing terms. The contracting Google entity is an owner check in the Admin console |
| 8 | Retention: Supabase logs 1 day, no backups | PASS | Pricing page; FV-A1 |
| 9 | Retention: Sentry up to 90 days | PASS (recheck 2026-12-13) | Billing API; owner acceptance B4 item d |
| 10 | Retention: Resend 30 days | PASS | Published: 30 days (Resend GDPR page); B4 item c met |
| 11 | Retention: support correspondence | PASS (risk accepted) | Published: 90 days after closure, with the legal basis |
| 12 | Retention: `auth.flow_state` | PENDING | Published as "not yet confirmed; we are checking this during the beta"; the observation is step 11 (B4 item b), then the deletion page is updated |
| 13 | Deletion on request: process | PASS | Runbook; hosted rehearsal 2026-11-26 |
| 14 | Deletion on request: web page | PASS | Published: `https://householdkit.app/pantryflow/delete-account` and `/konto-loeschen`, naming MW Softworks as on the Play listing |
| 15 | Contact | PENDING | Owner-confirmed address (S-030); the mailbox round trip (KAN-48) is still to be tested |
| 16 | Impressum | PASS (risk accepted) | Published: name, business name, full address (§ 5 DDG), email and phone; no VAT section until the number is issued. Open: the business registration confirmation |
| 17 | Legal review | RISK ACCEPTED | Owner, 2026-11-30: no legal review for the supervised beta; the review is due before the closed test and any wider release |
| 18 | Published URL | PASS | Live since 2026-11-30: all 9 addresses return 200 on `householdkit.app` and `householdkit-site.pages.dev`, identical to `householdkit-site` main |
| 19 | Supabase Site URL | PASS | Changed by the owner in the dashboard on 2026-11-30; read back from the owner's screenshot of Authentication → URL Configuration: Site URL `https://householdkit.app/pantryflow`, saved; Redirect URLs `pantryflow://auth/callback` and `pantryflowtest://auth/callback`. The app asks for `pantryflow://auth/callback` (`lib/auth.tsx`, `lib/email-confirmation.ts`), so the Site URL is only the fallback. End-to-end check: the sign-up confirmation in step 11 |
| 20 | In-app link to the privacy policy and the deletion page | PASS (code) | PR #122 merged (`bf05617`), Android green; the phone check LEGAL-PHONE is pending with the release candidate |
| 21 | Website: no cookies, analytics or third-party content | PASS | Live check 2026-11-30: no cookies, scripts or outside resources, CSP and other headers present, after Email Address Obfuscation was switched off (section 11) |

**B5 overall, 2026-11-30: published.** Row 19 (Site URL) was closed later that day. Rows 12 and 15 remain: the flow-state sentence follows step 11, and the mailbox round trip is still to be tested. Proposed status: **conditionally accepted** until both are done (owner decides). Original assessment: **Open.** It can move to "ready for publication" once rows 3, 6, 7, 10, 11, 15, 16 and 17 are resolved. It can be met once rows 18 and 14 are done (URL live, pages published). Row 12 may stay a dated placeholder until step 11, if the legal review accepts that.

## 8. Required changes elsewhere

**B9 tester pack** (applied as proposals in the [draft](2026-11-29-beta-tester-pack-draft.md)):
- **Install route:** Google Play internal testing; the tester sends the email of their Google account, and receives the opt-in link.
- **Security warning:** installing through Play should not trigger sideload warnings. If any warning appears, the tester doesn't dismiss it, takes a screenshot and tells us (as in the testing guide since #116).
- **Links:** the privacy policy and the deletion page, replacing `[link or attachment]`.
- **Minimum Android version:** Android 7.0, from the release build's `minSdk` 24 (build record).
- **"Your data":** the Google account email for the tester list.

**B8:** no change. Feedback stays at contact@mwsoftworks.com. The privacy policy now covers that correspondence.

**Play Console and the critical path** (applied as notes in the [checklist](2026-11-21-beta-entry-checklist.md)):
- **Step 10:**
  - store listing: the privacy-policy URL; the website field pointing to the Impressum;
  - App content: the privacy policy;
  - the internal-testing tester list (testers' Google account emails);
  - the developer name as shown on the listing, which the deletion page must match.
- **Before the closed test:**
  - the deletion URL in the Data safety form;
  - the in-app links;
  - the trader declaration.
- **Step 8, the release candidate:** the in-app links must be in the build. If the owner wants them for the internal test, the release candidate needs them, because Play can't add them later.

## 9. Owner decisions

1. **Domain and hosting: decided on 2026-11-30.** `householdkit.app` on Cloudflare Pages, with separate English and German pages.
2. **Website repository, stack and feedback (KAN-71): decided on 2026-11-30.**
   - the repository is `householdkit-site`, public;
   - plain HTML;
   - "Send feedback" in Settings is deferred, so the B8 email is the beta's feedback channel.
   
   Creating the repository was approved by the owner on 2026-11-30. The Pages project, the domain connection and the deployment remain separate steps, each needing its own authorization.
3. **Impressum facts (owner, 2026-11-30):**
   - **Phone:** +49 177 6580558, now in the Impressum draft.
   - **VAT ID:** applied for, not issued yet. Until it is issued, the VAT section is left out, then the number is added.
   - **Address:** the owner wants the home address published only if it's mandatory, otherwise only postcode and town. **It is mandatory:** § 5 DDG requires a full postal address where legal documents can be served, and postcode and town alone don't meet that (see section 5). The alternative is a serviceable business address (an address service, at a cost), which the owner can choose instead. The address has been public in this repository's B5 draft since 2026-11-21.
   - **Open:** the confirmation of the business registration.
4. **In-app links: decided by the owner on 2026-11-30.** "Privacy policy" and "Delete account" links in Settings (EN/DE) go into the release candidate. They point to the `householdkit.app` URLs, so the pages must be live before the release candidate is tested. This is an app change, done in its own PR.
5. **Developer name** on the Play listing.
6. **Support-correspondence retention:** confirm 90 days for the legal review.
7. **Who does the legal review: open.** The owner doesn't know yet (2026-11-30). Options, none verified for cost or availability:
   - the IHK for the owner's district (IHK Schwarzwald-Baar-Heuberg), whose members can get a first consultation and its Impressum guidance;
   - a fixed-price check by a lawyer specializing in IT law;
   - the owner accepts the residual risk for the supervised beta with a small invited group and has the review done before the closed test. That is a documented risk acceptance, not a review.
8. **Vendor checks only the owner can do:** the Supabase DPA status in the dashboard, the Resend region and DPA in the Resend dashboard, and the Google Workspace data-processing terms in the admin console (answered 2026-12-12: the Cloud Data Processing Addendum is accepted).

**Not done and not authorized:** changing the Supabase Site URL, Play Console entries. The owner authorized merging this record's PR (#121), creating `householdkit-site`, the Cloudflare setup and the publication on 2026-11-30 (section 11).

## 10. Jira mapping (KAN-48, KAN-71, KAN-72)

**KAN-48 acceptance criteria:**

| Criterion | State | Where |
|---|---|---|
| A decision brief confirms or rejects the stack, repository, hosting costs and feedback mechanism before implementation | **Decided (owner, 2026-11-30).** Plain HTML; the public repository `householdkit-site`; Cloudflare Pages on `householdkit.app` at no cost (free plan); feedback through the B8 email, with "Send feedback" in Settings deferred | Section 3; section 9 item 2 |
| The required content has an owner and a review status, with URLs usable before public release | **Drafted.** Owner review and legal review pending; the reviewer isn't named yet. URLs proposed | Sections 2, 4, 6 |
| The external deletion request route is genuine, secure and testable, not a broken mailto or an empty form | **Designed.** The route is an email to the monitored mailbox, confirmed with the registered address before deletion (runbook), with the hosted deletion rehearsed on 2026-11-26. **Not yet tested:** the round trip (a fixture account sends the request, gets the confirmation, and is deleted). That involves a hosted deletion and needs its own authorization | Section 5; matrix rows 13–15 |
| Settings distinguishes feedback types, if "Send feedback" is approved | **Not applicable for now.** Deferred by the owner on 2026-11-30; KAN-73 stays in Backlog as explicitly deferred | — |
| No DNS, SMTP, infrastructure, account or hosting change until authorized | **Met.** None made | — |

**KAN-71 (architecture, repository, feedback scope):**
- **Comparison with the budget and the existing domain and mail setup:** done (section 3).
- **Hosting, repository, stack and feedback channel:** all chosen by the owner on 2026-11-30: Cloudflare Pages on `householdkit.app`, the public repository `householdkit-site`, plain HTML, and the B8 email, with "Send feedback" deferred. **KAN-71's acceptance criteria are met by these decisions.** With the owner's approval, the decisions were posted as KAN-71 comment 10083, and KAN-71 was moved to **Fertig** on 2026-11-30. KAN-73 got comment 10084 (deferred, status unchanged).
- **Essential public information:**
  - the Impressum;
  - the privacy policy (EN/DE);
  - the account-deletion page (EN/DE);
  - a minimal HouseholdKit start page and a PantryFlow page.
- **Optional, later:**
  - FAQ;
  - beta and release-note pages;
  - marketing;
  - "Send feedback" in Settings;
  - the company website on `mwsoftworks.com`.

**KAN-72 (content and the deletion request path):**
- **Build in the independent repository:** `householdkit-site`, once it is created (a separate authorization). The drafts here move there.
- **Content matches the app's collection and retention:** drafted from verified sources (section 5). Review ownership pending.
- **Verify the public URLs, accessibility and routing before release:** pending deployment.
  - **Draft-level checks done:** links and anchors resolve, there are no external resources, the pages use `lang` attributes and semantic headings, keyboard focus is visible, and the pages render at phone width.
  - **After deployment:** a formal accessibility check and the request round trip.

## 11. Publication (2026-11-30)

**Where:** `https://householdkit.app`, on Cloudflare Pages (project `householdkit-site`, production branch `main`), from the public repository [`Micha0371/householdkit-site`](https://github.com/Micha0371/householdkit-site). The pages there are the published text; this repository no longer keeps copies (see [`b5-website/`](b5-website/)).

**How it got there** (each step approved by the owner on 2026-11-30):
1. `householdkit-site` created, public; the reviewed drafts from #121 copied unchanged (site PR #1), with security headers (`_headers`) and the link checker.
2. Cloudflare Pages project and the `householdkit.app` domain set up by the owner in the dashboard. Public DNS afterwards: only the apex A/AAAA records were added; the `auth.householdkit.app` email records are unchanged.
3. **Found on the first check:** Cloudflare's **Email Address Obfuscation**, on by default, rewrote every email address and injected a script, which the site's security policy blocks. Visitors saw "[email protected]", including on the Impressum and the deletion page. The owner switched it off; it must stay off.
4. Final wording for the placeholders, approved by the owner (site PR #2). It corrected Resend's storage to the USA.
5. Developer name **MW Softworks**, as on the Google Play listing (site PR #3).
6. Publication: date 30 November 2026, draft markers and `noindex` removed, the checker switched to published mode (site PR #4, `ee4b5c9`).

**Verified live, 2026-11-30:**
- all 9 addresses return 200 on both domains, in the right language, identical to `householdkit-site` main;
- no cookies, scripts or outside resources; the content security policy, `Referrer-Policy` and `nosniff` headers present;
- no draft marker left on any page.

**Owner's risk acceptance (2026-11-30):** the supervised beta runs without a legal review of B5. It covers the open legal-review items of section 6, including the 90-day support retention (a B4 condition). The legal review is due **before Google Play's closed test**, and before any wider beta or public release.

**Still open:**
- the flow-state sentence on the deletion page, after the step-11 observation;
- the mailbox round trip (KAN-48);
- the business registration confirmation (Impressum);
- owner checks: the Google Workspace contracting entity; whether Cloudflare's DPA covers the free plan; the Supabase DPA status;
- naming: the Play developer name is "MW Softworks", the business name "MW Software Solutions". If MW Softworks is a trading name, the Impressum could mention it.
