import { useEffect, useState } from 'react';
import { Animated, Platform, Pressable, View } from 'react-native';

import { Icon } from '@/components/icon';
import { Button, Card, Row, Stat, T } from '@/components/ui';
import { bodyWeight, burnOf, isActivity, kmText, minutesText, paceText, sessionTotals } from '@/lib/activities';
import { dayName, setsLine } from '@/lib/correct';
import { dayKey, fmtNum } from '@/lib/dates';
import { onlyKcal, totals } from '@/lib/foods';
import { e1rm } from '@/lib/parse';
import { useStore } from '@/store';
import type { Meal, Workout } from '@/store/types';
import { colors, fonts } from '@/theme/tokens';

export function MacroLine({ kcal, protein, carbs, fat, bare }: { kcal: number; protein: number; carbs: number; fat: number; /** Only the calories are known. */ bare?: boolean }) {
  return (
    <Row style={{ justifyContent: 'space-between', paddingTop: 8, borderTopWidth: 1, borderTopColor: colors.line }}>
      <T v="number" style={{ fontSize: 14 }}>{fmtNum(kcal)} kcal</T>
      {!bare && (
        <>
          <T v="number" style={{ fontSize: 14, color: colors.protein }}>{protein} P</T>
          <T v="number" style={{ fontSize: 14, color: colors.carbs }}>{carbs} C</T>
          <T v="number" style={{ fontSize: 14, color: colors.fat }}>{fat} F</T>
        </>
      )}
    </Row>
  );
}

/** Replaces the Save button once saved: slides in so the change is noticed. */
function SavedNote({ text, onEdit }: { text: string; onEdit?: () => void }) {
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
      <T v="strong" style={{ color: colors.accent, flex: 1 }}>{text}</T>
      {onEdit && (
        <Pressable accessibilityRole="button" onPress={onEdit} style={{ minHeight: 44, minWidth: 44, alignItems: 'flex-end', justifyContent: 'center' }}>
          <T v="strong">Edit</T>
        </Pressable>
      )}
    </Animated.View>
  );
}

export function MealCard({ meal, saved, gone, onSave, onEdit }: { meal: Meal; saved: boolean; /** Saved, then deleted. */ gone?: boolean; onSave?: () => void; onEdit?: () => void }) {
  const t = totals(meal.items);
  return (
    <Card style={{ gap: 10 }}>
      <Row style={{ justifyContent: 'space-between' }}>
        <T v="label" style={{ color: colors.calories, fontFamily: fonts.bold }}>MEAL · {meal.slot.toUpperCase()} {meal.date === dayKey() ? meal.time : dayName(meal.date).toUpperCase()}</T>
      </Row>
      <View style={{ gap: 6 }}>
        {meal.items.map((i, k) => (
          <Row key={k} style={{ justifyContent: 'space-between' }}>
            <T style={{ fontSize: 13 }}>{i.name}{i.grams ? ` · ${i.grams} g` : ''}</T>
            <T v="small" style={{ fontSize: 13 }}>{i.kcal} kcal{onlyKcal(i) ? '' : ` · ${i.protein} P`}</T>
          </Row>
        ))}
      </View>
      <MacroLine {...t} bare={meal.items.every(onlyKcal)} />
      {gone ? <T v="small">Deleted from your food log</T> : saved ? <SavedNote text="Saved to your food log" onEdit={onEdit} /> : onSave && <Button title="Save meal" onPress={onSave} />}
    </Card>
  );
}

export function WorkoutCard({ workout, saved, gone, onSave, onEdit }: { workout: Workout; saved: boolean; gone?: boolean; onSave?: () => void; onEdit?: () => void }) {
  const t = sessionTotals(workout);
  const kcal = burnOf(workout.exercises, useStore(bodyWeight));
  let best = { name: '', v: 0 };
  for (const e of workout.exercises) if (!isActivity(e)) for (const s of e.sets) {
    const v = e1rm(s.kg, s.reps);
    if (v > best.v) best = { name: e.name, v };
  }
  return (
    <Card style={{ gap: 10 }}>
      <Row style={{ justifyContent: 'space-between' }}>
        <T v="label" style={{ color: colors.accent, fontFamily: fonts.bold }}>WORKOUT{workout.date === dayKey() ? '' : ` · ${dayName(workout.date).toUpperCase()}`}</T>
      </Row>
      {workout.exercises.map((e, k) => (
        <Row key={k} style={{ justifyContent: 'space-between' }}>
          <T style={{ fontSize: 13, flexShrink: 1 }}>{e.name}</T>
          <T v="small" style={{ fontSize: 13, flexShrink: 1, textAlign: 'right' }}>{e.sets.length ? [setsLine(e), paceText(e.name, e.sets)].filter(Boolean).join(' · ') : ''}</T>
        </Row>
      ))}
      {!!workout.exercises.length && <Row style={{ paddingTop: 8, borderTopWidth: 1, borderTopColor: colors.line }}>
        {t.sets > 0 && <Stat label="Sets" value={String(t.sets)} />}
        {t.sets > 0 && <Stat label="Volume" value={`${fmtNum(t.kg)} kg`} />}
        {best.v > 0 && <Stat label="Best e1RM" value={`${best.v.toFixed(1)} kg`} />}
        {!t.sets && t.min > 0 && <Stat label="Time" value={minutesText(t.min)} />}
        {!t.sets && t.km > 0 && <Stat label="Distance" value={kmText(t.km)} />}
        {!t.sets && !t.min && !t.km && <Stat label="Activities" value={String(t.activities)} />}
      </Row>}
      {kcal > 0 && <T v="small" style={{ lineHeight: 18 }}>Estimated burn {fmtNum(kcal)} kcal, not added to your burned calories</T>}
      {gone ? <T v="small">Deleted from your workouts</T> : saved ? <SavedNote text="Saved to your workouts" onEdit={onEdit} /> : onSave && <Button title="Save workout" onPress={onSave} />}
    </Card>
  );
}
