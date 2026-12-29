// First screen for signed-out users: sign up or log in (Google or email).
import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, View } from 'react-native';

import { Field, TextField } from '@/components/form';
import { Icon } from '@/components/icon';
import { Button, Card, Row, Screen, T } from '@/components/ui';
import { ApiError, continueWithGoogle, logIn, signUp, startDemo, useAccount } from '@/lib/account';
import { useReturnTo } from '@/lib/return-to';
import { colors, fonts } from '@/theme/tokens';

const ERRORS: Record<string, string> = {
  denied: 'Google sign-in was cancelled.',
  state: 'Sign-in expired. Try again.',
  setup: 'Pulse’s server isn’t fully set up yet.',
  server: 'Google sign-in failed. Try again, or use email.',
};

export default function WelcomeScreen() {
  const params = useLocalSearchParams<{ error?: string }>();
  const { google } = useAccount();
  const connecting = !!useReturnTo();
  const [mode, setMode] = useState<'signup' | 'login'>(connecting ? 'login' : 'signup');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(params.error ? (ERRORS[params.error] ?? ERRORS.server) : null);

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      if (mode === 'signup') await signUp(email, password, name);
      else await logIn(email, password);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Can’t reach Pulse. Check your connection.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Screen>
        <View style={{ gap: 10, paddingTop: 28, paddingBottom: 8 }}>
          <View style={{ width: 52, height: 52, borderRadius: 16, backgroundColor: colors.accentTint, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="heart" size={26} color={colors.accent} />
          </View>
          <T v="title" style={{ fontSize: 32 }}>{connecting ? 'Sign in to connect Claude' : 'Your health, food and training in one place'}</T>
          <T style={{ color: colors.textSoft, fontSize: 15, lineHeight: 22 }}>
            {connecting
              ? 'Use your Pulse account, or create one. You choose what to allow on the next screen.'
              : 'Pulse reads your sleep, heart and activity data, plans your training around it, and adjusts after every set you log.'}
          </T>
        </View>

        <Card style={{ gap: 14 }}>
          {google && (
            <>
              <Button title="Continue with Google" onPress={continueWithGoogle} />
              <Row gap={10}>
                <View style={{ flex: 1, height: 1, backgroundColor: colors.line }} />
                <T v="small">or with email</T>
                <View style={{ flex: 1, height: 1, backgroundColor: colors.line }} />
              </Row>
            </>
          )}
          {mode === 'signup' && (
            <Field label="Name">
              <TextField label="Name" value={name} onChangeText={setName} placeholder="What should Coach call you?" autoComplete="name" />
            </Field>
          )}
          <Field label="Email">
            <TextField label="Email" value={email} onChangeText={setEmail} placeholder="you@example.com" keyboardType="email-address" autoCapitalize="none" autoComplete="email" />
          </Field>
          <Field label="Password" hint={mode === 'signup' ? 'At least 8 characters.' : undefined}>
            <TextField
              label="Password"
              value={password}
              onChangeText={setPassword}
              placeholder="••••••••"
              secureTextEntry
              autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
              onSubmitEditing={submit}
            />
          </Field>
          {error && <T style={{ color: colors.calories }}>{error}</T>}
          {busy ? (
            <ActivityIndicator color={colors.accent} />
          ) : (
            <Button title={mode === 'signup' ? 'Create account' : 'Log in'} kind={google ? 'secondary' : undefined} onPress={submit} disabled={!email || !password} />
          )}
        </Card>

        {!connecting && <Button title="Try it with sample data" kind="secondary" onPress={startDemo} />}

        <Pressable accessibilityRole="button" onPress={() => { setMode(mode === 'signup' ? 'login' : 'signup'); setError(null); }} style={{ alignSelf: 'center', padding: 12 }}>
          <T style={{ color: colors.textSoft }}>
            {mode === 'signup' ? 'Already have an account? ' : 'New to Pulse? '}
            <T style={{ color: colors.accent, fontFamily: fonts.semibold }}>{mode === 'signup' ? 'Log in' : 'Create an account'}</T>
          </T>
        </Pressable>
      </Screen>
    </KeyboardAvoidingView>
  );
}
