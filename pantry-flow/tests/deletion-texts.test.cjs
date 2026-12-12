// DRAFT texts of package I-b / KAN-58 (in-app account deletion): pinned verbatim, EN and DE, as the password-recovery texts are. The screen
// tests echo the catalogue, so a reworded text fails only here. Pending owner approval in the PR; a change to an approved text edits this file.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./helpers.cjs');

const { en } = load('lib/i18n/en.ts');
const { de } = load('lib/i18n/de.ts');
const DRAFT = {
  settings_delete_in_app: [
    "Delete account in the app",
    "Konto in der App löschen",
  ],
  deletion_title: [
    "Delete account",
    "Konto löschen",
  ],
  deletion_disclosure_what: [
    "This permanently deletes your account, your household, and your pantry and shopping lists. This cannot be undone.",
    "Damit werden dein Konto, dein Haushalt sowie deine Vorrats- und Einkaufslisten dauerhaft gelöscht. Das lässt sich nicht rückgängig machen.",
  ],
  deletion_disclosure_devices: [
    "Other devices where you are signed in lose access within an hour. They keep any offline copy until they reconnect.",
    "Andere Geräte, auf denen du angemeldet bist, verlieren innerhalb einer Stunde den Zugriff. Eine Offline-Kopie bleibt dort erhalten, bis sie wieder online sind.",
  ],
  deletion_disclosure_records: [
    "Technical logs and support records may be kept for a limited time after deletion.",
    "Technische Protokolle und Support-Unterlagen können nach der Löschung noch für begrenzte Zeit aufbewahrt werden.",
  ],
  deletion_password_label: [
    "Enter your password to confirm",
    "Passwort zur Bestätigung eingeben",
  ],
  deletion_password_required: [
    "Enter your password.",
    "Gib dein Passwort ein.",
  ],
  deletion_submit: [
    "Delete account",
    "Konto löschen",
  ],
  deletion_in_progress: [
    "Deleting your account. Please wait.",
    "Dein Konto wird gelöscht. Bitte warte.",
  ],
  deletion_err_password: [
    "The password is incorrect. Nothing was deleted.",
    "Das Passwort ist falsch. Es wurde nichts gelöscht.",
  ],
  deletion_err_sign_in: [
    "We couldn't check your password. Nothing was deleted. Check your connection and try again.",
    "Wir konnten dein Passwort nicht prüfen. Es wurde nichts gelöscht. Prüfe deine Verbindung und versuche es erneut.",
  ],
  deletion_err_ticket: [
    "We couldn't start the deletion. Nothing was deleted. Check your connection and try again.",
    "Wir konnten die Löschung nicht starten. Es wurde nichts gelöscht. Prüfe deine Verbindung und versuche es erneut.",
  ],
  deletion_err_marker: [
    "We couldn't prepare the deletion on this device, so nothing was sent. Try again.",
    "Wir konnten die Löschung auf diesem Gerät nicht vorbereiten, daher wurde nichts gesendet. Versuche es erneut.",
  ],
  deletion_rejected_password: [
    "Please enter your password again.",
    "Bitte gib dein Passwort noch einmal ein.",
  ],
  deletion_rejected_in_progress: [
    "A deletion is already in progress. Try again in a few minutes.",
    "Eine Löschung läuft bereits. Versuche es in ein paar Minuten erneut.",
  ],
  deletion_rejected_rate_limited: [
    "Too many attempts. Try again later.",
    "Zu viele Versuche. Versuche es später erneut.",
  ],
  deletion_rejected_ineligible: [
    "This account can't be deleted in the app. Contact support.",
    "Dieses Konto kann nicht in der App gelöscht werden. Wende dich an den Support.",
  ],
  deletion_rejected_not_deleted: [
    "Nothing was deleted. Try again later.",
    "Es wurde nichts gelöscht. Versuche es später erneut.",
  ],
  deletion_rejected_try_later: [
    "Account deletion isn't available right now. Try again later.",
    "Die Kontolöschung ist im Moment nicht verfügbar. Versuche es später erneut.",
  ],
  deletion_not_deleted: [
    "Your account was not deleted.",
    "Dein Konto wurde nicht gelöscht.",
  ],
  deletion_not_available_reconcile: [
    "We first need to check an earlier deletion. Use Check again.",
    "Zuerst müssen wir eine frühere Löschung prüfen. Tippe auf Erneut prüfen.",
  ],
  deletion_not_available_busy: [
    "A deletion is already running.",
    "Eine Löschung läuft bereits.",
  ],
  deletion_unknown: [
    "We couldn't confirm whether your account was deleted.",
    "Wir konnten nicht bestätigen, ob dein Konto gelöscht wurde.",
  ],
  deletion_unknown_support: [
    "If this doesn't clear up, contact support:",
    "Wenn sich das nicht klärt, wende dich an den Support:",
  ],
  deletion_check_again: [
    "Check again",
    "Erneut prüfen",
  ],
  deletion_checking: [
    "Checking…",
    "Wird geprüft …",
  ],
  deletion_try_again: [
    "Try again",
    "Erneut versuchen",
  ],
  deletion_back: [
    "Back to settings",
    "Zurück zu den Einstellungen",
  ],
  deletion_done_title: [
    "Your account was deleted",
    "Dein Konto wurde gelöscht",
  ],
  deletion_done_body: [
    "Your account, household and lists were deleted, and this device was signed out.",
    "Dein Konto, dein Haushalt und deine Listen wurden gelöscht, und dieses Gerät wurde abgemeldet.",
  ],
  deletion_done_continue: [
    "Go to sign in",
    "Zur Anmeldung",
  ],
};

test('every draft deletion text is in the catalogues, word for word', () => {
  for (const [key, [english, german]] of Object.entries(DRAFT)) {
    assert.equal(en[key], english, `en.${key}`);
    assert.equal(de[key], german, `de.${key}`);
  }
});

test('every draft key is used by the app, so a text is not left behind unused', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const root = path.resolve(__dirname, '..');
  const source = ['app/delete-account.tsx', 'app/account-deleted.tsx', 'app/(tabs)/settings.tsx', 'lib/deletion-notice.ts']
    .map(file => fs.readFileSync(path.join(root, file), 'utf8')).join(" ");
  const unused = Object.keys(DRAFT).filter(key => !source.includes(key));
  assert.deepEqual(unused, []);
});

test('no deletion text talks about signing in, except the one that leads to the sign-in screen after deletion', () => {
  const EXCEPTIONS = [
    'deletion_done_continue', // "Go to sign in": the button after deletion really goes to the sign-in screen
    'deletion_disclosure_devices', // "devices where you are signed in": describes other devices' sessions, not an action asked of the user
  ];
  const offenders = [];
  for (const [locale, catalogue] of [['en', en], ['de', de]]) {
    for (const [key, text] of Object.entries(catalogue)) {
      if (!key.startsWith('deletion_') || EXCEPTIONS.includes(key)) continue;
      if (/sign(ed|ing)?[ -]?(you )?in\b|anmeld/i.test(text)) offenders.push(`${locale}.${key}`);
    }
  }
  assert.deepEqual(offenders, []);
});
