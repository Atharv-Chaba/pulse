import { useState } from 'react';
import { View } from 'react-native';

import { TrendChart } from '@/components/charts';
import { Bar, Card, Row, Screen, Segmented, T } from '@/components/ui';
import { analyzeProgress } from '@/lib/analysis';
import { addDays, dayKey, fmtMinutes, fmtNum, fromKey } from '@/lib/dates';
import { exerciseByName, Muscle } from '@/lib/exercises';
import { mean, METRICS, series } from '@/lib/metrics';
import { strengthTrend } from '@/lib/progression';
import { SOURCES, weeklySetTarget } from '@/lib/science';
import { useStore, workoutVolume } from '@/store';
import type { State } from '@/store/types';
import { colors, fonts } from '@/theme/tokens';

const RANGES = { '1W': 7, '1M': 30, '3M': 90, '1Y': 365 } as const;
type Range = keyof typeof RANGES;
const RANGE_NAME: Record<Range, string> = { '1W': 'a week', '1M': 'a month', '3M': '3 months', '1Y': 'a year' };
const MUSCLES: Muscle[] = ['chest', 'back', 'shoulders', 'quads', 'hamstrings'];
const LIFT_WEEKS = 8;
const barbell = (name: string) => !!exerciseByName(name)?.equipment.includes('barbell');
const capital = (t: string) => t[0].toUpperCase() + t.slice(1);

/** The barbell lift (or failing that, any lift) trained most often lately, with its estimated max now and at the start of the window. */
function mainLift(s: State, since: string) {
  const names = [...new Set(s.workouts.filter((w) => w.date >= since).flatMap((w) => w.exercises.map((e) => e.name)))];
  const best = names
    .map((name) => ({ name, trend: strengthTrend(s, name).filter((x) => x.date >= since) }))
    .filter((x) => x.trend.length)
    .sort((a, b) => Number(barbell(b.name)) - Number(barbell(a.name)) || b.trend.length - a.trend.length || b.trend.at(-1)!.e1rm - a.trend.at(-1)!.e1rm)[0];
  return best ? { name: best.name, now: best.trend.at(-1)!.e1rm, gain: best.trend.at(-1)!.e1rm - best.trend[0].e1rm } : null;
}

export default function ProgressScreen() {
  const s = useStore((x) => x);
  const [range, setRange] = useState<Range>('3M');
  const [picked, setPicked] = useState<number | null>(null);
  const today = dayKey();

  // Weight: only as many days as there are weigh-ins to show, so a long range isn't mostly empty.
  const first = s.weights[0]?.date;
  const all = series(s, 'weight', RANGES[range]);
  const points = first ? all.slice(Math.max(0, all.findIndex((p) => p.date >= first))) : all;
  const recorded = points.filter((p) => p.value !== null);
  const average = mean(series(s, 'weight', 7)) ?? recorded.at(-1)?.value ?? null;
  // Averages at both ends keep one salty dinner from deciding the headline.
  const span = Math.min(7, Math.max(1, Math.floor(points.length / 3)));
  const change = recorded.length > 1 ? (mean(points.slice(-span)) ?? 0) - (mean(points.slice(0, span)) ?? 0) : 0;
  const hasChange = recorded.length > 1 && mean(points.slice(-span)) !== null && mean(points.slice(0, span)) !== null && Math.abs(change) >= 0.1;
  const point = picked !== null ? points[picked] : null;

  const weekAgo = addDays(today, -7);
  const thisWeek = s.workouts.filter((w) => w.date > weekAgo);
  const volume = thisWeek.reduce((v, w) => v + workoutVolume(w), 0);
  const lift = mainLift(s, addDays(today, -LIFT_WEEKS * 7));
  const sleep = mean(series(s, 'sleep', 7));
  let streak = 0;
  for (let i = 0; i < 365; i++) {
    const d = addDays(today, -i);
    const logged = s.meals.some((m) => m.date === d) || s.workouts.some((w) => w.date === d);
    if (logged) streak++;
    else if (i > 0) break;
  }

  const [setMin, setMax] = weeklySetTarget(s.profile?.goal ?? 'build_muscle');
  const sets = Object.fromEntries(MUSCLES.map((m) => [m, 0])) as Partial<Record<Muscle, number>>;
  for (const w of thisWeek)
    for (const e of w.exercises) {
      const m = exerciseByName(e.name)?.muscles[0];
      if (m && sets[m] !== undefined) sets[m] += e.sets.filter((x) => x.done).length;
    }
  const low = MUSCLES.filter((m) => sets[m]! < setMin);

  const tiles = [
    { label: lift ? `${lift.name}, est. max` : 'Estimated max', value: lift ? `${lift.now.toFixed(1)} kg` : '—', sub: lift ? (lift.gain > 0.5 ? `Up ${lift.gain.toFixed(1)} kg in ${LIFT_WEEKS} weeks` : `Last ${LIFT_WEEKS} weeks`) : 'Log a weighted lift' },
    { label: 'Weekly volume', value: `${(volume / 1000).toFixed(1)} t`, sub: `${thisWeek.length} session${thisWeek.length === 1 ? '' : 's'} in 7 days` },
    { label: 'Average sleep', value: sleep ? fmtMinutes(Math.round(sleep)) : '—', sub: 'Last 7 nights' },
    { label: 'Logging streak', value: `${streak} day${streak === 1 ? '' : 's'}`, sub: 'Meals or workouts' },
  ];
  const insights = analyzeProgress(s);

  return (
    <Screen>
      <T v="title">{hasChange ? `${change < 0 ? 'Down' : 'Up'} ${Math.abs(change).toFixed(1)} kg in ${RANGE_NAME[range]}` : 'Your progress'}</T>

      <Segmented options={Object.keys(RANGES) as Range[]} value={range} onChange={(r) => { setRange(r); setPicked(null); }} label="Weight range" />
      <Card>
        <View>
          <T v="small">{point ? fromKey(point.date).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' }) : 'Body weight, average this week'}</T>
          <T style={{ fontFamily: fonts.display, fontSize: 32 }}>
            {(point?.value ?? average)?.toFixed(1) ?? '—'} <T v="small" style={{ fontSize: 14 }}>kg</T>
          </T>
        </View>
        {recorded.length > 1 ? (
          <TrendChart
            points={points}
            kind="line"
            color={colors.accent}
            tick={METRICS.weight.tick}
            step={1}
            height={150}
            selected={picked}
            onSelect={setPicked}
            bridgeGaps
            label={`Weight from ${recorded[0].value} to ${recorded.at(-1)!.value} kg`}
          />
        ) : (
          <T v="small">Weigh in twice, or connect a smart scale through your health app, to see the trend.</T>
        )}
      </Card>

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
        {tiles.map((t) => (
          <Card key={t.label} style={{ width: '48%', flexGrow: 1, gap: 4 }}>
            <T v="small" numberOfLines={2}>{t.label}</T>
            <T style={{ fontFamily: fonts.display, fontSize: 22, marginTop: 'auto' }}>{t.value}</T>
            <T v="small" style={{ color: colors.textSoft }}>{t.sub}</T>
          </Card>
        ))}
      </View>

      <Card style={{ gap: 10 }}>
        <Row style={{ justifyContent: 'space-between' }}>
          <T v="strong">Sets by muscle, last 7 days</T>
          <T v="small">Target {setMin}–{setMax}</T>
        </Row>
        {MUSCLES.map((m) => (
          <Row key={m} gap={10}>
            <T style={{ width: 82, fontSize: 13, color: colors.textSoft }}>{capital(m)}</T>
            <View style={{ flex: 1 }}><Bar progress={sets[m]! / setMax} color={sets[m]! < setMin ? colors.carbs : colors.accent} /></View>
            <T v="number" style={{ width: 28, textAlign: 'right', fontSize: 14 }}>{sets[m]}</T>
          </Row>
        ))}
        {low.length > 0 && <T v="small" style={{ color: colors.carbs }}>Under target: {low.join(', ')}</T>}
        <T v="small">{fmtNum(s.workouts.length)} workouts logged in total</T>
      </Card>

      {insights.length > 0 && (
        <Card tone="coach" style={{ gap: 14 }}>
          <T v="h2" style={{ fontSize: 18 }}>Coach’s review</T>
          {insights.map((ins) => (
            <Row key={ins.title} gap={10} style={{ alignItems: 'flex-start' }}>
              <View style={{ width: 8, height: 8, borderRadius: 4, marginTop: 6, backgroundColor: ins.tone === 'good' ? colors.good : ins.tone === 'warn' ? colors.carbs : colors.protein }} />
              <View style={{ flex: 1, gap: 3 }}>
                <T v="strong">{ins.title}</T>
                <T style={{ fontSize: 13, color: colors.coachText, lineHeight: 19 }}>{ins.detail}</T>
                {ins.source && <T v="small" style={{ fontSize: 11 }}>{SOURCES[ins.source].short}</T>}
              </View>
            </Row>
          ))}
        </Card>
      )}
    </Screen>
  );
}
