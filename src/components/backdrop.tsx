// Fixed ambient background behind every screen: a graphite base with two quiet
// cobalt fields and a steel one, so the glass has something to catch without competing.
import { StyleSheet, View, useWindowDimensions } from 'react-native';
import Svg, { Defs, RadialGradient, Rect, Stop } from 'react-native-svg';

import { colors, maxWidth } from '@/theme/tokens';

const FIELDS = [
  { id: 'cobalt', cx: '88%', cy: '4%', r: '62%', color: '#2B62E3', opacity: 0.34 },
  { id: 'steel', cx: '0%', cy: '46%', r: '55%', color: '#5B7391', opacity: 0.16 },
  { id: 'deep', cx: '70%', cy: '100%', r: '60%', color: '#1E3F96', opacity: 0.26 },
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
