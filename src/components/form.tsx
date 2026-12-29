import { ReactNode, useState } from 'react';
import { Pressable, TextInput, TextInputProps, View } from 'react-native';

import { Row, T } from '@/components/ui';
import { colors, fonts, radius } from '@/theme/tokens';

const inputStyle = {
  height: 48,
  borderRadius: radius.inner,
  backgroundColor: colors.surface2,
  borderWidth: 1,
  borderColor: colors.lineStrong,
  paddingHorizontal: 14,
  color: colors.text,
  fontFamily: fonts.body,
  fontSize: 15,
} as const;

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <View style={{ gap: 8 }}>
      <T v="strong" style={{ fontSize: 13 }}>{label}</T>
      {children}
      {hint ? <T v="small">{hint}</T> : null}
    </View>
  );
}

export function TextField(props: TextInputProps & { label: string }) {
  const { label, style, ...rest } = props;
  return (
    <TextInput accessibilityLabel={label} placeholderTextColor={colors.muted} {...rest} style={[inputStyle, style]} />
  );
}

export function NumberInput({ value, onChange, unit, label, placeholder }: { value: number | null; onChange: (n: number | null) => void; unit: string; label: string; placeholder?: string }) {
  const [text, setText] = useState(value == null ? '' : String(value));
  return (
    <Row style={{ ...inputStyle, paddingHorizontal: 14 }}>
      <TextInput
        accessibilityLabel={label}
        value={text}
        onChangeText={(t) => {
          const clean = t.replace(',', '.').replace(/[^0-9.]/g, '');
          setText(clean);
          const n = parseFloat(clean);
          onChange(Number.isFinite(n) ? n : null);
        }}
        keyboardType="decimal-pad"
        placeholder={placeholder ?? '—'}
        placeholderTextColor={colors.muted}
        style={{ flex: 1, color: colors.text, fontFamily: fonts.number, fontSize: 17, minWidth: 0 }}
      />
      <T v="small">{unit}</T>
    </Row>
  );
}

function Option({ label, hint, selected, onPress, role }: { label: string; hint?: string; selected: boolean; onPress: () => void; role: 'radio' | 'checkbox' }) {
  return (
    <Pressable
      accessibilityRole={role}
      accessibilityState={role === 'radio' ? { selected } : { checked: selected }}
      onPress={onPress}
      style={{
        minHeight: hint ? 56 : 42,
        paddingHorizontal: 14,
        paddingVertical: hint ? 10 : 0,
        borderRadius: radius.inner,
        justifyContent: 'center',
        gap: 2,
        backgroundColor: selected ? 'rgba(200, 245, 96, 0.14)' : colors.surface2,
        borderWidth: 1,
        borderColor: selected ? colors.accent : colors.lineStrong,
        flexGrow: hint ? 1 : 0,
        flexBasis: hint ? '100%' : 'auto',
      }}>
      <T style={{ fontFamily: fonts.semibold, fontSize: 14, color: selected ? colors.accent : colors.text }}>{label}</T>
      {hint ? <T v="small">{hint}</T> : null}
    </Pressable>
  );
}

/** Pick one. With hints, options stack as full-width rows. */
export function Choice<V extends string | number>({ options, value, onChange }: { options: { value: V; label: string; hint?: string }[]; value: V; onChange: (v: V) => void }) {
  return (
    <Row gap={8} style={{ flexWrap: 'wrap' }}>
      {options.map((o) => (
        <Option key={String(o.value)} role="radio" label={o.label} hint={o.hint} selected={o.value === value} onPress={() => onChange(o.value)} />
      ))}
    </Row>
  );
}

/** Pick any number. */
export function MultiChoice<V extends string>({ options, value, onChange }: { options: { value: V; label: string }[]; value: V[]; onChange: (v: V[]) => void }) {
  return (
    <Row gap={8} style={{ flexWrap: 'wrap' }}>
      {options.map((o) => {
        const on = value.includes(o.value);
        return <Option key={o.value} role="checkbox" label={o.label} selected={on} onPress={() => onChange(on ? value.filter((x) => x !== o.value) : [...value, o.value])} />;
      })}
    </Row>
  );
}

export const opts = <V extends string>(labels: Record<V, string>, hints?: Partial<Record<V, string>>) =>
  (Object.keys(labels) as V[]).map((v) => ({ value: v, label: labels[v], hint: hints?.[v] }));
