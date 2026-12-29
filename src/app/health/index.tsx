// Everything Pulse knows about the user's body, one tile per metric.
import { router } from 'expo-router';
import { Pressable, View } from 'react-native';

import { Sparkline } from '@/components/charts';
import { Icon } from '@/components/icon';
import { ReadinessDial } from '@/components/three/readiness-dial';
import { Card, IconButton, Row, Screen, Skeleton, T } from '@/components/ui';
import { healthProvider, healthProviders, useSyncing } from '@/health/sync';
import { useAccount } from '@/lib/account';
import { ago } from '@/lib/dates';
import { readiness } from '@/lib/insights';
import { mean, METRIC_KEYS, MetricKey, METRICS, series } from '@/lib/metrics';
import { goBack } from '@/lib/nav';
import { useToday } from '@/lib/today';
import { useStore } from '@/store';
import type { State } from '@/store/types';
import { colors } from '@/theme/tokens';

function MetricTile({ s, metric, day }: { s: State; metric: MetricKey; day: string }) {
  const m = METRICS[metric];
  const points = series(s, metric, 14, day);
  const today = points.at(-1)!.value;
  const latest = today ?? points.findLast((p) => p.value !== null)?.value ?? null;
  const week = mean(m.cumulative ? points.slice(6, 13) : points.slice(7));
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${m.title}, ${latest === null ? 'no data' : m.format(latest)}`}
      onPress={() => router.push({ pathname: '/health/[metric]', params: { metric } })}
      style={{ width: '48%', flexGrow: 1 }}>
      <Card style={{ gap: 6 }}>
        <Row gap={6}>
          <Icon name={m.icon} size={16} color={m.color} />
          <T v="small" style={{ flex: 1, color: colors.textSoft }} numberOfLines={1}>{m.title}</T>
        </Row>
        <T v="h2" style={{ fontSize: 22 }}>{latest === null ? '—' : m.format(latest)}</T>
        <Sparkline points={points} kind={m.chart} color={m.color} />
        <T v="small">{week === null ? 'No data yet' : `${m.format(week)} avg, 7 days`}</T>
      </Card>
    </Pressable>
  );
}

export default function HealthScreen() {
  const { googleHealth } = useAccount();
  const s = useStore((x) => x);
  const syncing = useSyncing();
  const today = useToday();
  const ready = readiness(s, today);
  const waiting = syncing && !s.health[today];
  const link = s.healthLink;

  return (
    <Screen>
      <Row gap={12}>
        <IconButton label="Back" onPress={goBack}>
          <Icon name="back" size={20} />
        </IconButton>
        <T v="title" style={{ flex: 1, fontSize: 24 }}>Your health</T>
      </Row>

      <Card style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
        <ReadinessDial score={ready?.score ?? null} size={136}>
          <T v="display" style={{ fontSize: 42, lineHeight: 46, letterSpacing: -1 }}>{ready ? ready.score : '—'}</T>
        </ReadinessDial>
        <View style={{ flex: 1, gap: 4 }}>
          <T v="h2" style={{ fontSize: 18 }}>{ready ? ready.label : 'No readiness yet'}</T>
          <T v="small" style={{ fontSize: 13, lineHeight: 19, color: colors.textSoft }}>
            {!ready
              ? 'Your score appears once last night’s sleep or HRV is in.'
              : ready.health.hrv && ready.health.sleepMin
                ? 'Half last night’s sleep against 8 hours, half your HRV against its weekly average.'
                : ready.health.hrv
                  ? 'Your HRV against its weekly average.'
                  : 'Last night’s sleep against 8 hours.'}
          </T>
        </View>
      </Card>

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
        {METRIC_KEYS.map((k) =>
          waiting ? (
            <Card key={k} style={{ width: '48%', flexGrow: 1, gap: 12 }}>
              <Skeleton width="60%" height={14} />
              <Skeleton width="80%" height={22} />
              <Skeleton width="100%" height={36} />
            </Card>
          ) : (
            <MetricTile key={k} s={s} metric={k} day={today} />
          )
        )}
      </View>

      <Pressable accessibilityRole="button" onPress={() => router.push('/connect')}>
        <Card style={{ flexDirection: 'row', alignItems: 'center' }}>
          <View style={{ flex: 1, gap: 2 }}>
            <T v="strong">{link ? (healthProviders[link?.provider ?? ''] ?? healthProvider).label : 'Connect a health source'}</T>
            <T v="small">{link ? (link.error ? 'Last sync failed' : link.lastSync ? `Synced ${ago(link.lastSync)}` : 'Not synced yet') : googleHealth ? 'Fitbit, Pixel, Galaxy or Apple Watch' : 'iPhone or Apple Watch'}</T>
          </View>
          <Icon name="chevron" size={18} color={colors.muted} />
        </Card>
      </Pressable>
    </Screen>
  );
}
