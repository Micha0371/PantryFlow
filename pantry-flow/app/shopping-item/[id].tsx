import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Button } from '@/components/Button';
import { FormFooter } from '@/components/FormFooter';
import { MissingItemState } from '@/components/MissingItemState';
import { useKeyboardOverlap } from '@/hooks/useKeyboardOverlap';
import { Input } from '@/components/Input';
import { OptionChips } from '@/components/OptionChips';
import { AuthGate } from '@/components/AuthGate';
import { useFocusedErrorAnnouncement } from '@/hooks/useErrorAnnouncement';
import { useDiscardGuard } from '@/hooks/useDiscardGuard';
import { useItemMutation } from '@/hooks/useItemMutation';
import { StillSavingHint } from '@/components/StillSavingHint';
import { useStillSaving } from '@/hooks/useStillSaving';
import { useShoppingItems } from '@/hooks/useShoppingItems';
import { CATEGORIES, categoryKey } from '@/lib/constants';
import { orderByUsage } from '@/lib/chip-order';
import { SHOPPING_NAME_MAX, SHOPPING_NOTE_MAX, shoppingErrorKey } from '@/lib/shopping-data';
import { useTranslation } from '@/lib/i18n';
import { colors, formLayout, spacing, typography } from '@/lib/theme';
import { useFormError } from '@/hooks/useFormError';

export default function EditShoppingItemModal() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <AuthGate requireSession><EditShoppingItemContent key={id} /></AuthGate>;
}

function EditShoppingItemContent() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { t } = useTranslation();
  const { loading, error: loadError, retry, getItem, items, updateDetails, deleteItem } = useShoppingItems();
  // Edge-to-edge Android does not resize for the keyboard, so the footer lifts by
  // the measured overlap. iOS keeps KeyboardAvoidingView padding and needs none.
  const screenRef = useRef<React.ComponentRef<typeof View>>(null);
  const keyboardOverlap = useKeyboardOverlap(screenRef);
  const overlap = Platform.OS === 'android' ? keyboardOverlap : 0;

  const item = id ? getItem(id) : null;

  const [name, setName] = useState('');
  const [note, setNote] = useState('');
  const [category, setCategory] = useState<string | null>(null);
  const [hydrated, setHydrated] = useState(false);
  const { busy, run } = useItemMutation();
  const stillSaving = useStillSaving(busy);
  const { error, failures, setError } = useFormError();
  // The provider drops a removed row before the delete resolves; until the screen
  // has closed, that is this screen's own remove, not a missing item (KAN-35).
  const removing = useRef(false);

  useEffect(() => {
    if (item && !hydrated) {
      setName(item.name);
      setNote(item.note ?? '');
      setCategory(item.category);
      setHydrated(true);
    }
  }, [item, hydrated]);

  // KAN-153: the chips lead with the categories the open entries use most; the order is fixed on first render.
  const [categoryOptions] = useState(() => orderByUsage(
    CATEGORIES,
    items.filter(it => !it.is_checked).flatMap(it => (it.category ? [it.category] : [])),
  ));

  // KAN-178: unsaved edits ask before Back, as on Edit Item; a save in flight counts as dirty (D-9).
  // The save's own close and Remove's close never ask.
  const dirty = !!item && hydrated && !removing.current && (
    busy || name !== item.name || note !== (item.note ?? '') || categoryKey(category ?? 'other') !== categoryKey(item.category ?? 'other')
  );
  const leaveWithoutAsking = useDiscardGuard(dirty);

  const missing = !item && !removing.current && !loading;
  useFocusedErrorAnnouncement(missing ? t(loadError ?? 'err_shopping_missing') : null);

  if (!item && removing.current) return <View style={styles.safe} />;

  if (loading && !item) {
    return (
      <View style={styles.centered}>
        <ActivityIndicator color={colors.primary} />
      </View>
    );
  }

  if (!item) {
    return (
      <MissingItemState
        message={t(loadError ?? 'err_shopping_missing')}
        onRetry={() => { void retry(); }}
        onBack={() => router.back()}
      />
    );
  }

  const onSave = async () => {
    if (busy) return;
    setError(null);
    await run(
      () => updateDetails(item.id, { name, category, note }),
      // An unanswered discard question decides for itself; closing behind it would leave it stale.
      () => { if (!leaveWithoutAsking()) router.back(); },
      (failure) => setError(t(shoppingErrorKey(failure))),
    );
  };

  const onRemove = () => {
    if (busy) return;
    Alert.alert(
      t('shopping_remove_confirm_title'),
      t('shopping_remove_confirm_message'),
      [
        { text: t('common_cancel'), style: 'cancel' },
        {
          text: t('shopping_remove'),
          style: 'destructive',
          onPress: () => { void run(
            () => { removing.current = true; return deleteItem(item.id); },
            () => { leaveWithoutAsking(); router.back(); },
            (failure) => { removing.current = false; setError(t(shoppingErrorKey(failure))); },
          ); },
        },
      ],
      { cancelable: true }, // KAN-204: Back is Cancel
    );
  };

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
          <Text style={styles.title} accessibilityRole="header">{t('shopping_edit_title')}</Text>

          <Input
            label={t('item_name')}
            // Android cuts a value longer than maxLength, so a longer stored name raises it (KAN-338).
            maxLength={Array.from(item.name).length > SHOPPING_NAME_MAX ? item.name.length : SHOPPING_NAME_MAX}
            editable={!busy}
            value={name}
            onChangeText={setName}
            testID="shopping-edit-name"
            error={error}
            announceKey={failures}
          />

          <Input
            label={t('shopping_note_label')}
            placeholder={t('shopping_note_placeholder')}
            editable={!busy}
            value={note}
            onChangeText={setNote}
            maxLength={SHOPPING_NOTE_MAX}
            testID="shopping-edit-note"
          />

          {/* A linked entry follows its pantry item's category, so it offers no chips (D-G-2). */}
          {item.pantry_item_id ? null : (
            <>
              <Text style={styles.sectionLabel}>{t('item_category')}</Text>
              <OptionChips
                options={categoryOptions}
                value={categoryKey(category ?? 'other')}
                onChange={setCategory}
                labelFor={(k) => t(`cat_${k}`)}
                testIDPrefix="shopping-edit-category"
                accessibilityLabel={t('item_category')}
              />
            </>
          )}

          <Button
            label={t('shopping_remove')}
            onPress={onRemove}
            variant="danger"
            disabled={busy}
            style={styles.destructive}
            testID="shopping-edit-remove"
          />
        </ScrollView>
        <StillSavingHint visible={stillSaving} testID="shopping-item-still-saving" inset />
        <FormFooter overlap={overlap}>
          <Button
            label={t('common_cancel')}
            onPress={() => router.back()}
            variant="secondary"
            disabled={busy}
            testID="shopping-edit-cancel"
          />
          <Button
            label={t('item_save_button')}
            onPress={onSave}
            loading={busy}
            testID="shopping-edit-save"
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
  centered: {
    flex: 1,
    backgroundColor: colors.bg,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.xl,
  },
  title: {
    ...typography.title,
    color: colors.text,
    marginBottom: formLayout.titleGap,
  },
  sectionLabel: {
    ...typography.label,
    color: colors.textMuted,
    marginBottom: spacing.xs,
    marginTop: formLayout.sectionGap,
  },
  // The input above brings its own 12 dp: 12 + 12 = the 24 dp field-to-action distance.
  destructive: { marginTop: formLayout.actionGap },
});
