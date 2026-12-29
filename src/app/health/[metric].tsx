// One metric over a week, month or three months: chart, averages, and what it means.
import { Redirect, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { TrendChart } from '@/components/charts';
import { Icon } from '@/components/icon';
import { Card, IconButton, Row, Screen, Segmented, Stat, T } from '@/components/ui';
import { fromKey } from '@/lib/dates';
import { isMetric, MetricKey, METRICS, summarize, takeaway } from '@/lib/metrics';
import { goBack } from '@/lib/nav';
import { SOURCES } from '@/lib/science';
import { useToday } from '@/lib/today';
import { useStore } from '@/store';
import { colors } from '@/theme/tokens';

const RANGES = { Week: 7, Month: 30, '3 months': 90 } as const;
type Range = keyof typeof RANGES;
const shortDay = (k: string) => fromKey(k).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });

export default function MetricScreen() {
  const { metric } = useLocalSearchParams<{ metric: string }>();
  if (!isMetric(metric)) return <Redirect href="/health" />;
  return <MetricDetail metric={metric} />;
}

function MetricDetail({ metric }: { metric: MetricKey }) {
  const s = useStore((x) => x);
  const today = useToday();
  const [range, setRange] = useState<Range>('Week');
  const [picked, setPicked] = useState<number | null>(null);
  const m = METRICS[metric];
  const days = RANGES[range];
  const sum = summarize(s, metric, days, today);
  const goal = m.goal?.(s);
  const point = picked !== null ? sum.points[picked] : null;

  // Rounded change below what the format can show reads as no change.
  const changeText = sum.change === null ? null : metric === 'sleep' && Math.abs(sum.change) < 59.5 ? `${Math.round(Math.abs(sum.change))} min` : m.format(Math.abs(sum.change));
  const flat = changeText !== null && !/[1-9]/.test(changeText);
  const improved = sum.change !== null && m.better !== null && sum.change > 0 === (m.better === 'up');
  const period = range === 'Week' ? 'week' : range === 'Month' ? '30 days' : '90 days';
  const recent = sum.points.filter((p) => p.value !== null).slice(-7).reverse();

  return (
    <Screen>
      <Row gap={12}>
        <IconButton label="Back" onPress={goBack}>
          <Icon name="back" size={20} />
        </IconButton>
        <T v="title" style={{ flex: 1, fontSize: 24 }}>{m.title}</T>
      </Row>

      <Segmented options={Object.keys(RANGES) as Range[]} value={range} onChange={(r) => { setRange(r); setPicked(null); }} label="Range" />

      <Card style={{ gap: 14 }}>
        <View style={{ gap: 2 }}>
          <T v="small" style={{ fontSize: 13 }}>
            {point ? (point.date === today ? (m.cumulative ? 'Today so far' : 'Today') : shortDay(point.date)) : m.cumulative ? 'Daily average, without today' : 'Average'}
          </T>
          <T v="display" style={{ fontSize: 38, lineHeight: 44 }}>
            {point?.value != null ? m.format(point.value) : sum.average === null ? '—' : m.format(sum.average)}
          </T>
          <T v="small" style={{ fontSize: 13, color: !flat && improved ? colors.good : colors.textSoft }}>
            {changeText === null
              ? sum.average === null
                ? 'Nothing recorded in this period'
                : `Not enough history to compare with the previous ${period}`
              : flat
                ? `Same as the previous ${period}`
                : `${changeText} ${sum.change! > 0 ? 'more' : 'less'} than the previous ${period}`}
          </T>
        </View>
        <TrendChart
          points={sum.points}
          kind={m.chart}
          color={m.color}
          tick={m.tick}
          step={m.step}
          goal={goal}
          selected={picked}
          onSelect={setPicked}
          bridgeGaps={metric === 'weight'}
          label={`${m.title} over the last ${days} days${sum.average === null ? '' : `, average ${m.format(sum.average)}`}`}
        />
        {goal && (
          <Row gap={8}>
            <View style={{ width: 18, borderTopWidth: 2, borderStyle: 'dashed', borderColor: colors.textSoft }} />
            <T v="small">{goal.label}</T>
          </Row>
        )}
      </Card>

      {sum.average !== null && (
        <>
          <Card>
            <Row style={{ alignItems: 'flex-start' }}>
              <Stat label="Highest" value={sum.high ? m.format(sum.high.value!) : '—'} sub={sum.high ? shortDay(sum.high.date) : undefined} />
              <Stat label="Lowest" value={sum.low ? m.format(sum.low.value!) : '—'} sub={sum.low ? shortDay(sum.low.date) : undefined} />
              {sum.goalDays && <Stat label={metric === 'sleep' ? 'Nights over 7h' : 'Goal reached'} value={`${sum.goalDays.hit} of ${sum.goalDays.of}`} />}
            </Row>
          </Card>

          <Card tone="coach" style={{ gap: 6 }}>
            <T v="strong" style={{ color: colors.good }}>This week</T>
            <T style={{ color: colors.coachText, lineHeight: 21 }}>{takeaway(s, metric, today)}</T>
          </Card>

          <Card style={{ gap: 0, paddingVertical: 4 }}>
            {recent.map((p, i) => (
              <Row key={p.date} style={{ justifyContent: 'space-between', minHeight: 44, borderTopWidth: i ? 1 : 0, borderTopColor: colors.line }}>
                <T style={{ color: colors.textSoft }}>{p.date === today ? (m.cumulative ? 'Today so far' : 'Today') : shortDay(p.date)}</T>
                <T v="number">{m.format(p.value!)}</T>
              </Row>
            ))}
          </Card>
        </>
      )}

      <View style={{ gap: 4, paddingHorizontal: 4 }}>
        <T style={{ color: colors.textSoft, lineHeight: 21 }}>{m.about}</T>
        {m.source && <T v="small">{SOURCES[m.source].short}</T>}
      </View>
    </Screen>
  );
}
