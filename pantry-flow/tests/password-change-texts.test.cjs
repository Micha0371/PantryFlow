const { test } = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./helpers.cjs');

// Package H4 / KAN-181: the owner-approved Change password texts (2026-12-18), verbatim, EN and DE. A reworded text fails here.
const { en } = load('lib/i18n/en.ts');
const { de } = load('lib/i18n/de.ts');
const APPROVED = {
  settings_change_password: ['Change password', 'Passwort ändern'],
  change_current_label: ['Current password', 'Aktuelles Passwort'],
  change_new_label: ['New password', 'Neues Passwort'],
  change_current_required: ['Enter your current password.', 'Gib dein aktuelles Passwort ein.'],
  change_current_incorrect: ['Current password is incorrect.', 'Das aktuelle Passwort ist falsch.'],
  change_done: ['Password changed. Other devices are signed out.', 'Passwort geändert. Andere Geräte sind abgemeldet.'],
  change_done_unknown: [
    "We couldn't confirm whether your password was changed. Sign in with your new password; if that doesn't work, use your previous one.",
    'Wir konnten nicht bestätigen, ob dein Passwort geändert wurde. Melde dich mit dem neuen Passwort an; klappt das nicht, mit dem bisherigen.',
  ],
  change_session_ended: [
    'Your session has ended. Please sign in again. Your password was not changed.',
    'Deine Sitzung ist abgelaufen. Bitte melde dich erneut an. Dein Passwort wurde nicht geändert.',
  ],
  reset_active_change_pointer: [
    'To change your password while signed in, use Settings > Change password.',
    'Um dein Passwort angemeldet zu ändern, öffne Einstellungen > Passwort ändern.',
  ],
};

test('every approved Change password text is in the catalogues, word for word', () => {
  assert.equal(Object.keys(APPROVED).length, 9);
  for (const [key, [english, german]] of Object.entries(APPROVED)) {
    assert.equal(en[key], english, `en.${key}`);
    assert.equal(de[key], german, `de.${key}`);
  }
});
