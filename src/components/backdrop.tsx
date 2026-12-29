// Fixed ambient background behind every screen: a dark base with three soft colour
// fields (accent lime, protein blue, a violet) that the glass panels blur and tint.
import { StyleSheet, View, useWindowDimensions } from 'react-native';
import Svg, { Defs, RadialGradient, Rect, Stop } from 'react-native-svg';

import { colors, maxWidth } from '@/theme/tokens';

const FIELDS = [
  { id: 'lime', cx: '12%', cy: '8%', r: '55%', color: '#C8F560', opacity: 0.3 },
  { id: 'blue', cx: '95%', cy: '38%', r: '60%', color: '#4F8DFF', opacity: 0.32 },
  { id: 'violet', cx: '20%', cy: '92%', r: '65%', color: '#8B5CF6', opacity: 0.3 },
] as const;

export function Backdrop() {
  const { width: windowWidth, height } = useWindowDimensions();
  const width = Math.min(windowWidth, maxWidth);
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: colors.base }]}>
      <Svg width={width} height={height}>
        <Defs>
          {FIELDS.map((f) => (
            <RadialGradient key={f.id} id={f.id} cx={f.cx} cy={f.cy} rx={f.r} ry={f.r} gradientUnits="userSpaceOnUse" fx={f.cx} fy={f.cy}>
              <Stop offset="0" stopColor={f.color} stopOpacity={f.opacity} />
              <Stop offset="1" stopColor={f.color} stopOpacity={0} />
            </RadialGradient>
          ))}
        </Defs>
        {FIELDS.map((f) => (
          <Rect key={f.id} x="0" y="0" width={width} height={height} fill={`url(#${f.id})`} />
        ))}
      </Svg>
    </View>
  );
}
