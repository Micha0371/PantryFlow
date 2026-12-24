import React, { useEffect } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import * as Localization from 'expo-localization';
import * as Sentry from '@sentry/react-native';
import { Button } from '@/components/Button';
import { announceError } from '@/lib/accessibility';
import { reportRenderError } from '@/lib/crash-reporting';
import { de } from '@/lib/i18n/de';
import { en } from '@/lib/i18n/en';
import { defaultLocale } from '@/lib/language';
import { colors, spacing, typography } from '@/lib/theme';

// KAN-341: shown instead of a part of the app that failed to render. It uses no provider, because a provider may be what failed: the
// texts follow the phone language (the same rule as I18nProvider's default), not the language saved in the app. It shows no error
// details.
function ErrorScreen({ onRetry }: Readonly<{ onRetry: () => void }>) {
  const texts = { en, de }[defaultLocale(process.env.EXPO_PUBLIC_DEFAULT_LOCALE, Localization.getLocales())];
  const { error_screen_title: title, error_screen_message: message } = texts;
  useEffect(() => { announceError(`${title}. ${message}`); }, [title, message]);
  return (
    <ScrollView testID="error-screen" style={styles.screen} contentContainerStyle={styles.content}>
      {/* Dark icons on the light background, also when the system is in dark mode. */}
      <StatusBar style="dark" />
      <View style={styles.texts}>
        <Text style={styles.title} accessibilityRole="header">{title}</Text>
        <Text style={styles.message}>{message}</Text>
      </View>
      <Button testID="error-screen-retry" label={texts.common_retry} onPress={onRetry} />
    </ScrollView>
  );
}

// Try again renders the children afresh, once per press. If they fail again, the screen is back and stays; nothing retries by itself.
export class ScreenErrorBoundary extends React.Component<React.PropsWithChildren, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: unknown, info: React.ErrorInfo) {
    reportRenderError(Sentry, error, info.componentStack);
  }

  retry = () => this.setState({ failed: false });

  render() {
    return this.state.failed ? <ErrorScreen onRetry={this.retry} /> : this.props.children;
  }
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.xxl,
    gap: spacing.xl,
  },
  texts: { gap: spacing.md },
  title: { ...typography.title, color: colors.text, textAlign: 'center' },
  message: { ...typography.body, color: colors.textMuted, textAlign: 'center' },
});
