// The 3D muscle figure: drag sideways to turn it, tap a muscle to select it.
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { View } from 'react-native';

import { Segmented } from '@/components/ui';
import type { Muscle } from '@/lib/exercises';
import type { MuscleRow } from '@/lib/muscles';
import type { BodyHandle } from './engine';
import { CAPTION_HEIGHT, FigureProps } from './figure';
import { useScene } from './gl-host.web';

// Kept out of the first download with the rest of the figure.
const FlatBody = lazy(() => import('./body-flat').then((m) => ({ default: m.FlatBody })));
const FlatFigure = lazy(() => import('./body-flat').then((m) => ({ default: m.FlatFigure })));

const SIDES = ['Front', 'Back'] as const;
const levelsOf = (rows: MuscleRow[]) => Object.fromEntries(rows.map((r) => [r.muscle, r.level])) as Record<Muscle, number>;

export function MuscleFigure({ rows, selected, onSelect, height }: FigureProps) {
  const [side, setSide] = useState<(typeof SIDES)[number]>('Front');
  const pose = useRef<{ yaw?: number }>({});
  /** A muscle tapped on the figure is already in view, so only list picks turn it. */
  const tapped = useRef<Muscle | null>(null);
  const now = useRef({ selected, onSelect });
  useEffect(() => {
    now.current = { selected, onSelect };
  });

  const { host, handle, state } = useScene<BodyHandle, typeof import('./body-mesh')>(
    () => import('./body-mesh'),
    (engine, el, events, mesh) =>
      engine.openBody(el, mesh, {
        ...events,
        levels: levelsOf(rows),
        selected,
        pose: pose.current,
        onPick: (m) => {
          const next = m === now.current.selected ? null : m;
          tapped.current = next;
          now.current.onSelect(next);
        },
        onTurn: (s) => setSide(s === 'front' ? 'Front' : 'Back'),
      })
  );

  useEffect(() => {
    handle.current?.setLevels(levelsOf(rows));
  }, [handle, rows]);
  useEffect(() => {
    handle.current?.select(selected, tapped.current !== selected);
    tapped.current = null;
  }, [handle, selected]);

  if (state === 'flat')
    return (
      <View style={{ height: height + CAPTION_HEIGHT }}>
        <Suspense fallback={null}>
          <FlatBody rows={rows} selected={selected} onSelect={onSelect} height={height} />
        </Suspense>
      </View>
    );

  return (
    <View>
      <div ref={host} aria-hidden style={{ position: 'relative', height, overflow: 'hidden' }}>
        <div style={{ position: 'absolute', inset: 0, display: 'flex', justifyContent: 'center', alignItems: 'center', opacity: state === 'ready' ? 0 : 0.5, transition: 'opacity 200ms', pointerEvents: 'none' }}>
          <Suspense fallback={null}>
            <FlatFigure side="front" height={height * 0.93} rows={rows} />
          </Suspense>
        </div>
      </div>
      <View style={{ height: CAPTION_HEIGHT, width: 168, alignSelf: 'center', justifyContent: 'flex-end' }}>
        <Segmented options={SIDES} value={side} onChange={(s) => handle.current?.face(s === 'Front' ? 'front' : 'back')} label="Side of the figure" />
      </View>
    </View>
  );
}
