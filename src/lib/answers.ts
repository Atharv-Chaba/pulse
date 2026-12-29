// Questions about what's logged: a day, a week, a lift, a target, or whether a food fits.
import { addDays, dayKey, fmtMinutes, fmtNum } from './dates';
import { analyzeProgress } from './analysis';
import { setsLine } from './correct';
import { exerciseByName, matchExercise, Muscle, unitOf } from './exercises';
import { findFood, FoodItem, itemFor, totals } from './foods';
import { GOAL_LABEL } from './profile';
import { dateIn, e1rm, foodsIn, isQuestion } from './parse';
import { fits, Reply } from './remarks';
import { finished, foodLine, kcalOf, list, litres, slotsIn, when } from './say';
import { dayTotals, doneSets, previousSetsFor, upNext } from '@/store';
import type { State } from '@/store/types';

const OPENS = /^(?:what|what's|whats|how|how's|show|list|tell|give|see|view|(?:did|do|have) (?:i|we|my)|has|when|when's|which|where|who|why|is|are|am|was|were|can|could|should|will|would|my(?!.*\b(?:was|had|were)\b)|today's|yesterday's|this|last|any|daily|weekly|summary|recap|total|totals|average|avg|calories|macros|compare|check)\b/;
const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const one = (n: number) => String(Number(n.toFixed(1)));

/** Everyday plates for "what should I eat?", worked out from the food table so the numbers are real. */
const PLATES = ['150 g chicken breast, 1 cup rice and salad', '100 g paneer, 2 rotis and salad', '1 bowl dal, 2 rotis and 1 cup curd', '3 eggs and 2 slices of toast', '150 g tofu and 1 cup rice', '1 scoop whey and a banana', '200 g greek yogurt and an apple', '150 g salmon and 1 cup rice'];

function ideas(s: State): string {
  const eaten = dayTotals(s, dayKey());
  const left = s.goals.kcal - eaten.kcal;
  const need = s.goals.protein - eaten.protein;
  const start = `You have ${fmtNum(Math.max(0, left))} kcal and ${Math.max(0, need)} g protein left today.`;
  if (left < 100) return `${start} If you’re hungry, go for something light and filling, like salad, soup or a cup of curd.`;
  const picks = PLATES.map((p) => ({ p, t: totals(foodsIn(p)) }))
    .filter(({ t }) => t.kcal && t.kcal <= left)
    .sort((a, b) => (need > 25 ? b.t.protein / b.t.kcal - a.t.protein / a.t.kcal : b.t.kcal - a.t.kcal));
  const chosen = [picks[0], ...picks.slice(1).filter((x) => x !== picks[0])].slice(0, 3);
  if (!chosen[0]) return start;
  return `${start} These fit:\n${chosen.map(({ p, t }) => `${p.replace(/^./, (c) => c.toUpperCase())}: ${fmtNum(t.kcal)} kcal, ${t.protein} g protein`).join('\n')}`;
}

const MUSCLE_WORDS: Record<string, Muscle[]> = { chest: ['chest'], back: ['back'], shoulders: ['shoulders'], shoulder: ['shoulders'], legs: ['quads', 'hamstrings', 'glutes', 'calves'], leg: ['quads', 'hamstrings', 'glutes', 'calves'], arms: ['biceps', 'triceps'], arm: ['biceps', 'triceps'], biceps: ['biceps'], triceps: ['triceps'], abs: ['core'], core: ['core'], glutes: ['glutes'], calves: ['calves'], quads: ['quads'], hamstrings: ['hamstrings'] };

function lifts(q: string, s: State): Reply | null {
  const ex = matchExercise(q);
  const group = Object.keys(MUSCLE_WORDS).find((k) => new RegExp(`\\b${k}\\b`).test(q));
  const last = /\b(?:last|previous|when|latest|recent|how much did|what did|did i)\b/.test(q);
  const best = /\b(?:best|max|1rm|pr|pb|record|heaviest|strongest)\b/.test(q);
  if (ex && (last || best || /\b(?:progress|improv\w*|history|going)\b/.test(q))) {
    const days = s.workouts.filter((w) => w.exercises.some((e) => e.name === ex.name && e.sets.some((x) => x.done))).sort((a, b) => a.date.localeCompare(b.date));
    if (!days.length) return { reply: `You haven’t logged ${ex.name} yet.` };
    const at = days.at(-1)!;
    const sets = days.flatMap((w) => w.exercises.filter((e) => e.name === ex.name).flatMap((e) => e.sets.filter((x) => x.done).map((x) => ({ ...x, date: w.date }))));
    if (best) {
      const top = sets.reduce((a, b) => ((b.kg ? e1rm(b.kg, b.reps) : b.reps) > (a.kg ? e1rm(a.kg, a.reps) : a.reps) ? b : a));
      return { reply: `Your best ${ex.name} is ${top.kg ? `${top.kg} kg × ${top.reps}, an estimated max of ${one(e1rm(top.kg, top.reps))} kg` : setsLine({ sets: [top], unit: unitOf(ex) }).replace(/^1×/, '')}, ${when(top.date)}.` };
    }
    const line = setsLine({ sets: previousSetsFor(s, ex.name), unit: unitOf(ex) });
    const first = sets[0];
    const trend = /\b(?:progress|improv\w*|history|going)\b/.test(q) && days.length > 1 && first.kg ? ` You started at ${first.kg} kg × ${first.reps}, ${when(first.date)}.` : '';
    return { reply: `Last ${ex.name}, ${when(at.date)}: ${line}.${trend}` };
  }
  if (group && last && /\b(?:train|trained|did|do|work|worked|hit|day)\b/.test(q)) {
    const w = s.workouts.filter((x) => x.exercises.some((e) => MUSCLE_WORDS[group].includes(exerciseByName(e.name)?.muscles[0] as Muscle))).sort((a, b) => a.date.localeCompare(b.date)).at(-1);
    return { reply: w ? `You last trained ${group} ${when(w.date)}: ${list(w.exercises.map((e) => e.name))}.` : `You haven’t logged any ${group} work yet.` };
  }
  return null;
}

/** "How far did I run this week", "how much have I walked today". */
function distance(q: string, s: State, date: string): Reply | null {
  if (!/\btotal\b|\bhow (?:far|long|much|many (?:kms?|kilometers|kilometres|miles|minutes|mins|hours))\b/.test(q)) return null;
  const ex = matchExercise(q);
  if (ex?.kind !== 'activity') return null;
  const span = /\bmonth\b/.test(q) ? 30 : /\bweek\b/.test(q) ? 7 : 1;
  const from = span > 1 ? addDays(dayKey(), 1 - span) : date;
  const sets = s.workouts.filter((w) => w.date >= from && (span > 1 || w.date === date)).flatMap((w) => w.exercises.filter((e) => e.name === ex.name).flatMap((e) => e.sets.filter((x) => x.done)));
  const label = span > 1 ? `in the last ${span} days` : when(date);
  if (!sets.length) return { reply: `No ${ex.name.toLowerCase()} logged ${label}.${span === 1 && s.health[date]?.steps ? ` Your phone counted ${fmtNum(s.health[date].steps)} steps.` : ''}` };
  const km = sets.reduce((n, x) => n + (x.km ?? 0), 0);
  const min = sets.reduce((n, x) => n + x.reps, 0);
  return { reply: `${ex.name} ${label}: ${[km && `${one(km)} km`, min && `${fmtNum(Math.round(min))} min`].filter(Boolean).join(' in ')}${sets.length > 1 ? `, over ${sets.length} outings` : ''}.` };
}

/** A week (or month) in numbers, against the one before when asked. */
function stretch(q: string, s: State): Reply | null {
  const m = q.match(/\b(this|last|past|previous|the last|the past|my|per|a|weekly|monthly|7|30)?\s*(?:(?:7|30) )?(week|weekly|month|monthly|days)\b/);
  if (!m || (m[2] === 'days' && !/\b(?:7|30) days\b/.test(q))) return null;
  const span = /month|30/.test(q) ? 30 : 7;
  const name = span === 7 ? 'week' : 'month';
  const today = dayKey();
  const shift = /\b(?:last|previous) (?:week|month)\b/.test(q) && !/\b(?:this|compare|vs|versus)\b/.test(q) ? span : 0;
  const read = (offset: number) => {
    const from = addDays(today, -(span - 1) - offset);
    const to = addDays(today, -offset);
    const inside = (d: string) => d >= from && d <= to;
    const dates = [...new Set(s.meals.filter((x) => inside(x.date)).map((x) => x.date))];
    const health = Object.values(s.health).filter((h) => inside(h.date) && h.date !== today);
    const weights = s.weights.filter((w) => inside(w.date));
    return {
      logged: dates.length,
      kcal: avg(dates.map((d) => dayTotals(s, d).kcal)),
      protein: avg(dates.map((d) => dayTotals(s, d).protein)),
      workouts: s.workouts.filter((w) => inside(w.date)),
      sleep: avg(health.filter((h) => h.sleepMin).map((h) => h.sleepMin)),
      steps: avg(health.filter((h) => h.steps).map((h) => h.steps)),
      water: avg(Object.entries(s.waterMl).filter(([d]) => inside(d)).map(([, v]) => v)),
      change: weights.length > 1 ? weights.at(-1)!.kg - weights[0].kg : null,
    };
  };
  const a = read(shift);
  const label = shift ? `Last ${name}` : `The last ${span} days`;
  const none = (what: string): Reply => ({ reply: `${label}: no ${what} yet.` });
  if (/\b(?:workouts?|sessions?|train|trained|gym|exercise)\b/.test(q)) return a.workouts.length ? { reply: `${label}: ${a.workouts.length} workout${a.workouts.length > 1 ? 's' : ''}, ${a.workouts.reduce((n, w) => n + doneSets(w), 0)} sets. ${list(a.workouts.map((w) => `${when(w.date)} (${list(w.exercises.slice(0, 3).map((e) => e.name))})`))}.` } : none('workouts logged');
  if (/\b(?:calories|kcal|eat|ate|food)\b/.test(q)) return a.logged ? { reply: `${label}: ${fmtNum(Math.round(a.kcal))} kcal a day on average over ${a.logged} logged day${a.logged > 1 ? 's' : ''}, against a target of ${fmtNum(s.goals.kcal)}.` } : none('meals logged');
  if (/\bprotein\b/.test(q)) return a.logged ? { reply: `${label}: ${Math.round(a.protein)} g protein a day on average, against a target of ${s.goals.protein} g.` } : none('meals logged');
  if (/\b(?:sleep|slept)\b/.test(q)) return a.sleep ? { reply: `${label}: ${fmtMinutes(Math.round(a.sleep))} of sleep a night on average.` } : none('sleep data');
  if (/\bsteps?\b/.test(q)) return a.steps ? { reply: `${label}: ${fmtNum(Math.round(a.steps))} steps a day on average.` } : none('step data');
  if (/\bwater\b/.test(q)) return a.water ? { reply: `${label}: ${litres(Math.round(a.water))} of water a day on average, on days you logged it.` } : none('water logged');
  if (/\b(?:weight|weigh|lose|lost|gain|gained)\b/.test(q)) return a.change === null ? { reply: `${label}: not enough weigh-ins to tell. A couple a week is plenty.` } : { reply: `${label}: ${Math.abs(a.change) < 0.05 ? 'your weight hasn’t changed' : `${a.change < 0 ? 'down' : 'up'} ${one(Math.abs(a.change))} kg`}.` };
  const parts = [
    a.logged && `Food: ${fmtNum(Math.round(a.kcal))} kcal and ${Math.round(a.protein)} g protein a day, over ${a.logged} logged day${a.logged > 1 ? 's' : ''}`,
    `Training: ${a.workouts.length || 'no'} workout${a.workouts.length === 1 ? '' : 's'}`,
    a.sleep && `Sleep: ${fmtMinutes(Math.round(a.sleep))} a night`,
    a.steps && `Steps: ${fmtNum(Math.round(a.steps))} a day`,
    a.change !== null && `Weight: ${Math.abs(a.change) < 0.05 ? 'no change' : `${a.change < 0 ? 'down' : 'up'} ${one(Math.abs(a.change))} kg`}`,
  ].filter(Boolean);
  if (/\b(?:compare|vs|versus)\b/.test(q)) {
    const b = read(span);
    parts.push(`The ${name} before: ${b.logged ? `${fmtNum(Math.round(b.kcal))} kcal and ${Math.round(b.protein)} g protein a day, ` : ''}${b.workouts.length || 'no'} workout${b.workouts.length === 1 ? '' : 's'}`);
  }
  return { reply: `${label}\n${parts.join('\n')}` };
}

function health(q: string, s: State, date: string): Reply | null {
  const day = when(date);
  const h = s.health[date];
  const none = (what: string): Reply => ({ reply: s.healthLink ? `There’s no ${what} for ${day} yet.` : `I don’t have ${what}. Connect a health app in Profile and I can tell you.` });
  if (/\bsteps?\b/.test(q)) return h?.steps ? { reply: `${fmtNum(h.steps)} steps ${day}, of ${fmtNum(s.goals.steps)}.` } : none('step data');
  if (/\b(?:sleep|slept)\b/.test(q)) return h?.sleepMin ? { reply: `You slept ${fmtMinutes(h.sleepMin)} ${date === dayKey() ? 'last night' : `the night before ${day}`}.${h.sleepMin < 420 ? ' Under 7 hours, so keep today’s training moderate if you feel it.' : ''}` } : none('sleep data');
  if (/\b(?:hrv|heart rate variability)\b/.test(q)) return h?.hrv ? { reply: `Your heart rate variability ${day} is ${h.hrv} ms.` } : none('heart rate variability');
  if (/\b(?:heart rate|resting hr|bpm|pulse rate)\b/.test(q)) return h?.restingHr ? { reply: `Your resting heart rate ${day} is ${h.restingHr} bpm.` } : none('heart rate data');
  if (/\bburn(?:t|ed|ing)?\b/.test(q)) return h && h.restingKcal + h.activeKcal ? { reply: `You’ve burned ${fmtNum(h.restingKcal + h.activeKcal)} kcal ${day}, ${fmtNum(h.activeKcal)} of it from activity.` } : none('calories burned');
  return null;
}

function weighIns(q: string, s: State): Reply | null {
  if (!/\b(?:weigh|weight|losing|lost|gaining)\b/.test(q) || /\bwhy\b/.test(q)) return null;
  const last = s.weights.at(-1);
  if (!last) return { reply: 'You haven’t logged a weigh-in yet. Say “I weigh 75 kg”.' };
  if (/\b(?:losing|lose|lost|gaining|gained|change|changed|trend|progress)\b/.test(q)) {
    const start = s.weights.find((w) => w.date >= addDays(last.date, -30)) ?? s.weights[0];
    if (start.date === last.date) return { reply: `You have one weigh-in so far: ${last.kg} kg, ${when(last.date)}. Log a couple a week and I can show the trend.` };
    const diff = last.kg - start.kg;
    return { reply: `${Math.abs(diff) < 0.2 ? 'Your weight is steady' : `You’re ${diff < 0 ? 'down' : 'up'} ${one(Math.abs(diff))} kg`} since ${when(start.date)}: ${start.kg} to ${last.kg} kg.${s.profile?.targetKg ? ` Your goal is ${s.profile.targetKg} kg.` : ''}` };
  }
  return { reply: `Your last weigh-in was ${last.kg} kg, ${when(last.date)}.${s.profile?.targetKg ? ` Your goal is ${s.profile.targetKg} kg.` : ''}` };
}

export function answer(q: string, text: string, s: State): Reply | null {
  // "2 bananas. How much protein is left?" is mostly a log; the question in it comes back here alone.
  if (/[.!?]\s+\S/.test(text.trim()) && !OPENS.test(q)) return null;
  // "Is tofu better than paneer", "which has more protein, eggs or paneer": side by side.
  const sides = q.replace(/^(?:which|what|is|are|does|do)\b/, ' ').split(/\s+(?:or|vs\.?|versus|(?:better|healthier|worse|higher|lower|more [a-z]+|less [a-z]+) than|than)\s+/).map((x) => foodsIn(x)[0]).filter((x): x is FoodItem => !!x);
  if (sides.length > 1 && !/\bi (?:had|ate)\b/.test(q) && /\b(?:than|vs|versus|which|better|healthier|more|less|compare)\b/.test(q)) {
    const per = sides.map((x) => itemFor(findFood(x.name)!, 100));
    return { reply: `Per 100 g:\n${per.map((x) => `${x.name}: ${fmtNum(x.kcal)} kcal, ${x.protein} g protein, ${x.carbs} g carbs, ${x.fat} g fat`).join('\n')}\n\nI haven’t logged anything.` };
  }
  // "Do eggs have protein", "protein in 100 g paneer", "eggs or chicken"
  const about = foodsIn(q.replace(/\b(?:can|could|should|do|does|have|has|contain|protein|carbs?|calories|kcal|fat|macros)\b/g, ' '));
  if (about.length && (/^(?:do|does)\b.*\b(?:have|contain)\b/.test(q) || /^(?:the\s+)?(?:protein|carbs?|calories|kcal|fat|macros)\s+(?:in|of|for)\b/.test(q))) {
    const t = totals(about);
    return { reply: `${foodLine(about).replace(/^./, (c) => c.toUpperCase())}: about ${fmtNum(t.kcal)} kcal, ${t.protein} g protein, ${t.carbs} g carbs and ${t.fat} g fat. I haven’t logged anything.` };
  }
  if (/^(?!should|can|could|may|would|will)[a-z ]+ or [a-z ]+$/.test(q) && sides.length > 1) return { reply: `Per 100 g:\n${sides.map((x) => itemFor(findFood(x.name)!, 100)).map((x) => `${x.name}: ${fmtNum(x.kcal)} kcal, ${x.protein} g protein`).join('\n')}\n\nI haven’t logged anything.` };
  // Advice needs more than the log.
  if (/^(?:how (?:do|can|should|could|to|would) (?:i |we |you )?(?!do\b|(?:i )?(?:delete|remove|change|edit|undo|move|log|add|save|fix|doing)\b)|will (?:i|it|this|my)\b|why\b)/.test(q) && !/\b(?:water|sleep) (?:did|have)\b/.test(q) && !/^why (?:did|do|have) you\b/.test(q)) return { reply: 'That’s one for Claude, which can look at your Pulse data and give you a proper answer.', claude: true };
  if (/^(?:is it|is that|are they|would it be) (?:ok|okay|fine|bad|good|safe|healthy|normal|necessary|better|true|possible)\b|^(?:how long|when) (?:until|till|before|will|would|to)\b|\bhow long (?:will|would|does) it take\b/.test(q)) return { reply: 'That’s one for Claude, which can look at your Pulse data and give you a proper answer.', claude: true };
  const asked = OPENS.test(q) || ((isQuestion(text) || /\?\s*$/.test(text)) && !/^(?:log|add|delete|remove|move|change|save|replace|swap|undo|clear)\b/.test(q));
  if (/^(?:i(?:'m| am) )?(?:so |really |very |still )?(?:hungry|starving)\b/.test(q)) return { reply: ideas(s) };
  if (!asked) return null;
  const today = dayKey();
  const date = dateIn(q) ?? today;
  const eaten = dayTotals(s, date);

  // Is it OK to have this?
  if (/^(?:can|could|should|may|would)\s+(?:i|it be ok (?:to|if i))\b/.test(q)) {
    // "Rice or pasta?": side by side.
    const options = q.replace(/^\w+\s+/, '').split(/\s+or\s+/).map((x) => foodsIn(x)).filter((x) => x.length);
    if (options.length > 1) {
      const left0 = s.goals.kcal - dayTotals(s, today).kcal;
      return { reply: `${options.map((x) => `${foodLine(x).replace(/^./, (c) => c.toUpperCase())}: ${kcalOf(x)}, ${totals(x).protein} g protein`).join('\n')}\n\nYou have ${fmtNum(Math.max(0, left0))} kcal left today, so ${options.every((x) => totals(x).kcal <= left0) ? 'either fits' : options.some((x) => totals(x).kcal <= left0) ? 'only the lighter one fits' : 'a smaller portion would suit better'}.` };
    }
    const fit = fits(q, s);
    if (fit) return { reply: `${fit} I haven’t logged anything.` };
    if (/\b(?:delete|remove|change|edit|undo|move|log|add)\b/.test(q)) return { reply: 'Yes. Say it directly, such as “delete lunch” or “change lunch to 2 eggs”, and I’ll do it. “Undo” takes it back.' };
  }
  if (/\b(?:how|where|can)\b.*\b(?:do|can|to) i?\s*(?:delete|remove|change|edit|undo|move|log|add|save|fix)\b/.test(q)) return { reply: 'Just say it: “delete lunch”, “change lunch to 2 eggs”, “move lunch to dinner”. You can also tap an entry under Logged today. “Undo” takes back the last thing.' };
  if (/^(?:why|did you)\b.*\b(?:delete|remove|change|move|log|add)/.test(q)) return { reply: 'I only change things when I read a message as asking for it. If I got it wrong, say “undo”.' };
  if (/\bwhat (?:should|can|could|do) i (?:eat|have|cook|make|get|order)\b|\b(?:suggest|recommend|ideas?)\b.*\b(?:food|meal|breakfast|lunch|dinner|snack|eat|something)\b|\bwhat to eat\b|\bwhat(?:'s| is) for (?:breakfast|lunch|dinner)\b/.test(q)) return { reply: ideas(s) };
  // "How many calories in 2 eggs?"
  const foods = foodsIn(q.replace(/\b(?:can|could|should)\b/g, ' '));
  if (foods.length && /\b(?:calories|kcal|protein|carbs|fat|macros|much|many)\b/.test(q) && !/\b(?:i|have i|did i) (?:eat|ate|eaten|had|log)/.test(q) && !/\b(?:left|remaining|target|goal|enough)\b/.test(q)) {
    const t = totals(foods);
    return { reply: `${foodLine(foods).replace(/^./, (c) => c.toUpperCase())}: about ${fmtNum(t.kcal)} kcal, ${t.protein} g protein, ${t.carbs} g carbs and ${t.fat} g fat. I haven’t logged anything.` };
  }

  if (/\bcounts? (?:as|towards?)\b|^what (?:can|should|could) i do (?:for|about|to)\b|\bvolume\b|\bburn(?:t|ed)?\b.*\b(?:swim|run|walk|cycl|danc|play)|\bmain\b.*\bsakt[aei]\b/.test(q)) return { reply: 'That’s one for Claude, which can look at your Pulse data and give you a proper answer.', claude: true };
  // "What was my weight last week"
  const then = /\b(?:weight|weigh)\b/.test(q) && /\b(?:was|did)\b/.test(q) && !/\b(?:lose|lost|gain|gained|change|changed)\b/.test(q) && q.match(/\b(yesterday|last week|last month|\d+ (?:days|weeks) ago)\b/)?.[1];
  if (then) {
    const back = then === 'yesterday' ? 1 : then === 'last week' ? 7 : then === 'last month' ? 30 : parseInt(then) * (/week/.test(then) ? 7 : 1);
    const near = [...s.weights].filter((w) => w.date < today).sort((a, b) => Math.abs(+new Date(a.date) - +new Date(addDays(today, -back))) - Math.abs(+new Date(b.date) - +new Date(addDays(today, -back))))[0];
    return { reply: near ? `${near.kg} kg, ${when(near.date)}${near.date === addDays(today, -back) ? '' : ', the closest weigh-in to then'}.` : 'You have no earlier weigh-ins.' };
  }
  const far = distance(q, s, date);
  if (far) return far;
  const lift = lifts(q, s);
  if (lift) return lift;
  const period = stretch(q, s);
  if (period) return period;

  const cap = q.match(/\bhow much (?:more )?(?:can|could|should) i (?:still )?eat\b.*?(\d{4})?\s*$/);
  if (cap) {
    const kcal = (cap[1] ? Number(cap[1]) : s.goals.kcal) - dayTotals(s, today).kcal;
    return { reply: kcal > 0 ? `${fmtNum(kcal)} kcal more today${cap[1] ? `, for a ${fmtNum(Number(cap[1]))} kcal goal` : ''}, and ${Math.max(0, s.goals.protein - dayTotals(s, today).protein)} g of protein to go.` : `You’re already ${fmtNum(-kcal)} kcal over ${cap[1] ? `a ${fmtNum(Number(cap[1]))} kcal goal` : 'today’s target'}.` };
  }
  if (!/\b(?:under|over|on track|within|close to|below|above)\b/.test(q) && /\b(?:my|current|daily) (?:goals?|targets?)\b|\bwhat(?:'s| is| are) (?:my )?(?:the )?(?:[a-z]+ )?(?:goals?|targets?)\b/.test(q) && !/\bhit|reach|met\b/.test(q)) {
    const g = s.goals;
    return { reply: `${s.profile ? `Your goal is to ${GOAL_LABEL[s.profile.goal].toLowerCase()}. ` : ''}Each day: ${fmtNum(g.kcal)} kcal, ${g.protein} g protein, ${g.carbs} g carbs, ${g.fat} g fat, ${fmtNum(g.steps)} steps and ${litres(g.waterMl)} of water. To change one, say “set my protein goal to 150”.` };
  }
  const body = health(q, s, date);
  if (body) return body;
  if (/\bwater\b/.test(q)) return { reply: `You’ve logged ${litres(s.waterMl[date] ?? 0)} of water ${when(date)}, of ${litres(s.goals.waterMl)}.` };
  const scale = weighIns(q, s);
  if (scale) return scale;

  // Training on a day, or what's next.
  if (/\b(?:train|trained|training|work ?outs?|worked out|lift|lifted|exercises?|gym|sets)\b/.test(q)) {
    const did = finished(s, date);
    if (/\b(?:next|tomorrow|plan|planned|should|today's|todays)\b/.test(q) || (/^what(?:'s| is) my\b/.test(q) && date === today) || (!did.length && date === today && /\bwhat\b/.test(q) && !/\bdid\b/.test(q))) {
      const next = upNext(s);
      return { reply: `Next up is ${next.name} (${next.focus}): ${next.exercises.map((e) => e.name).join(', ')}. Say “start my workout” when you’re ready.` };
    }
    if (/\bwhen\b.*\blast\b|\blast (?:work ?out|session)\b/.test(q)) {
      const w = [...s.workouts].sort((a, b) => a.date.localeCompare(b.date)).at(-1);
      return { reply: w ? `Your last workout was ${when(w.date)}: ${list(w.exercises.map((e) => e.name))}, ${doneSets(w)} sets.` : 'You haven’t logged a workout yet.' };
    }
    return { reply: did.length ? did.map((w) => `${w.name}, ${doneSets(w)} sets: ${list(w.exercises.map((e) => `${e.name} ${setsLine({ ...e, sets: e.sets.some((x) => x.done) ? e.sets.filter((x) => x.done) : e.sets })}`))}.`).join('\n\n') : `No workout logged for ${when(date)}.` };
  }

  // Did I hit it, and what's left.
  const left = s.goals.kcal - eaten.kcal;
  if (/\b(?:hit|hitting|reach|reached|met|meeting|enough|over|under|on track|within|below|above|close to)\b/.test(q) && !/\bweight\b/.test(q)) {
    const macro = (['carbs', 'fat'] as const).find((k) => new RegExp(`\\b${k.replace(/s$/, '')}s?\\b`).test(q));
    if (macro) return { reply: `${when(date).replace(/^./, (c) => c.toUpperCase())}: ${eaten[macro]} of ${s.goals[macro]} g ${macro}.` };
    const p = s.goals.protein - eaten.protein;
    return { reply: `${when(date).replace(/^./, (c) => c.toUpperCase())}: ${fmtNum(eaten.kcal)} of ${fmtNum(s.goals.kcal)} kcal${left < 0 ? ` (${fmtNum(-left)} over)` : ''}, and ${eaten.protein} of ${s.goals.protein} g protein${p > 0 ? `, so ${p} g to go` : ', so protein is covered'}.` };
  }
  if (/\b(?:left|remaining|more can i|still (?:eat|have))\b/.test(q)) {
    const macro = (['carbs', 'fat'] as const).find((k) => new RegExp(`\\b${k.replace(/s$/, '')}s?\\b`).test(q));
    if (macro) return { reply: `You have ${Math.max(0, s.goals[macro] - eaten[macro])} g of ${macro} left today, of ${s.goals[macro]} g.` };
    return { reply: `You have ${fmtNum(Math.max(0, left))} kcal and ${Math.max(0, s.goals.protein - eaten.protein)} g protein left today${left < 0 ? `, and you’re ${fmtNum(-left)} kcal over target` : ''}.` };
  }

  const slots = slotsIn(q);
  if ((slots.length || /\b(?:eat|ate|eaten|food|foods|meals?|log|logged|diary|calories|kcal|protein|macros|summary|recap|total|totals|day|today|doing)\b/.test(q)) && !/\b(?:why|should|healthy|good|bad|better|best|safe)\b/.test(q)) {
    const meals = s.meals.filter((x) => x.date === date && (!slots.length || slots.includes(x.slot))).sort((a, b) => a.time.localeCompare(b.time));
    const did = slots.length || /\b(?:eat|ate|eaten|food|meals?|calories|protein|macros)\b/.test(q) ? [] : finished(s, date);
    if (!meals.length && !did.length) return { reply: `Nothing logged ${slots.length ? `for ${list(slots.map((x) => x.toLowerCase()))} ` : ''}${when(date)}${date === today ? ' yet' : ''}.` };
    const lines = [
      ...meals.map((x) => `${x.slot}, ${x.time}: ${foodLine(x.items)} (${kcalOf(x.items)})`),
      ...did.map((w) => `${w.name}: ${list(w.exercises.map((e) => e.name))}, ${doneSets(w)} sets`),
      ...(!slots.length && s.waterMl[date] && /\b(?:summary|recap|day|doing|logged)\b/.test(q) ? [`Water: ${litres(s.waterMl[date])}`] : []),
    ];
    const total = slots.length || !meals.length ? '' : `\n\nTotal ${fmtNum(eaten.kcal)} of ${fmtNum(s.goals.kcal)} kcal and ${eaten.protein} of ${s.goals.protein} g protein.`;
    return { reply: `${lines.join('\n')}${total}` };
  }
  if (/\b(?:progress|on track|review|improving)\b/.test(q)) {
    const found = analyzeProgress(s);
    return { reply: found.length ? found.map((i) => `${i.title}. ${i.detail}`).join('\n\n') : 'Log a few workouts, meals and weigh-ins and I can review how you’re doing.' };
  }
  return null;
}
