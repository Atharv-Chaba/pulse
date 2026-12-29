// Web page where a person lets Claude into their Pulse account. /api/oauth/authorize checks
// the request, then sends the browser here with the same query string.
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Platform, View } from 'react-native';

import { Note } from '@/components/claude';
import { Icon, IconName } from '@/components/icon';
import { Button, Card, Row, Screen, Skeleton, T } from '@/components/ui';
import { api, ApiError, exitDemo, useAccount } from '@/lib/account';
import { getReturnTo, setReturnTo } from '@/lib/return-to';
import { isDemo, useStore } from '@/store';
import { colors, fonts } from '@/theme/tokens';

type Details = { clientName: string; redirectHost: string; user: { name: string; email: string | null } };
type Load = { step: 'loading' } | { step: 'ready'; details: Details } | { step: 'invalid' } | { step: 'failed' };

const PATH = '/oauth/consent';
const isClaude = (host: string) => /^([a-z0-9-]+\.)*claude\.(ai|com)$/i.test(host);

/** The request exactly as it arrived (after signing in, from where it was kept). */
function readQuery() {
  if (Platform.OS !== 'web') return '';
  const here = window.location.pathname === PATH ? window.location.search : '';
  return (here || getReturnTo()?.slice(PATH.length) || '').replace(/^\?/, '');
}

/** The server builds this address; still, only follow it to the site the person was shown. */
function leaveTo(redirect: string, host: string) {
  const url = new URL(redirect);
  const known = url.host === host || url.hostname === host;
  if (!known || !['https:', 'http:'].includes(url.protocol)) throw new Error('unexpected redirect');
  window.location.assign(url.toString());
}

function Permission({ icon, text }: { icon: IconName; text: string }) {
  return (
    <Row gap={10} style={{ alignItems: 'flex-start' }}>
      <Icon name={icon} size={18} color={icon === 'check' ? colors.good : colors.muted} strokeWidth={2.2} />
      <T style={{ flex: 1, lineHeight: 20, color: colors.textSoft }}>{text}</T>
    </Row>
  );
}

function Message({ title, text, action }: { title: string; text: string; action?: { title: string; onPress: () => void } }) {
  return (
    <Card style={{ gap: 14 }}>
      <View style={{ gap: 6 }}>
        <T v="h2">{title}</T>
        <T style={{ color: colors.textSoft, lineHeight: 21 }}>{text}</T>
      </View>
      {action && <Button title={action.title} onPress={action.onPress} />}
    </Card>
  );
}

export default function ConsentScreen() {
  const [query] = useState(readQuery);
  const { status, user } = useAccount();
  const demo = useStore(isDemo);
  const [load, setLoad] = useState<Load>({ step: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState<'approve' | 'deny' | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Never usable inside another site's frame, where a tap could be tricked.
  const [framed] = useState(() => Platform.OS === 'web' && window.top !== window.self);

  const userId = demo ? undefined : user?.id;
  const signedOut = status === 'signed-out';
  const usable = !!query && !framed;

  useEffect(() => {
    if (!usable || !signedOut) return;
    setReturnTo(`${PATH}?${query}`);
    router.replace('/welcome');
  }, [usable, signedOut, query]);

  useEffect(() => {
    if (!usable || !userId) return;
    setReturnTo(null);
    let live = true;
    api<Details>(`/api/claude/consent?${query}`)
      .then((details) => live && setLoad({ step: 'ready', details }))
      .catch((e) => {
        if (!live) return;
        if (e instanceof ApiError && e.status === 401) {
          setReturnTo(`${PATH}?${query}`);
          router.replace('/welcome');
        } else setLoad({ step: e instanceof ApiError && e.status === 400 ? 'invalid' : 'failed' });
      });
    return () => {
      live = false;
    };
  }, [usable, userId, query, attempt]);

  async function decide(approve: boolean, host: string) {
    setBusy(approve ? 'approve' : 'deny');
    setError(null);
    try {
      const { redirect } = await api<{ redirect: string }>('/api/claude/consent', { method: 'POST', body: JSON.stringify({ query, approve }) });
      leaveTo(redirect, host);
    } catch (e) {
      setBusy(null);
      setError(e instanceof ApiError && e.status === 400 ? 'This request has expired. Start again from Claude.' : 'That didn’t go through. Check your connection and try again.');
    }
  }

  function retry() {
    setLoad({ step: 'loading' });
    setAttempt((n) => n + 1);
  }

  function leaveDemo() {
    setReturnTo(`${PATH}?${query}`);
    exitDemo();
    router.replace('/welcome');
  }

  if (!usable || load.step === 'invalid')
    return (
      <Screen>
        <Message
          title="This link isn’t a valid request"
          text="It may have expired, or been opened on its own. Go back to Claude, open Customize → Connectors, and press Connect on Pulse again."
          action={{ title: 'Go to Pulse', onPress: () => router.replace('/') }}
        />
      </Screen>
    );
  if (demo)
    return (
      <Screen>
        <Message title="Connecting Claude needs an account" text="You’re in the demo, which has no account to connect. Its changes are removed when you leave." action={{ title: 'Leave the demo and sign in', onPress: leaveDemo }} />
      </Screen>
    );
  if (load.step === 'failed' || (!user && !signedOut))
    return (
      <Screen>
        <Message title="Couldn’t load this request" text="Pulse didn’t answer. Check your connection and try again." action={{ title: 'Try again', onPress: () => (user ? retry() : window.location.reload()) }} />
      </Screen>
    );
  if (load.step === 'loading')
    return (
      <Screen>
        <Card style={{ gap: 16 }}>
          <Skeleton width="80%" height={28} />
          <Skeleton width="60%" height={16} />
          <Skeleton width="100%" height={120} />
        </Card>
      </Screen>
    );

  const { details } = load;
  const name = details.clientName.trim().slice(0, 60) || 'An unnamed app';
  return (
    <Screen>
      <View style={{ gap: 6, paddingTop: 16 }}>
        <T v="title">Let {name} use your Pulse data?</T>
        <T style={{ color: colors.textSoft, lineHeight: 21 }}>
          Signed in as <T style={{ fontFamily: fonts.semibold }}>{details.user.email ?? details.user.name}</T>
        </T>
      </View>

      <Card style={{ gap: 16 }}>
        <View style={{ gap: 10 }}>
          <T v="strong">It can</T>
          <Permission icon="check" text="Read your meals, workouts, health data and goals, and photos you save for it" />
          <Permission icon="check" text="Add meals, workouts, water and weight" />
          <Permission icon="check" text="Edit and delete meals, workouts and water already in your log" />
        </View>
        <View style={{ gap: 10 }}>
          <T v="strong">It can’t</T>
          <Permission icon="close" text="Change your settings, targets or plan" />
          <Permission icon="close" text="See your password" />
        </View>
      </Card>

      {isClaude(details.redirectHost) ? (
        <T style={{ color: colors.textSoft, lineHeight: 20 }}>You’ll go back to {details.redirectHost}. You can disconnect any time in Pulse.</T>
      ) : (
        <Card style={{ borderColor: colors.calories, borderTopColor: colors.calories, gap: 6 }}>
          <T v="strong" accessibilityRole="alert" style={{ color: colors.calories }}>This isn’t claude.ai</T>
          <T style={{ color: colors.textSoft, lineHeight: 20 }}>
            Approving sends access to <T style={{ fontFamily: fonts.semibold }}>{details.redirectHost}</T>. Only continue if you started this yourself and know that address.
          </T>
        </Card>
      )}

      {error && <Note error>{error}</Note>}
      <Row gap={10}>
        <Button title="Deny" kind="secondary" onPress={() => decide(false, details.redirectHost)} disabled={!!busy} style={{ flex: 1 }} />
        <Button
          title="Approve"
          kind={isClaude(details.redirectHost) ? 'primary' : 'secondary'}
          onPress={() => decide(true, details.redirectHost)}
          disabled={!!busy}
          icon={busy === 'approve' ? <ActivityIndicator size="small" color={colors.onAccent} /> : undefined}
          style={{ flex: 1 }}
        />
      </Row>
    </Screen>
  );
}
