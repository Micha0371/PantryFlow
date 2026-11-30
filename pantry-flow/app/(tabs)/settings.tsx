import React, { useEffect, useRef, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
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

export default function SettingsScreen() {
  const { locale, setLocale, t } = useTranslation();
  const { user, signOut } = useAuth();
  const router = useRouter();
  const [error, setError] = useState(false);
  const [submitting, setSubmitting] = useState(false);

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

  const onSignOut = async () => {
    setError(false);
    setSubmitting(true);
    try {
      await signOut();
      router.replace('/(auth)/login');
    } catch {
      setError(true);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <SafeAreaView style={styles.safe} edges={['bottom']}>
      {/* Scrolls so Sign Out stays reachable when large text makes the content taller than the screen. */}
      <ScrollView contentContainerStyle={styles.container} testID="settings-scroll">
        <View testID="settings-screen">
          <InlineError message={error ? t('err_signout') : null} />
          <View style={styles.language}>
            <Text style={styles.languageLabel}>{t('settings_language')}</Text>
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
          </View>
          <LegalLinks />
          <Button
            label={t('auth_logout')}
            onPress={onSignOut}
            variant="danger"
            loading={submitting}
            testID="settings-signout"
          />
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  language: { gap: spacing.md, marginBottom: spacing.md },
  languageLabel: { ...typography.label, color: colors.text },
  container: { flexGrow: 1, padding: spacing.xl, justifyContent: 'flex-start' },
});
