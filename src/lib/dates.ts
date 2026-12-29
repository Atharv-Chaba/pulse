const pad = (n: number) => String(n).padStart(2, '0');

export function dayKey(d: Date = new Date()) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function addDays(key: string, n: number) {
  const [y, m, d] = key.split('-').map(Number);
  return dayKey(new Date(y, m - 1, d + n));
}

export function fromKey(key: string) {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function clock(d: Date = new Date()) {
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function longDate(key: string) {
  return fromKey(key).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });
}

export function greeting(d: Date = new Date()) {
  const h = d.getHours();
  return h < 12 ? 'Morning' : h < 18 ? 'Afternoon' : 'Evening';
}

export function fmtMinutes(min: number) {
  return `${Math.floor(min / 60)}h ${pad(min % 60)}m`;
}

export function fmtNum(n: number) {
  return Math.round(n).toLocaleString('en-US');
}

/** "just now", "4 min ago", "2 h ago", or a time for older syncs. */
export function ago(ts: number, now = Date.now()) {
  const min = Math.round((now - ts) / 60000);
  if (min < 1) return 'just now';
  if (min < 60) return `${min} min ago`;
  if (min < 12 * 60) return `${Math.round(min / 60)} h ago`;
  return new Date(ts).toLocaleString(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' });
}

export function uid() {
  return Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
}
