// One scale for the 3D figure, the flat map, the bars and the legend: steel for untrained,
// then a single cobalt hue from deep to bright as the week's sets reach the target.
/** Bare body. */
export const SKIN = '#39424F';
export const REST = '#626D7C';
export const LOW = '#22417F';
export const FULL = '#5590FF';

const channel = (hex: string, i: number) => parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16);

export function levelColor(level: number) {
  if (level <= 0) return REST;
  const t = Math.min(1, level);
  return `rgb(${[0, 1, 2].map((i) => Math.round(channel(LOW, i) + (channel(FULL, i) - channel(LOW, i)) * t)).join(', ')})`;
}
