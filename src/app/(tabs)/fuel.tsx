import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';

import { WaitingCard } from '@/components/claude';
import { Icon } from '@/components/icon';
import { removeWithUndo } from '@/components/undo';
import { Bar, Card, IconButton, Row, Screen, T } from '@/components/ui';
import { addDays, fmtNum, fromKey } from '@/lib/dates';
import { totals } from '@/lib/foods';
import { useToday } from '@/lib/today';
import { actions, dayTotals, useStore } from '@/store';
import type { Meal, MealSlot } from '@/store/types';
import { colors, fonts } from '@/theme/tokens';

const SLOTS: MealSlot[] = ['Breakfast', 'Lunch', 'Snack', 'Dinner'];

/** One segment of the water meter. */
const CUP = 250;

/** One logged meal inside an opened slot: tap to edit. */
function MealRow({ meal }: { meal: Meal }) {
  return (
    <Row gap={4} style={{ paddingLeft: 12 }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Edit ${meal.title}`}
        onPress={() => router.push({ pathname: '/log/[id]', params: { id: meal.id } })}
        style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56 }}>
        <View style={{ flex: 1, gap: 2 }}>
          <T style={{ fontFamily: fonts.medium }}>{meal.title}</T>
          <T v="small">{meal.time}{meal.source === 'claude' ? ' · Added by Claude' : ''}</T>
        </View>
        <T v="number" style={{ fontSize: 14 }}>{fmtNum(totals(meal.items).kcal)}</T>
        <T v="strong" style={{ color: colors.accent, fontSize: 13 }}>Edit</T>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Delete ${meal.title}`}
        onPress={() => removeWithUndo(meal)}
        style={{ width: 44, height: 44, marginRight: -10, alignItems: 'center', justifyContent: 'center' }}>
        <Icon name="trash" size={18} color={colors.muted} />
      </Pressable>
    </Row>
  );
}

export default function FuelScreen() {
  const s = useStore((x) => x);
  const today = useToday();
  // Only a past day is remembered; otherwise the screen moves to the new day at midnight.
  const [picked, setPicked] = useState<string | null>(null);
  const day = picked ?? today;
  const [open, setOpen] = useState<MealSlot | null>(null);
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
        <IconButton label="Snap a meal" onPress={() => router.push({ pathname: '/snap', params: day === today ? {} : { date: day } })} style={{ borderWidth: 1, borderColor: colors.lineStrong }}>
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
              aria-selected={sel}
              onPress={() => { setPicked(d === today ? null : d); setOpen(null); }}
              style={{ flex: 1, height: 56, borderRadius: 14, alignItems: 'center', justifyContent: 'center', gap: 2, backgroundColor: sel ? colors.accentFill : colors.surface, borderWidth: sel ? 0 : 1, borderColor: colors.line }}>
              <T style={{ fontSize: 11, color: sel ? colors.onAccent : colors.muted }}>{date.toLocaleDateString(undefined, { weekday: 'narrow' })}</T>
              <T v="number" style={{ color: sel ? colors.onAccent : colors.textSoft }}>{date.getDate()}</T>
            </Pressable>
          );
        })}
      </Row>

      <WaitingCard />

      <Card>
        <Row style={{ justifyContent: 'space-between', alignItems: 'flex-end' }}>
          <View>
            <T v="small">{t.kcal > s.goals.kcal ? 'Over target' : 'Remaining'}</T>
            <T style={{ fontFamily: fonts.display, fontSize: 40, lineHeight: 44 }}>
              {fmtNum(Math.abs(s.goals.kcal - t.kcal))} <T v="small" style={{ fontSize: 16 }}>kcal</T>
            </T>
          </View>
          <View style={{ flex: 1, gap: 2 }}>
            <T v="small" style={{ textAlign: 'right' }}>Goal {fmtNum(s.goals.kcal)}</T>
            <T v="small" style={{ textAlign: 'right' }}>Eaten {fmtNum(t.kcal)}</T>
            {!!burned && <T v="small" style={{ textAlign: 'right' }}>Active burn {fmtNum(burned)} (not added)</T>}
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
          const logged = meals.filter((m) => m.slot === slot).sort((x, y) => x.time.localeCompare(y.time));
          const items = logged.flatMap((m) => m.items);
          const opened = open === slot && logged.length > 0;
          return (
            <View key={slot} style={{ borderTopWidth: i ? 1 : 0, borderTopColor: colors.line, paddingBottom: opened ? 8 : 0 }}>
              <Pressable
                accessibilityRole="button"
                aria-expanded={opened}
                disabled={!logged.length}
                onPress={() => setOpen(opened ? null : slot)}
                style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 60, paddingVertical: 8 }}>
                <View style={{ flex: 1, gap: 2 }}>
                  <T v="strong">{slot}</T>
                  {!opened && (
                    <T v="small" numberOfLines={2}>
                      {items.length ? items.map((x) => (x.grams ? `${x.name} ${x.grams} g` : x.name)).join(', ') : day === today && slot === nextSlot ? 'Next up: tell Coach or snap a photo' : 'Not logged'}
                    </T>
                  )}
                </View>
                <T v="number" style={{ fontSize: 15 }}>{items.length ? fmtNum(totals(items).kcal) : '—'}</T>
                {logged.length > 0 && (
                  <View style={{ transform: [{ rotate: opened ? '180deg' : '0deg' }] }}>
                    <Icon name="down" size={18} color={colors.muted} />
                  </View>
                )}
              </Pressable>
              {opened && logged.map((m) => <MealRow key={m.id} meal={m} />)}
            </View>
          );
        })}
      </Card>

      <Card style={{ flexDirection: 'row', alignItems: 'center' }}>
        <View style={{ flex: 1, gap: 8 }}>
          <T v="strong" style={{ fontSize: 13 }}>Water, {(water / 1000).toFixed(2)} of {(s.goals.waterMl / 1000).toFixed(2)} L</T>
          <Row gap={3}>
            {Array.from({ length: cups }, (_, i) => (
              <View key={i} style={{ flex: 1, height: 14, borderRadius: 3, backgroundColor: i < Math.floor(water / CUP) ? colors.water : colors.lineStrong }} />
            ))}
          </Row>
        </View>
        <IconButton label="Remove 250 ml water" onPress={() => actions.addWater(-CUP, day)}>
          <Icon name="minus" size={18} color={colors.textSoft} />
        </IconButton>
        <IconButton label="Add 250 ml water" onPress={() => actions.addWater(CUP, day)} style={{ backgroundColor: 'rgba(92, 200, 242, 0.18)' }}>
          <Icon name="plus" size={20} color="#A8E2F8" />
        </IconButton>
      </Card>
    </Screen>
  );
}
