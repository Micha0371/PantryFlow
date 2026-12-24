const { test } = require('node:test');
const assert = require('node:assert/strict');
const React = require('react');
const { create, act } = require('react-test-renderer');
const { load, deferred } = require('./helpers.cjs');

const theme = load('lib/theme.ts');
const data = load('lib/shopping-data.ts', { './write-outcome': load('lib/write-outcome.ts'), './pagination': load('lib/pagination.ts') });
const mutation = load('hooks/useItemMutation.ts', { 'expo-router': { useFocusEffect: () => {} } });
const t = key => key;
const existing = { id: '1', household_id: 'h', pantry_item_id: null, name: 'Milk', is_checked: false, category: null, note: null,
  completed_at: null, created_by: 'u', created_at: '2026-01-01', updated_at: '2026-01-01' };

function render({ state = {} } = {}) {
  const log = { back: 0, alerts: [], guard: [] };
  const announced = [];
  const announcement = load('hooks/useErrorAnnouncement.ts', {
    '@/lib/accessibility': load('lib/accessibility.ts', { 'react-native': { Platform: { OS: 'android' }, AccessibilityInfo: { announceForAccessibility: m => announced.push(m) } } }),
    'expo-router': { useFocusEffect: callback => React.useEffect(callback, [callback]) } });
  const native = { Text: 'Text', View: 'View', ActivityIndicator: 'Spinner', Pressable: 'Pressable',
    ScrollView: 'ScrollView', KeyboardAvoidingView: 'KeyboardAvoidingView', Platform: { OS: 'android' },
    Alert: { alert: (...args) => log.alerts.push(args) }, StyleSheet: { create: s => s } };
  // The navigation guard is stood in for: router.back() asks the registered callback first, as React Navigation does.
  const expoRouter = {
    useRouter: () => ({ back: () => {
      const last = log.guard.at(-1);
      if (last && last.prevent) last.callback({ data: { action: { type: 'POP' } }, repeat: () => { log.back++; } });
      else log.back++;
    } }),
    useLocalSearchParams: () => ({ id: '1' }),
    usePreventRemove: (prevent, callback) => { log.guard.push({ prevent, callback }); return () => { log.guard.push({ prevent: false, callback }); }; },
  };
  const guard = load('hooks/useDiscardGuard.ts', { 'react-native': native, 'expo-router': expoRouter, '@/lib/i18n': { useTranslation: () => ({ t }) } });
  const { default: Screen } = load('app/shopping-item/[id].tsx', {
    '@/hooks/useDiscardGuard': guard, 'react-native': native, '@/lib/theme': theme, '@/lib/i18n': { useTranslation: () => ({ t }) },
    '@/components/MissingItemState': load('components/MissingItemState.tsx', { 'react-native': native, '@/lib/theme': theme, '@/components/Button': { Button: 'Button' }, '@/lib/i18n': { useTranslation: () => ({ t }) } }),
    '@/components/FormFooter': { FormFooter: 'FormFooter' }, '@/hooks/useKeyboardOverlap': { useKeyboardOverlap: () => 0 },
    'expo-router': expoRouter,
    '@/components/Button': { Button: 'Button' }, '@/components/Input': { Input: 'Input' },
    '@/components/OptionChips': load('components/OptionChips.tsx', { 'react-native': native, '@/lib/theme': theme }),
    '@/components/AuthGate': { AuthGate: ({ children }) => children },
    '@/hooks/useItemMutation': mutation, '@/lib/shopping-data': data, '@/hooks/useErrorAnnouncement': announcement, '@/hooks/useFormError': load('hooks/useFormError.ts'),
    '@/hooks/useShoppingItems': { useShoppingItems: () => ({ loading: false, error: null, retry: () => {},
      getItem: () => existing, items: [existing], updateDetails: async () => {}, renameItem: async () => {}, deleteItem: async () => {}, ...state }) },
  });
  let renderer;
  act(() => { renderer = create(React.createElement(Screen)); });
  const by = id => renderer.root.findByProps({ testID: id });
  return { renderer, log, by, announced, field: () => by('shopping-edit-name') };
}
const destructive = log => log.alerts.at(-1)[2].find(b => b.style === 'destructive');

test('the modal shows the current name and saves a rename, then closes', async () => {
  const calls = [];
  const { renderer, log, by, field } = render({ state: { updateDetails: async (id, d) => { calls.push([id, d.name]); } } });
  try {
    assert.equal(field().props.value, 'Milk');
    act(() => field().props.onChangeText('Oat milk'));
    await act(async () => by('shopping-edit-save').props.onPress());
    assert.deepEqual(calls, [['1', 'Oat milk']]);
    assert.equal(log.back, 1);
  } finally { act(() => renderer.unmount()); }
});

test('a duplicate rename keeps the modal open with the typed name', async () => {
  const { renderer, log, by, field } = render({ state: { updateDetails: async () => { throw { code: '23505' }; } } });
  try {
    act(() => field().props.onChangeText('Bread'));
    await act(async () => by('shopping-edit-save').props.onPress());
    assert.equal(field().props.error, 'err_duplicate_shopping_item');
    assert.equal(field().props.value, 'Bread');
    assert.equal(log.back, 0);
  } finally { act(() => renderer.unmount()); }
});

test('remove asks for confirmation and deletes only on confirm', async () => {
  const calls = [];
  const { renderer, log, by } = render({ state: { deleteItem: async id => { calls.push(id); } } });
  try {
    act(() => by('shopping-edit-remove').props.onPress());
    assert.equal(log.alerts.length, 1);
    const [title, message, buttons] = log.alerts[0];
    assert.equal(title, 'shopping_remove_confirm_title');
    assert.equal(message, 'shopping_remove_confirm_message');
    const cancel = buttons.find(b => b.style === 'cancel');
    assert.equal(cancel.text, 'common_cancel');
    assert.equal(destructive(log).text, 'shopping_remove');
    assert.equal(cancel.onPress, undefined);
    assert.deepEqual(calls, []);
    await act(async () => destructive(log).onPress());
    assert.deepEqual(calls, ['1']);
    assert.equal(log.back, 1);
  } finally { act(() => renderer.unmount()); }
});

test('a failed remove shows the translated error and stays open', async () => {
  const { renderer, log, by, field } = render({ state: { deleteItem: async () => { throw { code: '42501' }; } } });
  try {
    act(() => field().props.onChangeText('Oat milk'));
    act(() => by('shopping-edit-remove').props.onPress());
    await act(async () => destructive(log).onPress());
    assert.equal(field().props.error, 'err_shopping_permission');
    assert.equal(field().props.value, 'Oat milk');
    assert.equal(log.back, 0);
  } finally { act(() => renderer.unmount()); }
});

// The provider drops the row from its state before deleteItem resolves (KAN-35).
function renderRemoval(deleteResult) {
  const removal = { present: true, deleted: [] };
  const view = render({ state: {
    getItem: () => (removal.present ? existing : null),
    deleteItem: id => {
      removal.deleted.push(id);
      removal.present = false;
      view.renderer.update(React.createElement(view.renderer.root.type));
      return deleteResult.promise;
    } } });
  const missingShown = () => view.renderer.root.findAll(n =>
    (n.type === 'Text' && /err_shopping_missing/.test(JSON.stringify(n.props.children)))
    || (n.type === 'Button' && ['common_retry', 'common_back'].includes(n.props.label))).length > 0;
  return { ...view, removal, missingShown };
}

test('a successful remove closes without showing or announcing the missing state', async () => {
  const d = deferred();
  const { renderer, log, by, removal, missingShown } = renderRemoval(d);
  try {
    act(() => by('shopping-edit-remove').props.onPress());
    let pending;
    act(() => { pending = destructive(log).onPress(); });
    assert.deepEqual(removal.deleted, ['1']);
    assert.equal(missingShown(), false, 'no missing state while the delete completes');
    assert.equal(renderer.root.findAll(n => n.props.accessibilityRole === 'alert').length, 0);
    await act(async () => { d.resolve(); await d.promise; await pending; });
    assert.equal(log.back, 1);
    assert.equal(missingShown(), false, 'no missing state while the screen closes');
  } finally { act(() => renderer.unmount()); }
});

test('a remove that fails after the row was dropped shows the missing state', async () => {
  const d = deferred();
  const { renderer, log, by, missingShown } = renderRemoval(d);
  try {
    act(() => by('shopping-edit-remove').props.onPress());
    let pending;
    act(() => { pending = destructive(log).onPress(); });
    await act(async () => { d.reject({ code: 'PGRST116' }); await pending; });
    assert.equal(log.back, 0);
    assert.equal(missingShown(), true);
  } finally { act(() => renderer.unmount()); }
});

test('save and remove share one lock', async () => {
  const d = deferred(); const writes = [];
  const { renderer, log, by } = render({ state: {
    updateDetails: async () => { writes.push('rename'); await d.promise; },
    deleteItem: async () => { writes.push('delete'); } } });
  try {
    act(() => { by('shopping-edit-save').props.onPress(); });
    act(() => by('shopping-edit-remove').props.onPress());
    if (log.alerts.length) await act(async () => destructive(log).onPress());
    assert.deepEqual(writes, ['rename']);
    await act(async () => { d.resolve(); await d.promise; });
    assert.deepEqual(writes, ['rename']);
  } finally { act(() => renderer.unmount()); }
});

test('a missing item shows the missing message with retry and back', () => {
  let retries = 0;
  const { renderer, log } = render({ state: { getItem: () => null, retry: () => { retries++; } } });
  try {
    const alert = renderer.root.findAll(n => n.type === 'Text' && n.props.accessibilityRole === 'alert');
    assert.equal(alert.length, 1);
    assert.match(JSON.stringify(alert[0].props.children), /err_shopping_missing/);
    const buttons = renderer.root.findAllByType('Button');
    act(() => buttons.find(b => b.props.label === 'common_retry').props.onPress());
    act(() => buttons.find(b => b.props.label === 'common_back').props.onPress());
    assert.equal(retries, 1);
    assert.equal(log.back, 1);
  } finally { act(() => renderer.unmount()); }
});

test('a load error replaces the missing message', () => {
  const { renderer } = render({ state: { getItem: () => null, error: 'err_load_shopping' } });
  try {
    assert.match(JSON.stringify(renderer.toJSON()), /err_load_shopping/);
  } finally { act(() => renderer.unmount()); }
});

test('loading without an item shows progress', () => {
  const { renderer } = render({ state: { getItem: () => null, loading: true } });
  try { assert.equal(renderer.root.findAllByType('Spinner').length, 1); } finally { act(() => renderer.unmount()); }
});

test('the form keeps the first tap with the keyboard open', () => {
  const { renderer } = render();
  try {
    assert.equal(renderer.root.findByType('ScrollView').props.keyboardShouldPersistTaps, 'handled');
  } finally { act(() => renderer.unmount()); }
});

test('cancel closes without writing', () => {
  const { renderer, log, by } = render();
  try { act(() => by('shopping-edit-cancel').props.onPress()); assert.equal(log.back, 1); } finally { act(() => renderer.unmount()); }
});

test('a missing item or failed load is announced on the detail screen (KAN-39)', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { renderer, announced } = render({ state: { getItem: () => undefined, error: 'err_load_shopping' } });
  try {
    act(() => t.mock.timers.tick(1000));
    assert.deepEqual(announced, ['err_load_shopping']);
  } finally { act(() => renderer.unmount()); }
  t.mock.timers.reset();
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const ok = render();
  try {
    act(() => t.mock.timers.tick(1000));
    assert.deepEqual(ok.announced, []);
  } finally { act(() => ok.renderer.unmount()); }
});

test('each failed rename gives the field a new announceKey, so a repeated error is spoken (final review M3)', async () => {
  const { renderer, by, field } = render({ state: { updateDetails: async () => {
    throw Object.assign(new Error('dup'), { code: '23505' });
  } } });
  try {
    const before = field().props.announceKey;
    await act(async () => by('shopping-edit-save').props.onPress());
    const first = field().props.announceKey;
    await act(async () => by('shopping-edit-save').props.onPress());
    assert.ok(field().props.error);
    assert.notEqual(first, before);
    assert.notEqual(field().props.announceKey, first);
  } finally { act(() => renderer.unmount()); }
});

// ---- Category and note (KAN-153, KAN-159) ----
const linked = { ...existing, pantry_item_id: 'p1', category: 'dairy' };
function detailsRecorder() {
  const calls = [];
  const state = { updateDetails: async (id, d) => { data.validateShoppingNote(d.note); calls.push([id, d]); } };
  return { calls, state };
}

test('the screen saves name, note and category in one request, then closes', async () => {
  const { calls, state } = detailsRecorder();
  const { renderer, log, by } = render({ state });
  try {
    act(() => by('shopping-edit-note').props.onChangeText('250 g'));
    act(() => by('shopping-edit-category-bakery').props.onPress());
    await act(async () => by('shopping-edit-save').props.onPress());
    assert.deepEqual(calls, [['1', { name: 'Milk', category: 'bakery', note: '250 g' }]]);
    assert.equal(log.back, 1);
  } finally { act(() => renderer.unmount()); }
});

test('the note field has the approved label and placeholder and shows the stored note', () => {
  const { renderer, by } = render({ state: { getItem: () => ({ ...existing, note: 'ripe' }) } });
  try {
    const note = by('shopping-edit-note');
    assert.equal(note.props.label, 'shopping_note_label');
    assert.equal(note.props.placeholder, 'shopping_note_placeholder');
    assert.equal(note.props.value, 'ripe');
    assert.equal(note.props.maxLength, data.SHOPPING_NOTE_MAX);
  } finally { act(() => renderer.unmount()); }
});

test('a whitespace note is saved as NULL', async () => {
  const sent = [];
  const live = { updateDetails: async (id, d) => { sent.push(d.note); } };
  const { renderer, by } = render({ state: live });
  try {
    act(() => by('shopping-edit-note').props.onChangeText('   '));
    await act(async () => by('shopping-edit-save').props.onPress());
    assert.deepEqual(sent, ['   ']);
    assert.equal(data.validateShoppingNote(sent[0]), null);
  } finally { act(() => renderer.unmount()); }
});

test('the note input stops at the 80 character limit; validateShoppingNote stays as the backstop', () => {
  const { renderer, by } = render({});
  try {
    assert.equal(by('shopping-edit-note').props.maxLength, 80);
    assert.throws(() => data.validateShoppingNote('x'.repeat(81)), { code: 'PF_INVALID_SHOPPING' });
  } finally { act(() => renderer.unmount()); }
});

test('a free entry offers the 15 category chips, most used by open entries first, other last', () => {
  const open = (id, category) => ({ ...existing, id, category });
  const { renderer, by } = render({ state: { items: [open('a', 'bakery'), open('b', 'bakery'), open('c', 'dairy'),
    { ...open('d', 'frozen'), is_checked: true, completed_at: 'x' }] } });
  try {
    const chips = renderer.root.findAll(n => n.props.accessibilityRole === 'radio').map(n => n.props.testID);
    assert.equal(chips.length, 15);
    assert.deepEqual(chips.slice(0, 2), ['shopping-edit-category-bakery', 'shopping-edit-category-dairy']);
    assert.equal(chips.at(-1), 'shopping-edit-category-other');
    assert.equal(by('shopping-edit-category-other').props.accessibilityState.checked, true);
  } finally { act(() => renderer.unmount()); }
});

test('the stored category of a free entry is selected and kept when only the name changes', async () => {
  const { calls, state } = detailsRecorder();
  const { renderer, by, field } = render({ state: { ...state, getItem: () => ({ ...existing, category: 'dairy' }) } });
  try {
    assert.equal(by('shopping-edit-category-dairy').props.accessibilityState.checked, true);
    act(() => field().props.onChangeText('Oat milk'));
    await act(async () => by('shopping-edit-save').props.onPress());
    assert.equal(calls[0][1].category, 'dairy');
  } finally { act(() => renderer.unmount()); }
});

test('a linked entry shows no category chips and keeps its stored copy on save', async () => {
  const { calls, state } = detailsRecorder();
  const { renderer, by } = render({ state: { ...state, getItem: () => linked } });
  try {
    assert.equal(renderer.root.findAll(n => n.props.accessibilityRole === 'radio').length, 0);
    await act(async () => by('shopping-edit-save').props.onPress());
    assert.deepEqual(calls, [['1', { name: 'Milk', category: 'dairy', note: '' }]]);
  } finally { act(() => renderer.unmount()); }
});

// ---- Discard guard (KAN-178, UX-41) ----
const cancelBtn = by => by('shopping-edit-cancel');
const discardBtn = (log, style) => log.alerts.at(-1)[2].find(b => b.style === style);
const asked = log => log.alerts.filter(a => a[0] === 'item_discard_title').length;
const edits = {
  name: by => act(() => by('shopping-edit-name').props.onChangeText('Oat milk')),
  note: by => act(() => by('shopping-edit-note').props.onChangeText('ripe')),
  category: by => act(() => by('shopping-edit-category-bakery').props.onPress()),
};

for (const field of ['name', 'note', 'category']) {
  test(`Back with a changed ${field} asks Discard this item?`, () => {
    const { renderer, log, by } = render();
    try {
      edits[field](by);
      act(() => cancelBtn(by).props.onPress());
      assert.equal(log.alerts.length, 1);
      assert.deepEqual(log.alerts[0].slice(0, 2), ['item_discard_title', 'item_discard_message']);
      assert.equal(log.back, 0);
    } finally { act(() => renderer.unmount()); }
  });
}

test('a clean form leaves without asking', () => {
  const { renderer, log, by } = render();
  try {
    act(() => cancelBtn(by).props.onPress());
    assert.equal(log.alerts.length, 0);
    assert.equal(log.back, 1);
  } finally { act(() => renderer.unmount()); }
});

test('changing the note back to the stored one is clean again', () => {
  const { renderer, log, by } = render();
  try {
    edits.note(by);
    assert.equal(log.guard.at(-1).prevent, true);
    act(() => by('shopping-edit-note').props.onChangeText(''));
    assert.equal(log.guard.at(-1).prevent, false);
  } finally { act(() => renderer.unmount()); }
});

test('Keep editing, then a new edit, asks again', () => {
  const { renderer, log, by } = render();
  try {
    edits.name(by);
    act(() => cancelBtn(by).props.onPress());
    act(() => discardBtn(log, 'cancel').onPress?.());
    assert.equal(log.back, 0);
    act(() => by('shopping-edit-name').props.onChangeText('Oat milk 2'));
    act(() => cancelBtn(by).props.onPress());
    assert.equal(asked(log), 2);
    assert.equal(log.back, 0);
  } finally { act(() => renderer.unmount()); }
});

test('Discard leaves once', () => {
  const { renderer, log, by } = render();
  try {
    edits.name(by);
    act(() => cancelBtn(by).props.onPress());
    act(() => discardBtn(log, 'destructive').onPress());
    assert.equal(log.back, 1);
    assert.equal(asked(log), 1);
  } finally { act(() => renderer.unmount()); }
});

test('Back during a pending save asks (D-9); Keep editing stays', async () => {
  const d = deferred();
  const { renderer, log, by } = render({ state: { updateDetails: () => d.promise } });
  try {
    act(() => { void by('shopping-edit-save').props.onPress(); });
    assert.equal(log.guard.at(-1).prevent, true);
    act(() => log.guard.at(-1).callback({ data: { action: { type: 'GO_BACK' } }, repeat: () => { log.back++; } }));
    assert.equal(asked(log), 1);
    assert.equal(log.back, 0);
    await act(async () => { d.resolve(); await d.promise; });
    assert.equal(log.back, 0, 'the save finishing does not leave while the question is open');
    act(() => discardBtn(log, 'destructive').onPress());
    assert.equal(log.back, 1);
  } finally { act(() => renderer.unmount()); }
});

// KAN-204 / Review Focus 4: Back on the open question is Keep editing; the next Back asks again.
test('Back (onDismiss) on the discard question keeps editing; a second Back asks again', () => {
  const { renderer, log, by } = render();
  try {
    edits.name(by);
    act(() => cancelBtn(by).props.onPress());
    assert.equal(asked(log), 1);
    assert.equal(log.alerts.at(-1)[3].cancelable, true);
    act(() => log.alerts.at(-1)[3].onDismiss());
    assert.equal(log.back, 0);
    act(() => cancelBtn(by).props.onPress());
    assert.equal(asked(log), 2);
    assert.equal(log.back, 0);
    act(() => discardBtn(log, 'destructive').onPress());
    assert.equal(log.back, 1);
  } finally { act(() => renderer.unmount()); }
});

test('a successful save closes without asking, even with edits', async () => {
  const { renderer, log, by } = render();
  try {
    edits.name(by);
    await act(async () => by('shopping-edit-save').props.onPress());
    assert.equal(asked(log), 0);
    assert.equal(log.back, 1);
  } finally { act(() => renderer.unmount()); }
});

test('Remove closes without asking, even with edits', async () => {
  const { renderer, log, by } = render();
  try {
    edits.name(by);
    act(() => by('shopping-edit-remove').props.onPress());
    await act(async () => destructive(log).onPress());
    assert.equal(asked(log), 0);
    assert.equal(log.back, 1);
  } finally { act(() => renderer.unmount()); }
});

// P-2: a free entry without a category already shows Other selected; tapping Other changes nothing.
test('tapping Other on an entry without a category keeps the form clean', () => {
  const { renderer, log, by } = render();
  try {
    assert.equal(by('shopping-edit-category-other').props.accessibilityState.checked, true);
    act(() => by('shopping-edit-category-other').props.onPress());
    assert.equal(log.guard.at(-1).prevent, false);
    act(() => cancelBtn(by).props.onPress());
    assert.equal(log.alerts.length, 0);
    assert.equal(log.back, 1);
  } finally { act(() => renderer.unmount()); }
});

test('a longer stored name raises the field limit and is saved unchanged with a new note (KAN-338)', async () => {
  const name = 'n'.repeat(200);
  const calls = [];
  const long = { ...existing, name };
  const { renderer, log, by, field } = render({ state: { getItem: () => long, items: [long], updateDetails: async (id, d) => { calls.push(d); } } });
  try {
    assert.equal(field().props.maxLength, 200);
    act(() => by('shopping-edit-note').props.onChangeText('two'));
    await act(async () => by('shopping-edit-save').props.onPress());
    assert.deepEqual(calls, [{ name, category: null, note: 'two' }]);
    assert.equal(log.back, 1);
  } finally { act(() => renderer.unmount()); }
});

test('a name within the limit keeps the field limit (KAN-338)', () => {
  const { renderer, field } = render();
  try { assert.equal(field().props.maxLength, 120); } finally { act(() => renderer.unmount()); }
});
