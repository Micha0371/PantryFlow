import React, { useRef, useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import { Button } from '@/components/Button';
import { FormFooter } from '@/components/FormFooter';
import { useKeyboardOverlap } from '@/hooks/useKeyboardOverlap';
import { Input } from '@/components/Input';
import { OptionChips } from '@/components/OptionChips';
import { AuthGate } from '@/components/AuthGate';
import { useItemMutation } from '@/hooks/useItemMutation';
import { StillSavingHint } from '@/components/StillSavingHint';
import { useStillSaving } from '@/hooks/useStillSaving';
import { ITEM_NAME_MAX, itemSaveErrorKey } from '@/lib/pantry-data';
import { usePantryItems } from '@/hooks/usePantryItems';
import { useTranslation } from '@/lib/i18n';
import { announce } from '@/lib/accessibility';
import { orderByUsage } from '@/lib/chip-order';
import { restoredNameSelected, typeOverRestoredName } from '@/lib/restored-name';
import {
  CATEGORIES,
  DEFAULT_CATEGORY,
  DEFAULT_LOCATION,
  LOCATIONS,
} from '@/lib/constants';
import { colors, formLayout, spacing, typography } from '@/lib/theme';
import { InlineError } from '@/components/InlineError';
import { useFormError } from '@/hooks/useFormError';
import { useDiscardGuard } from '@/hooks/useDiscardGuard';

export default function AddItemModal() {
  return <AuthGate requireSession><AddItemModalContent /></AuthGate>;
}

function AddItemModalContent() {
  const { t } = useTranslation();
  const router = useRouter();
  const { householdId, items = [], loading, error: loadError, retry, addItem } = usePantryItems();
  // KAN-156: ordered once when the form opens, so the chips do not move while items are added.
  const [categoryOptions] = useState(() => orderByUsage(CATEGORIES, items.map((it) => it.category)));
  const [locationOptions] = useState(() => orderByUsage(LOCATIONS, items.map((it) => it.location)));
  // Edge-to-edge Android does not resize for the keyboard, so the footer lifts by
  // the measured overlap. iOS keeps KeyboardAvoidingView padding and needs none.
  const screenRef = useRef<React.ComponentRef<typeof View>>(null);
  const keyboardOverlap = useKeyboardOverlap(screenRef);
  const overlap = Platform.OS === 'android' ? keyboardOverlap : 0;

  const [name, setName] = useState('');
  const [category, setCategory] = useState<string>(DEFAULT_CATEGORY);
  const [location, setLocation] = useState<string>(DEFAULT_LOCATION);
  const { busy, run } = useItemMutation();
  const stillSaving = useStillSaving(busy);
  const { error, failures, setError } = useFormError();
  // The name field stays editable during a pending save, so a success clears it
  // only when it still holds exactly the submitted text.
  const nameRef = useRef('');
  const nameInput = useRef<React.ComponentRef<typeof TextInput>>(null);
  // UX-55 (usability 2026-12-05): a failed name put back into the empty field is selected, so the next
  // keystroke replaces it instead of gluing on ("BreadJam"). The selection is controlled only until the next
  // keystroke or cursor move. Android applies it one update after the text, so the restored name also stays
  // pending until the field reports it selected, a tap, a submit or an edit that drops it: keystrokes from that
  // gap (CI "RiceSalt") replace it too.
  const [restoredSelection, setRestoredSelection] = useState<{ start: number; end: number } | undefined>(undefined);
  const restoredName = useRef<string | null>(null);
  const [savedName, setSavedName] = useState<string | null>(null);
  const [savedAny, setSavedAny] = useState(false);
  // Category and location are compared with their values at the last successful save
  // (or the starting ones): right after a save the form is clean.
  const [saved, setSaved] = useState<{ category: string; location: string }>({
    category: DEFAULT_CATEGORY,
    location: DEFAULT_LOCATION,
  });
  // A save in flight still counts (KAN-202): the name has left the field, and a failure after the
  // screen has closed would drop it without any error.
  const dirty = busy || name.trim() !== '' || category !== saved.category || location !== saved.location;
  useDiscardGuard(dirty);
  // KAN-202: one save at a time; an Enter during a save is held and sent once that save succeeded.
  const saving = useRef(false);
// held entries in order, with the category and location of their Enter; they have left the field
  const queued = useRef<{ text: string; category: string; location: string }[]>([]);
  const onSaveRef = useRef<(held?: { text: string; category: string; location: string }) => Promise<void>>(async () => {});

  const onNameChange = (typed: string) => {
    const { text, pending } = typeOverRestoredName(restoredName.current, typed);
    restoredName.current = pending;
    nameRef.current = text;
    setRestoredSelection(undefined);
    setName(text);
    setError(null);
  };

  const restoreName = (submitted: string) => {
    nameRef.current = submitted;
    restoredName.current = submitted;
    setRestoredSelection({ start: 0, end: submitted.length });
    setName(submitted);
  };

  const onSave = async (held?: { text: string; category: string; location: string }) => {
    // The field is read from the ref: a queued submit runs from a later render than the one that started it.
    const submitted = held?.text ?? nameRef.current;
    const trimmed = submitted.trim();
    if (saving.current) {
      if (held === undefined && trimmed) {
        queued.current.push({ text: submitted, category, location });
        onNameChange('');
      }
      return;
    }
    // KAN-208: an empty add is a no-op (the button is disabled); err_required_name stays for Edit Item.
    if (!trimmed) { setSavedName(null); return; }
    if (Array.from(trimmed).length > ITEM_NAME_MAX) {
      setSavedName(null);
      setError(t('err_item_name_length')); return;
    }
    if (!householdId) {
      setSavedName(null);
      setError(t('err_no_household'));
      return;
    }
    // KAN-202: a held Enter saves with the category and location it was entered with.
    const entered = { category: held?.category ?? category, location: held?.location ?? location };
    saving.current = true;
    if (held === undefined) onNameChange(''); // clears the field at once and any error
    else setError(null);
    let succeeded = false;
    await run(
      () => addItem({ name: trimmed, ...entered }),
      () => {
        succeeded = true;
        setSavedName(trimmed);
        setSavedAny(true);
        setSaved(entered);
        announce(`${trimmed}, ${t('item_added_announcement')}`);
        nameInput.current?.focus();
      },
      (failure) => {
        setSavedName(null);
        const message = t(itemSaveErrorKey(failure));
        const unsent = queued.current.splice(0).map(q => q.text);
        if (unsent.length > 0) {
          // Nothing more is sent: the error lists the failed name and every unsent one, the failed name returns to an empty field.
          if (nameRef.current === '') restoreName(submitted);
          setError(`${[submitted, ...unsent].map(n => n.trim()).join(', ')}: ${message}`);
        } else if (nameRef.current === '') {
          // Nothing typed since: the name goes back into the field and the error is the plain message.
          restoreName(submitted);
          setError(message);
        } else {
          setError(`${trimmed}: ${message}`);
        }
      },
    );
    saving.current = false;
    // Only after a success (which also means the screen is still open and focused).
    if (succeeded && queued.current.length > 0) await onSaveRef.current(queued.current.shift());
    else queued.current = [];
  };
  onSaveRef.current = onSave;

  return (
    <View ref={screenRef} style={styles.safe}>
      <KeyboardAvoidingView
        style={styles.safe}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          contentContainerStyle={styles.container}
          keyboardShouldPersistTaps="handled"
        >
          <Text style={styles.title} accessibilityRole="header">{t('item_add_title')}</Text>
          <InlineError message={loadError ? t(loadError) : null} style={styles.loadError} />
          {loadError ? <Button label={t('common_retry')} onPress={() => { void retry(); }} style={styles.retry} /> : null}

          <Input
            label={t('item_name')}
            placeholder={t('item_name_placeholder')}
            maxLength={ITEM_NAME_MAX}
            // Same unit as maxLength (UTF-16 units), shown from 100 characters (KAN-208).
            hint={name.length >= 100 ? `${Math.min(name.length, ITEM_NAME_MAX)}/${ITEM_NAME_MAX}` : undefined}
            hintTestID="add-item-name-count"
            ref={nameInput}
            value={name}
            selection={restoredSelection}
            onSelectionChange={({ nativeEvent: { selection } }) => {
              setRestoredSelection(undefined);
              if (restoredNameSelected(restoredName.current, selection)) restoredName.current = null;
            }}
            onPressIn={() => { restoredName.current = null; }}
            onChangeText={onNameChange}
            autoFocus
            returnKeyType="next"
            submitBehavior="submit"
            onSubmitEditing={() => { void onSave(); }}
            testID="add-item-name"
            error={error}
            announceKey={failures}
          />
          <Text
            style={savedName ? styles.saved : undefined}
            testID="add-item-saved"
          >
            {savedName ? <>{t('item_added_prefix')} {savedName}</> : null}
          </Text>

          <Text style={styles.sectionLabel}>{t('item_category')}</Text>
          <Text style={styles.optionalHint} testID="add-item-optional-hint">{t('item_optional_hint')}</Text>
          <OptionChips
            options={categoryOptions}
            value={category}
            onChange={setCategory}
            labelFor={(k) => t(`cat_${k}`)}
            testIDPrefix="add-item-category"
            accessibilityLabel={t('item_category')}
          />

          <Text style={[styles.sectionLabel, styles.sectionLabelFollowing]}>{t('item_location')}</Text>
          <OptionChips
            options={locationOptions}
            value={location}
            onChange={setLocation}
            labelFor={(k) => t(`loc_${k}`)}
            testIDPrefix="add-item-location"
            accessibilityLabel={t('item_location')}
          />

        </ScrollView>
        <StillSavingHint visible={stillSaving} testID="add-item-still-saving" inset />
        <FormFooter overlap={overlap}>
          <Button
            label={t(savedAny ? 'common_done' : 'common_cancel')}
            onPress={() => router.back()}
            variant="secondary"
            disabled={busy}
            testID="add-item-cancel"
          />
          <Button
            label={t('item_add_button')}
            onPress={() => onSave()}
            loading={busy}
            disabled={loading || !householdId || !!loadError || name.trim() === ''}
            testID="add-item-save"
          />
        </FormFooter>
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  container: {
    paddingHorizontal: formLayout.paddingHorizontal,
    paddingTop: formLayout.paddingTopHeader,
    paddingBottom: formLayout.paddingBottom,
  },
  title: {
    ...typography.title,
    color: colors.text,
    marginBottom: formLayout.titleGap,
  },
  saved: {
    ...typography.small,
    color: colors.textMuted,
    marginBottom: spacing.md,
  },
  sectionLabel: {
    ...typography.label,
    color: colors.textMuted,
    marginBottom: spacing.xs,
  },
  optionalHint: {
    ...typography.small,
    color: colors.textMuted,
    marginBottom: spacing.xs,
  },
  // A label that follows another control, not an input (which brings its own 12 dp).
  sectionLabelFollowing: { marginTop: formLayout.sectionGap },
  // KAN-120 (M8): the load error and its Retry button are separated by the convention gap.
  loadError: {
    ...typography.body,
    color: colors.danger,
    marginBottom: spacing.sm,
  },
  retry: { marginBottom: formLayout.actionGap },
});
