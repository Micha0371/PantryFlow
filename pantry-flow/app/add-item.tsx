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
  const queued = useRef<string | null>(null); // the held name has left the field (one slot)
  const onSaveRef = useRef<(held?: string) => Promise<void>>(async () => {});

  const onNameChange = (text: string) => {
    nameRef.current = text;
    setName(text);
    setError(null);
  };

  const onSave = async (held?: string) => {
    // The field is read from the ref: a queued submit runs from a later render than the one that started it.
    const submitted = held ?? nameRef.current;
    const trimmed = submitted.trim();
    if (saving.current) {
      // A second held Enter while the slot is taken leaves its text in the field.
      if (held === undefined && trimmed && queued.current === null) {
        queued.current = submitted;
        onNameChange('');
      }
      return;
    }
    if (!trimmed) {
      setSavedName(null);
      setError(t('err_required_name'));
      return;
    }
    if (Array.from(trimmed).length > ITEM_NAME_MAX) {
      setSavedName(null);
      setError(t('err_item_name_length')); return;
    }
    if (!householdId) {
      setSavedName(null);
      setError(t('err_no_household'));
      return;
    }
    saving.current = true;
    queued.current = null;
    if (held === undefined) onNameChange(''); // clears the field at once and any error
    else setError(null);
    let succeeded = false;
    await run(
      () => addItem({ name: trimmed, category, location }),
      () => {
        succeeded = true;
        setSavedName(trimmed);
        setSavedAny(true);
        setSaved({ category, location });
        announce(`${trimmed}, ${t('item_added_announcement')}`);
        nameInput.current?.focus();
      },
      (failure) => {
        setSavedName(null);
        const message = t(itemSaveErrorKey(failure));
        const heldName = queued.current;
        if (heldName !== null) {
          // The held name is not sent. It goes back into an empty field; the error names the failed item either way.
          if (nameRef.current === '') { nameRef.current = heldName; setName(heldName); }
          setError(`${trimmed}: ${message}`);
        } else if (nameRef.current === '') {
          // Nothing typed since: the name goes back into the field and the error is the plain message.
          nameRef.current = submitted;
          setName(submitted);
          setError(message);
        } else {
          setError(`${trimmed}: ${message}`);
        }
      },
    );
    saving.current = false;
    const next = queued.current;
    queued.current = null;
    // Only after a success (which also means the screen is still open and focused).
    if (succeeded && next !== null) await onSaveRef.current(next);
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
          <Text style={styles.title}>{t('item_add_title')}</Text>
          <InlineError message={loadError ? t(loadError) : null} style={styles.loadError} />
          {loadError ? <Button label={t('common_retry')} onPress={() => { void retry(); }} style={styles.retry} /> : null}

          <Input
            label={t('item_name')}
            placeholder={t('item_name_placeholder')}
            maxLength={ITEM_NAME_MAX}
            ref={nameInput}
            value={name}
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
            disabled={loading || !householdId || !!loadError}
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
