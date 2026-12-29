// Region numbers in the generated figure (scripts/build-body.mjs); 0 is bare body.
import type { Muscle } from '@/lib/exercises';

export const REGIONS: readonly Muscle[] = ['chest', 'back', 'shoulders', 'quads', 'hamstrings', 'glutes', 'biceps', 'triceps', 'core', 'calves'];

/** Turn (radians) that brings each muscle to face the viewer. */
export const FACING: Record<Muscle, number> = {
  chest: -0.35,
  core: -0.25,
  quads: -0.4,
  biceps: -0.45,
  shoulders: -0.7,
  back: Math.PI - 0.35,
  glutes: Math.PI - 0.45,
  hamstrings: Math.PI - 0.4,
  calves: Math.PI - 0.4,
  triceps: Math.PI + 0.6,
};
