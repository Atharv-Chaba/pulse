import * as Haptics from 'expo-haptics';
import { useEffect, useState } from 'react';
import { Alert, Animated, Platform, Pressable, View } from 'react-native';

import { Icon } from '@/components/icon';
import { Bar, Button, Card, Row, Screen, T } from '@/components/ui';
import { confirmThen } from '@/lib/confirm';
import { fmtNum, fromKey } from '@/lib/dates';
import { actions, doneSets, previousSetsFor, upNext, useStore, workoutVolume } from '@/store';
import { templateExercises } from '@/store/templates';
import { exerciseByName } from '@/lib/exercises';
import type { Workout } from '@/store/types';
import { colors, fonts, radius } from '@/theme/tokens';

const REST_SECONDS = 90;

function useNow(active: boolean) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [active]);
  return now;
}

const mmss = (sec: number) => `${Math.floor(sec / 60)}:${String(Math.max(0, sec) % 60).padStart(2, '0')}`;

function Stepper({ value, onDec, onInc, label }: { value: string; onDec: () => void; onInc: () => void; label: string }) {
  return (
    <Row gap={2}>
      <Pressable accessibilityLabel={`Less ${label}`} onPress={onDec} hitSlop={4} style={{ width: 22, height: 36, alignItems: 'center', justifyContent: 'center' }}>
        <Icon name="minus" size={14} color={colors.muted} />
      </Pressable>
      <T v="number" style={{ minWidth: 36, textAlign: 'center' }}>{value}</T>
      <Pressable accessibilityLabel={`More ${label}`} onPress={onInc} hitSlop={4} style={{ width: 22, height: 36, alignItems: 'center', justifyContent: 'center' }}>
        <Icon name="plus" size={14} color={colors.muted} />
      </Pressable>
    </Row>
  );
}

/** Set checkbox that pops when ticked, so a completed set registers at a glance. */
function DoneCheck({ done, label, onPress }: { done: boolean; label: string; onPress: () => void }) {
  const scale = useState(() => new Animated.Value(1))[0];
  useEffect(() => {
    if (!done) return;
    scale.setValue(0.7);
    Animated.spring(scale, { toValue: 1, speed: 18, bounciness: 14, useNativeDriver: Platform.OS !== 'web' }).start();
  }, [done, scale]);
  return (
    <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: done }} accessibilityLabel={label} onPress={onPress} hitSlop={4}>
      <Animated.View
        style={{
          width: 40,
          height: 40,
          borderRadius: radius.inner - 4,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: done ? colors.accentFill : 'transparent',
          borderWidth: done ? 0 : 1,
          borderColor: 'rgba(255, 255, 255, 0.2)',
          transform: [{ scale }],
        }}>
        <Icon name="check" size={18} color={done ? colors.onAccent : '#5C6673'} strokeWidth={2.4} />
      </Animated.View>
    </Pressable>
  );
}

/** A finished workout: tap for its exercises and to remove it. */
function PastWorkout({ w }: { w: Workout }) {
  const [open, setOpen] = useState(false);
  return (
    <Card style={{ gap: 10 }}>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={() => setOpen(!open)} style={{ minHeight: 44, justifyContent: 'center', gap: 4 }}>
        <Row style={{ justifyContent: 'space-between' }}>
          <T v="strong" style={{ flex: 1 }}>{w.name}</T>
          <T v="small">{fromKey(w.date).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })}</T>
        </Row>
        <T v="small">{doneSets(w)} sets · {fmtNum(workoutVolume(w))} kg volume{open && w.by === 'claude' ? ' · Added by Claude' : ''}</T>
      </Pressable>
      {open && (
        <>
          <View style={{ gap: 8 }}>
            {w.exercises.map((e, i) => {
              const unit = e.unit === 'sec' ? ' s' : e.unit === 'min' ? ' min' : '';
              return (
                <Row key={i} style={{ alignItems: 'flex-start' }}>
                  <T style={{ flex: 1, fontSize: 13 }}>{e.name}</T>
                  <T v="small" style={{ flex: 1, textAlign: 'right', fontSize: 13 }}>
                    {e.sets.filter((x) => x.done).map((x) => (x.kg ? `${x.kg}×${x.reps}` : `${x.reps}${unit}`)).join(', ')}
                  </T>
                </Row>
              );
            })}
          </View>
          <Button title="Remove workout" kind="ghost" onPress={() => confirmThen(`Remove ${w.name}?`, 'Its sets no longer count toward your progress.', 'Remove', () => actions.removeEntry(w.id))} />
        </>
      )}
    </Card>
  );
}

export default function TrainScreen() {
  const s = useStore((x) => x);
  const w = s.activeWorkout;
  const [restUntil, setRestUntil] = useState<number | null>(null);
  // The exercise the user opened by hand; otherwise the first one with sets left.
  const [opened, setOpened] = useState<number | null>(null);
  const now = useNow(!!w);

  if (!w) {
    const plan = upNext(s);
    const recent = [...s.workouts].sort((a, b) => (b.finishedAt ?? 0) - (a.finishedAt ?? 0)).slice(0, 5);
    return (
      <Screen>
        <View style={{ gap: 2 }}>
          <T v="small" style={{ fontSize: 13 }}>Next workout</T>
          <T v="title">{plan.name} · {plan.focus}</T>
        </View>
        <Card>
          <View style={{ gap: 6 }}>
            {templateExercises(plan, s).map((e) => (
              <View key={e.name} style={{ gap: 2, paddingVertical: 4 }}>
                <Row style={{ justifyContent: 'space-between' }}>
                  <T style={{ fontSize: 14, flex: 1 }}>{e.name}</T>
                  <T v="small" style={{ fontSize: 13 }}>{e.target}</T>
                </Row>
                {!!e.note && <T v="small" style={{ fontSize: 12, color: colors.textSoft }}>{e.note}</T>}
              </View>
            ))}
          </View>
          <Button title="Start workout" onPress={() => actions.startWorkout()} />
        </Card>
        {recent.length > 0 && <T v="strong" style={{ paddingHorizontal: 4, marginTop: 6 }}>Recent workouts</T>}
        {recent.map((r) => (
          <PastWorkout key={r.id} w={r} />
        ))}
      </Screen>
    );
  }

  const total = w.exercises.reduce((n, e) => n + e.sets.length, 0);
  const done = doneSets(w);
  const elapsed = Math.floor((now - (w.startedAt ?? now)) / 1000);
  const complete = (i: number) => w.exercises[i].sets.every((x) => x.done);
  const firstOpen = w.exercises.findIndex((_, i) => !complete(i));
  const current = opened !== null && opened < w.exercises.length ? opened : firstOpen === -1 ? w.exercises.length - 1 : firstOpen;
  const rest = restUntil ? Math.ceil((restUntil - now) / 1000) : 0;

  function finish() {
    if (Platform.OS === 'web') {
      if (window.confirm(`Finish workout? ${done} of ${total} sets done.`)) { actions.finishWorkout(); setRestUntil(null); setOpened(null); }
      return;
    }
    Alert.alert('Finish workout?', `${done} of ${total} sets done.`, [
      { text: 'Keep going', style: 'cancel' },
      { text: 'Discard', style: 'destructive', onPress: () => actions.discardWorkout() },
      { text: 'Finish', onPress: () => { actions.finishWorkout(); setRestUntil(null); setOpened(null); } },
    ]);
  }

  return (
    <Screen>
      <Row style={{ justifyContent: 'space-between' }}>
        <View style={{ flex: 1, gap: 2 }}>
          <T v="h2" style={{ fontSize: 22 }}>{w.name.split(' ·')[0]} day</T>
          <T v="small">{mmss(elapsed)} elapsed · {done}/{total} sets · {fmtNum(workoutVolume(w))} kg</T>
        </View>
        <Button title="Finish" onPress={finish} />
      </Row>
      <Bar progress={done / total} color={colors.accent} height={6} />

      {w.exercises.map((e, ei) => {
        if (ei !== current) return null;
        const muscles = exerciseByName(e.name)?.muscles.map((m) => m[0].toUpperCase() + m.slice(1)).join(', ');
        const prev = previousSetsFor(s, e.name);
        const unit = e.unit ?? 'reps';
        // Weight column only for loaded lifts; holds and yoga count seconds or minutes.
        const weighted = exerciseByName(e.name)?.kind === 'load' || e.sets.some((x) => x.kg > 0);
        const step = unit === 'reps' ? 1 : 5;
        const fmtPrev = (p: { kg: number; reps: number }) => (weighted ? `${p.kg}×${p.reps}` : `${p.reps}${unit === 'reps' ? '' : unit === 'sec' ? 's' : 'm'}`);
        return (
          <Card key={ei} style={{ gap: 8 }}>
            <View style={{ gap: 4, paddingBottom: 4 }}>
              <T v="small">Exercise {ei + 1} of {w.exercises.length}</T>
              <T v="h2" style={{ fontSize: 24 }}>{e.name}</T>
              {!!muscles && <T style={{ fontSize: 13, color: colors.textSoft }}>{muscles}</T>}
              {!!e.note && <T v="small" style={{ color: colors.textSoft }}>{e.note}</T>}
            </View>
            <Row style={{ paddingHorizontal: 4 }}>
              <T v="label" style={{ width: 28 }}>SET</T>
              <T v="label" style={{ flex: 1 }}>LAST</T>
              {weighted && <T v="label" style={{ width: 80, textAlign: 'center' }}>KG</T>}
              <T v="label" style={{ width: 80, textAlign: 'center' }}>{unit === 'reps' ? 'REPS' : unit === 'sec' ? 'SEC' : 'MIN'}</T>
              <View style={{ width: 40 }} />
            </Row>
            {e.sets.map((x, si) => (
              <Row key={si} style={{ backgroundColor: x.done ? colors.doneRow : colors.surface2, borderRadius: radius.inner, paddingHorizontal: 4, paddingVertical: 4 }}>
                <T v="number" style={{ width: 28, textAlign: 'center' }}>{si + 1}</T>
                <T v="small" numberOfLines={1} style={{ flex: 1, fontSize: 12 }}>{prev[si] ? fmtPrev(prev[si]) : '—'}</T>
                {weighted && (
                  <Stepper label="weight" value={String(x.kg)} onDec={() => actions.adjustSet(ei, si, 'kg', -2.5)} onInc={() => actions.adjustSet(ei, si, 'kg', 2.5)} />
                )}
                <Stepper label={unit} value={String(x.reps)} onDec={() => actions.adjustSet(ei, si, 'reps', -step)} onInc={() => actions.adjustSet(ei, si, 'reps', step)} />
                <DoneCheck
                  done={x.done}
                  label={`Set ${si + 1} done`}
                  onPress={() => {
                    actions.toggleSet(ei, si);
                    if (!x.done) {
                      // Last set done: move on to the next unfinished exercise.
                      if (e.sets.every((y, j) => j === si || y.done)) setOpened(null);
                      else setOpened(ei);
                      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
                      setRestUntil(Date.now() + REST_SECONDS * 1000);
                    }
                  }}
                />
              </Row>
            ))}
            <Pressable onPress={() => actions.addSet(ei)} style={{ height: 40, borderRadius: radius.inner, borderWidth: 1, borderStyle: 'dashed', borderColor: colors.lineStrong, alignItems: 'center', justifyContent: 'center' }}>
              <T style={{ color: colors.textSoft, fontFamily: fonts.semibold, fontSize: 13 }}>+ Add set</T>
            </Pressable>
          </Card>
        );
      })}

      {rest > 0 && (
        <Card style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12 }}>
          <View style={{ flex: 1 }}>
            <T v="small">Rest</T>
            <T v="display">{mmss(rest)}</T>
          </View>
          <Button title="−15s" kind="ghost" onPress={() => setRestUntil((r) => (r ?? Date.now()) - 15000)} />
          <Button title="+15s" kind="ghost" onPress={() => setRestUntil((r) => (r ?? Date.now()) + 15000)} />
          <Button title="Skip" kind="secondary" onPress={() => setRestUntil(null)} />
        </Card>
      )}

      {w.exercises.length > 1 && (
        <Card style={{ gap: 0, paddingVertical: 4 }}>
          {w.exercises.map((e, i) => {
            if (i === current) return null;
            const left = e.sets.filter((x) => !x.done).length;
            const firstRow = i === (current === 0 ? 1 : 0);
            return (
              <Pressable
                key={i}
                accessibilityRole="button"
                accessibilityLabel={`${e.name}, ${left ? `${left} sets left` : 'done'}`}
                onPress={() => setOpened(i)}
                style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, borderTopWidth: firstRow ? 0 : 1, borderTopColor: colors.line }}>
                <View style={{ flex: 1, gap: 2 }}>
                  <T v="strong" style={{ color: left ? colors.text : colors.muted }}>{e.name}</T>
                  <T v="small">{e.target ?? `${e.sets.length} sets`}</T>
                </View>
                {left ? <Icon name="chevron" size={18} color={colors.muted} /> : <Icon name="check" size={18} color={colors.accent} strokeWidth={2.4} />}
              </Pressable>
            );
          })}
        </Card>
      )}

      {Platform.OS === 'web' && (
        <Button
          title="Discard workout"
          kind="ghost"
          onPress={() => {
            if (window.confirm('Discard this workout? Its sets won’t be saved.')) {
              actions.discardWorkout();
              setRestUntil(null);
              setOpened(null);
            }
          }}
        />
      )}
    </Screen>
  );
}
