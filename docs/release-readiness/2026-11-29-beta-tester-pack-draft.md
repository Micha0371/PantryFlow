# PantryFlow supervised beta — tester pack (draft, beta lines B8 and B9)

**Status:** draft, 2026-11-29. Not sent to anyone. It turns the [B9 proposals](2026-11-21-beta-entry-checklist.md#proposals-for-b9-owner-to-confirm-or-change-at-sign-off) into the text testers would receive, and names the feedback channel (B8). Before use it needs:
- the **owner's confirmation** of every item marked *proposed*, and of the placeholders `[…]`;
- the **crash-reporting configuration** actually integrated and verified under KAN-104 (the owner selected Sentry with EU storage on 2026-11-29; the paragraph "Crash reports" describes that selection and is checked against the real configuration before use);
- the **B10/B11 decisions** (how the app is installed, and what a security warning means). The channel was decided on 2026-11-30 (Google Play internal testing); the install section is proposed accordingly;
- the **published privacy policy and deletion page** (B5; drafts in [`b5-website/`](b5-website/)), whose URLs replace the placeholders;
- consistency with the **privacy notice (B5)**, which stays subject to legal review; this pack does not replace it;
- a **German version**, translated once the English content is confirmed, so it is reviewed only once.

**Not in scope:** no new feature, form or tool. Feedback uses the existing support contact (B8 allows that: "KAN-73 or the support contact").

---

## Welcome

Thank you for testing PantryFlow, a household pantry and shopping-list app. This is a **supervised test version** for a small group of invited people. Things will break, change or disappear; that is what the test is for.

**Who can take part** *(proposed)*
- Adults invited personally by Michael Würthner, with an Android phone (Android 7.0 or newer; *proposed 2026-11-30, from the release build's minimum SDK 24*).
- A small group: `[number]` testers.
- Before installing, you read this pack and the privacy policy (`[privacy policy URL, after publication]`) and agree to both.

## Installing

*Proposed 2026-11-30, after the owner chose Google Play internal testing (B11):*

1. Send us the email address of the **Google account** you use for Google Play. We add it to the test's tester list; we use it only for that (see the privacy policy).
2. You receive a link. Open it on your phone, accept the invitation, and install PantryFlow from Google Play.
3. Updates arrive through Google Play like any other app.

**If a security warning appears** (from Google Play Protect or an antivirus app): don't dismiss it and don't uninstall the app yet. Take a screenshot of the whole warning, then email it to us. We check it before anyone continues.

## What to try

- Create an account. **Your password needs at least 15 characters.** Spaces are allowed, so a short sentence works well.
- Confirm your email address with the link you receive.
- Add items to your pantry, change their status (in stock, low, out), edit and delete them.
- Use the shopping list: add, tick off, untick, rename and remove entries; add low or empty pantry items to it.
- Switch the language between English and German in Settings.
- If you use larger text or display sizes, or a screen reader such as TalkBack, please tell us how it works for you.

**Please don't put sensitive personal information into item names.**

## Giving feedback and reporting problems (B8)

Email **contact@mwsoftworks.com** with the subject starting **"PantryFlow beta"**. We reply within **3 days**.

Helpful to include:
- what you did, what you expected, and what happened instead;
- the time it happened, and roughly how often;
- your phone model and Android version;
- a screenshot, **after** checking it shows nothing private (other apps' notifications, names, addresses).

Please don't send passwords, and don't forward the confirmation emails or their links.

## Crash reports

When the app crashes or hits an unexpected error, it sends a technical error report to Sentry, the error-reporting service we use. The report contains the error, the app version and technical details about your phone (such as model, Android version, memory, battery and connection type), but not your pantry or shopping items, your email address, your name or an identifier of your account or phone. Reports are stored in the EU (Frankfurt, Germany) and deleted after at most 90 days. Details, including what Sentry stores in the USA, are in the privacy notice.

If something goes wrong, please still tell us by email: a report shows us the error, but not what you were trying to do.

## Your data during the beta

- **Stored:** your email address, your password (only as a secure hash), the name you enter, your language setting, your household, pantry items and shopping list.
- **Where:** Supabase, EU region Frankfurt (Germany). Confirmation emails are sent through Resend. Details, including what is processed outside the EU, are in the privacy notice.
- **Who can see it:** only the operator, Michael Würthner, and only to run the test or to answer your request.
- **No backups.** Deleted data cannot be restored, and data can be lost if the service has a fault. The free hosting plan may pause the service after about a week without activity.
- **Forgotten password or deleting your account:** email contact@mwsoftworks.com from your registered address. We confirm by replying to that address, then delete the account with your profile, household, items and shopping list, and confirm when done. With a forgotten password you can then register again with the same address; your beta data is lost. Some technical records stay for a while; the deletion page (`[deletion page URL, after publication]`) says which and for how long.
- **For the test itself:** the email address of your Google account, on the test's tester list in Google Play.
- **End of the beta:** if the app is not launched afterwards, we delete the tester accounts.

## When we pause the test *(proposed stop criteria)*

We pause the beta and stop new invitations on any of:
- data loss;
- data visible across households;
- a security finding;
- repeated crashes in the same place;
- a reset or deletion request not handled within 3 days.

We tell testers when we pause and when we resume.

## Changes

If the app, this pack or the privacy notice changes in a way that affects you, we tell you before it applies.
