import React, { useEffect, useRef, useState } from 'react';
import { Alert, Linking, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Constants from 'expo-constants';
import { useRouter } from 'expo-router';
import { Button } from '@/components/Button';
import { OptionChips } from '@/components/OptionChips';
import { useAuth } from '@/lib/auth';
import { useTranslation } from '@/lib/i18n';
import { isLocale, type Locale } from '@/lib/language';
import { clearPendingLanguage, noteLanguageChoice, saveProfileLanguage, setPendingLanguage } from '@/lib/profile-language';
import { colors, spacing, typography } from '@/lib/theme';
import { InlineError } from '@/components/InlineError';
import { LegalLinks } from '@/components/LegalLinks';
import { SettingsSection } from '@/components/SettingsSection';
import { appVersionLabel } from '@/lib/app-version';
import { accountDeletionEntryEnabled } from '@/lib/feature-flags';
import { SUPPORT_EMAIL, supportMailto } from '@/lib/support';

const SUPPORT_MAILTO = supportMailto('PantryFlow beta');

export default function SettingsScreen() {
  const { locale, setLocale, t } = useTranslation();
  const { user, signOut, deletion } = useAuth();
  const router = useRouter();
  const [error, setError] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [mailError, setMailError] = useState(false);
  const version = appVersionLabel(Constants.expoConfig);

  const [languageError, setLanguageError] = useState(false);
  // The newest requested language; writes run one after another and skip a superseded choice.
  const latest = useRef<Locale>(locale);
  const queue = useRef<Promise<void>>(Promise.resolve());

  // A language applied from outside Settings (startup read, account sync) supersedes
  // a failed choice: its error and Retry go away and a queued save for it is skipped.
  useEffect(() => {
    if (locale !== latest.current) {
      latest.current = locale;
      setLanguageError(false);
    }
  }, [locale]);

  // A failed save belongs to the account that made it; Retry never writes it to another.
  const accountId = user?.id ?? null;
  const errorOwner = useRef(accountId);
  useEffect(() => {
    if (accountId !== errorOwner.current) {
      errorOwner.current = accountId;
      setLanguageError(false);
    }
  }, [accountId]);

  const persist = (userId: string, next: Locale) => {
    queue.current = queue.current.then(async () => {
      if (latest.current !== next) return;
      try {
        await saveProfileLanguage(userId, next);
        if (latest.current !== next) return;
        await clearPendingLanguage(userId);
        setLanguageError(false);
      } catch {
        if (latest.current === next) setLanguageError(true);
      }
    });
  };

  const onChooseLanguage = (key: string) => {
    if (!isLocale(key)) return;
    latest.current = key;
    noteLanguageChoice();
    setLanguageError(false);
    setLocale(key);
    if (!user) return;
    const userId = user.id;
    // The pending record survives a failed or interrupted save until a write succeeds.
    queue.current = queue.current.then(() => setPendingLanguage(userId, key).catch(() => {}));
    persist(userId, key);
  };

  const onRetryLanguage = () => {
    if (!user) return;
    setLanguageError(false);
    persist(user.id, latest.current);
  };

  const onContactSupport = async () => {
    setMailError(false);
    try {
      await Linking.openURL(SUPPORT_MAILTO);
    } catch {
      setMailError(true);
    }
  };

  // In-app deletion (package I-b, R-3): the entry exists only in a build with EXPO_PUBLIC_ACCOUNT_DELETION=1 (always the e2e build; a release build only with --deletion-entry=on). A refused open (an earlier
  // deletion still unresolved) is explained by the deletion screen, so it is opened either way.
  const onDeleteInApp = () => {
    deletion.open();
    router.push('/delete-account');
  };

  // KAN-217: Sign Out asks first; only the confirm action signs out (the former onSignOut body, unchanged). The ref is set while the dialog is open or the
  // sign-out runs, so a tap burst opens one dialog and signs out once. Cancel and Back (onDismiss) release it.
  const signingOut = useRef(false);
  const runSignOut = async () => {
    setError(false);
    setSubmitting(true);
    try {
      // The provider bounds the whole sign-out (a connection that never answers ends signed out on this device only, KAN-197).
      const outcome = await signOut();
      router.replace(outcome === 'local' ? { pathname: '/(auth)/login', params: { notice: 'signed_out_local' } } : '/(auth)/login');
    } catch {
      setError(true);
    } finally {
      setSubmitting(false);
      signingOut.current = false;
    }
  };

  const onSignOut = () => {
    if (signingOut.current) return;
    signingOut.current = true;
    const release = () => { signingOut.current = false; };
    Alert.alert(
      t('settings_signout_confirm_title'),
      t('settings_signout_confirm_message'),
      [
        { text: t('common_cancel'), style: 'cancel', onPress: release },
        { text: t('auth_logout'), onPress: () => { void runSignOut(); } },
      ],
      { cancelable: true, onDismiss: release },
    );
  };

  return (
    <SafeAreaView style={styles.safe} edges={['bottom']}>
      {/* Scrolls so Sign Out stays reachable when large text makes the content taller than the screen. */}
      <ScrollView contentContainerStyle={styles.container} testID="settings-scroll">
        <View testID="settings-screen">
          <InlineError message={error ? t('err_signout') : null} />
          <SettingsSection title={t('settings_account')}>
            {user?.email ? (
              <View>
                <Text style={styles.muted}>{t('settings_signed_in_as')}</Text>
                <Text style={styles.email} testID="settings-account-email">{user.email}</Text>
              </View>
            ) : null}
            {/* KAN-183: account actions live in the Account section; secondary, because it is a routine action; Delete account is a plain text link (LegalLinks), not a red button. */}
            <Button
              label={t('settings_change_password')}
              onPress={() => router.push('/change-password')}
              variant="secondary"
              testID="settings-change-password"
            />
            <Button
              label={t('auth_logout')}
              onPress={onSignOut}
              variant="secondary"
              loading={submitting}
              testID="settings-signout"
            />
            {accountDeletionEntryEnabled() ? (
              <Pressable
                testID="settings-delete-in-app"
                onPress={onDeleteInApp}
                accessibilityRole="button"
                accessibilityLabel={t('settings_delete_in_app')}
                style={({ pressed }) => [styles.link, pressed && styles.pressed]}
              >
                <Text style={styles.linkText}>{t('settings_delete_in_app')}</Text>
              </Pressable>
            ) : null}
          </SettingsSection>
          <SettingsSection title={t('settings_language')}>
            <OptionChips
              options={['en', 'de']}
              value={locale}
              onChange={onChooseLanguage}
              labelFor={(key) => (key === 'de' ? 'Deutsch' : 'English')}
              testIDPrefix="settings-language"
              accessibilityLabel={t('settings_language')}
            />
            <InlineError
              message={languageError ? t('err_language_save') : null}
              testID="settings-language-error"
            />
            {languageError ? (
              <Button
                label={t('common_retry')}
                onPress={onRetryLanguage}
                variant="secondary"
                testID="settings-language-retry"
              />
            ) : null}
          </SettingsSection>
          <LegalLinks />
          <SettingsSection title={t('settings_help')}>
            <View>
              <Pressable
                testID="settings-contact-support"
                onPress={onContactSupport}
                accessibilityRole="link"
                accessibilityLabel={t('settings_contact_support')}
                accessibilityHint={t('settings_opens_email')}
                style={({ pressed }) => [styles.link, pressed && styles.pressed]}
              >
                <Text style={styles.linkText}>{t('settings_contact_support')}</Text>
              </Pressable>
              <Text style={styles.muted} selectable testID="settings-support-address">{SUPPORT_EMAIL}</Text>
              <InlineError message={mailError ? t('err_open_link') : null} style={styles.error} testID="settings-support-error" />
            </View>
            {version ? (
              <Text style={styles.muted} testID="settings-version">{`${t('settings_version')} ${version}`}</Text>
            ) : null}
          </SettingsSection>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  muted: { ...typography.small, color: colors.textMuted },
  email: { ...typography.body, color: colors.text },
  // At least 48 dp high, the Android minimum touch target.
  link: { minHeight: 48, justifyContent: 'center' },
  pressed: { opacity: 0.7 },
  error: { ...typography.small, color: colors.danger },
  linkText: { ...typography.body, color: colors.primaryDark, textDecorationLine: 'underline' },
  container: { flexGrow: 1, padding: spacing.xl, justifyContent: 'flex-start' },
});
