import { router } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { useRef, useState } from 'react';
import { ActivityIndicator, FlatList, KeyboardAvoidingView, Platform, ScrollView, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Icon } from '@/components/icon';
import { MealCard, WorkoutCard } from '@/components/log-cards';
import { Chip, IconButton, Row, T, useTabBarSpace, ScreenBase } from '@/components/ui';
import { coachMode, sendToCoach } from '@/lib/coach';
import { uid } from '@/lib/dates';
import { actions, useStore } from '@/store';
import type { ChatMessage } from '@/store/types';
import { colors, fonts } from '@/theme/tokens';

const SUGGESTIONS = ['What should I eat for dinner?', 'Plan my next workout', 'Why am I tired?'];

function Bubble({ m }: { m: ChatMessage }) {
  if (m.card?.kind === 'meal')
    return <MealCard meal={m.card.meal} saved={m.card.saved} onSave={() => { actions.saveCard(m.id); Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success); }} />;
  if (m.card?.kind === 'workout')
    return <WorkoutCard workout={m.card.workout} saved={m.card.saved} onSave={() => { actions.saveCard(m.id); Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success); }} />;
  if (m.role === 'user')
    return (
      <View style={{ alignSelf: 'flex-end', maxWidth: '82%', backgroundColor: colors.bubble, borderRadius: 20, borderBottomRightRadius: 6, paddingHorizontal: 14, paddingVertical: 12 }}>
        <T style={{ lineHeight: 20 }}>{m.text}</T>
      </View>
    );
  return <T style={{ maxWidth: '92%', color: '#E4E8EE', lineHeight: 21 }}>{m.text}</T>;
}

export default function CoachScreen() {
  const chat = useStore((s) => s.chat);
  const tabSpace = useTabBarSpace();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const list = useRef<FlatList<ChatMessage>>(null);

  async function send(msg: string) {
    const body = msg.trim();
    if (!body || busy) return;
    setText('');
    actions.pushMessages({ id: uid(), role: 'user', text: body });
    setBusy(true);
    try {
      actions.pushMessages(...(await sendToCoach(body)));
    } catch (e) {
      actions.pushMessages({ id: uid(), role: 'coach', text: `I couldn't reach the coach service (${(e as Error).message}). Try again in a moment.` });
    } finally {
      setBusy(false);
    }
  }

  return (
    <ScreenBase>
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: colors.bg }}>
      <Row style={{ paddingHorizontal: 20, paddingTop: 12, paddingBottom: 12, borderBottomWidth: 1, borderBottomColor: colors.surface2, gap: 12 }}>
        <View style={{ flex: 1, gap: 2 }}>
          <T style={{ fontFamily: fonts.display, fontSize: 20 }}>Coach</T>
          <Row gap={6}>
            <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: coachMode === 'ai' ? colors.good : colors.carbs }} />
            <T v="small">{coachMode === 'ai' ? 'AI coach · knows your day' : 'Offline mode · logging only'}</T>
          </Row>
        </View>
      </Row>

      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <FlatList
          ref={list}
          data={chat}
          keyExtractor={(m) => m.id}
          renderItem={({ item }) => <Bubble m={item} />}
          contentContainerStyle={{ padding: 14, gap: 12 }}
          onContentSizeChange={() => list.current?.scrollToEnd({ animated: true })}
          ListFooterComponent={busy ? <ActivityIndicator color={colors.accent} style={{ alignSelf: 'flex-start' }} /> : undefined}
        />

        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingHorizontal: 14, paddingVertical: 6 }} style={{ flexGrow: 0 }}>
          {SUGGESTIONS.map((q) => (
            <Chip key={q} label={q} onPress={() => send(q)} />
          ))}
        </ScrollView>

        <Row style={{ paddingHorizontal: 12, paddingTop: 4, paddingBottom: tabSpace }}>
          <IconButton label="Log a meal from a photo" onPress={() => router.push('/snap')} style={{ borderWidth: 1, borderColor: colors.lineStrong }}>
            <Icon name="camera" size={20} />
          </IconButton>
          <Row style={{ flex: 1, minHeight: 48, borderRadius: 24, backgroundColor: colors.surface2, borderWidth: 1, borderColor: colors.lineStrong, paddingLeft: 16, paddingRight: 5 }}>
            <TextInput
              value={text}
              onChangeText={setText}
              placeholder="Ate, trained, or ask anything…"
              placeholderTextColor={colors.muted}
              accessibilityLabel="Message Coach"
              multiline
              rows={1}
              style={{ flex: 1, color: colors.text, fontFamily: fonts.body, fontSize: 15, paddingVertical: 12, maxHeight: 120 }}
              onSubmitEditing={() => send(text)}
              onKeyPress={(e) => {
                // Multiline inputs don't submit on Enter in browsers; Shift+Enter still adds a line.
                const ev = e.nativeEvent as { key: string; shiftKey?: boolean };
                if (Platform.OS === 'web' && ev.key === 'Enter' && !ev.shiftKey) {
                  e.preventDefault();
                  send(text);
                }
              }}
              submitBehavior="submit"
              returnKeyType="send"
            />
            <IconButton label="Send" size={38} onPress={() => send(text)} style={{ backgroundColor: colors.accent }}>
              <Icon name="send" size={18} color={colors.onAccent} />
            </IconButton>
          </Row>
        </Row>
      </KeyboardAvoidingView>
    </SafeAreaView>
    </ScreenBase>
  );
}
