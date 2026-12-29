// A short message at the bottom of the screen after a delete, with a way to take it back.
import { usePathname } from 'expo-router';
import { useEffect, useSyncExternalStore } from 'react';
import { Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { TAB_BAR_HEIGHT, T } from '@/components/ui';
import { actions, getState, useStore } from '@/store';
import type { Meal, Workout } from '@/store/types';
import { colors, radius } from '@/theme/tokens';

/** `account`: whose entry it is, so it's never offered to the next person to sign in. */
type Notice = { id: number; text: string; undo: () => void; account: string | null };
const SHOWN_MS = 7000;
/** Coach's message box and suggestions, which the bar sits above there. */
const COACH_BOX = 116;
let notice: Notice | null = null;
let count = 0;
const listeners = new Set<() => void>();
function show(next: Notice | null) {
  notice = next;
  listeners.forEach((l) => l());
}

export const hideUndo = () => show(null);

/** Deletes meals or workouts and offers to put them back. */
export function removeWithUndo(gone: Meal | Workout | (Meal | Workout)[]) {
  const entries = Array.isArray(gone) ? gone : [gone];
  entries.forEach((e) => actions.removeEntry(e.id));
  const [first] = entries;
  const text = entries.length > 1 ? `${entries.length} entries deleted` : 'slot' in first ? `${first.slot} deleted` : `${first.name.split(' ·')[0]} deleted`;
  show({ id: ++count, text, account: getState().accountId, undo: () => entries.forEach((e) => actions.restoreEntry(e)) });
}

export function UndoBar() {
  const now = useSyncExternalStore((l) => (listeners.add(l), () => void listeners.delete(l)), () => notice, () => null);
  const account = useStore((s) => s.accountId);
  const inCoach = usePathname() === '/coach';
  const insets = useSafeAreaInsets();
  const id = now?.id;
  useEffect(() => {
    if (!id) return;
    const t = setTimeout(() => notice?.id === id && show(null), SHOWN_MS);
    return () => clearTimeout(t);
  }, [id]);
  if (!now || now.account !== account) return null;
  return (
    <View
      accessibilityRole="alert"
      style={{
        position: 'absolute', left: 16, right: 16, bottom: insets.bottom + TAB_BAR_HEIGHT + 24 + (inCoach ? COACH_BOX : 0), minHeight: 52, paddingLeft: 16, paddingRight: 4,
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
