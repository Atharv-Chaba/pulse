import { Inter_400Regular, Inter_500Medium, Inter_600SemiBold, Inter_700Bold } from '@expo-google-fonts/inter';
import { SpaceGrotesk_600SemiBold, SpaceGrotesk_700Bold } from '@expo-google-fonts/space-grotesk';
import { useFonts } from 'expo-font';
import { DarkTheme, Stack, ThemeProvider } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { View } from 'react-native';

import { Backdrop } from '@/components/backdrop';
import { useHealthAutoSync } from '@/health/sync';
import { useClaudeSync } from '@/lib/claude';
import { bootAccount, isSignedIn, useAccount } from '@/lib/account';
import { colors, maxWidth } from '@/theme/tokens';

SplashScreen.preventAutoHideAsync();

const theme = {
  ...DarkTheme,
  colors: { ...DarkTheme.colors, background: 'transparent', card: colors.tabBar, primary: colors.accent, text: colors.text, border: colors.line },
};

export default function RootLayout() {
  const [loaded, error] = useFonts({
    Inter_400Regular,
    Inter_500Medium,
    Inter_600SemiBold,
    Inter_700Bold,
    SpaceGrotesk_600SemiBold,
    SpaceGrotesk_700Bold,
  });

  useEffect(() => {
    if (loaded || error) SplashScreen.hideAsync();
  }, [loaded, error]);

  useEffect(() => {
    bootAccount();
  }, []);

  useHealthAutoSync();
  useClaudeSync();
  const account = useAccount();
  const signedIn = isSignedIn(account.status);

  if ((!loaded && !error) || account.status === 'loading') {
    return (
      <View style={{ flex: 1, backgroundColor: colors.base }}>
        <Backdrop />
      </View>
    );
  }

  return (
    <ThemeProvider value={theme}>
      <StatusBar style="light" />
      <View style={{ flex: 1, width: '100%', maxWidth, alignSelf: 'center', overflow: 'hidden', backgroundColor: colors.base }}>
        <Backdrop />
        <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: 'transparent' } }}>
          <Stack.Protected guard={!signedIn}>
            <Stack.Screen name="welcome" />
          </Stack.Protected>
          <Stack.Protected guard={signedIn}>
            <Stack.Screen name="(tabs)" />
            <Stack.Screen name="onboarding" />
            <Stack.Screen name="snap" options={{ presentation: 'modal' }} />
            <Stack.Screen name="summary" />
            <Stack.Screen name="profile" />
            <Stack.Screen name="connect" />
            <Stack.Screen name="claude" />
            <Stack.Screen name="health/index" />
            <Stack.Screen name="health/[metric]" />
          </Stack.Protected>
          {/* Open to everyone: it sends signed-out people to log in, then they come back. */}
          <Stack.Screen name="oauth/consent" />
        </Stack>
      </View>
    </ThemeProvider>
  );
}
