const { test } = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./helpers.cjs');

// Package H1 / KAN-55: the approved password-recovery texts, verbatim (docs h1-texts, EN and DE). A reworded text fails here.
const { en } = load('lib/i18n/en.ts');
const { de } = load('lib/i18n/de.ts');
const APPROVED = {
  auth_forgot_password: [
    "Forgot password?",
    "Passwort vergessen?",
  ],
  reset_request_title: [
    "Reset password",
    "Passwort zurücksetzen",
  ],
  reset_request_hint: [
    "Enter your account's email address. We'll send you a link to set a new password.",
    "Gib die E-Mail-Adresse deines Kontos ein. Wir senden dir einen Link, mit dem du ein neues Passwort festlegst.",
  ],
  reset_request_submit: [
    "Send reset link",
    "Link senden",
  ],
  reset_sent: [
    "If an account exists, we've sent a reset link. Open it on this phone within 5 minutes.",
    "Falls ein Konto existiert, haben wir dir einen Link gesendet. Öffne ihn innerhalb von 5 Minuten auf diesem Handy.",
  ],
  reset_request_failed: [
    "We couldn't send the email. Check your connection and try again.",
    "Wir konnten die E-Mail nicht senden. Prüfe deine Verbindung und versuche es erneut.",
  ],
  reset_resend_wait: [
    "You can request another link in {seconds}\u00A0s.",
    "Einen neuen Link kannst du in {seconds}\u00A0s anfordern.",
  ],
  reset_active_session: [
    "Reset links can only be used while signed out. You're signed in as:",
    "Links zum Zurücksetzen funktionieren nur, wenn du abgemeldet bist. Du bist angemeldet als:",
  ],
  reset_stay_signed_in: [
    "Stay signed in",
    "Angemeldet bleiben",
  ],
  reset_request_new: [
    "Request a new reset link from Forgot password.",
    "Fordere unter „Passwort vergessen?\" einen neuen Link an.",
  ],
  reset_link_other_device: [
    "Open the link from the most recent email on the phone where you requested it.",
    "Öffne den Link aus der neuesten E-Mail auf dem Handy, auf dem du ihn angefordert hast.",
  ],
  reset_link_expired: [
    "This link has expired or was already used. Request a new one.",
    "Dieser Link ist abgelaufen oder wurde schon verwendet. Fordere einen neuen an.",
  ],
  reset_exchange_unknown: [
    "We couldn't complete the reset. Request a new link.",
    "Wir konnten das Zurücksetzen nicht abschließen. Fordere einen neuen Link an.",
  ],
  reset_new_password_title: [
    "Set a new password",
    "Neues Passwort festlegen",
  ],
  reset_new_password_for: [
    "For {email}",
    "Für {email}",
  ],
  reset_submit: [
    "Save new password",
    "Neues Passwort speichern",
  ],
  reset_same_password: [
    "Choose a password different from your current one.",
    "Wähle ein anderes Passwort als dein bisheriges.",
  ],
  reset_session_expired: [
    "This reset session has expired. Request a new link.",
    "Diese Sitzung zum Zurücksetzen ist abgelaufen. Fordere einen neuen Link an.",
  ],
  signout_finishing: [
    "Finishing sign-out of other devices…",
    "Andere Geräte werden abgemeldet …",
  ],
  signout_stalled: [
    "The sign-out is not finished yet. Check your connection, then try again or restart the app.",
    "Noch nicht fertig. Prüfe deine Verbindung, versuche es erneut oder starte die App neu.",
  ],
  reset_done_changed: [
    "Your password was changed. Please sign in with your new password.",
    "Dein Passwort wurde geändert. Melde dich mit deinem neuen Passwort an.",
  ],
  reset_done_unknown: [
    "We couldn't confirm whether your password was changed. Sign in with your new password; if that doesn't work, use your previous one or request a new reset link.",
    "Wir konnten nicht bestätigen, ob dein Passwort geändert wurde. Melde dich mit dem neuen Passwort an; klappt das nicht, mit dem bisherigen, oder fordere einen neuen Link an.",
  ],
  reauth_required: [
    "Sign in to finish signing out your other devices.",
    "Melde dich an, um die Abmeldung deiner anderen Geräte abzuschließen.",
  ],
  reauth_wrong_account: [
    "Sign in with the account whose password was changed.",
    "Melde dich mit dem Konto an, dessen Passwort geändert wurde.",
  ],
  reauth_done: [
    "Your other devices are signed out. This device is signed in again.",
    "Deine anderen Geräte sind abgemeldet. Dieses Gerät ist neu angemeldet.",
  ],
  err_password_rate_limit: [
    "Too many attempts. Wait a moment and try again.",
    "Zu viele Versuche. Bitte warte einen Moment.",
  ],
  err_password_not_changed: [
    "Something went wrong. Your password was not changed.",
    "Das ging schief. Dein Passwort wurde nicht geändert.",
  ],
  signout_local_only: [
    "You are signed out on this device only. We could not sign out your other devices.",
    "Nur auf diesem Gerät abgemeldet. Deine anderen Geräte konnten wir nicht abmelden.",
  ],
};

test('every approved recovery text is in the catalogues, word for word', () => {
  for (const [key, [english, german]] of Object.entries(APPROVED)) {
    assert.equal(en[key], english, `en.${key}`);
    assert.equal(de[key], german, `de.${key}`);
  }
  assert.equal(Object.keys(APPROVED).length, 28);
  for (const key of ['err_password_rate_limit', 'err_password_not_changed', 'signout_stalled', 'signout_local_only']) assert.ok([...de[key]].length <= [...en[key]].length, key);
});

test('the interpolated texts keep their placeholders, which the screens replace', () => {
  assert.match(en.reset_resend_wait, /\{seconds\}/);
  assert.match(de.reset_resend_wait, /\{seconds\}/);
  assert.match(en.reset_new_password_for, /\{email\}/);
  assert.match(de.reset_new_password_for, /\{email\}/);
  assert.doesNotMatch(en.reset_new_password_title, /\{email\}/);
  assert.doesNotMatch(de.reset_new_password_title, /\{email\}/);
  assert.ok(en.reset_resend_wait.includes('\u00A0s'));
  assert.ok(de.reset_resend_wait.includes('\u00A0s'));
});
