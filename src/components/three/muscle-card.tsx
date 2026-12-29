// Sets per muscle this week: the figure, and the same numbers as a list. The list is the
// accessible version; picking a muscle in either place selects it in both.
import { useState } from 'react';
import { Pressable, View } from 'react-native';

import { Icon } from '@/components/icon';
import { Bar, Card, Row, T } from '@/components/ui';
import type { Muscle } from '@/lib/exercises';
import { MuscleLoad, muscleName, STATUS_LABEL } from '@/lib/muscles';
import { colors, radius } from '@/theme/tokens';
import { MuscleFigure } from './muscle-figure';
import { levelColor } from './tint';

const HEIGHT = 380;

export function MuscleCard({ load }: { load: MuscleLoad }) {
  const [selected, setSelected] = useState<Muscle | null>(null);
  const { target, rows, reached } = load;
  const [low, high] = target;
  const row = rows.find((r) => r.muscle === selected);

  return (
    <Card style={{ gap: 14 }}>
      <Row style={{ justifyContent: 'space-between', alignItems: 'flex-start', minHeight: 56 }}>
        <View style={{ flex: 1, gap: 4 }}>
          <T v="h2">{row ? muscleName(row.muscle) : 'Weekly sets by muscle'}</T>
          <T v="small" style={{ fontSize: 13 }}>{row ? `${STATUS_LABEL[row.status]}, aim for ${low}–${high}` : `Last 7 days, aim for ${low}–${high} each`}</T>
        </View>
        <View style={{ alignItems: 'flex-end' }}>
          <T v="display" style={{ lineHeight: 36 }}>{row ? row.sets : reached}</T>
          <T v="small">{row ? (row.sets === 1 ? 'set' : 'sets') : `of ${rows.length} met target`}</T>
        </View>
      </Row>

      <MuscleFigure rows={rows} selected={selected} onSelect={setSelected} height={HEIGHT} />

      <Row gap={14} style={{ justifyContent: 'center' }}>
        {[['No sets', 0], ['Some', 0.35], ['Target met', 1]].map(([label, level]) => (
          <Row key={label} gap={6}>
            <View style={{ width: 10, height: 10, borderRadius: 3, backgroundColor: levelColor(level as number) }} />
            <T v="small">{label}</T>
          </Row>
        ))}
      </Row>

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
        {rows.map((r) => {
          const on = r.muscle === selected;
          return (
            <Pressable
              key={r.muscle}
              accessibilityRole="button"
              aria-pressed={on}
              accessibilityLabel={`${muscleName(r.muscle)}, ${r.sets} of ${low} to ${high} sets, ${STATUS_LABEL[r.status].toLowerCase()}`}
              onPress={() => setSelected(on ? null : r.muscle)}
              style={{ width: '48%', flexGrow: 1, minHeight: 52, justifyContent: 'center', gap: 7, paddingHorizontal: 10, borderRadius: radius.inner, borderWidth: 1, borderColor: on ? colors.accent : 'transparent', backgroundColor: on ? colors.accentTint : colors.surface }}>
              <Row gap={5}>
                <T style={{ flex: 1, fontSize: 13, color: colors.textSoft }}>{muscleName(r.muscle)}</T>
                {r.sets >= low && <Icon name="check" size={13} color={colors.accent} strokeWidth={2.6} />}
                <T v="number" style={{ fontSize: 14 }}>{r.sets}</T>
              </Row>
              <Bar progress={r.sets / high} color={levelColor(r.level)} height={4} />
            </Pressable>
          );
        })}
      </View>
    </Card>
  );
}
