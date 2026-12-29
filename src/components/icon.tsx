import Svg, { Circle, Path } from 'react-native-svg';

import { colors } from '@/theme/tokens';

const PATHS = {
  home: ['M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z'],
  coach: ['M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z'],
  train: ['M6 7v10M18 7v10M3 9.5v5M21 9.5v5M6 12h12'],
  fuel: ['M7 3v8a2 2 0 0 0 2 2v8M11 3v8M7 7h4M17 3c-1.7 0-3 2.2-3 5s1.3 4 3 4v9'],
  progress: ['M4 20V10M10 20V4M16 20v-7M22 20H2'],
  mic: ['M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3z', 'M5 11a7 7 0 0 0 14 0M12 18v3'],
  send: ['M5 12h14M13 6l6 6-6 6'],
  camera: ['M4 8h3l2-3h6l2 3h3v11H4z'],
  back: ['M15 6l-6 6 6 6'],
  down: ['M6 9l6 6 6-6'],
  up: ['M6 15l6-6 6 6'],
  close: ['M6 6l12 12M18 6L6 18'],
  check: ['M5 12l5 5 9-10'],
  sparkle: ['M12 3l1.8 4.6L18.5 9l-4.7 1.4L12 15l-1.8-4.6L5.5 9l4.7-1.4z', 'M18 15l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8z'],
  plus: ['M12 5v14M5 12h14'],
  minus: ['M5 12h14'],
  share: ['M12 15V3M7 8l5-5 5 5M5 13v7h14v-7'],
  image: ['M4 5h16v14H4z', 'M4 16l5-5 4 4 3-3 4 4'],
  moon: ['M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z'],
  user: ['M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8z', 'M4 21a8 8 0 0 1 16 0'],
  heart: ['M20.8 8.6a5 5 0 0 0-8.8-3.2 5 5 0 0 0-8.8 3.2c0 5.4 8.8 10.4 8.8 10.4s8.8-5 8.8-10.4z'],
  trash: ['M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5'],
  chevron: ['M9 6l6 6-6 6'],
  pulse: ['M3 12h4l2-5 4 10 2-5h6'],
  steps: ['M3 17v-6l3.5 1L9 7l3 4.5 7 2.5a2 2 0 0 1 1.5 2V17z', 'M3 20h17.5'],
  flame: ['M12 3c.5 3.5 5.5 5.5 5.5 11a5.5 5.5 0 0 1-11 0c0-2 .9-3.400 2-4.5.4 1.5 1 2.200 1.800 2.5C10 9 10.5 5.5 12 3z'],
  scale: ['M5 4h14a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1z', 'M8 10a5.5 5.5 0 0 1 8 0l-2.5 2.5h-3z'],
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({
  name,
  size = 22,
  color = colors.text,
  strokeWidth = 1.8,
}: {
  name: IconName;
  size?: number;
  color?: string;
  strokeWidth?: number;
}) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round">
      {PATHS[name].map((d) => (
        <Path key={d} d={d} />
      ))}
      {name === 'camera' && <Circle cx={12} cy={13} r={3.5} />}
    </Svg>
  );
}
