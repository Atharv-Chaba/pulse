// The Claude connector: setup steps, what Claude may do, and what it did lately.
import { router } from 'expo-router';
import { ReactNode, useState } from 'react';
import { Platform, Switch, View } from 'react-native';

import { Note } from '@/components/claude';
import { CopyRow } from '@/components/copy-row';
import { Field, TextField } from '@/components/form';
import { Icon } from '@/components/icon';
import { Button, Card, IconButton, Row, Screen, Skeleton, T } from '@/components/ui';
import { exitDemo, useAccount } from '@/lib/account';
import { claudeError, ClaudeStatus, copyAndOpenClaude, disconnectClaude, PHOTO_PROMPT, refreshClaude, saveSettings, useClaude } from '@/lib/claude';
import { confirmThen } from '@/lib/confirm';
import { ago } from '@/lib/dates';
import { goBack } from '@/lib/nav';
import { isDemo, useStore } from '@/store';
import { colors } from '@/theme/tokens';

function Step({ n, children }: { n: number; children: ReactNode }) {
  return (
    <Row gap={10} style={{ alignItems: 'flex-start' }}>
      <T v="number" style={{ width: 20, lineHeight: 21, color: colors.accent }}>{n}</T>
      <View style={{ flex: 1, gap: 8 }}>{children}</View>
    </Row>
  );
}

const Text = ({ children }: { children: ReactNode }) => <T style={{ lineHeight: 21, color: colors.textSoft }}>{children}</T>;

function Setup({ url }: { url: string }) {
  const [note, setNote] = useState<string | null>(null);
  return (
    <Card style={{ gap: 16 }}>
      <Step n={1}><Text>In claude.ai, open Customize → Connectors → Add custom connector.</Text></Step>
      <Step n={2}>
        <Text>Name it Pulse and paste this address. Leave the OAuth client fields empty.</Text>
        <CopyRow label="connector address" value={url} />
      </Step>
      <Step n={3}><Text>Press Connect, then Approve when Pulse opens.</Text></Step>
      <Button title="Copy address and open Claude" onPress={async () => setNote(await copyAndOpenClaude(url))} />
      {note && <Note>{note.startsWith('Copied') ? 'Address copied. Paste it in step 2.' : note}</Note>}
    </Card>
  );
}

function Toggle({ label, value, onChange, disabled }: { label: string; value: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <Row style={{ minHeight: 48, justifyContent: 'space-between', opacity: disabled ? 0.5 : 1 }}>
      <T v="strong" style={{ flex: 1 }}>{label}</T>
      <Switch
        accessibilityLabel={label}
        value={value}
        onValueChange={onChange}
        disabled={disabled}
        trackColor={{ false: colors.lineStrong, true: colors.accentFill }}
        thumbColor={colors.onAccent}
        {...(Platform.OS === 'web' ? { activeThumbColor: colors.onAccent } : null)}
      />
    </Row>
  );
}

/** What each connector tool does, in plain words. */
const DID: Record<string, string> = {
  get_day: 'Read a day’s summary',
  get_meals: 'Read your meals',
  get_workouts: 'Read your workouts',
  get_health: 'Read your health data',
  get_plan: 'Read your plan and goals',
  list_pending_photos: 'Checked for new photos',
  get_meal_photo: 'Looked at a meal photo',
  save_meal_from_photo: 'Added a meal from a photo',
  log_meal: 'Added a meal',
  log_workout: 'Added a workout',
  log_water: 'Added water',
  log_weight: 'Added your weight',
  edit_meal: 'Edited a meal',
  edit_workout: 'Edited a workout',
  delete_entry: 'Deleted an entry',
  set_water: 'Corrected your water',
};

function describe(tool: string) {
  const plain = tool.replace(/_/g, ' ');
  return DID[tool] ?? plain.charAt(0).toUpperCase() + plain.slice(1);
}

function Connected({ status }: { status: ClaudeStatus }) {
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [link, setLink] = useState(status.chatUrl ?? '');
  const [linkNote, setLinkNote] = useState<string | null>(null);

  async function run(fn: () => Promise<void>) {
    setSaving(true);
    setError(null);
    try {
      await fn();
      return true;
    } catch (e) {
      setError(claudeError(e));
      return false;
    } finally {
      setSaving(false);
    }
  }

  async function saveLink() {
    setLinkNote(null);
    const chatUrl = link.trim() || null;
    if (await run(() => saveSettings({ chatUrl }))) setLinkNote(chatUrl ? 'Saved. Pulse opens this chat from now on.' : 'Removed. Pulse opens a new chat.');
  }

  const waiting = status.waiting.length;
  return (
    <>
      <Card>
        <Button
          title={waiting ? 'Copy photo prompt and open Claude' : 'Open Claude'}
          onPress={async () => setNote(await copyAndOpenClaude(waiting ? PHOTO_PROMPT : 'Look at my Pulse data and tell me how today is going'))}
        />
        <Note>{note ?? (waiting ? `${waiting} ${waiting === 1 ? 'photo is' : 'photos are'} waiting.` : 'Tell it what you ate or trained, or ask about your data.')}</Note>
      </Card>

      <Card style={{ gap: 0, paddingVertical: 6 }}>
        <Toggle label="Claude can read Pulse" value={status.enabled} onChange={(enabled) => run(() => saveSettings({ enabled }))} disabled={saving} />
        <View style={{ height: 1, backgroundColor: colors.line }} />
        <Toggle label="Claude can add entries" value={status.enabled && status.writeEnabled} onChange={(writeEnabled) => run(() => saveSettings({ writeEnabled }))} disabled={saving || !status.enabled} />
        <View style={{ height: 1, backgroundColor: colors.line }} />
        <Toggle label="Claude can edit and delete entries" value={status.enabled && status.writeEnabled && status.editEnabled} onChange={(editEnabled) => run(() => saveSettings({ editEnabled }))} disabled={saving || !status.enabled || !status.writeEnabled} />
      </Card>
      {error && <Note error>{error}</Note>}

      <Card style={{ gap: 6 }}>
        <T v="h2">Recent activity</T>
        {status.activity.length === 0 && <T style={{ color: colors.textSoft }}>Claude hasn’t used Pulse yet.</T>}
        {status.activity.slice(0, 8).map((a, i) => (
          <Row key={`${a.at}-${i}`} style={{ minHeight: 32, justifyContent: 'space-between' }}>
            <T style={{ flex: 1, color: a.ok ? colors.text : colors.calories }}>{describe(a.tool)}{a.ok ? '' : ' (didn’t work)'}</T>
            <T v="small">{ago(a.at)}</T>
          </Row>
        ))}
      </Card>

      <Card>
        <Field label="Keep it in one chat (optional)" hint="Paste a claude.ai chat or project link and Pulse opens that instead of a new chat.">
          <TextField label="Claude chat link" value={link} onChangeText={(t) => { setLink(t); setLinkNote(null); }} placeholder="https://claude.ai/chat/…" autoCapitalize="none" autoCorrect={false} inputMode="url" onSubmitEditing={saveLink} />
        </Field>
        {link.trim() !== (status.chatUrl ?? '') && <Button title="Save link" kind="secondary" onPress={saveLink} disabled={saving} />}
        {linkNote && <Note>{linkNote}</Note>}
      </Card>

      <Button
        title="Disconnect Claude"
        kind="ghost"
        disabled={saving}
        onPress={() => confirmThen('Disconnect Claude?', 'It can no longer read or change Pulse. What it already added stays.', 'Disconnect', () => void run(disconnectClaude))}
      />
    </>
  );
}

export default function ClaudeScreen() {
  const { status, failed } = useClaude();
  const { user } = useAccount();
  const demo = useStore(isDemo);

  return (
    <Screen>
      <Row gap={12}>
        <IconButton label="Back" onPress={goBack}>
          <Icon name="back" size={20} />
        </IconButton>
        <T v="title" style={{ flex: 1, fontSize: 24 }}>{status?.connected ? 'Claude is connected' : 'Connect Claude to Pulse'}</T>
      </Row>

      {!status?.connected && (
        <Text>Your own Claude can turn meal photos into entries, log what you tell it, and answer questions about your data. You need a Claude account, no API key.</Text>
      )}

      {!user || demo ? (
        <Card>
          <Text>{demo ? 'The demo has no account to connect. Leave it and sign up to use Claude with your own data.' : 'Sign in and go online to connect Claude.'}</Text>
          {demo && (
            <Button
              title="Leave the demo and sign up"
              onPress={() => {
                exitDemo();
                router.replace('/welcome');
              }}
            />
          )}
        </Card>
      ) : status ? (
        status.connected ? <Connected status={status} /> : <Setup url={status.mcpUrl} />
      ) : failed ? (
        <Card>
          <Text>Couldn’t load the connector. Check your connection.</Text>
          <Button title="Try again" onPress={() => void refreshClaude()} />
        </Card>
      ) : (
        <Card style={{ gap: 14 }}>
          <Skeleton width="90%" height={16} />
          <Skeleton width="100%" height={44} />
          <Skeleton width="70%" height={16} />
        </Card>
      )}
    </Screen>
  );
}
