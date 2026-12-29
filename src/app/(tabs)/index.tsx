import { Link, router } from 'expo-router';
import { Platform, Pressable, View } from 'react-native';

import { WaitingRow } from '@/components/claude';
import { Icon } from '@/components/icon';
import { ReadinessDial } from '@/components/three/readiness-dial';
import { Button, Card, IconButton, Ring, Row, Screen, Skeleton, Stat, T } from '@/components/ui';
import { healthProvider, healthProviders, useSyncing } from '@/health/sync';
import { useAccount } from '@/lib/account';
import { sessionLine } from '@/lib/activities';
import { ago, clock, fmtMinutes, fmtNum, longDate } from '@/lib/dates';
import { totals } from '@/lib/foods';
import { dailyNudge, readiness } from '@/lib/insights';
import type { MetricKey } from '@/lib/metrics';
import { useGreeting, useToday } from '@/lib/today';
import { actions, dayTotals, doneSets, isDemo, previousSetsFor, upNext, useStore } from '@/store';
import { colors, fonts, radius } from '@/theme/tokens';

/** The dial, and the height of its card while the day's data loads. */
const DIAL = 204;
const HERO_HEIGHT = 364;
const NATIVE_HEALTH = Platform.OS === 'android' ? 'Health Connect' : 'Apple Health';

export default function TodayScreen() {
  const today = useToday();
  const hello = useGreeting();
  const s = useStore((x) => x);
  const demo = isDemo(s);
  const syncing = useSyncing();
  const { googleHealth } = useAccount();
  const healthName = Platform.OS === 'web' && googleHealth ? 'Google Health' : NATIVE_HEALTH;
  const provider = healthProviders[s.healthLink?.provider ?? ''] ?? healthProvider;
  const eaten = dayTotals(s, today);
  const ready = readiness(s, today);
  const health = s.health[today];
  const plan = upNext(s);
  const active = s.activeWorkout;
  const { name: firstLift, kg: planKg } = plan.exercises[0] ?? { name: '' };
  const firstKg = planKg || previousSetsFor(s, firstLift).at(-1)?.kg;
  const isSample = health?.source === 'sample';
  const loadingHealth = syncing && (!health || isSample);

  const rings = [
    { label: 'Calories', value: fmtNum(eaten.kcal), goal: `of ${fmtNum(s.goals.kcal)}`, p: eaten.kcal / s.goals.kcal, color: colors.calories },
    { label: 'Protein', value: `${eaten.protein} g`, goal: `of ${s.goals.protein} g`, p: eaten.protein / s.goals.protein, color: colors.protein },
    { label: 'Steps', value: health?.steps ? fmtNum(health.steps) : '—', goal: `of ${fmtNum(s.goals.steps)}`, p: (health?.steps ?? 0) / s.goals.steps, color: colors.accent },
  ];

  const vitals: { metric: MetricKey; label: string; value: string }[] = [
    { metric: 'sleep', label: 'Sleep', value: health?.sleepMin ? fmtMinutes(health.sleepMin) : '—' },
    { metric: 'hrv', label: 'HRV', value: health?.hrv ? `${health.hrv} ms` : '—' },
    { metric: 'heart', label: 'Resting HR', value: health?.restingHr ? `${health.restingHr} bpm` : '—' },
  ];

  // Newest first: meals by when they were eaten, then today's finished workouts.
  const recent = [
    ...s.meals.filter((m) => m.date === today).map((m) => ({ id: m.id, title: m.title, sub: `${m.slot}, ${m.time}`, value: `${fmtNum(totals(m.items).kcal)} kcal`, at: m.time })),
    ...s.workouts
      .filter((w) => w.date === today && w.finishedAt)
      .map((w) => ({ id: w.id, title: w.name, sub: `Workout, ${clock(new Date(w.finishedAt!))}`, value: sessionLine(w), at: clock(new Date(w.finishedAt!)) })),
  ]
    .sort((a, b) => b.at.localeCompare(a.at));

  const source = isSample
    ? 'Sample data'
    : s.healthLink?.lastSync
      ? `${provider.label} · synced ${ago(s.healthLink.lastSync)}`
      : provider.label;

  const planMeta = active
    ? `${doneSets(active)} of ${active.exercises.reduce((n, e) => n + e.sets.length, 0)} sets done`
    : `${plan.exercises.length} exercises · about ${plan.exercises.length * 9} min · first up ${firstLift}${firstKg ? `, ${firstKg} kg` : ''}`;

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <Screen>
        <Row style={{ justifyContent: 'space-between' }}>
          <View style={{ gap: 2, flex: 1 }}>
            <T v="small" style={{ fontSize: 13, fontFamily: fonts.medium }}>{longDate(today)}</T>
            <T v="title" numberOfLines={2} style={{ fontSize: 24 }}>
              Good {hello.toLowerCase()}
              {s.profileName ? `, ${s.profileName}` : ''}
            </T>
          </View>
          <Row gap={8}>
            <IconButton label="Day summary" onPress={() => router.push('/summary')}>
              <Icon name="moon" size={20} />
            </IconButton>
            <IconButton label="Profile and plan" onPress={() => router.push('/profile')} style={{ borderWidth: 1, borderColor: colors.lineStrong, backgroundColor: colors.surface2 }}>
              {s.profileName ? <T v="number">{s.profileName[0].toUpperCase()}</T> : <Icon name="user" size={20} />}
            </IconButton>
          </Row>
        </Row>

        {!s.profile && (
          <Card tone="coach">
            <T v="strong" style={{ fontSize: 16 }}>Get your calorie target and training plan</T>
            <T style={{ color: colors.coachText, fontSize: 13, lineHeight: 19 }}>Add your weight, height and goal. Takes a minute.</T>
            <Button title="Build my plan" onPress={() => router.push('/profile')} />
          </Card>
        )}

        {(demo || !s.healthLink) && (
          <Pressable accessibilityRole="button" onPress={() => router.push(demo ? '/profile' : '/connect')}>
            <Card style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 12 }}>
              <Icon name={demo ? 'user' : 'heart'} size={20} color={colors.accent} />
              <T style={{ flex: 1, fontSize: 13, color: colors.textSoft }}>
                {demo ? 'You’re looking at sample data. Leave the demo from your profile.' : `Connect ${healthName} for your real steps, sleep and calories burned`}
              </T>
              <Icon name="chevron" size={18} color={colors.muted} />
            </Card>
          </Pressable>
        )}

        <WaitingRow />

        {loadingHealth ? (
          <Card style={{ alignItems: 'center', gap: 14, height: HERO_HEIGHT }}>
            <Skeleton width={DIAL} height={DIAL} round />
            <Skeleton width={190} height={24} />
            <T v="small">Syncing {provider.label}…</T>
          </Card>
        ) : (
          (ready || s.healthLink) && (
            <Card style={{ gap: 14 }}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={ready ? `Readiness ${ready.score} of 100, ${ready.label}. See all health data` : 'No readiness score yet. See all health data'}
                onPress={() => router.push('/health')}
                style={{ alignItems: 'center', gap: 10 }}>
                <ReadinessDial score={ready?.score ?? null} size={DIAL}>
                  <T style={{ fontFamily: fonts.display, fontSize: 60, lineHeight: 64, letterSpacing: -2 }}>{ready ? ready.score : '—'}</T>
                  <T v="small" style={{ fontSize: 13, color: colors.textSoft }}>Readiness</T>
                </ReadinessDial>
                <View style={{ alignItems: 'center', gap: 4 }}>
                  <T v="h2">{ready ? ready.label : 'No score yet today'}</T>
                  <T v="small">{ready ? source : 'It appears once last night’s sleep or HRV syncs'}</T>
                </View>
              </Pressable>
              <Row gap={8}>
                {vitals.map((v) => (
                  <Pressable
                    key={v.metric}
                    accessibilityRole="button"
                    onPress={() => router.push({ pathname: '/health/[metric]', params: { metric: v.metric } })}
                    style={{ flex: 1, padding: 10, borderRadius: radius.inner, backgroundColor: colors.surface }}>
                    <Stat label={v.label} value={v.value} />
                  </Pressable>
                ))}
              </Row>
            </Card>
          )
        )}

        <Card style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
          {rings.map((r) => (
            <Pressable
              key={r.label}
              accessibilityRole="button"
              accessibilityLabel={`${r.label}, ${r.value} ${r.goal}`}
              onPress={() => (r.label === 'Steps' ? router.push({ pathname: '/health/[metric]', params: { metric: 'steps' } }) : router.navigate('/fuel'))}
              style={{ alignItems: 'center', gap: 8, flex: 1 }}>
              <Ring progress={r.p} color={r.color}>
                {loadingHealth && r.label === 'Steps' ? <Skeleton width={40} height={14} /> : <T v="number" style={{ fontSize: 15 }}>{r.value}</T>}
              </Ring>
              <View style={{ alignItems: 'center' }}>
                <T v="strong" style={{ fontSize: 13 }}>{r.label}</T>
                <T v="small">{r.goal}</T>
              </View>
            </Pressable>
          ))}
        </Card>

        <Card>
          <View style={{ gap: 4 }}>
            <T v="h2">{active ? `${active.name.split(' ·')[0]} day, in progress` : `${plan.name} · ${plan.focus}`}</T>
            <T v="small" style={{ fontSize: 13 }}>{planMeta}</T>
          </View>
          <Button
            title={active ? 'Resume workout' : 'Start workout'}
            kind={s.profile ? 'primary' : 'secondary'}
            onPress={() => {
              actions.startWorkout();
              router.navigate('/train');
            }}
          />
        </Card>

        <Card tone="coach" style={{ flexDirection: 'row', alignItems: 'flex-start' }}>
          <View style={{ width: 32, height: 32, borderRadius: radius.inner, backgroundColor: colors.accentTint, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="sparkle" size={18} color={colors.good} />
          </View>
          <T style={{ flex: 1, color: colors.coachText, lineHeight: 20 }}>{dailyNudge(s, today)}</T>
        </Card>

        {recent.length > 0 && (
          <Card style={{ gap: 0, paddingBottom: 4 }}>
            <T v="h2" style={{ paddingBottom: 6 }}>Logged today</T>
            {recent.map((x, i) => (
              <Pressable
                key={x.id}
                accessibilityRole="button"
                accessibilityLabel={`Edit ${x.title}, ${x.sub}, ${x.value}`}
                onPress={() => router.push({ pathname: '/log/[id]', params: { id: x.id } })}
                style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, borderTopWidth: i ? 1 : 0, borderTopColor: colors.line }}>
                <View style={{ flex: 1, gap: 2 }}>
                  <T v="strong" numberOfLines={1}>{x.title}</T>
                  <T v="small">{x.sub}</T>
                </View>
                <T v="number" style={{ fontSize: 14 }}>{x.value}</T>
                <Icon name="chevron" size={18} color={colors.muted} />
              </Pressable>
            ))}
          </Card>
        )}

        <Row gap={10}>
          <Link href="/coach" asChild>
            <Pressable
              accessibilityRole="button"
              style={{ flex: 1, height: 52, borderRadius: 26, backgroundColor: colors.surface2, borderWidth: 1, borderColor: colors.lineStrong, flexDirection: 'row', alignItems: 'center', paddingLeft: 18, paddingRight: 7 }}>
              <T style={{ flex: 1, color: colors.muted }}>Tell Coach what you ate…</T>
              <View style={{ width: 38, height: 38, borderRadius: 19, backgroundColor: colors.accentFill, alignItems: 'center', justifyContent: 'center' }}>
                <Icon name="coach" size={18} color={colors.onAccent} />
              </View>
            </Pressable>
          </Link>
          <IconButton label="Snap a meal" size={52} onPress={() => router.push('/snap')} style={{ borderWidth: 1, borderColor: colors.lineStrong }}>
            <Icon name="camera" size={22} />
          </IconButton>
        </Row>
      </Screen>
    </View>
  );
}
