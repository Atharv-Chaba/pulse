import { useEffect, useState } from 'react';
import { Animated, Platform, View } from 'react-native';

import { Icon } from '@/components/icon';
import { Button, Card, Row, Stat, T } from '@/components/ui';
import { fmtNum } from '@/lib/dates';
import { totals } from '@/lib/foods';
import { e1rm } from '@/lib/parse';
import { workoutVolume, doneSets } from '@/store';
import type { Meal, Workout } from '@/store/types';
import { colors, fonts } from '@/theme/tokens';

export function MacroLine({ kcal, protein, carbs, fat }: { kcal: number; protein: number; carbs: number; fat: number }) {
  return (
    <Row style={{ justifyContent: 'space-between', paddingTop: 8, borderTopWidth: 1, borderTopColor: colors.line }}>
      <T v="number" style={{ fontSize: 14 }}>{fmtNum(kcal)} kcal</T>
      <T v="number" style={{ fontSize: 14, color: colors.protein }}>{protein} P</T>
      <T v="number" style={{ fontSize: 14, color: colors.carbs }}>{carbs} C</T>
      <T v="number" style={{ fontSize: 14, color: colors.fat }}>{fat} F</T>
    </Row>
  );
}

/** Replaces the Save button once saved: slides in so the change is noticed. */
function SavedNote({ text }: { text: string }) {
  const anim = useState(() => new Animated.Value(0))[0];
  useEffect(() => {
    Animated.spring(anim, { toValue: 1, speed: 16, bounciness: 8, useNativeDriver: Platform.OS !== 'web' }).start();
  }, [anim]);
  return (
    <Animated.View
      style={{
        opacity: anim,
        transform: [{ translateY: anim.interpolate({ inputRange: [0, 1], outputRange: [6, 0] }) }],
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        minHeight: 44,
      }}>
      <Icon name="check" size={18} color={colors.accent} strokeWidth={2.4} />
      <T v="strong" style={{ color: colors.accent }}>{text}</T>
    </Animated.View>
  );
}

export function MealCard({ meal, saved, onSave }: { meal: Meal; saved: boolean; onSave?: () => void }) {
  const t = totals(meal.items);
  return (
    <Card style={{ gap: 10 }}>
      <Row style={{ justifyContent: 'space-between' }}>
        <T v="label" style={{ color: colors.calories, fontFamily: fonts.bold }}>MEAL · {meal.slot.toUpperCase()} {meal.time}</T>
      </Row>
      <View style={{ gap: 6 }}>
        {meal.items.map((i, k) => (
          <Row key={k} style={{ justifyContent: 'space-between' }}>
            <T style={{ fontSize: 13 }}>{i.name} · {i.grams} g</T>
            <T v="small" style={{ fontSize: 13 }}>{i.kcal} kcal · {i.protein} P</T>
          </Row>
        ))}
      </View>
      <MacroLine {...t} />
      {saved ? <SavedNote text="Saved to your food log" /> : onSave && <Button title="Save meal" onPress={onSave} />}
    </Card>
  );
}

export function WorkoutCard({ workout, saved, onSave }: { workout: Workout; saved: boolean; onSave?: () => void }) {
  let best = { name: '', v: 0 };
  for (const e of workout.exercises) for (const s of e.sets) {
    const v = e1rm(s.kg, s.reps);
    if (v > best.v) best = { name: e.name, v };
  }
  return (
    <Card style={{ gap: 10 }}>
      <Row style={{ justifyContent: 'space-between' }}>
        <T v="label" style={{ color: colors.accent, fontFamily: fonts.bold }}>WORKOUT</T>
      </Row>
      {workout.exercises.map((e, k) => (
        <Row key={k} style={{ justifyContent: 'space-between' }}>
          <T style={{ fontSize: 13 }}>{e.name}</T>
          <T v="small" style={{ fontSize: 13 }}>
            {e.sets.length} × {e.sets[0]?.reps}
            {e.unit === 'sec' ? 's' : e.unit === 'min' ? ' min' : ''}
            {e.sets[0]?.kg ? ` · ${e.sets[0].kg} kg` : e.unit && e.unit !== 'reps' ? '' : ' · bodyweight'}
          </T>
        </Row>
      ))}
      <Row style={{ paddingTop: 8, borderTopWidth: 1, borderTopColor: colors.line }}>
        <Stat label="Sets" value={String(doneSets(workout))} />
        <Stat label="Volume" value={`${fmtNum(workoutVolume(workout))} kg`} />
        {best.v > 0 && <Stat label="Best e1RM" value={`${best.v.toFixed(1)} kg`} />}
      </Row>
      {saved ? <SavedNote text="Saved to your workouts" /> : onSave && <Button title="Save workout" onPress={onSave} />}
    </Card>
  );
}
