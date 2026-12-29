// A short message at the bottom of the screen after a delete, with a way to take it back.
import { useEffect, useSyncExternalStore } from 'react';
import { Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { TAB_BAR_HEIGHT, T } from '@/components/ui';
import { actions } from '@/store';
import type { Meal, Workout } from '@/store/types';
import { colors, radius } from '@/theme/tokens';

type Notice = { id: number; text: string; undo: () => void };
const SHOWN_MS = 7000;
let notice: Notice | null = null;
let count = 0;
const listeners = new Set<() => void>();
function show(next: Notice | null) {
  notice = next;
  listeners.forEach((l) => l());
}

/** Deletes a meal or workout and offers to put it back. */
export function removeWithUndo(entry: Meal | Workout) {
  actions.removeEntry(entry.id);
  const text = 'slot' in entry ? `${entry.slot} deleted` : `${entry.name.split(' ·')[0]} deleted`;
  show({ id: ++count, text, undo: () => actions.restoreEntry(entry) });
}

export function UndoBar() {
  const now = useSyncExternalStore((l) => (listeners.add(l), () => void listeners.delete(l)), () => notice, () => null);
  const insets = useSafeAreaInsets();
  const id = now?.id;
  useEffect(() => {
    if (!id) return;
    const t = setTimeout(() => notice?.id === id && show(null), SHOWN_MS);
    return () => clearTimeout(t);
  }, [id]);
  if (!now) return null;
  return (
    <View
      accessibilityRole="alert"
      style={{
        position: 'absolute', left: 16, right: 16, bottom: insets.bottom + TAB_BAR_HEIGHT + 24, minHeight: 52, paddingLeft: 16, paddingRight: 4,
        flexDirection: 'row', alignItems: 'center', borderRadius: radius.control, backgroundColor: '#232A35', borderWidth: 1, borderColor: colors.lineStrong,
      }}>
      <T style={{ flex: 1 }}>{now.text}</T>
      <Pressable
        accessibilityRole="button"
        onPress={() => {
          now.undo();
          show(null);
        }}
        style={{ minHeight: 48, paddingHorizontal: 14, justifyContent: 'center' }}>
        <T v="strong" style={{ color: colors.accent }}>Undo</T>
      </Pressable>
    </View>
  );
}
