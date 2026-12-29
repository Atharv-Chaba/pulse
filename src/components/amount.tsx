import { useState } from 'react';
import { Pressable, StyleProp, TextInput, ViewStyle } from 'react-native';

import { Icon } from '@/components/icon';
import { Row } from '@/components/ui';
import { colors, fonts, radius } from '@/theme/tokens';

/** A number to type or step. Left empty, it goes back to what it was. Its buttons grow with the width given in `style`. */
export function Amount({ value, onChange, step, min = 0, max, label, unit, style }: { value: number; onChange: (n: number) => void; step: number; min?: number; max: number; label: string; unit?: string; style?: StyleProp<ViewStyle> }) {
  const [typed, setTyped] = useState<string | null>(null);
  const clamp = (n: number) => Math.min(max, Math.max(min, Math.round(n * 100) / 100));
  const button = (by: number, name: 'minus' | 'plus') => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${by < 0 ? 'Less' : 'More'} ${label}`}
      onPress={() => {
        setTyped(null);
        onChange(clamp(value + by));
      }}
      style={{ flexGrow: 1, flexShrink: 0, flexBasis: 34, maxWidth: 52, height: 44, alignItems: 'center', justifyContent: 'center' }}>
      <Icon name={name} size={16} color={colors.textSoft} />
    </Pressable>
  );
  return (
    <Row gap={0} style={[{ width: 116, borderRadius: radius.inner, backgroundColor: colors.surface2, borderWidth: 1, borderColor: colors.line }, style]}>
      {button(-step, 'minus')}
      <TextInput
        accessibilityLabel={unit ? `${label}, ${unit}` : label}
        value={typed ?? String(value)}
        onChangeText={(t) => {
          const clean = t.replace(',', '.').replace(/[^0-9.]/g, '');
          setTyped(clean);
          const n = parseFloat(clean);
          if (Number.isFinite(n) && n >= min) onChange(clamp(n));
        }}
        onBlur={() => setTyped(null)}
        selectTextOnFocus
        keyboardType="decimal-pad"
        style={{ flexGrow: 1, flexShrink: 1, flexBasis: 44, minWidth: 0, height: 44, padding: 0, textAlign: 'center', color: colors.text, fontFamily: fonts.number, fontSize: 16, fontVariant: ['tabular-nums'], borderRadius: radius.inner, outlineColor: colors.accent }}
      />
      {button(step, 'plus')}
    </Row>
  );
}
