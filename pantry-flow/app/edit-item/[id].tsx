import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  Pressable,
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
import { useItemMutation } from '@/hooks/useItemMutation';
import { StillSavingHint } from '@/components/StillSavingHint';
import { useStillSaving } from '@/hooks/useStillSaving';
import { useShoppingPrompt } from '@/hooks/useShoppingPrompt';
import { ITEM_NAME_MAX, isUnconfirmedWrite, itemSaveErrorKey } from '@/lib/pantry-data';
import { orderByUsage } from '@/lib/chip-order';
import { usePantryItems } from '@/hooks/usePantryItems';
import { useTranslation } from '@/lib/i18n';
import { CATEGORIES, LOCATIONS, STATUSES, categoryKey, locationKey } from '@/lib/constants';
import { colors, formLayout, radii, spacing, typography } from '@/lib/theme';
import { useFocusedErrorAnnouncement } from '@/hooks/useErrorAnnouncement';
import { useFormError } from '@/hooks/useFormError';
import { useDiscardGuard } from '@/hooks/useDiscardGuard';

export default function EditItemModal() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <AuthGate requireSession><EditItemModalContent key={id} /></AuthGate>;
}

function EditItemModalContent() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { t } = useTranslation();
  const { items = [], loading, error: loadError, retry, updateItem, deleteItem, getItem } = usePantryItems();
  // KAN-156: ordered once when the form opens, so the chips do not move while choosing.
  const [categoryOptions] = useState(() => orderByUsage(CATEGORIES, items.map((it) => it.category)));
  const [locationOptions] = useState(() => orderByUsage(LOCATIONS, items.map((it) => it.location)));
  const { prompting, offer } = useShoppingPrompt();
  // Edge-to-edge Android does not resize for the keyboard, so the footer lifts by
  // the measured overlap. iOS keeps KeyboardAvoidingView padding and needs none.
  const screenRef = useRef<React.ComponentRef<typeof View>>(null);
  const keyboardOverlap = useKeyboardOverlap(screenRef);
  const overlap = Platform.OS === 'android' ? keyboardOverlap : 0;

  const item = id ? getItem(id) : null;

  const [name, setName] = useState('');
  const [category, setCategory] = useState<string>('other');
  const [location, setLocation] = useState<string>('pantry');
  // The stored value may be unknown to this build (KAN-338): then no pill is selected and a save keeps it.
  const [status, setStatus] = useState<string>('in_stock');
  const [hydrated, setHydrated] = useState(false);
  const { busy, run } = useItemMutation();
  const stillSaving = useStillSaving(busy && !prompting);
  const { error, failures, setError } = useFormError();
  // The provider drops a deleted row before the delete resolves; until the screen
  // has closed, that is this screen's own delete, not a missing item (KAN-35).
  const removing = useRef(false);

  useEffect(() => {
    if (item && !hydrated) {
      setName(item.name);
      setCategory(item.category);
      setLocation(item.location);
      setStatus(item.status);
      setHydrated(true);
    }
  }, [item, hydrated]);

  // Dirty = differs from the loaded item, or a save is still running: leaving then
  // would abandon a result the user has not seen (as in Add Item). Once the write
  // has settled and the shopping prompt is open (`prompting`), the item is saved.
  // The save's own success exit and a confirmed delete skip the question; a delete
  // in flight is never dirty (the row is gone for good once it answers).
  const dirty = !!item && hydrated && !removing.current && (
    (busy && !prompting) || name !== item.name || category !== item.category || location !== item.location || status !== item.status
  );
  const leaveWithoutAsking = useDiscardGuard(dirty);

  const missing = !item && !removing.current && !loading;
  useFocusedErrorAnnouncement(missing ? t(loadError ?? 'err_item_missing') : null);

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
        message={t(loadError ?? 'err_item_missing')}
        onRetry={() => { void retry(); }}
        onBack={() => router.back()}
      />
    );
  }

  const onSave = async () => {
    if (busy) return;
    const trimmed = name.trim();
    if (!trimmed) {
      setError(t('err_required_name'));
      return;
    }
    // A longer stored name may stay as it is (KAN-338); a changed one must fit.
    if (Array.from(trimmed).length > ITEM_NAME_MAX && trimmed !== item.name.trim()) {
      setError(t('err_item_name_length')); return;
    }
    setError(null);
    const previous = item.status;
    await run(
      async (current) => {
        const saved = await updateItem(item.id, { name: trimmed, category, location, status });
        // current() is false once this screen has closed or another screen covers it.
        await offer({ saved, previous, current });
      },
      () => {
        // An unanswered discard question decides for itself; closing the screen behind it
        // would leave it stale over the list.
        if (!leaveWithoutAsking()) router.back();
      },
      (failure) => setError(t(itemSaveErrorKey(failure))),
    );
  };

  const onDelete = () => {
    if (busy) return;
    Alert.alert(
      t('item_delete_confirm_title'),
      t('item_delete_confirm_message'),
      [
        { text: t('common_cancel'), style: 'cancel' },
        {
          text: t('common_delete'),
          style: 'destructive',
          onPress: () => { void run(
            () => { removing.current = true; return deleteItem(item.id); },
            () => { leaveWithoutAsking(); router.back(); },
            (failure) => { removing.current = false; setError(t(isUnconfirmedWrite(failure) ? 'err_change_unconfirmed' : 'err_delete_item')); },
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
          <Text style={styles.title} accessibilityRole="header">{t('item_edit_title')}</Text>

          <Input
            label={t('item_name')}
            placeholder={t('item_name_placeholder')}
            // Android cuts a value longer than maxLength, so a longer stored name raises it (KAN-338).
            maxLength={Array.from(item.name).length > ITEM_NAME_MAX ? item.name.length : ITEM_NAME_MAX}
            editable={!busy}
            value={name}
            onChangeText={setName}
            testID="edit-item-name"
            error={error}
            announceKey={failures}
          />

          <Text style={[styles.sectionLabel, styles.firstSectionLabel]}>{t('item_status')}</Text>
          <View style={styles.statusRow} accessibilityRole="radiogroup" accessibilityLabel={t('item_status')} collapsable={false}>
            {STATUSES.map((s) => {
              const selected = s === status;
              const color = colors.statusText[s];
              const bg = selected ? color : colors.surface;
              const fg = selected ? colors.primaryOn : color;
              return (
                <Pressable
                  key={s}
                  onPress={() => setStatus(s)}
                  testID={`edit-item-status-${s}`}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: selected }}
                  style={[
                    styles.statusPill,
                    { backgroundColor: bg, borderColor: color },
                  ]}
                >
                  <Text style={[styles.statusText, { color: fg }]}>
                    {t(`status_${s}`)}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          <Text style={styles.sectionLabel}>{t('item_category')}</Text>
          <OptionChips
            options={categoryOptions}
            value={categoryKey(category)}
            onChange={setCategory}
            labelFor={(k) => t(`cat_${k}`)}
            testIDPrefix="edit-item-category"
            accessibilityLabel={t('item_category')}
          />

          <Text style={styles.sectionLabel}>{t('item_location')}</Text>
          <OptionChips
            options={locationOptions}
            value={locationKey(location)}
            onChange={setLocation}
            labelFor={(k) => t(`loc_${k}`)}
            testIDPrefix="edit-item-location"
            accessibilityLabel={t('item_location')}
          />

          <Button
            label={t('item_delete')}
            onPress={onDelete}
            variant="danger"
            disabled={busy}
            style={styles.destructive}
            testID="edit-item-delete"
          />
        </ScrollView>
        <StillSavingHint visible={stillSaving} testID="edit-item-still-saving" inset />
        <FormFooter overlap={overlap}>
          <Button
            label={t('common_cancel')}
            onPress={() => router.back()}
            variant="secondary"
            disabled={busy && !prompting}
            testID="edit-item-cancel"
          />
          <Button
            label={t('item_save_button')}
            onPress={onSave}
            loading={busy}
            testID="edit-item-save"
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
  // Name input above brings its own 12 dp, so the first label adds none.
  firstSectionLabel: { marginTop: 0 },
  destructive: { marginTop: spacing.xl },
  statusRow: { flexDirection: 'row', gap: spacing.sm },
  statusPill: {
    flex: 1,
    // KAN-100 (M7): at least a 48 dp touch target.
    minHeight: 48,
    justifyContent: 'center',
    paddingVertical: spacing.md,
    borderRadius: radii.md,
    borderWidth: 1,
    alignItems: 'center',
  },
  statusText: { ...typography.label, fontWeight: '600' },
});
