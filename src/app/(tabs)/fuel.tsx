import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';

import { Icon } from '@/components/icon';
import { Bar, Card, IconButton, Row, Screen, T } from '@/components/ui';
import { addDays, dayKey, fmtNum, fromKey } from '@/lib/dates';
import { totals } from '@/lib/foods';
import { actions, dayTotals, useStore } from '@/store';
import type { MealSlot } from '@/store/types';
import { colors, fonts } from '@/theme/tokens';

const SLOTS: MealSlot[] = ['Breakfast', 'Lunch', 'Snack', 'Dinner'];

/** One segment of the water meter. */
const CUP = 250;

export default function FuelScreen() {
  const s = useStore((x) => x);
  const today = dayKey();
  const [day, setDay] = useState(today);
  const week = Array.from({ length: 7 }, (_, i) => addDays(today, i - 6));
  const t = dayTotals(s, day);
  const meals = s.meals.filter((m) => m.date === day);
  const water = s.waterMl[day] ?? 0;
  const cups = Math.ceil(s.goals.waterMl / CUP);
  const burned = s.health[day]?.activeKcal;
  // Only the first unlogged meal gets the how-to hint; the rest just say "Not logged".
  const nextSlot = SLOTS.find((slot) => !meals.some((m) => m.slot === slot));

  const macros = [
    { label: 'Protein', got: t.protein, goal: s.goals.protein, color: colors.protein },
    { label: 'Carbs', got: t.carbs, goal: s.goals.carbs, color: colors.carbs },
    { label: 'Fat', got: t.fat, goal: s.goals.fat, color: colors.fat },
  ];

  return (
    <Screen>
      <Row style={{ justifyContent: 'space-between' }}>
        <T v="title">
          {day === today
            ? 'Today’s food'
            : day === addDays(today, -1)
              ? 'Yesterday’s food'
              : fromKey(day).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'short' })}
        </T>
        <IconButton label="Snap a meal" onPress={() => router.push('/snap')} style={{ borderWidth: 1, borderColor: colors.lineStrong }}>
          <Icon name="camera" size={20} />
        </IconButton>
      </Row>

      <Row gap={6}>
        {week.map((d) => {
          const sel = d === day;
          const date = fromKey(d);
          return (
            <Pressable
              key={d}
              accessibilityRole="tab"
              accessibilityState={{ selected: sel }}
              onPress={() => setDay(d)}
              style={{ flex: 1, height: 56, borderRadius: 14, alignItems: 'center', justifyContent: 'center', gap: 2, backgroundColor: sel ? colors.accent : colors.surface, borderWidth: sel ? 0 : 1, borderColor: colors.line }}>
              <T style={{ fontSize: 11, color: sel ? colors.onAccent : colors.muted }}>{date.toLocaleDateString(undefined, { weekday: 'narrow' })}</T>
              <T v="number" style={{ color: sel ? colors.onAccent : '#DDE3EA' }}>{date.getDate()}</T>
            </Pressable>
          );
        })}
      </Row>

      <Card>
        <Row style={{ justifyContent: 'space-between', alignItems: 'flex-end' }}>
          <View>
            <T v="small">Remaining</T>
            <T style={{ fontFamily: fonts.display, fontSize: 40, lineHeight: 44 }}>
              {fmtNum(s.goals.kcal - t.kcal)} <T v="small" style={{ fontSize: 16 }}>kcal</T>
            </T>
          </View>
          <View style={{ alignItems: 'flex-end', gap: 2 }}>
            <T v="small">Goal {fmtNum(s.goals.kcal)} · Eaten {fmtNum(t.kcal)}</T>
            {burned !== undefined && <T v="small">Active burn {fmtNum(burned)} (not added)</T>}
          </View>
        </Row>
        {macros.map((m) => (
          <View key={m.label} style={{ gap: 5 }}>
            <Row style={{ justifyContent: 'space-between' }}>
              <T v="strong" style={{ fontSize: 13 }}>{m.label}</T>
              <T v="small" style={{ fontSize: 13 }}>{m.got} / {m.goal} g</T>
            </Row>
            <Bar progress={m.got / m.goal} color={m.color} />
          </View>
        ))}
      </Card>

      <Card style={{ gap: 0, paddingVertical: 4 }}>
        {SLOTS.map((slot, i) => {
          const items = meals.filter((m) => m.slot === slot).flatMap((m) => m.items);
          return (
            <Row key={slot} gap={12} style={{ minHeight: 60, paddingVertical: 8, borderTopWidth: i ? 1 : 0, borderTopColor: colors.line }}>
              <View style={{ flex: 1, gap: 2 }}>
                <T v="strong">{slot}</T>
                <T v="small" numberOfLines={2}>
                  {items.length ? items.map((x) => `${x.name} ${x.grams} g`).join(', ') : day === today && slot === nextSlot ? 'Next up: tell Coach or snap a photo' : 'Not logged'}
                </T>
              </View>
              <T v="number" style={{ fontSize: 15 }}>{items.length ? fmtNum(totals(items).kcal) : '—'}</T>
            </Row>
          );
        })}
      </Card>

      <Card style={{ flexDirection: 'row', alignItems: 'center' }}>
        <View style={{ flex: 1, gap: 8 }}>
          <T v="strong" style={{ fontSize: 13 }}>Water, {(water / 1000).toFixed(2)} of {(s.goals.waterMl / 1000).toFixed(2)} L</T>
          <Row gap={3}>
            {Array.from({ length: cups }, (_, i) => (
              <View key={i} style={{ flex: 1, height: 14, borderRadius: 3, backgroundColor: i < Math.floor(water / CUP) ? colors.protein : colors.lineStrong }} />
            ))}
          </Row>
        </View>
        <IconButton label="Remove 250 ml water" onPress={() => actions.addWater(-CUP, day)}>
          <Icon name="minus" size={18} color={colors.textSoft} />
        </IconButton>
        <IconButton label="Add 250 ml water" onPress={() => actions.addWater(CUP, day)} style={{ backgroundColor: 'rgba(108, 182, 255, 0.18)' }}>
          <Icon name="plus" size={20} color="#A9D2FF" />
        </IconButton>
      </Card>
    </Screen>
  );
}
