import type { Muscle } from '@/lib/exercises';
import type { MuscleRow } from '@/lib/muscles';

export type FigureProps = { rows: MuscleRow[]; selected: Muscle | null; onSelect: (m: Muscle | null) => void; height: number };

/** Space under the figure for its front/back control, the same in 3D and flat. */
export const CAPTION_HEIGHT = 48;
