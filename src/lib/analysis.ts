// Weekly review of everything logged: are you training as planned, moving toward your
// goal at the right rate, getting stronger, eating and sleeping enough? Each finding
// comes with what to do next.
import { addDays, dayKey, fmtMinutes } from './dates';
import { exerciseByName, Muscle } from './exercises';
import { weeklyVolume } from './plan';
import { GOAL_LABEL } from './profile';
import { history, strengthTrend } from './progression';
import { computeTargets, SourceId, weeklySetTarget } from './science';
import { dayTotals } from '@/store';
import type { State } from '@/store/types';

export type Insight = { title: string; detail: string; tone: 'good' | 'warn' | 'info'; source?: SourceId };

const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);

function trainedDays(s: State, since: string) {
  return new Set(s.workouts.filter((w) => w.date >= since && w.exercises.some((e) => e.sets.some((x) => x.done))).map((w) => w.date));
}

export function analyzeProgress(s: State, today = dayKey()): Insight[] {
  const out: Insight[] = [];
  const p = s.profile;

  // 1. Consistency, once there has been a week to judge
  const firstLog = [...s.meals, ...s.workouts].reduce((d, x) => (x.date < d ? x.date : d), today);
  if (p && firstLog <= addDays(today, -6)) {
    const full = firstLog <= addDays(today, -13);
    const done = trainedDays(s, addDays(today, full ? -13 : -6)).size;
    const planned = p.daysPerWeek * (full ? 2 : 1);
    const pct = Math.round((done / planned) * 100);
    out.push({
      title: `Consistency: ${done} of ${planned} sessions in ${full ? '2 weeks' : 'a week'}`,
      detail:
        pct >= 80
          ? 'Right on plan. Consistency drives results more than any single workout.'
          : pct >= 50
            ? 'Some sessions missed. If the schedule is too ambitious, lower days per week in your plan; fewer sessions done beats more planned.'
            : 'Most sessions missed. Try a shorter plan (fewer days or 30–45 minute sessions) you can keep.',
      tone: pct >= 80 ? 'good' : 'warn',
      source: 'who',
    });
  }

  // 2. Goal rate from the weight trend (7-day averages, three weeks apart)
  if (p && (p.goal === 'lose_fat' || p.goal === 'build_muscle' || p.goal === 'gain_weight')) {
    const recent = s.weights.filter((w) => w.date > addDays(today, -7)).map((w) => w.kg);
    const earlier = s.weights.filter((w) => w.date > addDays(today, -28) && w.date <= addDays(today, -21)).map((w) => w.kg);
    if (recent.length >= 2 && earlier.length >= 2) {
      const perWeek = (avg(recent) - avg(earlier)) / 3;
      const target = computeTargets(p).weeklyChangeKg;
      const label = GOAL_LABEL[p.goal].toLowerCase();
      if (p.goal === 'lose_fat') {
        if (perWeek > target * 0.4) {
          out.push({ title: 'Weight loss has stalled', detail: `Down ${(-perWeek).toFixed(2)} kg/week vs a target of ${(-target).toFixed(2)}. Eat about 150 kcal less, or add 2,000 steps a day, for the next two weeks.`, tone: 'warn', source: 'lossRate' });
        } else if (perWeek < target * 1.6) {
          out.push({ title: 'Losing faster than planned', detail: `Down ${(-perWeek).toFixed(2)} kg/week. Add about 150 kcal a day to protect muscle and energy.`, tone: 'warn', source: 'lossRate' });
        } else {
          out.push({ title: 'On track to ' + label, detail: `Down ${(-perWeek).toFixed(2)} kg a week, right in the target range.`, tone: 'good', source: 'lossRate' });
        }
      } else if (perWeek < target * 0.4) {
        out.push({ title: 'Weight isn’t rising yet', detail: `Change ${perWeek >= 0 ? '+' : ''}${perWeek.toFixed(2)} kg/week vs a target of +${target.toFixed(2)}. Add about 150 kcal a day.`, tone: 'warn', source: 'gainRate' });
      } else if (perWeek > target * 1.8) {
        out.push({ title: 'Gaining faster than planned', detail: `Up ${perWeek.toFixed(2)} kg/week; much of the extra will be fat. Cut about 150 kcal a day.`, tone: 'warn', source: 'gainRate' });
      } else {
        out.push({ title: 'On track to ' + label, detail: `Up ${perWeek.toFixed(2)} kg a week, in the target range.`, tone: 'good', source: 'gainRate' });
      }
    } else {
      out.push({ title: 'Weigh in a few times a week', detail: 'Pulse needs about three weeks of weigh-ins to judge your rate and adjust calories.', tone: 'info', source: 'lossRate' });
    }
  }

  // 3. Strength: biggest gain and anything stuck over the last six weeks
  const names = [...new Set(s.workouts.filter((w) => w.date >= addDays(today, -42)).flatMap((w) => w.exercises.map((e) => e.name)))];
  const trends = names
    .map((n) => ({ name: n, t: strengthTrend(s, n).filter((x) => x.date >= addDays(today, -42)) }))
    .filter((x) => x.t.length >= 2);
  const gains = trends.map((x) => ({ name: x.name, pct: (x.t[x.t.length - 1].e1rm / x.t[0].e1rm - 1) * 100 })).sort((a, b) => b.pct - a.pct);
  if (gains[0] && gains[0].pct > 1) {
    out.push({ title: `Strongest gain: ${gains[0].name}`, detail: `Estimated max up ${gains[0].pct.toFixed(0)}% in six weeks. Keep adding weight when you hit the top of the rep range.`, tone: 'good', source: 'repRange' });
  }
  // Stalled means neither the weight nor the estimated max moved over the last three sessions.
  // A dip in estimated max alone isn't one: it always follows a weight increase, when reps restart low.
  const topKg = (sets: { kg: number }[]) => Math.max(...sets.map((x) => x.kg));
  const stuck = trends.filter((x) => {
    const [last, , third] = history(s, x.name);
    return x.t.length >= 3 && third && topKg(last.sets) <= topKg(third.sets) && x.t[x.t.length - 1].e1rm <= x.t[x.t.length - 3].e1rm;
  });
  if (stuck.length) {
    out.push({ title: `Stalled: ${stuck.slice(0, 2).map((x) => x.name).join(', ')}`, detail: 'No progress in three sessions. Check sleep and protein; if both are fine, take 10% off and build back up.', tone: 'warn', source: 'repRange' });
  }

  // 4. Weekly sets per muscle
  if (p) {
    const min = weeklySetTarget(p.goal)[0] - (p.experience === 'beginner' ? 2 : 0);
    const sets: Partial<Record<Muscle, number>> = {};
    for (const w of s.workouts.filter((x) => x.date > addDays(today, -7))) {
      for (const e of w.exercises) {
        const m = exerciseByName(e.name)?.muscles[0];
        if (m && m !== 'core' && m !== 'calves') sets[m] = (sets[m] ?? 0) + e.sets.filter((x) => x.done).length;
      }
    }
    // Sets count toward an exercise's main muscle, so only judge muscles the plan trains directly.
    const planned = s.program ? weeklyVolume(s.program) : null;
    const trained = Object.keys(sets).length;
    const low = (['chest', 'back', 'shoulders', 'quads', 'hamstrings', 'glutes'] as Muscle[]).filter((m) => (!planned || planned[m]) && (sets[m] ?? 0) < min);
    if (trained && low.length) {
      out.push({ title: `Under ${min} sets this week: ${low.slice(0, 3).join(', ')}`, detail: `Research points to about ${min}+ hard sets per muscle per week for your goal. Your plan covers this if you do every session.`, tone: 'info', source: 'volume' });
    }
  }

  // 5. Protein on days with meals logged
  const days = Array.from({ length: 7 }, (_, i) => addDays(today, -i)).filter((d) => s.meals.some((m) => m.date === d));
  if (days.length >= 3) {
    const protein = avg(days.map((d) => dayTotals(s, d).protein));
    const ok = protein >= s.goals.protein * 0.85;
    out.push({
      title: `Protein: ${Math.round(protein)} g a day on average`,
      detail: ok ? 'Close to your target. Keep spreading it across 3–4 meals.' : `Target is ${s.goals.protein} g. Add a high-protein snack (Greek yogurt, eggs, whey) to close the gap.`,
      tone: ok ? 'good' : 'warn',
      source: 'protein',
    });
  }

  // 6. Sleep from real health data
  const nights = Array.from({ length: 7 }, (_, i) => s.health[addDays(today, -i)]).filter((d) => d && d.source !== 'sample' && d.sleepMin > 0);
  if (nights.length >= 3) {
    const sleep = avg(nights.map((d) => d.sleepMin));
    out.push({
      title: `Sleep: ${fmtMinutes(Math.round(sleep))} average`,
      detail: sleep >= 420 ? 'Enough for recovery.' : 'Under 7 hours. Recovery, strength and appetite control all suffer; aim for 7–9.',
      tone: sleep >= 420 ? 'good' : 'warn',
      source: 'sleep',
    });
  }

  if (!trainedDays(s, addDays(today, -6)).size) {
    out.push({ title: 'No workouts logged this week', detail: 'Start your next planned session, or tell Coach what you did, e.g. “3 sets of 10 push ups”.', tone: 'info' });
  }
  return out;
}
