// Decides when a 3D scene may exist: only on the focused screen, only near the viewport, and
// never once WebGL has failed here. Everything else sees the still or flat version.
import { useIsFocused } from 'expo-router';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';

import type { Handle } from './engine';

type Engine = typeof import('./engine');
type SceneEvents = { reducedMotion: boolean; onReady: () => void; onLost: () => void };

const MOTION = '(prefers-reduced-motion: reduce)';

export function useReducedMotion() {
  return useSyncExternalStore(
    (changed) => {
      const q = window.matchMedia(MOTION);
      q.addEventListener('change', changed);
      return () => q.removeEventListener('change', changed);
    },
    () => window.matchMedia(MOTION).matches
  );
}

// One failure (no WebGL, blocked driver) settles it for the whole visit.
let unsupported = typeof window !== 'undefined' && !('WebGL2RenderingContext' in window);

/**
 * Opens a scene in `host` while the screen is focused. `state` is 'loading' until the first
 * frame, and 'flat' when 3D is not available. A lost context is retried once.
 */
export function useScene<H extends Handle, D>(load: () => Promise<D>, open: (engine: Engine, host: HTMLElement, events: SceneEvents, data: D) => H) {
  const focused = useIsFocused();
  const reducedMotion = useReducedMotion();
  const host = useRef<HTMLDivElement>(null);
  const handle = useRef<H | null>(null);
  const latest = useRef({ load, open });
  const [near, setNear] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<'loading' | 'ready' | 'flat'>(unsupported ? 'flat' : 'loading');
  const flat = state === 'flat';

  useEffect(() => {
    latest.current = { load, open };
  });

  useEffect(() => {
    if (!host.current || near || flat) return;
    const seen = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && setNear(true), { rootMargin: '300px' });
    seen.observe(host.current);
    return () => seen.disconnect();
  }, [near, flat]);

  useEffect(() => {
    if (!focused || !near || flat) return;
    let gone = false;
    const el = host.current!;
    (async () => {
      try {
        const [engine, data] = await Promise.all([import('./engine'), latest.current.load()]);
        if (gone) return;
        try {
          handle.current = latest.current.open(
            engine,
            el,
            {
              reducedMotion,
              onReady: () => !gone && setState('ready'),
              onLost: () => {
                handle.current = null;
                if (gone) return;
                if (attempt >= 1) return setState('flat');
                setState('loading');
                setTimeout(() => !gone && setAttempt(attempt + 1), 400);
              },
            },
            data
          );
        } catch {
          unsupported = true;
          setState('flat');
        }
      } catch {
        // The chunk could not be fetched: the flat version has the same data.
        if (!gone) setState('flat');
      }
    })();
    return () => {
      gone = true;
      handle.current?.close();
      handle.current = null;
    };
  }, [focused, near, flat, attempt, reducedMotion]);

  return { host, handle, state };
}
