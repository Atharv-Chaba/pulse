// Design tokens. Graphite with one electric-cobalt accent. Glass theme: screens are transparent over a fixed ambient backdrop
// (components/backdrop.tsx); surfaces are dark, translucent and blurred, so text keeps
// strong contrast while the backdrop's colour shows through at the edges.
export const colors = {
  /** Solid base under the ambient backdrop. */
  base: '#07090D',
  /** Screen backgrounds stay transparent so the backdrop shows through. */
  bg: 'transparent',
  /** Glass panel fill, layered over a backdrop blur. */
  glass: 'rgba(16, 20, 26, 0.58)',
  glassStrong: 'rgba(14, 17, 22, 0.78)',
  /** Top-edge highlight that makes panels read as glass. */
  glassEdge: 'rgba(255, 255, 255, 0.16)',
  tabBar: 'rgba(14, 17, 22, 0.72)',
  surface: 'rgba(255, 255, 255, 0.05)',
  surface2: 'rgba(255, 255, 255, 0.08)',
  bubble: 'rgba(255, 255, 255, 0.12)',
  line: 'rgba(255, 255, 255, 0.09)',
  lineStrong: 'rgba(255, 255, 255, 0.16)',
  text: '#F2F4F7',
  textSoft: '#C9D1DC',
  muted: '#9AA4B2',
  faint: '#8A94A3',
  /** Accent for text, icons, rings and lines on dark. */
  accent: '#6AA1FF',
  /** Solid accent fill for the main action; white text sits on it. */
  accentFill: '#2B62E3',
  accentTint: 'rgba(106, 161, 255, 0.16)',
  onAccent: '#FFFFFF',
  calories: '#FF8A5C',
  protein: '#2FC6B4',
  water: '#5CC8F2',
  carbs: '#F2B84B',
  fat: '#F0839F',
  good: '#6FD6A0',
  sleep: '#B79BFF',
  coachBg: 'rgba(30, 48, 88, 0.42)',
  coachText: '#D8E2F3',
  coachLine: 'rgba(106, 161, 255, 0.24)',
  doneRow: 'rgba(106, 161, 255, 0.14)',
} as const;

/** Backdrop blur strength (expo-blur intensity, 0–100). */
export const blur = { card: 40, bar: 60 } as const;

export const fonts = {
  body: 'Inter_400Regular',
  medium: 'Inter_500Medium',
  semibold: 'Inter_600SemiBold',
  bold: 'Inter_700Bold',
  display: 'SpaceGrotesk_700Bold',
  number: 'SpaceGrotesk_600SemiBold',
} as const;

// Nested corners follow inner = outer − padding: a card (24) with 14 padding holds
// rows and buttons at 10, so their curves run parallel to the card's.
export const space = { screen: 20, gap: 14, cardPad: 14 } as const;

export const radius = {
  card: 24,
  inner: 24 - space.cardPad,
  control: 24 - space.cardPad,
  pill: 999,
} as const;

/** Widest the app gets: on a laptop it stays a phone-width column. */
export const maxWidth = 480;

/** Durations for feedback animations (ms). */
export const motion = { fast: 140, base: 260, slow: 600 } as const;
