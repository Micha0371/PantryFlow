import React from 'react';
import { useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Tabs } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { AuthGate } from '@/components/AuthGate';
import { useTranslation } from '@/lib/i18n';
import { colors } from '@/lib/theme';

// Tab icons live outside the layout, so they are stable components (KAN-27).
type IconName = React.ComponentProps<typeof Ionicons>['name'];
function tabIcon(name: IconName) {
  return function TabIcon({ focused, size }: { focused: boolean; size: number }) {
    return <Ionicons name={name} size={size} color={focused ? colors.primaryDark : colors.mutedOnSurface} />;
  };
}
const PantryIcon = tabIcon('cube-outline');
const ShoppingIcon = tabIcon('cart-outline');
const SettingsIcon = tabIcon('settings-outline');

export default function TabsLayout() {
  const { t } = useTranslation();
  const { fontScale } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  // KAN-186: above font 1.0 the bar grows with the label (capped at 2.0 for the height) so the
  // gesture bar stays clear of it; at 1.0 and below the library default height applies.
  const barHeight = fontScale > 1 ? { height: 49 * Math.min(fontScale, 2) + insets.bottom } : null;

  return (
    <AuthGate requireSession>
    <Tabs
      screenOptions={{
        tabBarActiveTintColor: colors.primaryDark,
        tabBarInactiveTintColor: colors.mutedOnSurface,
        tabBarStyle: { backgroundColor: colors.surface, borderTopColor: colors.border, ...barHeight },
        headerStyle: { backgroundColor: colors.bg },
        headerTitleStyle: { color: colors.text },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: t('nav_pantry'),
          tabBarIcon: PantryIcon,
        }}
      />
      <Tabs.Screen
        name="shopping"
        options={{
          title: t('nav_shopping'),
          tabBarIcon: ShoppingIcon,
        }}
      />
      <Tabs.Screen
        name="settings"
        options={{
          title: t('nav_settings'),
          tabBarIcon: SettingsIcon,
        }}
      />
    </Tabs>
    </AuthGate>
  );
}
