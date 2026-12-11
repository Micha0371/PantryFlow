# PantryFlow supervised beta — authoritative EN/DE tester pack

**BR-01-R1, 2026-12-07: conditional draft, not for distribution.** This remains the single tester pack. The owner confirmed earlier EN/DE text on November 30 and additions on December 1; that does not approve this revision. Earlier wording is preserved in Git history. Earlier “not sent” wording and the checklist's invitation record do not establish current participants or completed research.

**Artifact binding:** prepared only for possible qualification of `com.householdkit.pantryflow`, **0.1.3 (5)**, AAB source `7e421614ab51b23dd3f17d1e5741e8c72d761717`, SHA-256 `e8f6de8362cc7b327c1bd0fe11b94ea6c3f2d8b41d71d833e93b464ad201579f`. **Selection remains pending**, expressly confirmed by the owner on December 7. A different artifact requires rebinding and checking the pack. Current-main behavior is not this artifact's behavior.

**Send gate:** complete the [operational decisions and rehearsal](2026-12-07-beta-operational-readiness.md): separate candidate selection/qualification, actual track and approved Play link, live notices, recovery/support routes, three-day support capacity, final participant information and approved private storage/access/actual deletion dates. No dates or private storage were supplied for the new study. Do not send this draft or collect Google-account addresses yet. Internal testing is the recorded strategy, not an independently verified code-5 track.

**Recovery reconciliation:** code 5 contains Forgot password, but hosted delivery and warm/cold-start qualification are not established. The [interim B3/B4 runbook](2026-11-21-interim-reset-deletion-runbook.md) remains the operator authority for the previously approved destructive delete-and-re-register fallback, with verified requester, single-member check and explicit data-loss explanation. This draft neither retires that fallback nor substitutes unqualified recovery; deletion is not an automatic response to forgetting a password. After qualification, revise both languages against exact candidate evidence before sending. Added 2026-12-11: for deletions, the operator authority from the switch (owner decision N4, 2026-12-08: in force from the merge of the guide-fix docs PR) is operator guide section 7 with its identity challenge; see the runbook note above B4.

Prior privacy/support obligations, including the three-day response and up-to-90-day crash-event limit, are not waived. Live pages, provider settings and Console entries need verification. The November 30 supervised-beta risk acceptance does not automatically cover a wider study or closed test. No new telemetry, form or feedback tool.

---

## English — conditional participant copy

### Participation and information

PantryFlow is a supervised Android test of shopping-list and optional pantry functions. You do not need a complete digital inventory. The proposed initial group is up to five invited adults, subject to final owner approval; this is not an open signup.

Before deciding, read the final participant sheet with study dates/tasks, private storage, readers, withdrawal method/cutoff and deletion dates, plus the [privacy notice](https://householdkit.app/pantryflow/privacy). Participation is voluntary and unpaid. You may skip tasks/questions, stop, and decline optional screenshots/follow-up. No purchase is required. Participation agreement is separate from the privacy notice and does not authorize unspecified processing.

We propose written observation and voluntary feedback, without audio/video or passive behavioral analytics. Use pretend groceries for observed tasks; do not enter sensitive household information, receipts, medical or financial records. Keep passwords and email links private. Synthetic groceries do not make an account anonymous.

### Installation and account

1. Only after receiving final information and choosing participation, provide the Google-account email needed for the owner-approved Play tester list. It is separate from coded observation notes.
2. Use only the approved Google Play opt-in/install link for the confirmed track. No APK by email or download site. A temporary technical store name alone does not establish identity; ask support if uncertain.
3. If this artifact is selected, verify **0.1.3, version code 5**, package `com.householdkit.pantryflow`, in Android app information or with owner assistance. Android 7.0 is the recorded minimum, not a pass for every device. If another version arrives, stop and contact support; do not downgrade or clear existing data. Record updates before continuing so the owner can check the instructions still apply.
4. Create an account with at least **15 characters** in the password; spaces are allowed. Open the confirmation email on the phone with PantryFlow installed. If the app does not open or confirmation/sign-in fails, contact support. Do not forward links, repeatedly request emails, or assume a blank browser page means success.

If Play Protect or antivirus warns, **stop and contact support; do not bypass the warning or trust the app in advance**. Preserve detection details if safe. Send a screenshot only after checking for private information, otherwise describe the warning. Wait for investigation before continuing.

### Tasks and limitations

First add three pretend shopping entries with an empty pantry, check one, reopen it, then close/reopen the app. We observe first without coaching; guided technical checks happen separately. If you choose pantry tracking, add pretend items, change In Stock / Low / Out, edit/remove them and use delivered shopping/reconciliation controls. Assigned technical tasks are not treated as voluntary inventory adoption. Try EN/DE in Settings and tell us about difficulties with large text, display size, keyboard or TalkBack.

No delivered household invitation/sharing-management workflow, multiple named-list workflow, predictive replenishment or structured price assistance is promised for this artifact. **No durable offline shopping synchronization is promised.** If the connection fails or a save is uncertain, read the message and wait for confirmation/refresh; do not repeatedly add the same item. Report missing/duplicate data. A checked row is not a verified historical purchase record.

### Recovery, deletion and support

For code 5, **contact support first if you cannot sign in**: recovery has not been qualified for this study. Do not delete/re-register yourself or assume a reset email works. The existing supervised-beta fallback may require owner deletion after verification and explanation of irreversible pantry/shopping-data loss, followed by re-registration only after your explicit confirmation under that process. Forgetting a password does not automatically delete data.

For account deletion use the [deletion information](https://householdkit.app/pantryflow/delete-account) or **contact@mwsoftworks.com**. The Settings deletion-information link is a request route, not a promise of immediate self-service deletion. The operator verifies control through the registered email before acting. Not all technical/provider/support records disappear with an account; the final notice explains retained classes and known periods/limits. The pending in-app deletion mechanism is not offered as available.

For feedback use the same address, subject **“PantryFlow beta”**. Our existing response commitment is **three days**; this round opens only after the owner confirms monitoring and capacity. Include app version, phone/Android version, action, expected/actual result and whether you could continue. Screenshots are optional and redacted. Do not send passwords, recovery/confirmation links or full account IDs. A crash report does not replace your description.

### Data, withdrawal and changes

Account/profile/language/household and entered items are processed through Supabase; confirmation email through Resend. The recorded app-data location is Frankfurt. Provider/account/mail processing can extend outside the EU as the final notice explains. Operator: Michael Würthner. Service providers also process data; operator access does not mean no provider receives it. This beta is not a backup; deleted data may not be recoverable and service interruptions can occur.

The recorded Sentry integration sends technical crash/unexpected-error reports, not a behavioral research feed. It is configured to exclude personal identifiers and grocery contents, screenshots, replay and tracing; technical device/app details may be included. The recorded crash-event limit is **up to 90 days**, EU event storage; provider operational metadata has separate rules. These obligations/settings need candidate verification before issue, including the planned December 13 retention recheck. This does not mean all data stays in the EU or disappears on account deletion.

Contacts/scheduling, optional coded observations and support cases have separate purposes and storage/retention rules. The final sheet gives actual dates and named readers before collection. Contact **contact@mwsoftworks.com** to stop or request withdrawal; the sheet explains its cutoff and locating coded notes. After irreversible anonymization they cannot be linked back. Stopping research does not automatically delete the app account, support mail, Play membership or technical logs; account deletion can be requested separately. We explain material app/information/privacy changes before they apply.

The existing commitment to delete tester accounts if the app is not launched after the beta remains. The final arrangements must identify when and how this is carried out. The historical hosting record has no managed backups; current backup/hosting settings must be confirmed before issue. Neither that account-deletion commitment nor research withdrawal promises removal of every provider or technical record.

### Pause and escalation

Stop and contact support for data loss, another household's data, security warnings/findings or repeated crashes. We pause the round and new invitations on those conditions, or if a reset or deletion request is not answered within three days. Deletion itself follows identity verification; this pause threshold counts the answer, not completed deletion. The owner records the issue, informs affected testers and decides when it is safe to resume. Confusion/feature requests are recorded separately and authorize no new functionality.

---

## Deutsch — bedingter Teilnehmertext

### Teilnahme und Informationen

PantryFlow ist ein begleiteter Android-Test der Einkaufsliste und optionaler Vorratsfunktionen. Du musst keinen vollständigen digitalen Vorrat pflegen. Vorgeschlagen sind zunächst höchstens fünf eingeladene Erwachsene, vorbehaltlich der endgültigen Freigabe. Dies ist keine offene Anmeldung.

Lies vorher das endgültige Teilnehmerblatt mit Terminen/Aufgaben, privatem Speicherort, Zugriffsberechtigten, Widerrufsweg/-frist und Löschdaten sowie die [Datenschutzerklärung](https://householdkit.app/pantryflow/datenschutz). Die Teilnahme ist freiwillig und unbezahlt. Du kannst Aufgaben/Fragen auslassen, aufhören und freiwillige Bildschirmfotos/weitere Kontakte ablehnen. Kein Kauf ist erforderlich. Die Teilnahmezustimmung ist von der Datenschutzerklärung getrennt und erlaubt keine unbeschriebene Verarbeitung.

Vorgesehen sind schriftliche Beobachtung und freiwilliges Feedback, ohne Ton-/Videoaufnahmen oder passive Verhaltensanalyse. Nutze erfundene Lebensmittel bei beobachteten Aufgaben, keine sensiblen Haushalts-, Beleg-, Gesundheits- oder Finanzdaten. Passwörter und E-Mail-Links bleiben privat. Erfundenes macht dein Konto nicht anonym.

### Installation und Konto

1. Gib die Google-Konto-Adresse für die freigegebene Play-Testerliste erst nach Erhalt der endgültigen Informationen und deiner Teilnahmeentscheidung an. Sie wird getrennt von codierten Beobachtungen behandelt.
2. Nutze nur den bestätigten Google-Play-Teilnahme-/Installationslink für den freigegebenen Kanal. Keine APK aus E-Mail oder Downloadseite. Ein vorläufiger technischer Store-Name allein beweist die Identität nicht; frage bei Unsicherheit nach.
3. Falls dieses Artefakt ausgewählt wird, prüfe **0.1.3, Versionscode 5**, Paket `com.householdkit.pantryflow`, in den Android-App-Informationen oder gemeinsam mit dem Betreiber. Android 7.0 ist die dokumentierte Mindestversion, keine Bestätigung für jedes Gerät. Bei einer anderen Version anhalten und nachfragen; kein Downgrade oder Löschen vorhandener Daten. Updates vor der Fortsetzung festhalten, damit der Betreiber die Anleitung prüfen kann.
4. Verwende mindestens **15 Zeichen** im Passwort; Leerzeichen sind erlaubt. Öffne die Bestätigungs-E-Mail auf dem Handy mit PantryFlow. Öffnet sich die App nicht oder scheitert die Bestätigung/Anmeldung, kontaktiere den Support. Keine Links weiterleiten, nicht wiederholt E-Mails anfordern und eine leere Browserseite nicht als Erfolg deuten.

Bei einer Warnung von Play Protect oder Antivirus: **anhalten und den Support kontaktieren; die Warnung nicht umgehen und die App nicht vorab als vertrauenswürdig einstufen**. Erkennungsdetails aufbewahren, soweit sicher. Bilder nur nach Prüfung auf private Angaben schicken, sonst die Warnung beschreiben. Vor der Fortsetzung die Untersuchung abwarten.

### Aufgaben und Grenzen

Füge zuerst drei erfundene Einkaufsartikel bei leerem Vorrat hinzu, hake einen ab, nimm ihn wieder auf und öffne die App erneut. Zuerst beobachten wir ohne Anleitung; geführte technische Prüfungen folgen getrennt. Wenn du Vorräte nutzen möchtest, lege erfundene Artikel an, ändere Vorrätig / Knapp / Leer, bearbeite/entferne sie und nutze vorhandene Einkaufs-/Abgleichfunktionen. Zugewiesene technische Aufgaben gelten nicht als freiwillige Vorratsnutzung. Probiere DE/EN in den Einstellungen; melde Probleme mit großer Schrift, Anzeigegröße, Tastatur oder TalkBack.

Für dieses Artefakt werden keine bereitgestellte Haushaltseinladung/-verwaltung, mehrere benannte Listen, vorausschauende Nachkaufempfehlungen oder strukturierte Preisassistenz zugesagt. **Eine dauerhafte Offline-Synchronisierung der Einkaufsliste wird nicht zugesagt.** Bei Verbindungsfehlern oder unklarem Speichern lies die Meldung und warte auf Bestätigung/Aktualisierung; füge denselben Artikel nicht wiederholt hinzu. Melde fehlende/doppelte Daten. Ein abgehakter Eintrag ist kein bestätigter historischer Kaufdatensatz.

### Wiederherstellung, Löschung und Support

Für Code 5 gilt: **Bei Anmeldeproblemen zuerst den Support kontaktieren.** Die Wiederherstellung ist für diese Studie nicht qualifiziert. Lösche/registriere dich nicht selbst neu und verlasse dich nicht auf eine funktionierende Reset-E-Mail. Beim bestehenden Übergangsverfahren kann der Betreiber nach Identitätsprüfung und Erklärung des unwiderruflichen Vorrats-/Einkaufsdatenverlusts das Konto löschen. Eine Neuregistrierung folgt nur nach deiner ausdrücklichen Bestätigung nach diesem Verfahren. Ein vergessenes Passwort löst keine automatische Löschung aus.

Für eine Kontolöschung nutze die [Löschinformationen](https://householdkit.app/pantryflow/konto-loeschen) oder **contact@mwsoftworks.com**. Der Link in den Einstellungen ist ein Anfrageweg und verspricht keine sofortige Selbstbedienungslöschung. Vor der Ausführung wird die Kontrolle über die registrierte E-Mail-Adresse geprüft. Nicht alle technischen, Anbieter- oder Supportaufzeichnungen verschwinden mit dem Konto; die endgültigen Informationen nennen Klassen und bekannte Fristen/Grenzen. Der noch nicht aktivierte In-App-Löschmechanismus wird nicht als verfügbar angeboten.

Feedback geht an dieselbe Adresse, Betreff **„PantryFlow beta“**. Unsere bestehende Antwortzusage beträgt **drei Tage**; diese Runde beginnt erst nach Bestätigung von Überwachung und Kapazität. Nenne App-Version, Handy/Android-Version, Aktion, erwartetes/tatsächliches Ergebnis und ob du fortfahren konntest. Bildschirmfotos sind freiwillig und bereinigt. Keine Passwörter, Bestätigungs-/Reset-Links oder vollständigen Konto-IDs senden. Ein Crash-Bericht ersetzt deine Beschreibung nicht.

### Daten, Widerruf und Änderungen

Konto, Profil, Sprache, Haushalt und eingegebene Artikel werden über Supabase verarbeitet; Bestätigungs-E-Mails über Resend. Dokumentierter Standort der App-Daten ist Frankfurt. Anbieter-, Konto- und E-Mail-Verarbeitung kann laut endgültiger Erklärung außerhalb der EU stattfinden. Betreiber: Michael Würthner. Auch Dienstleister verarbeiten Daten; Betreiberzugriff bedeutet nicht, dass kein Dienstleister Daten erhält. Die Beta ist keine Sicherung: Gelöschtes ist möglicherweise nicht wiederherstellbar, Ausfälle sind möglich.

Die dokumentierte Sentry-Einbindung sendet technische Absturz-/unerwartete Fehlerberichte, keine Verhaltensdaten für die Forschung. Sie ist so konfiguriert, dass persönliche Kennungen und Einkaufsinhalte, Bildschirmfotos, Replay und Tracing ausgeschlossen werden; technische Geräte-/App-Angaben können enthalten sein. Dokumentiert sind **höchstens 90 Tage** für Crash-Ereignisse und EU-Ereignisspeicherung; betriebliche Metadaten unterliegen eigenen Regeln. Diese Pflichten/Einstellungen müssen vor Ausgabe für den Kandidaten bestätigt werden, einschließlich der vorgesehenen Fristenprüfung am 13. Dezember. Das bedeutet weder, dass alle Daten in der EU bleiben, noch, dass alle Aufzeichnungen mit dem Konto gelöscht werden.

Kontakt-/Termindaten, freiwillige codierte Beobachtungen und Supportfälle haben unterschiedliche Zwecke sowie Speicher-/Löschregeln. Das endgültige Blatt nennt vor der Erhebung konkrete Daten und Zugriffsberechtigte. Zum Abbruch/Widerruf schreibe an **contact@mwsoftworks.com**; das Blatt erklärt Frist und Zuordnung der Notizen. Nach unumkehrbarer Anonymisierung ist keine Zuordnung mehr möglich. Ein Forschungsabbruch löscht nicht automatisch App-Konto, Supportmails, Play-Mitgliedschaft oder technische Logs; eine Kontolöschung kann getrennt beantragt werden. Wesentliche Änderungen an App, Informationen und Datenschutz werden vorher erklärt.

Die bestehende Zusage bleibt: Wird die App nach der Beta nicht veröffentlicht, werden die Testerkonten gelöscht. Die endgültige Regelung muss Zeitpunkt und Durchführung nennen. Historisch sind keine verwalteten Sicherungen dokumentiert; aktuelle Sicherungs-/Hostingeinstellungen sind vor Ausgabe zu bestätigen. Weder diese Kontolöschung noch ein Forschungswiderruf versprechen das Entfernen jeder Anbieter- oder technischen Aufzeichnung.

### Pause und Eskalation

Bei Datenverlust, fremden Haushaltsdaten, Sicherheitswarnungen/-befunden oder wiederholten Abstürzen: anhalten und den Support kontaktieren. Wir pausieren die Runde und weitere Einladungen bei diesen Bedingungen oder wenn eine Reset- oder Löschanfrage nicht innerhalb von drei Tagen beantwortet wird. Die Löschung selbst folgt der Identitätsprüfung; diese Pausenschwelle zählt die Antwort, nicht die abgeschlossene Löschung. Der Betreiber dokumentiert den Fall, informiert Betroffene und entscheidet über eine sichere Fortsetzung. Unklarheiten/Funktionswünsche werden getrennt erfasst und erlauben keine neue Funktion.
