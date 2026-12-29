// The main score as a 3D dial. The number is ordinary text laid over the canvas.
import { ReactNode, useEffect, useRef } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';

import { colors } from '@/theme/tokens';
import type { DialHandle } from './engine';
import { useScene } from './gl-host.web';

/** Flat ring: shown with no score or no WebGL, and as the empty track while 3D loads. */
function FlatDial({ score, size }: { score: number; size: number }) {
  const stroke = size * 0.085;
  const r = size * 0.43;
  const c = 2 * Math.PI * r;
  const ring = { cx: size / 2, cy: size / 2, r, strokeWidth: stroke, fill: 'none' };
  return (
    <Svg width={size} height={size}>
      <Circle {...ring} stroke={colors.line} />
      {score > 0 && <Circle {...ring} stroke={colors.accent} strokeLinecap="round" strokeDasharray={`${(c * score) / 100} ${c}`} transform={`rotate(-90 ${size / 2} ${size / 2})`} />}
    </Svg>
  );
}

function LiveDial({ score, size }: { score: number; size: number }) {
  const pose = useRef<{ value?: number }>({});
  const { host, handle, state } = useScene<DialHandle, null>(
    async () => null,
    (engine, el, events) => engine.openDial(el, { ...events, value: score / 100, pose: pose.current })
  );
  useEffect(() => {
    handle.current?.setValue(score / 100);
  }, [handle, score]);
  if (state === 'flat') return <FlatDial score={score} size={size} />;
  return (
    <div ref={host} aria-hidden style={{ position: 'relative', width: size, height: size }}>
      <div style={{ position: 'absolute', inset: 0, opacity: state === 'ready' ? 0 : 1 }}>
        <FlatDial score={0} size={size} />
      </div>
    </div>
  );
}

export function ReadinessDial({ score, size, children }: { score: number | null; size: number; children: ReactNode }) {
  return (
    <View style={{ width: size, height: size }}>
      {score === null ? <FlatDial score={0} size={size} /> : <LiveDial score={score} size={size} />}
      <View pointerEvents="none" style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center' }]}>{children}</View>
    </View>
  );
}
