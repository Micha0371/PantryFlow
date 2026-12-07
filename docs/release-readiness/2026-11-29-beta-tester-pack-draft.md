# PantryFlow supervised beta — tester pack (beta lines B8 and B9)

**Status:** confirmed by the owner on 2026-11-30 (English); German version added the same day. Not sent to anyone yet: invitations are critical-path step 12, after sign-off. It turns the [B9 proposals](2026-11-21-beta-entry-checklist.md#proposals-for-b9-owner-to-confirm-or-change-at-sign-off) into the text testers receive, and names the feedback channel (B8).

**Updated 2026-12-01 (owner):** 5 testers; the confirmation link is opened on the phone; the temporary app name in Google Play is mentioned.

**Still open before it is sent:**
- **consistency with the privacy policy** (B5), published on 2026-11-30 and still subject to the legal review before the closed test. This pack doesn't replace it.

**Basis:**
- **Crash reporting:** integrated and verified under KAN-104 (Sentry, EU storage).
- **Install channel:** Google Play internal testing (owner decision 2026-11-30, B11).
- **Privacy policy and deletion page:** published on 2026-11-30.

**Not in scope:** no new feature, form or tool. Feedback uses the existing support contact (B8 allows that: "KAN-73 or the support contact"; the "Send feedback" feature, KAN-73, is deferred).

---

## English

### Welcome

Thank you for testing PantryFlow, a household pantry and shopping-list app. This is a **supervised test version** for a small group of invited people. Things will break, change or disappear; that is what the test is for.

**Who can take part**
- Adults invited personally by Michael Würthner, with an Android phone (Android 7.0 or newer).
- A small group: 5 testers.
- Before installing, you read this pack and the privacy policy (https://householdkit.app/pantryflow/privacy) and agree to both.

### Installing

1. Send us the email address of the **Google account** you use for Google Play. We add it to the test's tester list; we use it only for that (see the privacy policy).
2. You receive a link. Open it on your phone, accept the invitation, and install PantryFlow from Google Play. Until its store listing is finished, Google Play may show the app under a temporary technical name, "com.householdkit.pantryflow (unreviewed)". It is the right app.
3. Updates arrive through Google Play like any other app.

**If a security warning appears** (from Google Play Protect or an antivirus app): don't dismiss it and don't uninstall the app yet. Take a screenshot of the whole warning, then email it to us. We check it before anyone continues.

### What to try

- Create an account. **Your password needs at least 15 characters.** Spaces are allowed, so a short sentence works well.
- Confirm your email address with the link you receive. **Open the link on your phone**, where PantryFlow is installed: it opens the app and signs you in. On a computer the page stays blank; your address is confirmed anyway, so just sign in to the app.
- Add items to your pantry, change their status (In Stock, Low, Out), edit and delete them.
- Use the shopping list: add, tick off, untick, rename and remove entries; add low or empty pantry items to it.
- Switch the language between English and German in Settings.
- If you use larger text or display sizes, or a screen reader such as TalkBack, please tell us how it works for you.

**Please don't put sensitive personal information into item names.**

### Giving feedback and reporting problems

Email **contact@mwsoftworks.com** with the subject starting **"PantryFlow beta"**. We reply within **3 days**.

Helpful to include:
- what you did, what you expected, and what happened instead;
- the time it happened, and roughly how often;
- your phone model and Android version;
- a screenshot, **after** checking it shows nothing private (other apps' notifications, names, addresses).

Please don't send passwords, and don't forward the confirmation emails or their links.

### Crash reports

When the app crashes or hits an unexpected error, it sends a technical error report to Sentry, the error-reporting service we use. The report contains the error, the app version and technical details about your phone (such as model, Android version, memory, battery and connection type), but not your pantry or shopping items, your email address, your name or an identifier of your account or phone. Reports are stored in the EU (Frankfurt, Germany) and deleted after at most 90 days. Details, including what Sentry stores in the USA, are in the privacy policy.

If something goes wrong, please still tell us by email: a report shows us the error, but not what you were trying to do.

### Your data during the beta

- **Stored:** your email address, your password (only as a secure hash), the name you enter, your language setting, your household, pantry items and shopping list.
- **Where:** Supabase, EU region Frankfurt (Germany). Confirmation emails are sent through Resend. Details, including what is processed outside the EU, are in the privacy policy.
- **Who can see it:** only the operator, Michael Würthner, and only to run the test or to answer your request.
- **No backups.** Deleted data cannot be restored, and data can be lost if the service has a fault. The free hosting plan may pause the service after about a week without activity.
- **Forgotten password or deleting your account:** email contact@mwsoftworks.com from your registered address. We confirm by replying to that address, then delete the account with your profile, household, items and shopping list, and confirm when done. With a forgotten password you can then register again with the same address; your beta data is lost. Some technical records remain after account deletion. The account-deletion page (https://householdkit.app/pantryflow/delete-account) explains which records remain and their retention periods where known. The retention period for unredeemed sign-in confirmation records is currently unknown. The app links to it too, in Settings.
- **For the test itself:** the email address of your Google account, on the test's tester list in Google Play.
- **End of the beta:** if the app is not launched afterwards, we delete the tester accounts.

### When we pause the test

We pause the beta and stop new invitations on any of:
- data loss;
- data visible across households;
- a security finding;
- repeated crashes in the same place;
- a reset or deletion request not answered within 3 days (the deletion itself follows the identity check, so the stop criterion counts the answer).

We tell testers when we pause and when we resume.

### Changes

If the app, this pack or the privacy policy changes in a way that affects you, we tell you before it applies.

---

## Deutsch

### Willkommen

Danke, dass du PantryFlow testest, eine App für Vorräte und Einkaufsliste im Haushalt. Das ist eine **begleitete Testversion** für eine kleine Gruppe eingeladener Personen. Dinge werden kaputtgehen, sich ändern oder verschwinden; genau dafür ist der Test da.

**Wer teilnehmen kann**
- Erwachsene, die Michael Würthner persönlich einlädt, mit einem Android-Handy (Android 7.0 oder neuer).
- Eine kleine Gruppe: 5 Tester.
- Vor der Installation liest du dieses Infoblatt und die Datenschutzerklärung (https://householdkit.app/pantryflow/datenschutz) und stimmst beiden zu.

### Installation

1. Schick uns die E-Mail-Adresse des **Google-Kontos**, das du für Google Play nutzt. Wir tragen sie in die Testerliste des Tests ein und nutzen sie nur dafür (siehe Datenschutzerklärung).
2. Du bekommst einen Link. Öffne ihn auf deinem Handy, nimm die Einladung an und installiere PantryFlow über Google Play. Bis der Store-Eintrag fertig ist, zeigt Google Play die App eventuell unter einem vorläufigen technischen Namen an, „com.householdkit.pantryflow (unreviewed)“. Es ist die richtige App.
3. Updates kommen wie bei jeder anderen App über Google Play.

**Falls eine Sicherheitswarnung erscheint** (von Google Play Protect oder einer Antiviren-App): Schließe sie nicht und deinstalliere die App noch nicht. Mach einen Screenshot der ganzen Warnung und schick ihn uns per E-Mail. Wir prüfen sie, bevor es weitergeht.

### Was du ausprobieren kannst

- Leg ein Konto an. **Dein Passwort braucht mindestens 15 Zeichen.** Leerzeichen sind erlaubt, ein kurzer Satz funktioniert also gut.
- Bestätige deine E-Mail-Adresse mit dem Link, den du bekommst. **Öffne den Link auf deinem Handy**, auf dem PantryFlow installiert ist: Er öffnet die App und meldet dich an. Am Computer bleibt die Seite leer; deine Adresse ist trotzdem bestätigt, melde dich dann einfach in der App an.
- Füge Vorräte hinzu, ändere ihren Status (Vorrätig, Knapp, Leer), bearbeite und lösche sie.
- Nutze die Einkaufsliste: Einträge hinzufügen, abhaken, wieder aufnehmen, umbenennen und entfernen; knappe oder leere Vorräte darauf setzen.
- Wechsle in den Einstellungen die Sprache zwischen Deutsch und Englisch.
- Wenn du größere Schrift oder Anzeige nutzt oder einen Screenreader wie TalkBack, sag uns bitte, wie es für dich funktioniert.

**Bitte trage keine sensiblen persönlichen Informationen in Artikelnamen ein.**

### Feedback geben und Probleme melden

Schreib an **contact@mwsoftworks.com**, mit einem Betreff, der mit **„PantryFlow beta“** beginnt. Wir antworten innerhalb von **3 Tagen**.

Hilfreich sind:
- was du gemacht hast, was du erwartet hast und was stattdessen passiert ist;
- wann es passiert ist und ungefähr wie oft;
- dein Handymodell und deine Android-Version;
- ein Screenshot, **nachdem** du geprüft hast, dass er nichts Privates zeigt (Benachrichtigungen anderer Apps, Namen, Adressen).

Bitte schick keine Passwörter und leite die Bestätigungs-E-Mails oder ihre Links nicht weiter.

### Absturzberichte

Wenn die App abstürzt oder auf einen unerwarteten Fehler stößt, sendet sie einen technischen Fehlerbericht an Sentry, den Dienst für Fehlerberichte, den wir nutzen. Der Bericht enthält den Fehler, die App-Version und technische Angaben zu deinem Handy (etwa Modell, Android-Version, Speicher, Akku und Verbindungsart), aber nicht deine Vorräte oder Einkaufsliste, deine E-Mail-Adresse, deinen Namen und keine Kennung deines Kontos oder Handys. Berichte werden in der EU (Frankfurt, Deutschland) gespeichert und nach höchstens 90 Tagen gelöscht. Einzelheiten, auch was Sentry in den USA speichert, stehen in der Datenschutzerklärung.

Wenn etwas schiefgeht, schreib uns bitte trotzdem: Ein Bericht zeigt uns den Fehler, aber nicht, was du gerade tun wolltest.

### Deine Daten während der Beta

- **Gespeichert:** deine E-Mail-Adresse, dein Passwort (nur als sicherer Hash), der Name, den du eingibst, deine Spracheinstellung, dein Haushalt, deine Vorräte und deine Einkaufsliste.
- **Wo:** bei Supabase, EU-Region Frankfurt (Deutschland). Bestätigungs-E-Mails werden über Resend versendet. Einzelheiten, auch was außerhalb der EU verarbeitet wird, stehen in der Datenschutzerklärung.
- **Wer sie sehen kann:** nur der Betreiber, Michael Würthner, und nur, um den Test durchzuführen oder deine Anfrage zu beantworten.
- **Keine Sicherungen.** Gelöschte Daten lassen sich nicht wiederherstellen, und Daten können verloren gehen, wenn der Dienst einen Fehler hat. Der kostenlose Hosting-Tarif kann den Dienst pausieren, wenn er etwa eine Woche nicht genutzt wird.
- **Passwort vergessen oder Konto löschen:** Schreib von deiner registrierten Adresse an contact@mwsoftworks.com. Wir bestätigen per Antwort an diese Adresse, löschen dann das Konto mit deinem Profil, Haushalt, Vorräten und Einkaufsliste und bestätigen, wenn es erledigt ist. Bei einem vergessenen Passwort kannst du dich danach mit derselben Adresse neu registrieren; deine Beta-Daten gehen dabei verloren. Einige technische Aufzeichnungen bleiben nach der Kontolöschung bestehen. Auf der Seite zur Kontolöschung (https://householdkit.app/pantryflow/konto-loeschen) steht, welche Aufzeichnungen verbleiben und welche Aufbewahrungsfristen bekannt sind. Für nicht eingelöste Anmeldebestätigungen ist die Aufbewahrungsdauer derzeit unbekannt. Die App verlinkt sie auch, in den Einstellungen.
- **Für den Test selbst:** die E-Mail-Adresse deines Google-Kontos, in der Testerliste des Tests bei Google Play.
- **Ende der Beta:** Wird die App danach nicht veröffentlicht, löschen wir die Testerkonten.

### Wann wir den Test pausieren

Wir pausieren die Beta und laden niemanden mehr ein, wenn eines davon eintritt:
- Datenverlust;
- Daten, die in einem fremden Haushalt sichtbar sind;
- ein Sicherheitsbefund;
- wiederholte Abstürze an derselben Stelle;
- eine Anfrage zum Zurücksetzen oder Löschen, die nicht innerhalb von 3 Tagen erledigt ist.

Wir sagen den Testern, wann wir pausieren und wann es weitergeht.

### Änderungen

Ändern sich die App, dieses Infoblatt oder die Datenschutzerklärung so, dass es dich betrifft, sagen wir es dir, bevor es gilt.
