import { useState } from 'react';
import { Pressable } from 'react-native';

import { Row, T } from '@/components/ui';
import { copyText } from '@/lib/claude';
import { colors, fonts, radius } from '@/theme/tokens';

/** A value to paste elsewhere, with its own Copy button. */
export function CopyRow({ label, value }: { label: string; value: string }) {
  const [result, setResult] = useState('Copy');
  return (
    <Row style={{ paddingLeft: 12, borderRadius: radius.inner, backgroundColor: colors.surface2, borderWidth: 1, borderColor: colors.lineStrong }}>
      <T selectable style={{ flex: 1, minWidth: 0, paddingVertical: 10, fontSize: 13, fontFamily: fonts.medium }}>{value}</T>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Copy ${label}`}
        onPress={async () => setResult((await copyText(value)) ? 'Copied' : 'Select it')}
        style={{ minHeight: 44, minWidth: 64, paddingHorizontal: 12, alignItems: 'center', justifyContent: 'center' }}>
        <T style={{ color: colors.accent, fontFamily: fonts.semibold, fontSize: 13 }}>{result}</T>
      </Pressable>
    </Row>
  );
}
