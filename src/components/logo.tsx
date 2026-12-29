// The Pulse mark: a rounded tube bent into an open "P". Same geometry, colours and
// shading as public/icon.svg, on the same 512 grid.
import { useEffect, useId, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, View } from 'react-native';
import Svg, { ClipPath, Defs, FeGaussianBlur, Filter, G, LinearGradient, Mask, Path, Stop } from 'react-native-svg';

import { T } from '@/components/ui';

const WHOLE = 'M136 212A132 132 0 1 1 281.8 343.28A36 36 0 0 1 274.27 271.67A60 60 0 1 0 208 212V400A36 36 0 0 1 136 400Z';
const STEM = 'M268.5 80A132 132 0 0 0 136 212V400A36 36 0 0 0 208 400V212A60 60 0 0 1 268.5 152Z';
const BOWL = 'M268 80A132 132 0 0 1 281.8 343.28A36 36 0 0 1 274.27 271.67A60 60 0 0 0 268 152Z';
/** Everything around the mark: blurred and clipped to it, this makes the inner shadow and light. */
const AROUND = `M-200 -200H712V712H-200Z${WHOLE}`;
/** Centreline of the tube, from the foot of the stem round to the open end, and its length. */
const LINE = 'M172 400V212A96 96 0 1 1 278.03 307.47';
const LINE_LENGTH = 631;

/** Crop: the mark's own bounds (264 × 356) with 4 units to spare on each side. */
const BOX = { x: 132, y: 76, width: 272, height: 364 };
const BLUR = { x: -100, y: -100, width: 712, height: 712, filterUnits: 'userSpaceOnUse' } as const;

const DRAW_MS = 700;

/** 0 → 1 once on mount; straight to 1 when not animated or when the person prefers reduced motion. */
function useDrawIn(animate: boolean) {
  const [progress, setProgress] = useState(animate ? 0 : 1);
  useEffect(() => {
    if (!animate) return;
    let live = true;
    const anim = new Animated.Value(0);
    anim.addListener(({ value }) => setProgress(value));
    AccessibilityInfo.isReduceMotionEnabled()
      .catch(() => true)
      .then((reduce) => {
        if (!live) return;
        if (reduce) setProgress(1);
        else Animated.timing(anim, { toValue: 1, duration: DRAW_MS, easing: Easing.inOut(Easing.cubic), useNativeDriver: false }).start();
      });
    return () => {
      live = false;
      anim.stopAnimation();
      anim.removeAllListeners();
    };
  }, [animate]);
  return progress;
}

/** The mark alone. `size` is its height. */
export function LogoMark({ size = 48, animate = false, label }: { size?: number; animate?: boolean; label?: string }) {
  // Ids are global to the page on web, so each instance gets its own.
  const uid = useId().replace(/[^a-zA-Z0-9]/g, '');
  const id = (name: string) => `logo-${name}-${uid}`;
  const url = (name: string) => `url(#${id(name)})`;
  const progress = useDrawIn(animate);
  const drawing = progress < 1;

  return (
    <View
      accessible={!!label}
      accessibilityRole={label ? 'image' : undefined}
      accessibilityLabel={label}
      aria-hidden={label ? undefined : true}
      style={{ width: (size * BOX.width) / BOX.height, height: size }}>
      <Svg width="100%" height="100%" viewBox={`${BOX.x} ${BOX.y} ${BOX.width} ${BOX.height}`}>
        <Defs>
          <LinearGradient id={id('stem')} x1="0" y1="436" x2="0" y2="152" gradientUnits="userSpaceOnUse">
            <Stop offset="0" stopColor="#2450CB" />
            <Stop offset="1" stopColor="#2F68EA" />
          </LinearGradient>
          <LinearGradient id={id('bowl')} x1="0" y1="152" x2="0" y2="344" gradientUnits="userSpaceOnUse">
            <Stop offset="0" stopColor="#2F68EA" />
            <Stop offset="1" stopColor="#9CC2FF" />
          </LinearGradient>
          <ClipPath id={id('clip')}>
            <Path d={WHOLE} />
          </ClipPath>
          <Filter id={id('shade')} {...BLUR}>
            <FeGaussianBlur stdDeviation={11} />
          </Filter>
          <Filter id={id('light')} {...BLUR}>
            <FeGaussianBlur stdDeviation={4} />
          </Filter>
          {drawing && (
            <Mask id={id('draw')} x={BOX.x} y={BOX.y} width={BOX.width} height={BOX.height} maskUnits="userSpaceOnUse">
              {progress > 0 && (
                <Path d={LINE} fill="none" stroke="#fff" strokeWidth={76} strokeLinecap="round" strokeDasharray={`${LINE_LENGTH} ${LINE_LENGTH * 2}`} strokeDashoffset={LINE_LENGTH * (1 - progress)} />
              )}
            </Mask>
          )}
        </Defs>
        <G mask={drawing ? url('draw') : undefined}>
          <Path d={STEM} fill={url('stem')} />
          <Path d={BOWL} fill={url('bowl')} />
          <G clipPath={url('clip')}>
            <Path d={AROUND} fillRule="evenodd" fill="#0A2580" fillOpacity={0.78} transform="translate(-9 -11)" filter={url('shade')} />
            <Path d={AROUND} fillRule="evenodd" fill="#E4EEFF" fillOpacity={0.5} transform="translate(7 8)" filter={url('light')} />
          </G>
        </G>
      </Svg>
    </View>
  );
}

/** Mark and wordmark side by side. `size` is the mark's height. */
export function Logo({ size = 48, animate }: { size?: number; animate?: boolean }) {
  return (
    <View accessible accessibilityRole="image" accessibilityLabel="Pulse" style={{ flexDirection: 'row', alignItems: 'center', gap: size * 0.26 }}>
      <LogoMark size={size} animate={animate} />
      <T v="title" style={{ fontSize: size * 0.62, lineHeight: size * 0.8 }}>Pulse</T>
    </View>
  );
}
