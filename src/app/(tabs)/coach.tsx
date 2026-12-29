// Two jobs, kept apart: the text box logs food and sets on this device; questions go to the
// user's own Claude, which reads Pulse through the connector.
import { router } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { useRef, useState } from 'react';
import { FlatList, KeyboardAvoidingView, Platform, Pressable, ScrollView, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Note } from '@/components/claude';
import { Icon } from '@/components/icon';
import { MealCard, WorkoutCard } from '@/components/log-cards';
import { Card, Chip, IconButton, Row, ScreenBase, T, useTabBarSpace } from '@/components/ui';
import { hideUndo, removeWithUndo } from '@/components/undo';
import { copyAndOpenClaude, saveSettings, useClaude } from '@/lib/claude';
import { Hands, replyTo } from '@/lib/coach';
import { handoff } from '@/lib/handoff';
import { suggestions } from '@/lib/suggestions';
import { uid } from '@/lib/dates';
import { actions, isDemo, useStore, workoutOf } from '@/store';
import type { ChatMessage } from '@/store/types';
import { colors, fonts } from '@/theme/tokens';

const HANDS: Hands = {
  remove: (entries) => removeWithUndo(entries),
  open: (to) => (to === 'train' ? router.navigate('/train') : router.push({ pathname: '/log/[id]', params: { id: to.entry } })),
};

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
  return (
    <View style={{ maxWidth: '92%', gap: 10 }}>
      <T style={{ color: '#E4E8EE', lineHeight: 21 }}>{m.text}</T>
      {m.claude && <AskButton question={m.claude} />}
    </View>
  );
}

/** Hands what Coach couldn't do to the person's own Claude, already written. */
function AskButton({ question }: { question: string }) {
  const { ready, status } = useClaude();
  const asking = !question.startsWith('Please do this');
  const [problem, setProblem] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  return (
    <View style={{ gap: 6, alignItems: 'flex-start' }}>
      <Pressable
        accessibilityRole="button"
        accessibilityHint={ready ? 'Copies the question and opens Claude' : 'Opens Claude setup'}
        onPress={async () => (ready ? setNote(await copyAndOpenClaude(question)) : router.push('/claude'))}
        style={{ minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14, borderRadius: 22, borderWidth: 1, borderColor: colors.lineStrong, backgroundColor: colors.surface2 }}>
        <Icon name="sparkle" size={16} color={colors.accent} />
        <T v="strong">{ready ? (asking ? 'Ask Claude this' : 'Let Claude do this') : asking ? 'Set up Claude to answer this' : 'Set up Claude to do this'}</T>
      </Pressable>
      {ready && !asking && !status?.editEnabled && (
        <Pressable
          accessibilityRole="button"
          onPress={() => void saveSettings({ editEnabled: true }).then(() => setProblem(false), () => setProblem(true))}
          style={{ minHeight: 44, justifyContent: 'center' }}>
          <T style={{ color: colors.accent, lineHeight: 20 }}>Claude can add entries but not change them. Tap to let it edit and delete too.</T>
        </Pressable>
      )}
      {problem && <Note error>That didn’t save. Check your connection and try again.</Note>}
      {note && <Note>{note}</Note>}
    </View>
  );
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

/** While typing: send it to Claude instead, for anything longer or trickier than a quick log. */
function ToClaude({ onPress }: { onPress: () => void }) {
  return (
    <View style={{ flexDirection: 'row', paddingHorizontal: 12, paddingTop: 8 }}>
      <Chip label="Send to Claude instead" onPress={onPress} />
    </View>
  );
}

/** Likely next messages, one tap each, so common things need no typing. */
function Suggestions({ onPick }: { onPick: (text: string) => void }) {
  const s = useStore((x) => x);
  const hour = new Date().getHours();
  const picks = suggestions(s, hour);
  if (!picks.length) return null;
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" style={{ flexGrow: 0, flexShrink: 0 }} contentContainerStyle={{ gap: 8, paddingHorizontal: 12, paddingTop: 8 }}>
      {picks.map((p) => <Chip key={p} label={p} onPress={() => onPick(p)} />)}
    </ScrollView>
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
  const { ready } = useClaude();

  async function toClaude() {
    const body = text.trim();
    if (!ready) return router.push('/claude');
    const before = chat.findLast((m) => m.role === 'user')?.text;
    // Copy and open inside the tap: phones block both after a wait.
    const note = copyAndOpenClaude(handoff(body, before));
    setText('');
    setAsking(false);
    actions.pushMessages({ id: uid(), role: 'user', text: body }, { id: uid(), role: 'coach', text: `${await note} What Claude logs or changes shows up here when you come back.` });
  }

  function send(said = text) {
    const body = said.trim();
    if (!body) return;
    if (said === text) setText('');
    setAsking(false);
    // The bar is about the message before; typing "undo" does the same job.
    hideUndo();
    actions.pushMessages({ id: uid(), role: 'user', text: body }, ...replyTo(body, HANDS));
  }

  return (
    <ScreenBase>
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: colors.bg }}>
      <Row style={{ paddingHorizontal: 20, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: colors.surface2, gap: 12 }}>
        <View style={{ flex: 1, gap: 2 }}>
          <T style={{ fontFamily: fonts.display, fontSize: 20 }}>Coach</T>
          <T v="small">Log, change or ask about your day. Say “help” for more.</T>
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

        {text.trim() ? <ToClaude onPress={toClaude} /> : <Suggestions onPick={send} />}
        <Row style={{ paddingHorizontal: 12, paddingTop: 8, paddingBottom: tabSpace }}>
          <IconButton label="Log a meal from a photo" onPress={() => router.push('/snap')} style={{ borderWidth: 1, borderColor: colors.lineStrong }}>
            <Icon name="camera" size={20} />
          </IconButton>
          <Row style={{ flex: 1, minHeight: 48, borderRadius: 24, backgroundColor: colors.surface2, borderWidth: 1, borderColor: typing ? colors.accent : colors.lineStrong, paddingLeft: 16, paddingRight: 4 }}>
            <TextInput
              value={text}
              onChangeText={setText}
              placeholder="Message Coach"
              placeholderTextColor={colors.muted}
              accessibilityLabel="Message Coach"
              multiline
              rows={1}
              style={{ flex: 1, color: colors.text, fontFamily: fonts.body, fontSize: 15, paddingVertical: 12, maxHeight: 120, outlineStyle: 'solid', outlineWidth: 0 }}
              onFocus={() => setTyping(true)}
              onBlur={() => setTyping(false)}
              onSubmitEditing={() => send()}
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
            <IconButton label="Send" size={40} onPress={() => send()} style={{ backgroundColor: colors.accentFill }}>
              <Icon name="send" size={18} color={colors.onAccent} />
            </IconButton>
          </Row>
        </Row>
      </KeyboardAvoidingView>
    </SafeAreaView>
    </ScreenBase>
  );
}
