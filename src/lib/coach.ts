// Coach client. With EXPO_PUBLIC_COACH_URL set, messages and meal photos go to the
// Pulse backend (which holds the Claude API key). Without it, an offline parser and
// simple rules keep the app usable for logging.
import { clock, dayKey, fmtMinutes, fmtNum, uid } from './dates';
import { FoodItem, findFood, itemFor, totals } from './foods';
import { analyzeProgress } from './analysis';
import { parseLog } from './parse';
import { compareToLast, recommend } from './progression';
import { dayTotals, getState, upNext } from '@/store';
import type { ChatMessage, Meal, MealSlot, Workout } from '@/store/types';

const BACKEND = process.env.EXPO_PUBLIC_COACH_URL;

export const coachMode: 'ai' | 'offline' = BACKEND ? 'ai' : 'offline';

export function slotFor(d = new Date()): MealSlot {
  const h = d.getHours();
  return h < 11 ? 'Breakfast' : h < 15 ? 'Lunch' : h < 18 ? 'Snack' : 'Dinner';
}

export function makeMeal(items: FoodItem[], source: Meal['source'], title?: string): Meal {
  return {
    id: uid(),
    date: dayKey(),
    time: clock(),
    slot: slotFor(),
    title: title ?? items.map((i) => i.name).join(', '),
    items,
    source,
  };
}

/** Snapshot sent with each message so advice reflects the user's day. */
function context() {
  const s = getState();
  const today = dayKey();
  const eaten = dayTotals(s, today);
  const h = s.health[today];
  return {
    today,
    goals: s.goals,
    profile: s.profile,
    eaten,
    health: h,
    recentWorkouts: s.workouts.slice(-5).map((w) => ({ date: w.date, name: w.name })),
  };
}

function remainingLine() {
  const s = getState();
  const t = dayTotals(s, dayKey());
  const kcal = s.goals.kcal - t.kcal;
  const protein = s.goals.protein - t.protein;
  return `You have ${fmtNum(Math.max(0, kcal))} kcal and ${Math.max(0, protein)} g protein left today.`;
}

function ruleReply(text: string): string {
  const s = getState();
  const q = text.toLowerCase();
  const t = dayTotals(s, dayKey());
  const proteinLeft = s.goals.protein - t.protein;
  if (/dinner|eat|hungry|snack|meal/.test(q)) {
    return proteinLeft > 40
      ? `${remainingLine()} A protein-heavy dinner fits: salmon or chicken (150–180 g), a cup of rice and greens is about 45 g protein and 650 kcal.`
      : `${remainingLine()} Protein is nearly covered, so keep dinner balanced and stop when you're comfortably full.`;
  }
  if (/how am i doing|progress|on track|analy|review|my goal/.test(q)) {
    const insights = analyzeProgress(s);
    if (!insights.length) return 'Log a few workouts, meals and weigh-ins and I’ll review how you’re tracking against your goal.';
    return insights.map((i) => `${i.tone === 'warn' ? '⚠︎ ' : ''}${i.title}. ${i.detail}`).join('\n\n');
  }
  if (/plan|tomorrow|next workout|what.*train/.test(q)) {
    const t2 = upNext(s);
    return `Next up is ${t2.name} (${t2.focus}): ${t2.exercises.map((e) => e.name).join(', ')}. Open the Train tab to start it.`;
  }
  if (/tired|sleep|recover|sore/.test(q)) {
    const days = Object.values(s.health)
      .filter((d) => d.sleepMin > 0)
      .sort((a, b) => b.date.localeCompare(a.date))
      .slice(0, 4);
    const avg = days.length ? Math.round(days.reduce((a, d) => a + d.sleepMin, 0) / days.length) : 0;
    return avg
      ? `Your sleep averaged ${fmtMinutes(avg)} over the last ${days.length} nights. If you're under 7 hours, keep today's session lighter or swap it for a walk.`
      : `I don't have sleep data yet. Connect Apple Health or Health Connect and I'll factor it in.`;
  }
  return `I couldn't find foods or sets in that. Try “2 rotis and dal” or “squat 4x6 at 90”. Full conversational coaching turns on once the AI backend is connected.`;
}

export async function sendToCoach(text: string): Promise<ChatMessage[]> {
  if (BACKEND) {
    const res = await fetch(`${BACKEND}/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, context: context() }),
    });
    if (!res.ok) throw new Error(`Coach error ${res.status}`);
    const data: { reply: string; meal?: { title: string; items: FoodItem[] }; workout?: Workout } = await res.json();
    const out: ChatMessage[] = [];
    if (data.meal) out.push({ id: uid(), role: 'coach', card: { kind: 'meal', meal: makeMeal(data.meal.items, 'chat', data.meal.title), saved: false } });
    if (data.workout) out.push({ id: uid(), role: 'coach', card: { kind: 'workout', workout: data.workout, saved: false } });
    out.push({ id: uid(), role: 'coach', text: data.reply });
    return out;
  }

  const parsed = parseLog(text);
  const out: ChatMessage[] = [];
  if (parsed.foods.length) {
    out.push({ id: uid(), role: 'coach', card: { kind: 'meal', meal: makeMeal(parsed.foods, 'chat'), saved: false } });
  }
  const coaching: string[] = [];
  if (parsed.exercises.length) {
    const s = getState();
    const workout: Workout = {
      id: uid(),
      date: dayKey(),
      name: 'Logged workout',
      source: 'log',
      finishedAt: Date.now(),
      exercises: parsed.exercises.map((e) => ({ name: e.name, unit: e.unit, sets: e.sets.map((x) => ({ ...x, done: true })) })),
    };
    out.push({ id: uid(), role: 'coach', card: { kind: 'workout', workout, saved: false } });
    // Compare with history and say what to aim for next time.
    for (const e of workout.exercises) {
      const planned = s.program?.flatMap((d) => d.exercises).find((pe) => pe.name === e.name);
      const reps = e.sets[0].reps;
      const range: [number, number] = planned?.reps ?? [reps, reps + 2];
      const withThis = { ...s, workouts: [...s.workouts, workout] };
      const next = recommend(withThis, { name: e.name, sets: e.sets.length, reps: range, unit: e.unit ?? 'reps' });
      coaching.push(`${compareToLast(s, e.name, e.sets)} Next time: ${next.note}`);
    }
  }
  if (out.length) {
    const t = totals(parsed.foods);
    const parts = [];
    if (parsed.foods.length) parts.push(`about ${fmtNum(t.kcal)} kcal and ${t.protein} g protein`);
    if (parsed.exercises.length) parts.push(`${parsed.exercises.length} exercise${parsed.exercises.length > 1 ? 's' : ''}`);
    const missed = parsed.unknown.length ? ` I didn't recognise “${parsed.unknown.join('”, “')}”.` : '';
    out.push({ id: uid(), role: 'coach', text: [`Here's what I found: ${parts.join(' and ')}. Check the card and tap Save.${missed}`, ...coaching].join('\n\n') });
  } else {
    out.push({ id: uid(), role: 'coach', text: ruleReply(text) });
  }
  return out;
}

export type PhotoResult = { title: string; items: FoodItem[]; demo: boolean };

export async function analyzeMealPhoto(base64: string | null | undefined): Promise<PhotoResult> {
  if (BACKEND && base64) {
    const res = await fetch(`${BACKEND}/photo`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ image: base64 }),
    });
    if (!res.ok) throw new Error(`Photo error ${res.status}`);
    const data: { title: string; items: FoodItem[] } = await res.json();
    return { ...data, demo: false };
  }
  // Offline demo: a fixed estimate so the confirm-and-adjust flow can be tried.
  const pick = (name: string, g: number) => itemFor(findFood(name)!, g);
  return {
    title: 'Chicken rice bowl',
    items: [pick('Chicken breast', 150), pick('White rice', 200), pick('Broccoli', 80)],
    demo: true,
  };
}
