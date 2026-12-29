// Shared pieces of the Claude connector: the hand-over button and the photos waiting for it.
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { ReactNode, useState } from 'react';
import { ActivityIndicator, Pressable, View } from 'react-native';

import { Icon } from '@/components/icon';
import { Button, Card, Row, T } from '@/components/ui';
import { claudeError, copyAndOpenClaude, imageUrl, PHOTO_PROMPT, removePhoto, useClaude, WaitingPhoto } from '@/lib/claude';
import { confirmThen } from '@/lib/confirm';
import { fromKey } from '@/lib/dates';
import { useToday } from '@/lib/today';
import { colors, radius } from '@/theme/tokens';

/** One result line under an action: errors in the warning colour. */
export function Note({ children, error }: { children: ReactNode; error?: boolean }) {
  return (
    <T accessibilityRole={error ? 'alert' : undefined} aria-live="polite" style={{ fontSize: 13, lineHeight: 19, color: error ? colors.calories : colors.textSoft }}>
      {children}
    </T>
  );
}

/** The next step for waiting photos: hand the prompt to Claude, or finish setup first. */
export function ProcessPhotosButton() {
  const { status, ready } = useClaude();
  const [note, setNote] = useState<string | null>(null);
  const blocked = !status
    ? null
    : !status.connected
      ? { text: 'Claude isn’t connected yet, so it can’t see your photos.', action: 'Set up Claude' }
      : !ready || !status.writeEnabled
        ? { text: `Claude isn’t allowed to ${ready ? 'add entries' : 'read Pulse'} right now.`, action: 'Open Claude settings' }
        : null;

  if (blocked)
    return (
      <View style={{ gap: 10 }}>
        <Note>{blocked.text}</Note>
        <Button title={blocked.action} onPress={() => router.push('/claude')} />
      </View>
    );
  return (
    <View style={{ gap: 10 }}>
      <Button title="Copy prompt and open Claude" onPress={async () => setNote(await copyAndOpenClaude(PHOTO_PROMPT))} />
      {note && <Note>{note}</Note>}
    </View>
  );
}

function PhotoRow({ photo, first }: { photo: WaitingPhoto; first: boolean }) {
  const [state, setState] = useState<'idle' | 'busy' | string>('idle');
  const today = useToday();
  const day = photo.date === today ? '' : `${fromKey(photo.date).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })}, `;

  function remove() {
    confirmThen('Remove this photo?', 'Claude won’t see it, and it’s deleted from Pulse.', 'Remove', () => {
      setState('busy');
      removePhoto(photo.id).catch((e) => setState(claudeError(e)));
    });
  }

  return (
    <View style={{ borderTopWidth: first ? 0 : 1, borderTopColor: colors.line, paddingVertical: 8, gap: 6 }}>
      <Row gap={12}>
        <Image
          source={{ uri: imageUrl(photo.id) }}
          style={{ width: 52, height: 52, borderRadius: radius.inner, backgroundColor: colors.surface2 }}
          contentFit="cover"
          accessibilityLabel={`${photo.slot} photo`}
        />
        <View style={{ flex: 1, gap: 2 }}>
          <T v="strong">{photo.slot}</T>
          <T v="small" numberOfLines={2}>{day}{photo.time}{photo.note ? ` · ${photo.note}` : ''}</T>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Remove ${photo.slot} photo, ${photo.time}`}
          disabled={state === 'busy'}
          onPress={remove}
          style={{ width: 44, height: 44, marginRight: -10, alignItems: 'center', justifyContent: 'center' }}>
          {state === 'busy' ? <ActivityIndicator size="small" color={colors.muted} /> : <Icon name="trash" size={18} color={colors.muted} />}
        </Pressable>
      </Row>
      {state !== 'idle' && state !== 'busy' && <Note error>{state}</Note>}
    </View>
  );
}

const SHOWN = 3;

export function WaitingCard() {
  const { waiting } = useClaude();
  const [all, setAll] = useState(false);
  if (!waiting.length) return null;
  const shown = all ? waiting : waiting.slice(0, SHOWN);
  return (
    <Card>
      <T v="h2">Waiting for Claude ({waiting.length})</T>
      <View>
        {shown.map((p, i) => (
          <PhotoRow key={p.id} photo={p} first={i === 0} />
        ))}
        {shown.length < waiting.length && (
          <Pressable accessibilityRole="button" onPress={() => setAll(true)} style={{ minHeight: 44, justifyContent: 'center' }}>
            <T v="strong" style={{ color: colors.accent, fontSize: 13 }}>Show {waiting.length - shown.length} more</T>
          </Pressable>
        )}
      </View>
      <ProcessPhotosButton />
    </Card>
  );
}

export function WaitingRow() {
  const n = useClaude().waiting.length;
  if (!n) return null;
  return (
    <Pressable accessibilityRole="button" onPress={() => router.navigate('/fuel')}>
      <Card style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 12 }}>
        <Icon name="camera" size={20} color={colors.accent} />
        <T style={{ flex: 1, fontSize: 13, color: colors.textSoft }}>{n === 1 ? '1 meal photo is' : `${n} meal photos are`} waiting for Claude</T>
        <Icon name="chevron" size={18} color={colors.muted} />
      </Card>
    </Pressable>
  );
}
