// Two jobs, kept apart: the text box logs food and sets on this device; questions go to the
// user's own Claude, which reads Pulse through the connector.
import { router } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { useRef, useState } from 'react';
import { FlatList, KeyboardAvoidingView, Platform, Pressable, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Note } from '@/components/claude';
import { Icon } from '@/components/icon';
import { MealCard, WorkoutCard } from '@/components/log-cards';
import { Card, IconButton, Row, ScreenBase, T, useTabBarSpace } from '@/components/ui';
import { copyAndOpenClaude, useClaude } from '@/lib/claude';
import { replyTo } from '@/lib/coach';
import { uid } from '@/lib/dates';
import { actions, isDemo, useStore, workoutOf } from '@/store';
import type { ChatMessage } from '@/store/types';
import { colors, fonts } from '@/theme/tokens';

const QUESTIONS = [
  'What should I eat for dinner to hit my protein in Pulse?',
  'How did my training go this week in Pulse?',
  'Is my sleep holding back my workouts? Check Pulse.',
];

function Bubble({ m }: { m: ChatMessage }) {
  const card = m.card;
  // A saved card shows the entry as it is now, so edits made anywhere appear here too.
  const meal = useStore((s) => (card?.kind === 'meal' && card.saved ? s.meals.find((x) => x.id === card.meal.id) : undefined));
  const workout = useStore((s) => (card?.kind === 'workout' && card.saved ? workoutOf(s, card.workout) : undefined));
  const save = () => {
    actions.saveCard(m.id);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
  };
  const edit = (id: string) => router.push({ pathname: '/log/[id]', params: { id } });
  if (card?.kind === 'meal')
    return <MealCard meal={meal ?? card.meal} saved={card.saved} gone={card.saved && !meal} onSave={save} onEdit={() => meal && edit(meal.id)} />;
  if (card?.kind === 'workout')
    return <WorkoutCard workout={card.workout} saved={card.saved} gone={card.saved && (!workout || !card.workout.exercises.length)} onSave={save} onEdit={() => workout && edit(workout.id)} />;
  if (m.role === 'user')
    return (
      <View style={{ alignSelf: 'flex-end', maxWidth: '82%', backgroundColor: colors.bubble, borderRadius: 20, borderBottomRightRadius: 6, paddingHorizontal: 14, paddingVertical: 12 }}>
        <T style={{ lineHeight: 20 }}>{m.text}</T>
      </View>
    );
  return <T style={{ maxWidth: '92%', color: '#E4E8EE', lineHeight: 21 }}>{m.text}</T>;
}

/** Sample questions: a tap copies one and opens Claude, or opens setup when it isn't ready. */
function AskClaude({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  const { status, ready } = useClaude();
  const demo = useStore(isDemo);
  const [note, setNote] = useState<string | null>(null);

  if (!open)
    return (
      <Pressable accessibilityRole="button" aria-expanded={false} onPress={onToggle}>
        <Card tone="coach" style={{ flexDirection: 'row', alignItems: 'center', minHeight: 48, paddingVertical: 10 }}>
          <Icon name="sparkle" size={18} color={colors.accent} />
          <T v="strong" style={{ flex: 1 }}>Ask Claude a question</T>
          <Icon name="down" size={18} color={colors.muted} />
        </Card>
      </Pressable>
    );
  return (
    <Card tone="coach" style={{ gap: 4 }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Close Ask Claude"
        aria-expanded
        onPress={onToggle}
        style={{ flexDirection: 'row', alignItems: 'center', minHeight: 44, marginTop: -8 }}>
        <T v="h2" style={{ flex: 1 }}>Ask Claude</T>
        <Icon name="up" size={18} color={colors.muted} />
      </Pressable>
      <T style={{ fontSize: 13, lineHeight: 19, color: colors.coachText }}>
        {ready
          ? 'Tap a question to copy it and open Claude, which answers from your Pulse data.'
          : demo
            ? 'With an account, your own Claude can answer these from your Pulse data.'
            : status?.connected
              ? 'Reading is switched off, so Claude can’t answer from your Pulse data.'
              : 'Connect your own Claude and it answers these from your Pulse data.'}
      </T>
      <View>
        {QUESTIONS.map((q, i) => (
          <Pressable
            key={q}
            accessibilityRole="button"
            accessibilityHint={ready ? 'Copies the question and opens Claude' : 'Opens Claude setup'}
            onPress={async () => (ready ? setNote(await copyAndOpenClaude(q)) : router.push('/claude'))}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48, paddingVertical: 8, borderTopWidth: i ? 1 : 0, borderTopColor: colors.coachLine }}>
            <T v="strong" style={{ flex: 1, lineHeight: 19 }}>{q}</T>
            <Icon name="chevron" size={18} color={colors.muted} />
          </Pressable>
        ))}
      </View>
      {note && <Note>{note}</Note>}
    </Card>
  );
}

export default function CoachScreen() {
  const chat = useStore((s) => s.chat);
  const tabSpace = useTabBarSpace();
  const [text, setText] = useState('');
  // Folds away once the person starts logging, so the reply stays in view.
  const [asking, setAsking] = useState(true);
  const [typing, setTyping] = useState(false);
  const list = useRef<FlatList<ChatMessage>>(null);

  function send() {
    const body = text.trim();
    if (!body) return;
    setText('');
    setAsking(false);
    actions.pushMessages({ id: uid(), role: 'user', text: body }, ...replyTo(body));
  }

  return (
    <ScreenBase>
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: colors.bg }}>
      <Row style={{ paddingHorizontal: 20, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: colors.surface2, gap: 12 }}>
        <View style={{ flex: 1, gap: 2 }}>
          <T style={{ fontFamily: fonts.display, fontSize: 20 }}>Coach</T>
          <T v="small">Logs food and sets here. Claude answers questions.</T>
        </View>
        <IconButton label="Claude settings" onPress={() => router.push('/claude')}>
          <Icon name="sparkle" size={20} />
        </IconButton>
      </Row>

      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <FlatList
          ref={list}
          data={chat}
          keyExtractor={(m) => m.id}
          renderItem={({ item }) => <Bubble m={item} />}
          contentContainerStyle={{ padding: 14, gap: 12 }}
          onContentSizeChange={(_, height) => {
            // On web scrollToEnd misses the footer and animated scrolls get dropped as the list
            // grows; an offset past the end is clamped there.
            if (Platform.OS === 'web') list.current?.scrollToOffset({ offset: height, animated: false });
            else list.current?.scrollToEnd({ animated: true });
          }}
          ListFooterComponent={<AskClaude open={asking} onToggle={() => setAsking((x) => !x)} />}
        />

        <Row style={{ paddingHorizontal: 12, paddingTop: 8, paddingBottom: tabSpace }}>
          <IconButton label="Log a meal from a photo" onPress={() => router.push('/snap')} style={{ borderWidth: 1, borderColor: colors.lineStrong }}>
            <Icon name="camera" size={20} />
          </IconButton>
          <Row style={{ flex: 1, minHeight: 48, borderRadius: 24, backgroundColor: colors.surface2, borderWidth: 1, borderColor: typing ? colors.accent : colors.lineStrong, paddingLeft: 16, paddingRight: 5 }}>
            <TextInput
              value={text}
              onChangeText={setText}
              placeholder="What did you eat or train?"
              placeholderTextColor={colors.muted}
              accessibilityLabel="Log food or sets"
              multiline
              rows={1}
              style={{ flex: 1, color: colors.text, fontFamily: fonts.body, fontSize: 15, paddingVertical: 12, maxHeight: 120, outlineStyle: 'solid', outlineWidth: 0 }}
              onFocus={() => setTyping(true)}
              onBlur={() => setTyping(false)}
              onSubmitEditing={send}
              onKeyPress={(e) => {
                // Multiline inputs don't submit on Enter in browsers; Shift+Enter still adds a line.
                const ev = e.nativeEvent as { key: string; shiftKey?: boolean };
                if (Platform.OS === 'web' && ev.key === 'Enter' && !ev.shiftKey) {
                  e.preventDefault();
                  send();
                }
              }}
              submitBehavior="submit"
              returnKeyType="send"
            />
            <IconButton label="Send" size={38} onPress={send} style={{ backgroundColor: colors.accentFill }}>
              <Icon name="send" size={18} color={colors.onAccent} />
            </IconButton>
          </Row>
        </Row>
      </KeyboardAvoidingView>
    </SafeAreaView>
    </ScreenBase>
  );
}
