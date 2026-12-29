// Charts for daily health data. One metric per chart, one axis, days in order.
// Touch or hover picks a day; screens also list the same values as text.
import { useState } from 'react';
import { Platform, View } from 'react-native';
import Svg, { Circle, Line, Path } from 'react-native-svg';

import { T } from '@/components/ui';
import { fromKey } from '@/lib/dates';
import type { Point } from '@/lib/metrics';
import { colors } from '@/theme/tokens';

const AXIS = 40;
const TOP = 12;

function useWidth() {
  const [width, setWidth] = useState(0);
  return { width, onLayout: (e: { nativeEvent: { layout: { width: number } } }) => setWidth(e.nativeEvent.layout.width) };
}

/** Splits a line where days are missing, so gaps are not drawn as data. */
function linePath(xy: ([number, number] | null)[]) {
  let pen = false;
  return xy
    .map((p) => {
      if (!p) {
        pen = false;
        return '';
      }
      const cmd = `${pen ? 'L' : 'M'}${p[0].toFixed(1)},${p[1].toFixed(1)}`;
      pen = true;
      return cmd;
    })
    .join('');
}

/** For daily weigh-ins and long ranges the line joins across missing days. */
function joined(xy: ([number, number] | null)[]) {
  return xy.filter((p): p is [number, number] => p !== null);
}

/** Bar with a rounded top and a square foot on the baseline. */
function barPath(x: number, y: number, w: number, base: number) {
  const r = Math.min(4, w / 2, base - y);
  return `M${x},${base}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${base}Z`;
}

export function TrendChart({
  points,
  kind,
  color,
  tick,
  step,
  goal,
  selected,
  onSelect,
  height = 180,
  label,
  bridgeGaps,
}: {
  points: Point[];
  kind: 'bar' | 'line';
  color: string;
  tick: (v: number) => string;
  step: number;
  goal?: { value: number; label: string };
  /** Index of the picked day, or null. */
  selected: number | null;
  onSelect: (i: number | null) => void;
  height?: number;
  /** Read out by screen readers in place of the drawing. */
  label: string;
  bridgeGaps?: boolean;
}) {
  const { width, onLayout } = useWidth();
  const values = points.flatMap((p) => (p.value === null ? [] : [p.value]));
  const plotW = Math.max(0, width - AXIS);
  const base = height - 1;

  let lo = 0;
  let hi = 1;
  if (values.length) {
    const max = Math.max(...values, goal?.value ?? 0);
    const min = Math.min(...values);
    let s = step;
    const floor = kind === 'bar' ? 0 : min;
    while ((max - floor) / s > 4) s *= 2;
    lo = kind === 'bar' ? 0 : Math.floor((min - s * 0.2) / s) * s;
    hi = Math.ceil((max + s * 0.1) / s) * s;
  }
  const y = (v: number) => base - ((v - lo) / (hi - lo)) * (base - TOP);
  const slot = points.length ? plotW / points.length : 0;
  const x = (i: number) => slot * (i + 0.5);

  const ticks = [lo, (lo + hi) / 2, hi];
  const barW = Math.max(2, Math.min(24, slot - Math.max(2, slot * 0.3)));
  const raw = points.map((p, i): [number, number] | null => (p.value === null ? null : [x(i), y(p.value)]));
  const xy = bridgeGaps ? joined(raw) : raw;
  const line = linePath(xy);
  const solid = joined(raw);
  const last = solid.at(-1);
  const gapless = solid.length === raw.length || bridgeGaps;
  const sel = selected !== null ? raw[selected] : null;

  function pick(px: number) {
    if (!slot) return;
    const i = Math.max(0, Math.min(points.length - 1, Math.floor(px / slot)));
    // Land on the nearest recorded day, so sparse data is still easy to hit.
    for (let d = 0; d < points.length; d++) {
      for (const j of [i - d, i + d]) if (points[j]?.value != null) return onSelect(j);
    }
  }

  const web =
    Platform.OS === 'web'
      ? { onPointerMove: (e: { nativeEvent: { offsetX: number } }) => pick(e.nativeEvent.offsetX), onPointerLeave: () => onSelect(null) }
      : null;

  return (
    <View onLayout={onLayout} accessibilityRole="image" accessibilityLabel={label}>
      <View style={{ height }}>
        {width > 0 && (
          <Svg width={width} height={height}>
            {ticks.map((t) => (
              <Line key={t} x1={0} x2={plotW} y1={y(t)} y2={y(t)} stroke={colors.line} strokeWidth={1} />
            ))}
            {kind === 'bar'
              ? raw.map((p, i) => p && <Path key={i} d={barPath(p[0] - barW / 2, Math.min(p[1], base - 2), barW, base)} fill={color} opacity={selected === null || selected === i ? 1 : 0.4} />)
              : (
                <>
                  {gapless && solid.length > 1 && <Path d={`${line}L${solid.at(-1)![0]},${base}L${solid[0][0]},${base}Z`} fill={color} opacity={0.1} />}
                  <Path d={line} fill="none" stroke={color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
                </>
              )}
            {goal && values.length > 0 && <Line x1={0} x2={plotW} y1={y(goal.value)} y2={y(goal.value)} stroke={colors.textSoft} strokeWidth={1.5} strokeDasharray="6 4" />}
            {sel && kind === 'line' && <Line x1={sel[0]} x2={sel[0]} y1={TOP} y2={base} stroke={colors.lineStrong} strokeWidth={1} />}
            {kind === 'line' && (sel ?? last) && <Circle cx={(sel ?? last)![0]} cy={(sel ?? last)![1]} r={5} fill={color} stroke={colors.base} strokeWidth={2} />}
          </Svg>
        )}
        {width > 0 &&
          values.length > 0 &&
          ticks.map((t) => (
            <T key={t} v="small" style={{ position: 'absolute', right: 0, width: AXIS - 6, textAlign: 'right', fontSize: 11, top: Math.max(0, Math.min(height - 14, y(t) - 7)) }}>
              {tick(t)}
            </T>
          ))}
        <View
          style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: plotW }}
          onStartShouldSetResponder={() => true}
          onMoveShouldSetResponder={() => true}
          onResponderGrant={(e) => pick(e.nativeEvent.locationX)}
          onResponderMove={(e) => pick(e.nativeEvent.locationX)}
          {...web}
        />
      </View>
      {width > 0 && <DayAxis points={points} slot={slot} width={plotW} />}
    </View>
  );
}

function DayAxis({ points, slot, width }: { points: Point[]; slot: number; width: number }) {
  const n = points.length;
  if (n <= 7) {
    return (
      <View style={{ flexDirection: 'row', width, marginTop: 6 }}>
        {points.map((p) => (
          <T key={p.date} v="small" style={{ width: slot, textAlign: 'center', fontSize: 11 }}>
            {fromKey(p.date).toLocaleDateString(undefined, { weekday: 'short' })}
          </T>
        ))}
      </View>
    );
  }
  const fmt = (k: string) => fromKey(k).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', width, marginTop: 6 }}>
      {[0, Math.floor(n / 2), n - 1].map((i) => (
        <T key={i} v="small" style={{ fontSize: 11 }}>{fmt(points[i].date)}</T>
      ))}
    </View>
  );
}

/** Small trend for a tile: shape only, the value sits beside it. */
export function Sparkline({ points, kind, color, height = 36 }: { points: Point[]; kind: 'bar' | 'line'; color: string; height?: number }) {
  const { width, onLayout } = useWidth();
  const values = points.flatMap((p) => (p.value === null ? [] : [p.value]));
  const max = Math.max(...values);
  const min = kind === 'bar' ? 0 : Math.min(...values);
  const pad = 5;
  const y = (v: number) => height - pad - ((v - min) / (max - min || 1)) * (height - pad * 2);
  const slot = width / points.length;
  const xy = points.map((p, i): [number, number] | null => (p.value === null ? null : [slot * (i + 0.5), y(p.value)]));
  const solid = joined(xy);
  const last = solid.at(-1);
  return (
    <View onLayout={onLayout} style={{ height }} aria-hidden>
      {width > 0 && values.length > 1 && (
        <Svg width={width} height={height}>
          {kind === 'bar' ? (
            xy.map((p, i) => p && <Path key={i} d={barPath(p[0] - (slot - 3) / 2, Math.min(p[1], height - 2), slot - 3, height)} fill={color} opacity={i === points.length - 1 ? 1 : 0.4} />)
          ) : (
            <>
              <Path d={linePath(solid)} fill="none" stroke={color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
              {last && <Circle cx={last[0]} cy={last[1]} r={4} fill={color} />}
            </>
          )}
        </Svg>
      )}
    </View>
  );
}
