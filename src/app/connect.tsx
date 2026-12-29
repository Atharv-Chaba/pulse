// Health data sources on the web app: Google Health (Fitbit, Pixel Watch, and Samsung Health
// through Health Connect) with a Google account,
// Apple Health through an iPhone Shortcut that uploads daily totals with a personal key.
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Platform, Pressable, View } from 'react-native';

import { CopyRow } from '@/components/copy-row';
import { Field } from '@/components/form';
import { Icon, IconName } from '@/components/icon';
import { Button, Card, IconButton, Row, Screen, T } from '@/components/ui';
import { GOOGLE_ERRORS, GoogleHealthSetup, GoogleSource } from '@/health/google-setup';
import { disconnectHealth, finishCloudConnect, healthProvider, healthProviders, syncHealth } from '@/health/sync';
import { createAppleKey, deleteAppleKey, refreshUser, useAccount } from '@/lib/account';
import { ago, fmtMinutes, fmtNum } from '@/lib/dates';
import { goBack } from '@/lib/nav';
import { useToday } from '@/lib/today';
import { isDemo, useStore } from '@/store';
import { colors, fonts, radius } from '@/theme/tokens';

const SHARED_DATA = {
  activity: 'steps and calories',
  measurements: 'heart rate, heart rate variability and weight',
  sleep: 'sleep',
};

const ORIGIN = Platform.OS === 'web' && typeof window !== 'undefined' ? window.location.origin : 'https://pulse-healthapp.vercel.app';
const INGEST_URL = `${ORIGIN}/api/health/ingest`;

const SHORTCUT_STEPS = [
  'Open the Shortcuts app → Automation → New Automation → Time of Day. Choose 9:00 PM, Daily, and “Run Immediately”. Tap New Blank Shortcut.',
  'Add “Find Health Samples”: Type Steps, Start Date is Today. Then add “Calculate Statistics” → Sum. Name the result steps.',
  'Repeat for Active Energy (sum → activeKcal) and Resting Energy (sum → restingKcal).',
  'Add “Find Health Samples”: Resting Heart Rate, Start Date is Today, Limit 1 (→ restingHr). Do the same for Heart Rate Variability (→ hrv) and Weight in kg (→ weightKg).',
  'Optional sleep: “Find Health Samples” Sleep Analysis, Start Date is in the last 1 day; “Get Details” → Duration; “Calculate Statistics” → Sum, in hours (→ sleepHours).',
  'Add “Format Date”: Current Date, Custom format yyyy-MM-dd (→ date).',
  'Add “Get Contents of URL” with the address below. Method POST. Header Authorization = Bearer + your key. Request Body JSON with fields date, steps, activeKcal, restingKcal, restingHr, hrv, weightKg, sleepHours set to the values above.',
  'Tap ▶︎ to run it once and allow Health access. It then uploads every evening by itself.',
];

function SourceCard({ icon, title, detail, onPress }: { icon: IconName; title: string; detail: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress}>
      <Card style={{ flexDirection: 'row', alignItems: 'center' }}>
        <View style={{ width: 44, height: 44, borderRadius: radius.inner, backgroundColor: colors.surface2, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name={icon} size={22} />
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <T v="strong" style={{ fontSize: 15 }}>{title}</T>
          <T v="small">{detail}</T>
        </View>
        <Icon name="chevron" size={18} color={colors.muted} />
      </Card>
    </Pressable>
  );
}

export default function ConnectScreen() {
  const link = useStore((s) => s.healthLink);
  const day = useToday();
  const today = useStore((s) => s.health[day]);
  const account = useAccount();
  const demo = useStore(isDemo);
  const params = useLocalSearchParams<{ google?: string; reason?: string; setup?: string }>();
  const [busy, setBusy] = useState(params.google === 'connected');
  const [appleSetup, setAppleSetup] = useState(params.setup === 'apple');
  const [googleSetup, setGoogleSetup] = useState<GoogleSource | null>(null);
  const [key, setKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(
    params.google && params.google !== 'connected' ? (GOOGLE_ERRORS[params.reason ?? ''] ?? 'Google sign-in did not finish. Try again.') : null
  );

  useEffect(() => {
    if (!params.google) return;
    router.setParams({ google: undefined, reason: undefined });
    if (params.google === 'connected') {
      finishCloudConnect('googlehealth').then((err) => {
        setError(err);
        setBusy(false);
      });
    }
  }, [params.google]);

  // The upload time lives on the account, so read it again after each Apple Health sync.
  const appleSync = link?.provider === 'applehealth' ? link.lastSync : null;
  useEffect(() => {
    if (appleSync) void refreshUser();
  }, [appleSync]);

  async function makeKey() {
    setError(null);
    try {
      setKey(await createAppleKey());
    } catch {
      setError('Couldn’t create a sync key. Check your connection.');
    }
  }

  async function finishApple() {
    setBusy(true);
    setError(await finishCloudConnect('applehealth'));
    setBusy(false);
    setAppleSetup(false);
  }

  async function refresh() {
    setBusy(true);
    await syncHealth(true);
    setBusy(false);
  }

  const provider = healthProviders[link?.provider ?? ''] ?? healthProvider;
  const expired = !!link?.error && /expired|reconnect/i.test(link.error);
  const notShared = link?.provider === 'googlehealth' ? (account.user?.googleHealthMissing ?? []) : [];
  const lastUpload = account.user?.lastIngestAt;

  return (
    <Screen>
      <Row gap={12}>
        <IconButton label="Back" onPress={goBack}>
          <Icon name="back" size={20} />
        </IconButton>
        <View style={{ flex: 1 }}>
          <T v="title" style={{ fontSize: 24 }}>{googleSetup ? `Connect ${googleSetup === 'samsung' ? 'Samsung Health' : 'Google Health'}` : link ? `Synced with ${provider.label}` : appleSetup ? 'Set up Apple Health' : 'Connect your health data'}</T>
          <T v="small">Steps, sleep, heart rate and weight shape your targets</T>
        </View>
      </Row>

      {busy && !link && (
        <Row style={{ justifyContent: 'center', padding: 16 }}>
          <ActivityIndicator color={colors.accent} />
          <T v="small">Connecting…</T>
        </Row>
      )}

      {googleSetup && <GoogleHealthSetup source={googleSetup} onCancel={() => setGoogleSetup(null)} />}

      {link && !appleSetup && !googleSetup && (
        <Card>
          <Row style={{ justifyContent: 'space-between' }}>
            <T v="strong" style={{ fontSize: 15 }}>Today from {provider.label}</T>
            <T style={{ color: expired ? colors.muted : colors.accent, fontFamily: fonts.semibold, fontSize: 12 }}>{expired ? 'Expired' : 'Connected'}</T>
          </Row>
          <Row style={{ justifyContent: 'space-between' }}><T>Steps</T><T v="number">{today?.steps ? fmtNum(today.steps) : '—'}</T></Row>
          <Row style={{ justifyContent: 'space-between' }}><T>Calories burned</T><T v="number">{today ? fmtNum(today.restingKcal + today.activeKcal) : '—'}</T></Row>
          <Row style={{ justifyContent: 'space-between' }}><T>Sleep last night</T><T v="number">{today?.sleepMin ? fmtMinutes(today.sleepMin) : '—'}</T></Row>
          <T v="small">
            {link.error
              ? `Last sync failed: ${link.error}`
              : link.provider === 'applehealth'
                ? lastUpload
                  ? `iPhone last uploaded ${ago(new Date(lastUpload).getTime())}`
                  : 'Waiting for the first upload from your iPhone Shortcut.'
                : link.lastSync
                  ? `Synced ${ago(link.lastSync)}`
                  : 'Not synced yet'}
          </T>
          {notShared.length > 0 && (
            <T v="small" style={{ lineHeight: 18 }}>
              Not shared with Pulse, so left empty: {notShared.map((g) => SHARED_DATA[g]).join('; ')}.
            </T>
          )}
          {error && error !== link.error && <T style={{ color: colors.calories }}>{error}</T>}
          {expired && link.provider === 'googlehealth' ? (
            <Button title="Reconnect Google Health" onPress={() => setGoogleSetup('google')} />
          ) : (
            <Button title={busy ? 'Syncing…' : 'Sync now'} kind="secondary" onPress={refresh} disabled={busy} />
          )}
          {notShared.length > 0 && !expired && <Button title="Change what’s shared" kind="ghost" onPress={() => setGoogleSetup('google')} />}
          {link.provider === 'applehealth' && <Button title="Show Shortcut setup" kind="ghost" onPress={() => setAppleSetup(true)} />}
          <Button
            title="Disconnect"
            kind="ghost"
            onPress={() => {
              if (link.provider === 'applehealth') deleteAppleKey().catch(() => {});
              disconnectHealth();
            }}
          />
        </Card>
      )}

      {demo && (
        <Card>
          <T v="strong">Sources need an account</T>
          <T style={{ color: colors.textSoft, lineHeight: 20 }}>The demo uses sample data. Leave it from your profile and sign up to connect your own.</T>
        </Card>
      )}

      {!demo && !link && !appleSetup && !googleSetup && !busy && (
        <>
          {account.googleHealth && (
            <>
              <SourceCard icon="heart" title="Google Health" detail="Fitbit and Pixel Watch, with your Google account" onPress={() => setGoogleSetup('google')} />
              <SourceCard icon="pulse" title="Samsung Health" detail="Galaxy Watch, through the Google Health app on Android" onPress={() => setGoogleSetup('samsung')} />
            </>
          )}
          <SourceCard icon="progress" title="Apple Health" detail="iPhone and Apple Watch, via a Shortcut that uploads once a day" onPress={() => setAppleSetup(true)} />
          {error && <T style={{ color: colors.calories }}>{error}</T>}
          <T v="small" style={{ lineHeight: 18 }}>
            Read-only. Pulse stores daily totals in your account, never raw samples or location.
            {!account.googleHealth && ' Fitbit, Pixel Watch and Samsung Health can’t be connected here at the moment.'}
          </T>
        </>
      )}

      {appleSetup && (
        <>
          <Card style={{ gap: 12 }}>
            <T v="strong" style={{ fontSize: 15 }}>1. Your personal sync key</T>
            <T v="small" style={{ lineHeight: 18 }}>The Shortcut uses this key to upload to your account. It’s shown once; making a new one stops the old one.</T>
            {key ? (
              <>
                <Field label="Sync key"><CopyRow label="sync key" value={key} /></Field>
                <Field label="Upload address"><CopyRow label="upload address" value={INGEST_URL} /></Field>
              </>
            ) : (
              <Button title={account.user?.hasAppleIngest ? 'Make a new key' : 'Create my key'} onPress={makeKey} />
            )}
          </Card>
          <Card style={{ gap: 12 }}>
            <T v="strong" style={{ fontSize: 15 }}>2. Build the Shortcut on your iPhone</T>
            {SHORTCUT_STEPS.map((s, n) => (
              <Row key={n} gap={10} style={{ alignItems: 'flex-start' }}>
                <T v="number" style={{ width: 20, color: colors.accent }}>{n + 1}</T>
                <T style={{ flex: 1, fontSize: 13, lineHeight: 19, color: colors.textSoft }}>{s}</T>
              </Row>
            ))}
          </Card>
          {error && <T style={{ color: colors.calories }}>{error}</T>}
          <Button title={busy ? 'Checking…' : 'I’ve run it once'} onPress={finishApple} disabled={busy || !account.user?.hasAppleIngest} />
          <Button title="Cancel" kind="ghost" onPress={() => setAppleSetup(false)} />
        </>
      )}
    </Screen>
  );
}
