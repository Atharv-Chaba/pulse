// The muscle map drawn flat, front and back. Used in the native apps and wherever WebGL is
// missing; the outlines come from the same generated figure as the 3D version.
import { View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { T } from '@/components/ui';
import type { Muscle } from '@/lib/exercises';
import type { MuscleRow } from '@/lib/muscles';
import { BODY } from './body-paths';
import { REGIONS } from './body-regions';
import { CAPTION_HEIGHT, FigureProps } from './figure';
import { levelColor, SKIN } from './tint';

export function FlatFigure({ side, height, rows, selected, onSelect }: { side: 'front' | 'back'; height: number; rows: MuscleRow[]; selected?: Muscle | null; onSelect?: (m: Muscle | null) => void }) {
  const { body, regions } = BODY[side];
  return (
    <Svg width={(height * 168) / 368} height={height} viewBox="0 0 168 368">
      <Path d={body} fill={SKIN} onPress={onSelect && (() => onSelect(null))} />
      {REGIONS.map((m) => {
        const d = regions[m];
        if (!d) return null;
        const on = m === selected;
        return (
          <Path
            key={m}
            d={d}
            fill={levelColor(rows.find((r) => r.muscle === m)?.level ?? 0)}
            opacity={selected && !on ? 0.45 : 1}
            stroke={on ? '#D9E6FF' : 'none'}
            strokeWidth={1.4}
            onPress={onSelect && (() => onSelect(on ? null : m))}
          />
        );
      })}
    </Svg>
  );
}

export function FlatBody({ height, ...rest }: FigureProps) {
  return (
    <View aria-hidden style={{ flexDirection: 'row', justifyContent: 'center', gap: 4 }}>
      {(['front', 'back'] as const).map((side) => (
        <View key={side} style={{ alignItems: 'center' }}>
          <FlatFigure side={side} height={height} {...rest} />
          <T v="small" style={{ height: CAPTION_HEIGHT, lineHeight: CAPTION_HEIGHT }}>{side === 'front' ? 'Front' : 'Back'}</T>
        </View>
      ))}
    </View>
  );
}
