import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Alert, Animated, Platform, Pressable, View } from 'react-native';

import { Amount } from '@/components/amount';
import { Icon } from '@/components/icon';
import { removeWithUndo } from '@/components/undo';
import { Bar, Button, Card, Row, Screen, T } from '@/components/ui';
import { isActivity, sessionLine, sessionTotals } from '@/lib/activities';
import { setsLine } from '@/lib/correct';
import { fmtNum, fromKey } from '@/lib/dates';
import { actions, doneSets, previousSetsFor, upNext, useStore, workoutVolume } from '@/store';
import { templateExercises } from '@/store/templates';
import { exerciseByName } from '@/lib/exercises';
import { readSaved, writeSaved } from '@/store/persist';
import type { Workout, WorkoutExercise } from '@/store/types';
import { colors, fonts, radius } from '@/theme/tokens';

const REST_SECONDS = 90;

function useNow(active: boolean) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const tick = () => setNow(Date.now());
    const first = setTimeout(tick, 0);
    const id = setInterval(tick, 1000);
    return () => {
      clearTimeout(first);
      clearInterval(id);
    };
  }, [active]);
  return now;
}

/** The running rest, kept on this device so a reload doesn't lose it. */
type Rest = { workout: string; until: number };
const REST_KEY = 'pulse-rest-v1';

function savedRest(): Rest | null {
  try {
    return JSON.parse(readSaved(REST_KEY) ?? 'null');
  } catch {
    return null;
  }
}

function useRest() {
  const [rest, setRest] = useState(savedRest);
  const change = (next: Rest | null) => {
    setRest(next);
    writeSaved(REST_KEY, JSON.stringify(next));
  };
  return [rest, change] as const;
}

const mmss = (sec: number) => `${Math.floor(Math.max(0, sec) / 60)}:${String(Math.max(0, sec) % 60).padStart(2, '0')}`;

const UNIT = { reps: { step: 1, title: 'Reps', short: '' }, sec: { step: 5, title: 'Seconds', short: ' s' }, min: { step: 5, title: 'Minutes', short: ' min' } } as const;

/** Writes a typed value. The store only adds, so this goes through zero to land on the exact number. */
function putValue(ei: number, si: number, field: 'kg' | 'reps', from: number, to: number) {
  actions.adjustSet(ei, si, field, -from);
  actions.adjustSet(ei, si, field, to);
}

/** Set by set entry for one exercise. The set being done is open to edit; tap another to open it instead. */
function Sets({ exercise: e, ei, prev, onDone }: { exercise: WorkoutExercise; ei: number; prev: WorkoutExercise['sets']; onDone: (si: number) => void }) {
  const [picked, setPicked] = useState<number | null>(null);
  // Later sets that had the same weight when this one was opened. Fixed then, so typing "60"
  // over "100" can't pick up a set planned at 6 on the way.
  const [follow, setFollow] = useState<{ si: number; sets: number[] } | null>(null);
  const unit = e.unit ?? 'reps';
  const u = UNIT[unit];
  // Weight only for loaded lifts; holds and yoga count seconds or minutes.
  const weighted = exerciseByName(e.name)?.kind === 'load' || e.sets.some((x) => x.kg > 0);
  const show = (x: { kg: number; reps: number }) => (weighted ? `${x.kg} kg × ${x.reps}${u.short}` : `${x.reps}${u.short || ' reps'}`);
  const open = picked ?? e.sets.findIndex((x) => !x.done);

  function setWeight(si: number, kg: number) {
    const from = e.sets[si].kg;
    if (kg === from) return;
    const sets = follow?.si === si ? follow.sets : e.sets.flatMap((x, j) => (j > si && !x.done && x.kg === from ? [j] : []));
    setFollow({ si, sets });
    for (const j of [si, ...sets]) if (j === si || (!e.sets[j].done && e.sets[j].kg === from)) putValue(ei, j, 'kg', from, kg);
  }
  function openSet(si: number | null) {
    setPicked(si);
    setFollow(null);
  }

  return (
    <>
      {e.sets.map((x, si) => {
        const last = prev[si] ? `Last ${show(prev[si])}` : '';
        const check = (
          <DoneCheck
            done={x.done}
            label={`Set ${si + 1} done`}
            onPress={() => {
              actions.toggleSet(ei, si);
              openSet(null);
              if (!x.done) onDone(si);
            }}
          />
        );
        const row = { backgroundColor: x.done ? colors.doneRow : colors.surface2, borderRadius: radius.inner, paddingHorizontal: 4, paddingVertical: 4 } as const;
        if (si !== open)
          return (
            <Row key={si} style={row}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Edit set ${si + 1}, ${show(x)}`}
                onPress={() => openSet(si)}
                style={{ flex: 1, minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <T v="number" style={{ width: 24, textAlign: 'center', color: colors.muted }}>{si + 1}</T>
                <T v="number" style={{ flex: 1 }}>{show(x)}</T>
              </Pressable>
              {check}
            </Row>
          );
        return (
          <View key={si} style={[row, { gap: 8, paddingBottom: 10, borderWidth: 1, borderColor: colors.accent, padding: 3 }]}>
            <Row>
              <T v="number" style={{ width: 24, textAlign: 'center' }}>{si + 1}</T>
              <T v="small" style={{ flex: 1, fontSize: 13 }}>{last}</T>
              {check}
            </Row>
            <Row gap={10} style={{ flexWrap: 'wrap', paddingHorizontal: 6 }}>
              {weighted && (
                <View style={{ flex: 1, minWidth: 136, gap: 4 }}>
                  <T v="small" style={{ textAlign: 'center' }}>Weight, kg</T>
                  <Amount label={`Set ${si + 1} weight`} unit="kg" value={x.kg} step={2.5} max={1000} onChange={(kg) => setWeight(si, kg)} style={{ width: '100%' }} />
                </View>
              )}
              <View style={{ flex: 1, minWidth: 136, gap: 4 }}>
                <T v="small" style={{ textAlign: 'center' }}>{u.title}</T>
                <Amount label={`Set ${si + 1} ${unit}`} value={x.reps} step={u.step} max={3600} onChange={(n) => putValue(ei, si, 'reps', x.reps, Math.round(n))} style={{ width: '100%' }} />
              </View>
            </Row>
          </View>
        );
      })}
      <Pressable
        accessibilityRole="button"
        onPress={() => {
          actions.addSet(ei);
          setFollow(null);
        }}
        style={{ height: 44, borderRadius: radius.inner, borderWidth: 1, borderStyle: 'dashed', borderColor: colors.lineStrong, alignItems: 'center', justifyContent: 'center' }}>
        <T style={{ color: colors.textSoft, fontFamily: fonts.semibold, fontSize: 13 }}>+ Add set</T>
      </Pressable>
    </>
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
    <Pressable accessibilityRole="checkbox" aria-checked={done} accessibilityLabel={label} onPress={onPress} hitSlop={4}>
      <Animated.View
        style={{
          width: 44,
          height: 44,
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

/** A finished workout: tap for its exercises, to edit or to delete it. */
function PastWorkout({ w }: { w: Workout }) {
  const [open, setOpen] = useState(false);
  const volume = sessionTotals(w).kg;
  return (
    <Card style={{ gap: 10 }}>
      <Pressable accessibilityRole="button" aria-expanded={open} onPress={() => setOpen(!open)} style={{ minHeight: 44, justifyContent: 'center', gap: 4 }}>
        <Row style={{ justifyContent: 'space-between' }}>
          <T v="strong" style={{ flex: 1 }}>{w.name}</T>
          <T v="small">{fromKey(w.date).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })}</T>
        </Row>
        <T v="small">{sessionLine(w)}{volume ? ` · ${fmtNum(volume)} kg volume` : ''}{open && w.by === 'claude' ? ' · Added by Claude' : ''}</T>
      </Pressable>
      {open && (
        <>
          <View style={{ gap: 8 }}>
            {w.exercises.map((e, i) => {
              const unit = e.unit === 'sec' ? ' s' : '';
              const did = e.sets.filter((x) => x.done);
              return (
                <Row key={i} style={{ alignItems: 'flex-start' }}>
                  <T style={{ flex: 1, fontSize: 13 }}>{e.name}</T>
                  <T v="small" style={{ flex: 1, textAlign: 'right', fontSize: 13 }}>
                    {isActivity(e) && did.length ? setsLine({ ...e, sets: did }) : did.map((x) => (x.kg ? `${x.kg}×${x.reps}` : `${x.reps}${unit}`)).join(', ')}
                  </T>
                </Row>
              );
            })}
          </View>
          <Row gap={10}>
            <Button title="Delete" kind="ghost" onPress={() => removeWithUndo(w)} style={{ flex: 1 }} />
            <Button title="Edit" kind="secondary" onPress={() => router.push({ pathname: '/log/[id]', params: { id: w.id } })} style={{ flex: 1 }} />
          </Row>
        </>
      )}
    </Card>
  );
}

export default function TrainScreen() {
  const s = useStore((x) => x);
  const w = s.activeWorkout;
  const [resting, setRest] = useRest();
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
  const elapsed = Math.max(0, Math.floor((now - (w.startedAt ?? now)) / 1000));
  const complete = (i: number) => w.exercises[i].sets.every((x) => x.done);
  const firstOpen = w.exercises.findIndex((_, i) => !complete(i));
  const current = opened !== null && opened < w.exercises.length ? opened : firstOpen === -1 ? w.exercises.length - 1 : firstOpen;
  const workoutId = w.id;
  const until = resting?.workout === workoutId ? resting.until : 0;
  const rest = Math.floor((until - now) / 1000);
  const extendRest = (sec: number) => setRest({ workout: workoutId, until: until + sec * 1000 });

  function finish() {
    if (Platform.OS === 'web') {
      if (window.confirm(`Finish workout? ${done} of ${total} sets done.`)) { actions.finishWorkout(); setRest(null); setOpened(null); }
      return;
    }
    Alert.alert('Finish workout?', `${done} of ${total} sets done.`, [
      { text: 'Keep going', style: 'cancel' },
      { text: 'Discard', style: 'destructive', onPress: () => actions.discardWorkout() },
      { text: 'Finish', onPress: () => { actions.finishWorkout(); setRest(null); setOpened(null); } },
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
        return (
          <Card key={ei} style={{ gap: 8 }}>
            <View style={{ gap: 4, paddingBottom: 4 }}>
              <T v="small">Exercise {ei + 1} of {w.exercises.length}</T>
              <T v="h2" style={{ fontSize: 24 }}>{e.name}</T>
              {!!muscles && <T style={{ fontSize: 13, color: colors.textSoft }}>{muscles}</T>}
              {!!e.note && <T v="small" style={{ color: colors.textSoft }}>{e.note}</T>}
            </View>
            <Sets
              key={w.id}
              exercise={e}
              ei={ei}
              prev={prev}
              onDone={(si) => {
                // Last set done: move on to the next unfinished exercise.
                setOpened(e.sets.every((y, j) => j === si || y.done) ? null : ei);
                Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
                setRest({ workout: w.id, until: Date.now() + REST_SECONDS * 1000 });
              }}
            />
          </Card>
        );
      })}

      {rest > 0 && (
        <Card style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 12, paddingVertical: 12 }}>
          <View style={{ flexGrow: 1, minWidth: 76 }}>
            <T v="small">Rest</T>
            <T v="display">{mmss(rest)}</T>
          </View>
          <Row>
            <Button title="−15s" kind="ghost" onPress={() => extendRest(-15)} />
            <Button title="+15s" kind="ghost" onPress={() => extendRest(15)} />
            <Button title="Skip" kind="secondary" onPress={() => setRest(null)} />
          </Row>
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
              setRest(null);
              setOpened(null);
            }
          }}
        />
      )}
    </Screen>
  );
}
