// Native apps use the flat ring; the web build uses readiness-dial.web.tsx.
import { ReactNode } from 'react';

import { Ring } from '@/components/ui';
import { colors } from '@/theme/tokens';

export function ReadinessDial({ score, size, children }: { score: number | null; size: number; children: ReactNode }) {
  return (
    <Ring size={size} stroke={size * 0.085} progress={(score ?? 0) / 100} color={colors.accent}>
      {children}
    </Ring>
  );
}
