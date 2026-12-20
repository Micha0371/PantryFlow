const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { load } = require('./helpers.cjs');

// KAN-60: the German catalogue covers exactly the English keys, and no key used in the
// code is missing from the catalogue (a missing key would show its internal name).
const { en } = load('lib/i18n/en.ts');
const { de } = load('lib/i18n/de.ts');
const root = path.resolve(__dirname, '..');

function sourceFiles(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(full);
    return /\.(ts|tsx)$/.test(entry.name) ? [full] : [];
  });
}

test('German and English catalogues have exactly the same keys, and no German text is empty', () => {
  const missing = Object.keys(en).filter(key => !(key in de));
  const extra = Object.keys(de).filter(key => !(key in en));
  assert.deepEqual({ missing, extra }, { missing: [], extra: [] });
  const empty = Object.entries(de).filter(([, value]) => typeof value !== 'string' || value.trim() === '').map(([key]) => key);
  assert.deepEqual(empty, []);
});

test('every translation key literal used in the app exists in the English catalogue', () => {
  const used = new Set();
  for (const dir of ['app', 'components', 'hooks', 'lib']) {
    for (const file of sourceFiles(path.join(root, dir))) {
      if (file.includes(`${path.sep}i18n${path.sep}`)) continue;
      const text = fs.readFileSync(file, 'utf8');
      // t('key') or t("key") calls, and error keys handed to t() by the data layer.
      for (const match of text.matchAll(/\bt\(\s*['"]([a-z][a-z0-9_]*)['"]/g)) used.add(match[1]);
      for (const match of text.matchAll(/['"`](err_[a-z0-9_]+)['"`]/g)) used.add(match[1]);
    }
  }
  assert.ok(used.size > 50, `expected many keys, found ${used.size}`);
  const unknown = [...used].filter(key => !(key in en)).sort();
  assert.deepEqual(unknown, []);
});

// Decision S3-Q3 (KAN-72): app text describes only delivered functionality. Households can't be shared
// before Slice 4, so no text may say an action affects everyone in the household (assessment L-04).
test('the German removal dialog says Artikel in its title and message (owner wording 2026-11-30)', () => {
  assert.equal(de.shopping_remove_confirm_title, 'Artikel entfernen?');
  assert.equal(de.shopping_remove_confirm_message, 'Der Artikel wird von deiner Einkaufsliste entfernt.');
});

test('no text promises household sharing before it is delivered', () => {
  const sharing = [/everyone in (your|the) household/i, /für alle (in deinem|im) Haushalt/i];
  for (const [language, catalogue] of [['en', en], ['de', de]]) {
    for (const [key, text] of Object.entries(catalogue)) {
      for (const pattern of sharing) assert.doesNotMatch(text, pattern, `${language}.${key}`);
    }
  }
});
// KAN-146: the screen tests echo keys, so the owner-approved wording is pinned against the real catalogue.
test('the restock texts are the owner-approved wording in English and German', () => {
  const approved = {
    shopping_add_from_pantry: ['Add low and out items from your pantry', 'Knappe und fehlende Artikel hinzufügen'],
    shopping_add_from_pantry_title: ['Add these items to your shopping list?', 'Diese Artikel auf die Einkaufsliste setzen?'],
    err_shopping_add_from_pantry: ['Some items could not be added. Check your shopping list.', 'Einige Artikel konnten nicht hinzugefügt werden. Prüfe deine Einkaufsliste.'],
    shopping_restock_result_title: ['Shopping list updated', 'Einkaufsliste aktualisiert'],
    shopping_restock_added: ['Added', 'Hinzugefügt'],
    shopping_restock_reactivated: ['Back on the list', 'Wieder auf der Liste'],
    shopping_restock_skipped: ['Already on the list', 'Schon auf der Liste'],
    shopping_pantry_unavailable: ["Your pantry couldn't be loaded, so adding from it is unavailable. Pull down to try again.", 'Dein Vorrat konnte nicht geladen werden, deshalb ist Hinzufügen daraus gerade nicht möglich. Zum erneuten Versuch nach unten ziehen.'],
    pantry_add_to_shopping: ['Add to shopping list', 'Auf die Einkaufsliste'],
    pantry_on_shopping_list_remove_a11y: ['{name}, on the shopping list, tap to remove', '{name}, auf der Einkaufsliste, zum Entfernen tippen'],
    pantry_added_to_shopping: ['Added to the shopping list', 'Zur Einkaufsliste hinzugefügt'],
    cart_removed_text: ['{name} removed from the shopping list', '{name} von der Einkaufsliste entfernt'],
    cart_removed_undo: ['Undo', 'Rückgängig'],
    cart_removed_announce: ['{name} removed from the shopping list. Undo available.', '{name} von der Einkaufsliste entfernt. Rückgängig möglich.'],
    cart_remove_failed_title: ['Not removed from the shopping list', 'Nicht von der Einkaufsliste entfernt'],
    cart_remove_unconfirmed_title: ['Removal not confirmed', 'Entfernen nicht bestätigt'],
  };
  assert.deepEqual(Object.fromEntries(Object.keys(approved).map(k => [k, [en[k], de[k]]])), approved);
});
// KAN-150: the screen tests echo keys, so the owner-approved wording is pinned against the real catalogue.
test('the mark-in-stock texts are the owner-approved wording in English and German', () => {
  const approved = {
    shopping_mark_in_stock: ['Mark bought items as In Stock', 'Gekaufte Artikel als vorrätig markieren'],
    shopping_mark_in_stock_title: ['Mark as In Stock?', 'Als vorrätig markieren?'],
    shopping_mark_in_stock_confirm: ['Mark', 'Markieren'],
    shopping_mark_in_stock_result_title: ['Pantry updated', 'Vorrat aktualisiert'],
    shopping_mark_in_stock_done: ['Marked as In Stock', 'Als vorrätig markiert'],
    shopping_mark_in_stock_already: ['Already In Stock', 'Schon vorrätig'],
    shopping_mark_in_stock_missing: ['No longer in the pantry', 'Nicht mehr im Vorrat'],
    err_shopping_mark_in_stock: ['Some items could not be updated. Check your pantry.', 'Einige Artikel konnten nicht aktualisiert werden. Prüf deinen Vorrat.'],
    result_names_more: ['and {count} more', 'und {count} weitere'],
    shopping_result_check: ['Please check', 'Bitte prüfen'],
  };
  assert.deepEqual(Object.fromEntries(Object.keys(approved).map(k => [k, [en[k], de[k]]])), approved);
});
// KAN-147: the screen tests echo keys, so the owner-approved wording is pinned against the real catalogue.
test('the discard-confirmation texts are the owner-approved wording in English and German', () => {
  const approved = {
    item_discard_title: ['Discard this item?', 'Diesen Artikel verwerfen?'],
    item_discard_message: ['What you entered will be lost.', 'Deine Eingabe geht verloren.'],
    item_discard_confirm: ['Discard', 'Verwerfen'],
    item_keep_editing: ['Keep editing', 'Weiter bearbeiten'],
  };
  assert.deepEqual(Object.fromEntries(Object.keys(approved).map(k => [k, [en[k], de[k]]])), approved);
});

// Package G (DATA-03): the new categories, owner-approved wording, and the 15-value order.
test('the three new categories carry the approved texts and the category order is pinned', () => {
  assert.deepEqual([en.cat_meat_deli, en.cat_ready_meals, en.cat_bakery], ['Meat & deli', 'Ready meals', 'Bakery']);
  assert.deepEqual([de.cat_meat_deli, de.cat_ready_meals, de.cat_bakery], ['Fleisch & Wurst', 'Fertiggerichte', 'Brot & Backwaren']);
  const { CATEGORIES } = load('lib/constants.ts');
  assert.deepEqual([...CATEGORIES], ['dairy', 'meat_deli', 'protein', 'produce', 'bakery', 'grains', 'canned', 'frozen',
    'ready_meals', 'beverages', 'snacks', 'condiments', 'cleaning', 'personal', 'other']);
});
// KAN-210 (UX-63): the English produce label is the owner-approved 'Fruit & vegetables'; the stored key stays 'produce'.
test('the produce category carries the owner-approved display texts', () => {
  assert.deepEqual([en.cat_produce, de.cat_produce], ['Fruit & vegetables', 'Obst & Gemüse']);
});
// KAN-159: the screen tests echo keys, so the owner-approved wording is pinned against the real catalogue.
test('the shopping note texts are the owner-approved wording in English and German', () => {
  const approved = {
    shopping_note_label: ['Note', 'Notiz'],
    shopping_note_placeholder: ['e.g. 250 g', 'z. B. 250 g'],
  };
  assert.deepEqual(Object.fromEntries(Object.keys(approved).map(k => [k, [en[k], de[k]]])), approved);
});

// KAN-173 / KAN-174: owner-approved shopping-add notice titles.
test('the shopping-add failure titles are the owner-approved wording in English and German', () => {
  const approved = {
    shopping_add_unconfirmed_title: ['Add not confirmed', 'Hinzufügen nicht bestätigt'],
    shopping_prompt_failed_title: ['Not added to the shopping list', 'Nicht hinzugefügt'],
  };
  assert.deepEqual(Object.fromEntries(Object.keys(approved).map(k => [k, [en[k], de[k]]])), approved);
});

// UX-52 / KAN-191: the pantry Filters sheet texts, owner-approved 2026-12-03 (D-UI-3).
test('the pantry filter sheet texts are the owner-approved wording in English and German', () => {
  const approved = {
    filter_open: ['Filters', 'Filter'],
    filter_open_a11y: ['Filters, {count} active', 'Filter, {count} aktiv'],
    filter_remove_a11y: ['Remove filter {name}', 'Filter {name} entfernen'],
    filter_section_list: ['Shopping list', 'Einkaufsliste'],
    filter_clear_all: ['Clear all', 'Alle zurücksetzen'],
  };
  assert.deepEqual(Object.fromEntries(Object.keys(approved).map(k => [k, [en[k], de[k]]])), approved);
});

// KAN-217 (UX-68): the screen tests echo keys, so the owner-approved wording of the Sign Out confirmation is pinned here.
test('the sign-out confirmation texts are the owner-approved wording in English and German', () => {
  const approved = {
    settings_signout_confirm_title: ['Sign out?', 'Abmelden?'],
    settings_signout_confirm_message: ['To sign in again, you need your email and password.', 'Zum erneuten Anmelden brauchst du deine E-Mail und dein Passwort.'],
  };
  assert.deepEqual(Object.fromEntries(Object.keys(approved).map(k => [k, [en[k], de[k]]])), approved);
});

// KAN-214 (UX-65): the screen tests echo keys, so the owner-approved wording of the Pantry restock hint is pinned here.
test('the Pantry restock hint text is the owner-approved wording in English and German', () => {
  const approved = {
    pantry_restock_hint: ['Tip: on the Shopping tab you can add all low and out items at once.', 'Tipp: Auf dem Tab Einkauf kannst du alle knappen und fehlenden Artikel auf einmal hinzufügen.'],
  };
  assert.deepEqual(Object.fromEntries(Object.keys(approved).map(k => [k, [en[k], de[k]]])), approved);
});
