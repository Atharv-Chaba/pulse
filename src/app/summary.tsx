import { goBack } from '@/lib/nav';
import { Share, View } from 'react-native';

import { Icon } from '@/components/icon';
import { Card, IconButton, Row, Screen, T } from '@/components/ui';
import { fmtNum, longDate } from '@/lib/dates';
import { totals } from '@/lib/foods';
import { useToday } from '@/lib/today';
import { dayTotals, doneSets, useStore, workoutVolume } from '@/store';
import { colors, fonts } from '@/theme/tokens';

export default function SummaryScreen() {
  const s = useStore((x) => x);
  const today = useToday();
  const eaten = dayTotals(s, today);
  const h = s.health[today];
  // Health readings use 0 for "no data", so nothing burned means the source didn't share it.
  const burned = h ? h.restingKcal + h.activeKcal : 0;
  const steps = h?.steps ?? 0;
  const net = eaten.kcal - burned;
  const meals = s.meals.filter((m) => m.date === today);
  const workouts = s.workouts.filter((w) => w.date === today);
  const water = s.waterMl[today] ?? 0;
  // Only sessions started in the app have a length; sets told to Coach do not.
  const minutes = workouts.reduce((n, w) => n + (w.source === 'plan' && w.startedAt && w.finishedAt ? Math.round((w.finishedAt - w.startedAt) / 60000) : 0), 0);
  const sets = workouts.reduce((n, w) => n + doneSets(w), 0);
  const max = Math.max(eaten.kcal, burned, 1);

  const recap = (() => {
    const bits: string[] = [];
    if (eaten.protein >= s.goals.protein * 0.9) bits.push('you hit your protein');
    if (steps >= s.goals.steps) bits.push('you reached your step goal');
    if (workouts.length) bits.push(`you trained (${workouts.map((w) => w.name.split(' ·')[0]).join(', ')})`);
    const start = bits.length ? `Good day: ${bits.join(', ')}.` : 'Quiet day.';
    const balance = !h
      ? ' Connect your health data to see calories burned.'
      : !burned
        ? ' Your health data has no calories burned for today yet.'
      : meals.length === 0
        ? ' Log your meals to see your energy balance.'
        : net < 0
        ? ` A ${fmtNum(-net)} kcal deficit; kept up, that's about ${((-net * 7) / 7700).toFixed(1)} kg a week.`
        : ` You ate ${fmtNum(net)} kcal more than you burned.`;
    return start + balance;
  })();

  const stats = [
    { label: 'Steps', value: steps ? fmtNum(steps) : '—', sub: steps >= s.goals.steps ? 'Goal reached' : `Goal ${fmtNum(s.goals.steps)}`, good: steps >= s.goals.steps },
    { label: 'Workout', value: !workouts.length ? 'Rest day' : minutes ? `${minutes} min` : `${sets} sets`, sub: workouts.length ? `${minutes ? `${sets} sets, ` : ''}${fmtNum(workouts.reduce((v, w) => v + workoutVolume(w), 0))} kg` : 'Nothing logged' },
    { label: 'Protein', value: `${eaten.protein} g`, sub: `of ${s.goals.protein} g`, good: eaten.protein >= s.goals.protein * 0.9 },
    { label: 'Water', value: `${(water / 1000).toFixed(2)} L`, sub: `of ${(s.goals.waterMl / 1000).toFixed(2)} L` },
  ];

  function share() {
    Share.share({
      message: `My day on Pulse: ${[`ate ${fmtNum(eaten.kcal)} kcal`, burned && `burned ${fmtNum(burned)} kcal`, steps && `${fmtNum(steps)} steps`, `${eaten.protein} g protein`].filter(Boolean).join(', ')}.`,
    });
  }

  return (
    <Screen>
      <Row gap={12}>
        <IconButton label="Back" onPress={() => goBack()}>
          <Icon name="back" size={20} />
        </IconButton>
        <View style={{ flex: 1 }}>
          <T v="small">{longDate(today)}</T>
          <T style={{ fontFamily: fonts.display, fontSize: 24 }}>Today’s recap</T>
        </View>
        <IconButton label="Share summary" onPress={share}>
          <Icon name="share" size={20} />
        </IconButton>
      </Row>

      <Card>
        <Row style={{ justifyContent: 'space-between', alignItems: 'flex-end' }}>
          <View>
            <T v="small">Energy balance</T>
            <T style={{ fontFamily: fonts.display, fontSize: 38, lineHeight: 42 }}>
              {burned ? `${net > 0 ? '+' : net < 0 ? '−' : ''}${fmtNum(Math.abs(net))}` : '—'} <T v="small" style={{ fontSize: 15 }}>kcal</T>
            </T>
          </View>
          {!!burned && <T style={{ color: net <= 0 ? colors.good : colors.carbs, fontFamily: fonts.semibold, fontSize: 13 }}>{net <= 0 ? 'Deficit' : 'Surplus'}</T>}
        </Row>
        <Row gap={10}>
          <T style={{ width: 56, fontSize: 13, color: colors.textSoft }}>Eaten</T>
          <View style={{ flex: 1, height: 12, borderRadius: 6, backgroundColor: colors.line, overflow: 'hidden' }}>
            <View style={{ width: `${(eaten.kcal / max) * 100}%`, height: 12, backgroundColor: colors.calories }} />
          </View>
          <T v="number" style={{ width: 52, textAlign: 'right', fontSize: 14 }}>{fmtNum(eaten.kcal)}</T>
        </Row>
        <Row gap={10}>
          <T style={{ width: 56, fontSize: 13, color: colors.textSoft }}>Burned</T>
          <View style={{ flex: 1, height: 12, borderRadius: 6, backgroundColor: colors.line, overflow: 'hidden', flexDirection: 'row' }}>
            <View style={{ width: `${((h?.restingKcal ?? 0) / max) * 100}%`, height: 12, backgroundColor: colors.muted }} />
            <View style={{ width: `${((h?.activeKcal ?? 0) / max) * 100}%`, height: 12, backgroundColor: colors.accent }} />
          </View>
          <T v="number" style={{ width: 52, textAlign: 'right', fontSize: 14 }}>{burned ? fmtNum(burned) : '—'}</T>
        </Row>
        {h && !!burned && (
          <Row gap={14} style={{ paddingLeft: 66 }}>
            <Row gap={6}><View style={{ width: 8, height: 8, borderRadius: 2, backgroundColor: colors.muted }} /><T v="small">Resting {fmtNum(h.restingKcal)}</T></Row>
            <Row gap={6}><View style={{ width: 8, height: 8, borderRadius: 2, backgroundColor: colors.accent }} /><T v="small">Active {fmtNum(h.activeKcal)}</T></Row>
          </Row>
        )}
        <T v="small" style={{ fontSize: 11 }}>
          {h?.source === 'sample' ? 'Burned and steps are sample values until health sync is connected' : h ? 'Burned and steps from your health app' : 'No health data yet'}
        </T>
      </Card>

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
        {stats.map((x) => (
          <Card key={x.label} style={{ width: '48%', flexGrow: 1, gap: 3 }}>
            <T v="small">{x.label}</T>
            <T style={{ fontFamily: fonts.display, fontSize: 22 }}>{x.value}</T>
            <T v="small" style={{ color: x.good ? colors.good : colors.textSoft }}>{x.sub}</T>
          </Card>
        ))}
      </View>

      <Card style={{ paddingVertical: 6, gap: 0 }}>
        {meals.length === 0 && <T v="small" style={{ paddingVertical: 10 }}>No meals logged today.</T>}
        {meals.map((m, i) => (
          <Row key={m.id} style={{ justifyContent: 'space-between', minHeight: 40, borderTopWidth: i ? 1 : 0, borderTopColor: colors.surface2 }}>
            <T style={{ fontSize: 13, flex: 1 }} numberOfLines={1}>{m.slot} · {m.title}{m.source === 'photo' ? ' (photo)' : ''}</T>
            <T v="number" style={{ fontSize: 14 }}>{fmtNum(totals(m.items).kcal)}</T>
          </Row>
        ))}
      </Card>

      <Card tone="coach" style={{ gap: 6 }}>
        <T v="strong" style={{ color: colors.good }}>Coach’s take</T>
        <T style={{ color: colors.coachText, lineHeight: 21 }}>{recap}</T>
      </Card>
    </Screen>
  );
}
