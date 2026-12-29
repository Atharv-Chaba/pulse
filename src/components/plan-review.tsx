// Body analysis, daily targets and the weekly plan, each with the research behind it.
// Shown at the end of setup and on the Profile screen.
import { useState } from 'react';
import { Pressable, View } from 'react-native';

import { Card, Row, Stat, T } from '@/components/ui';
import { fmtNum } from '@/lib/dates';
import { buildProgram, programSummary } from '@/lib/plan';
import { GOAL_LABEL, Profile } from '@/lib/profile';
import { analyzeBody, computeTargets, SourceId, SOURCES } from '@/lib/science';
import { colors, fonts, radius } from '@/theme/tokens';

function Cite({ id }: { id: SourceId }) {
  return <T v="small" style={{ fontSize: 11, color: colors.faint }}>{SOURCES[id].short}</T>;
}

function Reason({ text, source }: { text: string; source: SourceId }) {
  return (
    <View style={{ gap: 2 }}>
      <T style={{ fontSize: 13, color: colors.textSoft, lineHeight: 19 }}>{text}</T>
      <Cite id={source} />
    </View>
  );
}

export function PlanReview({ profile }: { profile: Profile }) {
  const [showSources, setShowSources] = useState(false);
  const body = analyzeBody(profile);
  const t = computeTargets(profile);
  const program = buildProgram(profile);
  const summary = programSummary(profile, program);
  const used = new Set<SourceId>([...t.reasons.map((r) => r.source), ...body.notes.map((n) => n.source), 'volume', 'frequency', 'repRange', 'who']);

  return (
    <View style={{ gap: 14 }}>
      <Card>
        <T v="h2">Your body</T>
        <Row>
          <Stat label="Body fat" value={`${body.bodyFat?.toFixed(0)}%`} sub={body.bodyFatLabel} />
          <Stat label="Lean mass" value={`${body.leanKg.toFixed(0)} kg`} sub={`FFMI ${body.ffmi.toFixed(1)}`} />
          <Stat label="BMI" value={body.bmi.toFixed(1)} sub={body.bmiLabel} />
        </Row>
        {body.whtr !== null && (
          <T v="small" style={{ color: colors.textSoft }}>
            Waist-to-height {body.whtr.toFixed(2)}: {body.whtrLabel}
          </T>
        )}
        <T v="small">{body.bodyFatMethod === 'navy' ? 'Body fat from your tape measurements.' : 'Body fat estimated from BMI, age and sex; add measurements for accuracy.'}</T>
        {body.notes.map((n) => (
          <Reason key={n.text} text={n.text} source={n.source} />
        ))}
      </Card>

      <Card>
        <T v="h2">Daily targets · {GOAL_LABEL[profile.goal]}</T>
        <Row>
          <Stat label="Calories" value={fmtNum(t.goals.kcal)} />
          <Stat label="Protein" value={`${t.goals.protein} g`} />
          <Stat label="Carbs" value={`${t.goals.carbs} g`} />
          <Stat label="Fat" value={`${t.goals.fat} g`} />
        </Row>
        {t.weeksToTarget ? (
          <T style={{ fontSize: 13, color: colors.good }}>Target weight in about {t.weeksToTarget} weeks at this pace.</T>
        ) : null}
        {t.reasons.map((r) => (
          <Reason key={r.text} text={r.text} source={r.source} />
        ))}
      </Card>

      <Card>
        <T v="h2">Your week · {summary.split}</T>
        <T v="small" style={{ color: colors.textSoft }}>
          {program.length} sessions a week, about {profile.sessionMin} min each.{' '}
          {program.some((d) => d.kind === 'strength') ? `Built for ${summary.volumeTarget}, each muscle trained twice a week.` : ''}
        </T>
        {program.map((d, i) => (
          <View key={i} style={{ gap: 4, padding: 12, borderRadius: radius.inner, backgroundColor: colors.surface }}>
            <Row style={{ justifyContent: 'space-between' }}>
              <T v="strong">Day {i + 1} · {d.name}</T>
              <T v="small">{d.focus}</T>
            </Row>
            <T v="small" style={{ lineHeight: 18 }}>
              {d.exercises.map((e) => `${e.name} ${e.sets}×${e.reps[0]}${e.reps[1] !== e.reps[0] ? `–${e.reps[1]}` : ''}${e.unit === 'reps' ? '' : e.unit === 'sec' ? 's' : ' min'}`).join(' · ')}
            </T>
          </View>
        ))}
        <T v="small" style={{ color: colors.textSoft, lineHeight: 18 }}>
          Weights and reps adjust after every logged session: hit the top of the range on every set and the next target goes up.
        </T>
      </Card>

      <Pressable accessibilityRole="button" onPress={() => setShowSources(!showSources)} style={{ paddingVertical: 8 }}>
        <T style={{ color: colors.accent, fontFamily: fonts.semibold }}>{showSources ? 'Hide' : 'Show'} the research behind this</T>
      </Pressable>
      {showSources && (
        <Card style={{ gap: 10 }}>
          {[...used].map((id) => (
            <View key={id} style={{ gap: 2 }}>
              <T v="strong" style={{ fontSize: 13 }}>{SOURCES[id].short}</T>
              <T v="small" style={{ lineHeight: 18 }}>{SOURCES[id].detail}</T>
            </View>
          ))}
        </Card>
      )}
    </View>
  );
}
