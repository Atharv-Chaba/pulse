import { ReactNode, useEffect, useState } from 'react';
import {
  Animated,
  Easing,
  Platform,
  Pressable,
  PressableProps,
  ScrollView,
  StyleProp,
  StyleSheet,
  Text,
  TextProps,
  TextStyle,
  View,
  ViewStyle,
} from 'react-native';
import { BlurView } from 'expo-blur';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle } from 'react-native-svg';

import { Backdrop } from '@/components/backdrop';
import { blur, colors, fonts, motion, radius, space } from '@/theme/tokens';

const nativeDriver = Platform.OS !== 'web';

// ---- Text ------------------------------------------------------------------------

// Tabular figures everywhere, so counters, timers and columns don't shift as digits change.
const tabular: TextStyle = { fontVariant: ['tabular-nums'] };

const textStyles = StyleSheet.create({
  body: { fontFamily: fonts.body, fontSize: 14, color: colors.text, ...tabular },
  title: { fontFamily: fonts.display, fontSize: 28, color: colors.text, ...tabular },
  h2: { fontFamily: fonts.display, fontSize: 20, color: colors.text, ...tabular },
  label: { fontFamily: fonts.semibold, fontSize: 11, color: colors.muted, letterSpacing: 1 },
  small: { fontFamily: fonts.body, fontSize: 12, color: colors.muted, ...tabular },
  strong: { fontFamily: fonts.semibold, fontSize: 14, color: colors.text, ...tabular },
  number: { fontFamily: fonts.number, fontSize: 16, color: colors.text, ...tabular },
  /** Large figures: readiness, kcal remaining, timers. */
  display: { fontFamily: fonts.display, fontSize: 32, color: colors.text, ...tabular },
});

type Variant = keyof typeof textStyles;

/** Geist is spaced for reading sizes, so headings and large figures close up as they grow. */
function tracking(size: number) {
  return size >= 28 ? size * -0.03 : size >= 18 ? size * -0.02 : 0;
}

export function T({ v = 'body', style, ...rest }: TextProps & { v?: Variant; style?: StyleProp<TextStyle> }) {
  const { fontFamily, fontSize = 14 } = StyleSheet.flatten<StyleProp<TextStyle>>([textStyles[v], style]) as TextStyle;
  const heading = fontFamily === fonts.display || fontFamily === fonts.number;
  // Always set, so a small unit nested in a large figure doesn't inherit the figure's tight spacing.
  return <Text {...rest} style={[{ letterSpacing: heading ? tracking(fontSize) : 0 }, textStyles[v], style]} />;
}

// ---- Layout ----------------------------------------------------------------------

/** Height of the floating glass tab bar (see app/(tabs)/_layout.tsx). */
export const TAB_BAR_HEIGHT = 64;

/** Space to leave under scrolling content so the floating tab bar never covers it. */
export function useTabBarSpace() {
  const insets = useSafeAreaInsets();
  return TAB_BAR_HEIGHT + Math.max(insets.bottom, 12) + 16;
}

/**
 * Opaque screen base with its own ambient backdrop. Screens must not be transparent:
 * navigators keep inactive screens mounted underneath, and they would show through.
 */
export function ScreenBase({ children }: { children: ReactNode }) {
  return (
    <View style={{ flex: 1, backgroundColor: colors.base }}>
      <Backdrop />
      {children}
    </View>
  );
}

export function Screen({ children, scroll = true, edges }: { children: ReactNode; scroll?: boolean; edges?: ('top' | 'bottom')[] }) {
  const bottom = useTabBarSpace();
  return (
    <ScreenBase>
    <SafeAreaView edges={edges ?? ['top']} style={{ flex: 1, backgroundColor: colors.bg }}>
      {scroll ? (
        <ScrollView contentContainerStyle={{ padding: space.screen, paddingTop: 12, gap: space.gap, paddingBottom: bottom }} showsVerticalScrollIndicator={false}>
          {children}
        </ScrollView>
      ) : (
        children
      )}
    </SafeAreaView>
    </ScreenBase>
  );
}

/** Frosted glass panel: blurs the backdrop behind it, with a lighter top edge. */
export function Card({ children, style, tone = 'default' }: { children: ReactNode; style?: StyleProp<ViewStyle>; tone?: 'default' | 'coach' }) {
  return (
    <BlurView
      intensity={blur.card}
      tint="dark"
      style={[
        {
          backgroundColor: tone === 'coach' ? colors.coachBg : colors.glass,
          borderColor: tone === 'coach' ? colors.coachLine : colors.line,
          borderTopColor: colors.glassEdge,
          borderWidth: 1,
          borderRadius: radius.card,
          overflow: 'hidden',
          padding: space.cardPad,
          gap: 12,
        },
        style,
      ]}>
      {children}
    </BlurView>
  );
}

export function Row({ children, style, gap = 8 }: { children: ReactNode; style?: StyleProp<ViewStyle>; gap?: number }) {
  return <View style={[{ flexDirection: 'row', alignItems: 'center', gap }, style]}>{children}</View>;
}

// ---- Motion helpers -----------------------------------------------------------------

/** Springs down slightly while pressed: tactile feedback for every tappable control. */
function usePressScale() {
  const scale = useState(() => new Animated.Value(1))[0];
  const to = (v: number) => Animated.spring(scale, { toValue: v, useNativeDriver: nativeDriver, speed: 40, bounciness: 6 }).start();
  return { scale, onPressIn: () => to(0.96), onPressOut: () => to(1) };
}

/** Animates from the previous value to the new one whenever `value` changes. */
function useTween(value: number, duration: number = motion.slow) {
  const anim = useState(() => new Animated.Value(0))[0];
  useEffect(() => {
    Animated.timing(anim, { toValue: value, duration, easing: Easing.out(Easing.cubic), useNativeDriver: false }).start();
  }, [anim, value, duration]);
  return anim;
}

// ---- Controls --------------------------------------------------------------------

export function Button({
  title,
  onPress,
  kind = 'primary',
  style,
  disabled,
  icon,
}: {
  title: string;
  onPress?: PressableProps['onPress'];
  kind?: 'primary' | 'secondary' | 'ghost';
  style?: StyleProp<ViewStyle>;
  disabled?: boolean;
  icon?: ReactNode;
}) {
  const press = usePressScale();
  const bg = kind === 'primary' ? colors.accentFill : kind === 'secondary' ? colors.bubble : 'transparent';
  const fg = kind === 'primary' ? colors.onAccent : colors.text;
  return (
    <Animated.View style={[{ transform: [{ scale: press.scale }] }, style]}>
      <Pressable
        accessibilityRole="button"
        aria-disabled={!!disabled}
        onPress={onPress}
        onPressIn={press.onPressIn}
        onPressOut={press.onPressOut}
        disabled={disabled}
        style={{
          height: kind === 'primary' ? 52 : 48,
          borderRadius: radius.control,
          backgroundColor: bg,
          borderWidth: kind === 'primary' ? 0 : 1,
          borderColor: colors.lineStrong,
          borderTopColor: kind === 'primary' ? undefined : colors.glassEdge,
          alignItems: 'center',
          justifyContent: 'center',
          flexDirection: 'row',
          gap: 8,
          paddingHorizontal: 16,
          opacity: disabled ? 0.4 : 1,
          // The one solid, glowing element on a screen: the main action.
          ...(kind === 'primary' && !disabled
            ? { shadowColor: colors.accentFill, shadowOpacity: 0.45, shadowRadius: 18, shadowOffset: { width: 0, height: 6 } }
            : null),
        }}>
        {icon}
        <Text style={{ fontFamily: kind === 'primary' ? fonts.bold : fonts.semibold, fontSize: kind === 'primary' ? 16 : 15, color: fg, textAlign: 'center' }}>{title}</Text>
      </Pressable>
    </Animated.View>
  );
}

export function IconButton({ children, onPress, label, size = 44, style }: { children: ReactNode; onPress?: () => void; label: string; size?: number; style?: StyleProp<ViewStyle> }) {
  const press = usePressScale();
  return (
    <Animated.View style={{ transform: [{ scale: press.scale }] }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        onPress={onPress}
        onPressIn={press.onPressIn}
        onPressOut={press.onPressOut}
        hitSlop={6}
        style={[
          {
            width: size,
            height: size,
            borderRadius: size / 2,
            backgroundColor: colors.surface2,
            borderWidth: 1,
            borderColor: colors.line,
            borderTopColor: colors.glassEdge,
            alignItems: 'center',
            justifyContent: 'center',
          },
          style,
        ]}>
        {children}
      </Pressable>
    </Animated.View>
  );
}

export function Chip({ label, onPress, active }: { label: string; onPress?: () => void; active?: boolean }) {
  const press = usePressScale();
  return (
    <Animated.View style={{ transform: [{ scale: press.scale }] }}>
      <Pressable
        accessibilityRole="button"
        aria-selected={!!active}
        onPress={onPress}
        onPressIn={press.onPressIn}
        onPressOut={press.onPressOut}
        style={{
          height: 40,
          paddingHorizontal: 14,
          borderRadius: radius.pill,
          borderWidth: 1,
          borderColor: active ? colors.accent : colors.lineStrong,
          backgroundColor: active ? colors.accentTint : colors.surface2,
          justifyContent: 'center',
        }}>
        <Text style={{ fontFamily: fonts.medium, fontSize: 13, color: active ? colors.accent : colors.textSoft }}>{label}</Text>
      </Pressable>
    </Animated.View>
  );
}

/** One choice of a few, shown side by side (time ranges). */
export function Segmented<V extends string>({ options, value, onChange, label }: { options: readonly V[]; value: V; onChange: (v: V) => void; label: string }) {
  const pad = 3;
  return (
    <View accessibilityRole="tablist" accessibilityLabel={label} style={{ flexDirection: 'row', gap: 2, padding: pad, borderRadius: 14, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.line }}>
      {options.map((o) => {
        const on = o === value;
        return (
          <Pressable
            key={o}
            accessibilityRole="tab"
            aria-selected={on}
            onPress={() => onChange(o)}
            hitSlop={4}
            style={{ flex: 1, height: 40, borderRadius: 14 - pad, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? colors.lineStrong : 'transparent' }}>
            <T style={{ fontSize: 13, fontFamily: fonts.semibold, color: on ? colors.text : colors.muted }}>{o}</T>
          </Pressable>
        );
      })}
    </View>
  );
}

// ---- Loading ---------------------------------------------------------------------

/** Pulsing placeholder shown while data loads. */
export function Skeleton({ width, height, round }: { width: number | `${number}%`; height: number; round?: boolean }) {
  const pulse = useState(() => new Animated.Value(0.45))[0];
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 0.9, duration: 700, useNativeDriver: nativeDriver }),
        Animated.timing(pulse, { toValue: 0.45, duration: 700, useNativeDriver: nativeDriver }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [pulse]);
  return (
    <Animated.View
      accessibilityLabel="Loading"
      style={{ width, height, borderRadius: round ? height / 2 : 6, backgroundColor: colors.surface2, opacity: pulse }}
    />
  );
}

// ---- Data viz --------------------------------------------------------------------

/** Tweens a number through React state (for SVG props, which can't take Animated values on web). */
function useTweenedNumber(target: number, duration: number = motion.slow) {
  const [value, setValue] = useState(0);
  const anim = useState(() => new Animated.Value(0))[0];
  useEffect(() => {
    const id = anim.addListener(({ value: v }) => setValue(v));
    Animated.timing(anim, { toValue: target, duration, easing: Easing.out(Easing.cubic), useNativeDriver: false }).start();
    return () => anim.removeListener(id);
  }, [anim, target, duration]);
  return value;
}

export function Ring({
  size = 76,
  stroke = 7,
  progress,
  color,
  children,
}: {
  size?: number;
  stroke?: number;
  progress: number;
  color: string;
  children?: ReactNode;
}) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const p = useTweenedNumber(Math.max(0, Math.min(1, progress)));
  return (
    <View style={{ width: size, height: size }}>
      <Svg width={size} height={size}>
        <Circle cx={size / 2} cy={size / 2} r={r} stroke={colors.line} strokeWidth={stroke} fill="none" />
        {p > 0.001 && (
          <Circle
            cx={size / 2}
            cy={size / 2}
            r={r}
            stroke={color}
            strokeWidth={stroke}
            fill="none"
            strokeLinecap="round"
            strokeDasharray={`${c} ${c}`}
            strokeDashoffset={c * (1 - p)}
            transform={`rotate(-90 ${size / 2} ${size / 2})`}
          />
        )}
      </Svg>
      <View style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center' }]}>{children}</View>
    </View>
  );
}

export function Bar({ progress, color, height = 8 }: { progress: number; color: string; height?: number }) {
  const p = useTween(Math.max(0, Math.min(1, progress)));
  const width = p.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] });
  return (
    <View style={{ height, borderRadius: height / 2, backgroundColor: colors.line, overflow: 'hidden' }}>
      <Animated.View style={{ width, height, backgroundColor: color, borderRadius: height / 2 }} />
    </View>
  );
}

export function Stat({ label, value, sub, subColor }: { label: string; value: string; sub?: string; subColor?: string }) {
  return (
    <View style={{ gap: 2, flex: 1 }}>
      <T v="small" style={{ fontSize: 11 }}>{label}</T>
      <T v="number">{value}</T>
      {sub ? <T v="small" style={{ color: subColor ?? colors.textSoft }}>{sub}</T> : null}
    </View>
  );
}
