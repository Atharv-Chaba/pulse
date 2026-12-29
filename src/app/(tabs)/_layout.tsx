import { BlurView } from 'expo-blur';
import { Redirect } from 'expo-router';
import { BottomTabBarProps, Tabs } from 'expo-router/js-tabs';
import { Pressable, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon, IconName } from '@/components/icon';
import { TAB_BAR_HEIGHT } from '@/components/ui';
import { useReturnTo } from '@/lib/return-to';
import { useStore } from '@/store';
import { blur, colors, fonts } from '@/theme/tokens';

const TABS: { name: string; title: string; icon: IconName }[] = [
  { name: 'index', title: 'Today', icon: 'home' },
  { name: 'coach', title: 'Coach', icon: 'coach' },
  { name: 'train', title: 'Train', icon: 'train' },
  { name: 'fuel', title: 'Fuel', icon: 'fuel' },
  { name: 'progress', title: 'Progress', icon: 'progress' },
];

const BAR_RADIUS = TAB_BAR_HEIGHT / 2;
const BAR_PAD = 6;

/** Floating glass tab bar; screens scroll underneath it. */
function TabBar({ state, emitter, navigateToTab }: BottomTabBarProps) {
  const insets = useSafeAreaInsets();
  return (
    <View
      style={{
        position: 'absolute',
        left: 14,
        right: 14,
        bottom: Math.max(insets.bottom, 12),
        height: TAB_BAR_HEIGHT,
        borderRadius: BAR_RADIUS,
        overflow: 'hidden',
        borderWidth: 1,
        borderColor: colors.line,
        borderTopColor: colors.glassEdge,
        shadowColor: '#000',
        shadowOpacity: 0.4,
        shadowRadius: 24,
        shadowOffset: { width: 0, height: 10 },
      }}>
      <BlurView intensity={blur.bar} tint="dark" style={{ flex: 1, backgroundColor: colors.tabBar, flexDirection: 'row', padding: BAR_PAD }}>
        {state.routes.map((route, i) => {
          const tab = TABS.find((t) => t.name === route.name);
          if (!tab) return null;
          const focused = state.index === i;
          const color = focused ? colors.accent : colors.faint;
          return (
            <Pressable
              key={route.key}
              accessibilityRole="tab"
              accessibilityState={{ selected: focused }}
              accessibilityLabel={tab.title}
              onPress={() => {
                const event = emitter.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
                if (!focused && !event.defaultPrevented) navigateToTab(route.key);
              }}
              style={{
                flex: 1,
                alignItems: 'center',
                justifyContent: 'center',
                gap: 2,
                // Inner radius = bar radius − bar padding, so the highlight nests in the pill.
                borderRadius: BAR_RADIUS - BAR_PAD,
                backgroundColor: focused ? colors.accentTint : 'transparent',
              }}>
              <Icon name={tab.icon} color={color} size={21} />
              <Text style={{ color, fontSize: 10.5, fontFamily: focused ? fonts.semibold : fonts.medium }}>{tab.title}</Text>
            </Pressable>
          );
        })}
      </BlurView>
    </View>
  );
}

export default function TabLayout() {
  const hasProfile = useStore((s) => !!s.profile);
  const returnTo = useReturnTo();
  // Signed in to answer a Claude connection request: go back to it before anything else.
  if (returnTo) return <Redirect href={returnTo} />;
  // New accounts finish setup before seeing the app.
  if (!hasProfile) return <Redirect href="/onboarding" />;
  return (
    <Tabs tabBar={(props) => <TabBar {...props} />} screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: 'transparent' } }}>
      {TABS.map((t) => (
        <Tabs.Screen key={t.name} name={t.name} options={{ title: t.title }} />
      ))}
    </Tabs>
  );
}
