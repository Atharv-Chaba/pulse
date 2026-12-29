// Account, the personalised analysis and plan, and links to edit answers or health data.
import { router } from 'expo-router';
import { useState } from 'react';
import { Platform, Pressable, View } from 'react-native';

import { Icon } from '@/components/icon';
import { PlanReview } from '@/components/plan-review';
import { Button, Card, IconButton, Row, Screen, T } from '@/components/ui';
import { activeProvider } from '@/health/sync';
import { exitDemo, logOut, useAccount } from '@/lib/account';
import { useClaude } from '@/lib/claude';
import { goBack } from '@/lib/nav';
import { isDemo, useStore } from '@/store';
import { colors } from '@/theme/tokens';

export default function ProfileScreen() {
  const [signOutError, setSignOutError] = useState<string | null>(null);
  const profile = useStore((s) => s.profile);
  const link = useStore((s) => s.healthLink);
  const account = useAccount();
  const demo = useStore(isDemo);
  const { status: claude } = useClaude();

  function leaveDemo() {
    exitDemo();
    router.replace('/welcome');
  }

  function signOut() {
    if (Platform.OS === 'web' && !window.confirm('Sign out of Pulse on this device?')) return;
    setSignOutError(null);
    logOut().then(() => router.replace('/welcome'), (e: Error) => setSignOutError(e.message));
  }

  return (
    <Screen>
      <Row gap={12}>
        <IconButton label="Back" onPress={goBack}>
          <Icon name="back" size={20} />
        </IconButton>
        <View style={{ flex: 1 }}>
          <T v="title" style={{ fontSize: 24 }} numberOfLines={1}>{profile?.name || account.user?.name || 'Your plan'}</T>
          <T v="small" numberOfLines={1}>{account.user?.email ?? (demo ? 'Sample data, not a real person' : account.status === 'local' ? 'Local preview, not signed in' : '')}</T>
        </View>
      </Row>

      <Row gap={10}>
        <Button title="Edit answers" onPress={() => router.push('/onboarding?edit=1')} style={{ flex: 1 }} />
        <Button title={link ? activeProvider().label : 'Health data'} kind="secondary" onPress={() => router.push('/connect')} style={{ flex: 1 }} />
      </Row>

      <Pressable accessibilityRole="button" onPress={() => router.push('/claude')}>
        <Card style={{ flexDirection: 'row', alignItems: 'center' }}>
          <Icon name="sparkle" size={20} color={colors.accent} />
          <View style={{ flex: 1, gap: 2 }}>
            <T v="strong">{claude?.connected ? 'Claude is connected' : 'Connect Claude'}</T>
            <T v="small">{claude?.connected ? 'Permissions, recent activity, disconnect' : 'Log meal photos and ask about your data'}</T>
          </View>
          <Icon name="chevron" size={18} color={colors.muted} />
        </Card>
      </Pressable>

      {profile ? <PlanReview profile={profile} /> : <T style={{ color: colors.textSoft }}>Finish setup to see your analysis and plan.</T>}

      <Card style={{ gap: 10 }}>
        <T v="strong">Account</T>
        <T v="small" style={{ lineHeight: 18 }}>
          {account.status === 'signed-in'
            ? 'Your profile, logs and plan are saved to your account and sync across devices.'
            : account.status === 'offline'
              ? 'Offline: changes are saved on this device and upload when you reconnect.'
              : demo
                ? 'This is the demo. Changes stay on this device and are removed when you leave.'
                : 'Not signed in.'}
        </T>
        {signOutError && <T accessibilityRole="alert" style={{ color: colors.calories, lineHeight: 20 }}>{signOutError}</T>}
        {account.user && <Button title="Sign out" kind="ghost" onPress={signOut} />}
        {demo && <Button title="Leave the demo" kind="secondary" onPress={leaveDemo} />}
      </Card>
      <T v="small" style={{ textAlign: 'center' }}>Estimates for healthy adults, not medical advice.</T>
    </Screen>
  );
}
