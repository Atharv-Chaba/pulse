// Coach's text logger: finds foods and sets in a message and answers from simple rules, all
// on this device. Open questions go to the user's own Claude (lib/claude.ts).
import { correct, dayName, setsLine } from './correct';
import { clock, dayKey, fmtMinutes, fmtNum, fromKey, longDate, uid } from './dates';
import { FoodItem, findFood, itemFor, totals } from './foods';
import { analyzeProgress } from './analysis';
import { foodsIn, isQuestion, parseLog } from './parse';
import { compareToLast, recommend } from './progression';
import { actions, dayTotals, getState, upNext } from '@/store';
import type { ChatMessage, Meal, MealSlot, Workout } from '@/store/types';

export function slotFor(d = new Date()): MealSlot {
  const h = d.getHours();
  return h < 11 ? 'Breakfast' : h < 15 ? 'Lunch' : h < 18 ? 'Snack' : 'Dinner';
}

export function makeMeal(items: FoodItem[], source: Meal['source'], title?: string, slot: MealSlot = slotFor(), date = dayKey()): Meal {
  return {
    id: uid(),
    date,
    time: clock(),
    slot,
    title: title ?? items.map((i) => i.name).join(', '),
    items,
    source,
  };
}

function remainingLine() {
  const s = getState();
  const t = dayTotals(s, dayKey());
  const kcal = s.goals.kcal - t.kcal;
  const protein = s.goals.protein - t.protein;
  return `You have ${fmtNum(Math.max(0, kcal))} kcal and ${Math.max(0, protein)} g protein left today.`;
}

/** An answer from simple rules, or null when none fits. */
function ruleReply(text: string): string | null {
  const s = getState();
  const q = text.toLowerCase();
  const t = dayTotals(s, dayKey());
  const proteinLeft = s.goals.protein - t.protein;
  // "How many calories in 2 eggs?"
  const asked = isQuestion(text) && !/should|can i|could i/.test(q) ? foodsIn(text) : [];
  if (asked.length) {
    const a = totals(asked);
    return `${asked.map((f) => `${f.name} ${f.grams} g`).join(', ')}: about ${fmtNum(a.kcal)} kcal and ${a.protein} g protein. I haven’t logged anything.`;
  }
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
  if (/protein|calorie|kcal|carb|macro|\bfat\b|left|remaining/.test(q)) return remainingLine();
  return null;
}

const NOT_FOUND = `I couldn't find foods or sets in that. Try “2 rotis and dal” or “squat 4x6 at 90”. For anything else, ask Claude.`;

export function replyTo(text: string): ChatMessage[] {
  const fix = correct(text, getState());
  if (fix) {
    const done = !fix.change || actions.amendCard(fix.change.messageId, fix.change.card);
    return [{ id: uid(), role: 'coach', text: done ? fix.reply : 'Those sets have changed since you logged them, so I left them alone. You can edit that workout from Today or Train.' }];
  }
  const say = (reply: string): ChatMessage[] => [{ id: uid(), role: 'coach', text: reply }];
  // A plan isn't something that happened yet.
  if (/\b(?:tomorrow|next week)\b/i.test(text)) return say(ruleReply(text) ?? 'I only log what you’ve already eaten or trained. Tell me once it’s done.');

  const parsed = parseLog(text);
  const today = dayKey();
  const out: ChatMessage[] = [];
  const days = new Set<string>();
  const guessed = new Set<string>();
  for (const m of parsed.meals) {
    const date = m.date ?? today;
    const meal = makeMeal(m.items, 'chat', undefined, m.slot, date);
    days.add(date);
    if (!m.slot && date !== today) guessed.add(meal.slot.toLowerCase());
    out.push({ id: uid(), role: 'coach', card: { kind: 'meal', meal, saved: false } });
  }
  const coaching: string[] = [];
  const s = getState();
  for (const w of parsed.workouts) {
    const date = w.date ?? today;
    days.add(date);
    const workout: Workout = {
      id: uid(),
      date,
      name: 'Logged workout',
      source: 'log',
      // A past day keeps the time of day it was told.
      finishedAt: Date.now() - (fromKey(today).getTime() - fromKey(date).getTime()),
      exercises: w.exercises.map((e) => ({ name: e.name, unit: e.unit, sets: e.sets.map((x) => ({ ...x, done: true })) })),
    };
    out.push({ id: uid(), role: 'coach', card: { kind: 'workout', workout, saved: false } });
    for (const e of workout.exercises) {
      // The card shows one figure for all sets, so spell out sets that differ.
      const differ = e.sets.some((x) => x.kg !== e.sets[0].kg || x.reps !== e.sets[0].reps) ? `${e.name}: ${setsLine(e)}.` : '';
      if (date !== today) {
        if (differ) coaching.push(differ);
        continue;
      }
      // Compare with history and say what to aim for next time.
      const planned = s.program?.flatMap((d) => d.exercises).find((pe) => pe.name === e.name);
      const reps = e.sets[0].reps;
      const range: [number, number] = planned?.reps ?? [reps, reps + 2];
      const withThis = { ...s, workouts: [...s.workouts, workout] };
      const next = recommend(withThis, { name: e.name, sets: e.sets.length, reps: range, unit: e.unit ?? 'reps' });
      coaching.push([differ, compareToLast(s, e.name, e.sets), next.note && `Next time: ${next.note}`].filter(Boolean).join(' '));
    }
  }

  const missed = parsed.unknown.length ? `I don’t know “${parsed.unknown.join('”, “')}”, so ${parsed.unknown.length > 1 ? 'they aren’t' : 'it isn’t'} logged. For a mixed dish, try its main parts, such as “150 g chicken and a cup of rice”.` : '';
  const answers = parsed.questions.map((q) => ruleReply(q) ?? 'I can’t answer that here. Ask Claude.');
  if (!out.length) {
    if (parsed.questions.length) return say([...answers, ...parsed.notes, missed].filter(Boolean).join('\n\n'));
    // "I'm tired" gets advice; "dinner was moussaka" is a food it doesn't know.
    const told = /\d|\b(?:had|ate|eaten|drank|did|was|were|for (?:breakfast|lunch|dinner))\b/i.test(text);
    const advice = parsed.notes.length || (told && missed) ? null : ruleReply(text);
    return say(advice ?? ([...parsed.notes, missed && told ? missed : ''].filter(Boolean).join('\n\n') || NOT_FOUND));
  }

  const parts = [];
  if (parsed.foods.length) {
    const t = totals(parsed.foods);
    parts.push(`about ${fmtNum(t.kcal)} kcal and ${t.protein} g protein`);
  }
  if (parsed.exercises.length) parts.push(`${parsed.exercises.length} exercise${parsed.exercises.length > 1 ? 's' : ''}`);
  const past = [...days].filter((d) => d !== today);
  const when = !past.length ? '' : ` ${days.size > 1 ? 'Some of it is' : 'It’s'} for ${past.map((d) => (dayName(d) === 'yesterday' ? `yesterday, ${longDate(d)}` : dayName(d))).join(' and ')}.`;
  const slot = guessed.size ? ` You didn’t say which meal, so I put it under ${[...guessed].join(' and ')}.` : '';
  const check = out.length > 1 ? `Check the ${out.length} cards and tap Save on each.` : 'Check the card and tap Save.';
  const found = `Here's what I found: ${parts.join(' and ')}.${when}${slot} ${check}`;
  return [...out, ...say([[found, ...parsed.notes, missed].filter(Boolean).join(' '), ...coaching, ...answers].join('\n\n'))];
}

/** What the demo shows after a photo: fixed foods, so the check-and-save steps can be tried. */
export function exampleMeal(): { title: string; items: FoodItem[] } {
  const pick = (name: string, g: number) => itemFor(findFood(name)!, g);
  return {
    title: 'Chicken rice bowl',
    items: [pick('Chicken breast', 150), pick('White rice', 200), pick('Broccoli', 80)],
  };
}
