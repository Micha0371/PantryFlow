import React from 'react';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { I18nProvider } from '@/lib/i18n';
import { PantryProvider } from '@/hooks/usePantryItems';
import { ShoppingProvider } from '@/hooks/useShoppingItems';
import { HouseholdProvider } from '@/hooks/household-scope';
import { AuthProvider } from '@/lib/auth';
import { LanguageSync } from '@/components/LanguageSync';
import { ScreenErrorBoundary } from '@/components/ScreenErrorBoundary';
import { colors } from '@/lib/theme';
import * as Sentry from '@sentry/react-native';
import { Linking } from 'react-native';
import { initCrashReporting } from '@/lib/crash-reporting';
import { registerCrashVerification } from '@/lib/crash-verification';

// KAN-104: crash and error reporting, before anything renders. Literal process.env accesses, so Expo
// inlines the build's values: test builds have no DSN and report nothing; only the separate
// verification build has the forced-crash trigger.
const crashEnv = {
  EXPO_PUBLIC_SENTRY_DSN: process.env.EXPO_PUBLIC_SENTRY_DSN,
  EXPO_PUBLIC_SENTRY_ENVIRONMENT: process.env.EXPO_PUBLIC_SENTRY_ENVIRONMENT,
  EXPO_PUBLIC_SENTRY_VERIFICATION: process.env.EXPO_PUBLIC_SENTRY_VERIFICATION,
};
if (initCrashReporting(Sentry, crashEnv)) registerCrashVerification(crashEnv, { Linking, Sentry });

export default function RootLayout() {
  return (
    // KAN-341: two boundaries. The outer one catches a failing provider; the inner one a failing screen, so the providers (session,
    // household, lists) stay mounted and Try again renders only the screens again.
    <ScreenErrorBoundary>
      <GestureHandlerRootView style={{ flex: 1 }}>
        <SafeAreaProvider>
          <I18nProvider>
            <AuthProvider>
              <LanguageSync />
              <HouseholdProvider>
              <PantryProvider>
                <ShoppingProvider>
                <StatusBar style="dark" />
                <ScreenErrorBoundary>
                  <Stack
                    screenOptions={{
                      headerStyle: { backgroundColor: colors.bg },
                      headerTitleStyle: { color: colors.text },
                      contentStyle: { backgroundColor: colors.bg },
                    }}
                  >
                    <Stack.Screen name="index" options={{ headerShown: false }} />
                    <Stack.Screen name="(auth)" options={{ headerShown: false }} />
                    <Stack.Screen name="auth/callback" options={{ headerShown: false }} />
                    <Stack.Screen name="auth/reset" options={{ headerShown: false, gestureEnabled: false }} />
                    <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
                    <Stack.Screen name="change-password" />
                    <Stack.Screen
                      name="add-item"
                      options={{ presentation: 'modal', title: '' }}
                    />
                    <Stack.Screen
                      name="edit-item/[id]"
                      options={{ presentation: 'modal', title: '' }}
                    />
                    <Stack.Screen
                      name="shopping-item/[id]"
                      options={{ presentation: 'modal', title: '' }}
                    />
                  </Stack>
                </ScreenErrorBoundary>
                </ShoppingProvider>
              </PantryProvider>
              </HouseholdProvider>
            </AuthProvider>
          </I18nProvider>
        </SafeAreaProvider>
      </GestureHandlerRootView>
    </ScreenErrorBoundary>
  );
}
