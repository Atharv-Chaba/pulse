// The step before Google's consent screen, shared by Connect and onboarding: how to get Samsung
// Health data into Google Health, and the disclosure Google requires (what is read and why).
// https://developers.google.com/health/app-verification#in-app_disclosure_requirements
import { Button, Card, Row, T } from '@/components/ui';
import { colors } from '@/theme/tokens';
import { googleHealth } from './provider';

export type GoogleSource = 'google' | 'samsung';

/** Reasons /api/google/callback sends back in ?reason=. */
export const GOOGLE_ERRORS: Record<string, string> = {
  denied: 'You cancelled, so Google Health isn’t connected.',
  'no-scopes': 'Pulse needs at least one kind of data. Connect again and tick what you want to share.',
  'not-linked': 'This Google account has no Google Health profile yet. Sign in to the Google Health app with it, then connect again.',
  'no-refresh': 'Google didn’t grant ongoing access. Remove Pulse at myaccount.google.com/permissions, then connect again.',
  state: 'The connection timed out, or your account changed on the way. Try again from this screen.',
  'signed-out': 'Your Pulse session ended. Log in again, then connect.',
  server: 'Pulse couldn’t connect to Google Health. Try again.',
  setup: 'Google Health isn’t available on this server.',
};

// Menu names from developer.samsung.com/health (Health Connect) and support.google.com/googlehealth/answer/14506680.
const SAMSUNG_STEPS = [
  'In Samsung Health, open Settings → Health Connect. Allow it to share your steps, sleep, weight and exercise.',
  'Install the Google Health app and sign in with your personal Google account.',
  'In Google Health, open Connections → Partner apps. Under “Add connections”, set up syncing and allow the same data.',
  'Come back here and connect with that Google account.',
];

export function GoogleHealthSetup({ source, onCancel }: { source: GoogleSource; onCancel: () => void }) {
  return (
    <>
      {source === 'samsung' ? (
        <Card style={{ gap: 12 }}>
          <T style={{ color: colors.textSoft, lineHeight: 20 }}>
            Samsung Health can’t connect to Pulse directly. On your Android phone it shares with Health Connect, and the Google Health app passes that on.
          </T>
          {SAMSUNG_STEPS.map((s, n) => (
            <Row key={s} gap={10} style={{ alignItems: 'flex-start' }}>
              <T v="number" style={{ width: 20, color: colors.accent }}>{n + 1}</T>
              <T style={{ flex: 1, fontSize: 13, lineHeight: 19, color: colors.textSoft }}>{s}</T>
            </Row>
          ))}
          <T v="small" style={{ lineHeight: 18 }}>
            New data can lag until both apps have synced. Samsung doesn’t list resting heart rate or heart rate variability among the data it shares, so those may stay empty.
          </T>
        </Card>
      ) : (
        <T style={{ color: colors.textSoft, lineHeight: 20 }}>
          Use the personal Google account you’re signed in with in the Google Health app. Work and school accounts don’t work with Google Health.
        </T>
      )}
      <Card>
        <T v="strong" style={{ fontSize: 15 }}>What Pulse reads</T>
        <T style={{ color: colors.textSoft, lineHeight: 20 }}>
          Pulse collects your steps, calories burned, sleep, resting heart rate, heart rate variability and weight from Google Health to show your trends, work out your readiness and set your training and food targets.
        </T>
        <T style={{ color: colors.textSoft, lineHeight: 20 }}>
          Daily totals are saved in your Pulse account. If you connect Claude to Pulse, Claude can read them too. Pulse can’t change anything in Google Health, and you can disconnect at any time.
        </T>
      </Card>
      <Button title="Connect with Google" onPress={() => void googleHealth.requestAccess()} />
      <Button title="Cancel" kind="ghost" onPress={onCancel} />
    </>
  );
}
