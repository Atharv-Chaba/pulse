// Builds a weekly program from the profile: split by training days, exercises chosen to
// fit the user's styles, equipment and level, then weekly sets balanced per muscle.
import { EXERCISES, Exercise, exerciseByName, Muscle, Pattern, unitOf } from './exercises';
import type { Equip, GoalKind, Profile, Style } from './profile';
import { analyzeBody, computeTargets, weeklySetTarget } from './science';

export { computeTargets };

export type PlanExercise = { name: string; sets: number; reps: [number, number]; kg?: number; unit: 'reps' | 'sec' | 'min' };
export type Template = { name: string; focus: string; kind: 'strength' | 'yoga'; exercises: PlanExercise[] };

/** Resting energy (kcal/day) for fallbacks when a health source has no basal data. */
export function bmr(p: Profile) {
  return computeTargets(p).bmr;
}

const SESSIONS: Record<string, { name: string; focus: string; slots: Pattern[] }> = {
  fullA: { name: 'Full Body A', focus: 'Squat & push', slots: ['squat', 'push_h', 'pull_h', 'hinge', 'shoulders_iso', 'core'] },
  fullB: { name: 'Full Body B', focus: 'Hinge & pull', slots: ['hinge', 'pull_v', 'push_v', 'lunge', 'biceps', 'core'] },
  fullC: { name: 'Full Body C', focus: 'Single-leg & press', slots: ['lunge', 'push_h', 'pull_v', 'squat', 'triceps', 'calves'] },
  upper: { name: 'Upper', focus: 'Chest, back & arms', slots: ['push_h', 'pull_h', 'push_v', 'pull_v', 'biceps', 'triceps'] },
  lower: { name: 'Lower', focus: 'Legs & core', slots: ['squat', 'hinge', 'lunge', 'legs_iso', 'calves', 'core'] },
  push: { name: 'Push', focus: 'Chest, shoulders & triceps', slots: ['push_h', 'push_v', 'push_h', 'shoulders_iso', 'triceps', 'core'] },
  pull: { name: 'Pull', focus: 'Back & biceps', slots: ['pull_v', 'pull_h', 'hinge', 'pull_h', 'biceps', 'core'] },
  legs: { name: 'Legs', focus: 'Quads, hamstrings & glutes', slots: ['squat', 'hinge', 'lunge', 'legs_iso', 'calves', 'core'] },
};

const SPLITS: Record<number, string[]> = {
  1: ['fullA'],
  2: ['fullA', 'fullB'],
  3: ['fullA', 'fullB', 'fullC'],
  4: ['upper', 'lower', 'upper', 'lower'],
  5: ['push', 'pull', 'legs', 'upper', 'lower'],
  6: ['push', 'pull', 'legs', 'push', 'pull', 'legs'],
};

const YOGA_SESSIONS = [
  { name: 'Yoga · Strength', focus: 'Standing strength & core', flows: ['Sun Salutation A', 'Warrior Strength Flow', 'Core Yoga Flow', 'Restorative Stretch'] },
  { name: 'Yoga · Mobility', focus: 'Balance & hips', flows: ['Sun Salutation A', 'Balance Flow', 'Hip Mobility Flow', 'Restorative Stretch'] },
];

/** When an exact pattern isn't possible with the user's kit, train it another way. */
const FALLBACK: Partial<Record<Pattern, Pattern[]>> = {
  legs_iso: ['lunge', 'hinge'],
  pull_v: ['pull_h'],
  pull_h: ['pull_v'],
  push_v: ['push_h'],
  triceps: ['push_h'],
  biceps: ['pull_h', 'pull_v'],
  shoulders_iso: ['push_v'],
  calves: ['core'],
};

const COMPOUND = new Set<Pattern>(['squat', 'hinge', 'lunge', 'push_h', 'push_v', 'pull_h', 'pull_v']);
const LEVEL: Record<Profile['experience'], 1 | 2 | 3> = { beginner: 1, intermediate: 2, advanced: 3 };

export function splitName(days: number) {
  return days <= 3 ? 'Full body' : days === 4 ? 'Upper / Lower' : days === 5 ? 'Push / Pull / Legs + Upper / Lower' : 'Push / Pull / Legs ×2';
}

function prescription(ex: Exercise, goal: GoalKind): { sets: number; reps: [number, number] } {
  if (ex.kind === 'hold') return { sets: 3, reps: [20, 45] };
  if (ex.kind === 'bodyweight') return { sets: 3, reps: ex.level === 1 ? [8, 15] : [5, 12] };
  const compound = COMPOUND.has(ex.pattern);
  if (goal === 'lose_fat') return compound ? { sets: 3, reps: [5, 8] } : { sets: 2, reps: [10, 15] };
  if (goal === 'maintain' || goal === 'assess') return compound ? { sets: 3, reps: [8, 12] } : { sets: 2, reps: [10, 15] };
  return compound ? { sets: 3, reps: [6, 10] } : { sets: 3, reps: [10, 15] };
}

function pick(pattern: Pattern, p: Profile, equip: Set<Equip>, usedSession: Set<string>, usedWeek: Map<string, number>): Exercise | undefined {
  const styles = new Set<Style>(p.styles.filter((s) => s !== 'yoga'));
  if (!styles.size) styles.add('home');
  const lvl = LEVEL[p.experience];
  const candidates = EXERCISES.filter(
    (e) =>
      e.pattern === pattern &&
      e.kind !== 'flow' &&
      !usedSession.has(e.name) &&
      e.equipment.every((q) => equip.has(q)) &&
      (e.kind === 'load' ? e.level <= Math.min(3, lvl + 1) : e.level <= lvl)
  );
  const score = (e: Exercise) =>
    (e.styles.some((s) => styles.has(s)) ? 10 : 0) +
    (styles.has('gym') && e.kind === 'load' ? 4 : 0) +
    (!styles.has('gym') && e.kind !== 'load' ? 3 : 0) +
    e.level -
    (usedWeek.get(e.name) ?? 0) * 3;
  return candidates.sort((a, b) => score(b) - score(a))[0];
}

function strengthSession(key: string, p: Profile, equip: Set<Equip>, usedWeek: Map<string, number>): Template {
  const s = SESSIONS[key];
  const count = p.sessionMin <= 30 ? 4 : p.sessionMin === 45 ? 5 : 6;
  const used = new Set<string>();
  const exercises: PlanExercise[] = [];
  for (const slot of s.slots.slice(0, count)) {
    const ex = [slot, ...(FALLBACK[slot] ?? [])].map((pt) => pick(pt, p, equip, used, usedWeek)).find(Boolean);
    if (!ex) continue;
    used.add(ex.name);
    usedWeek.set(ex.name, (usedWeek.get(ex.name) ?? 0) + 1);
    exercises.push({ name: ex.name, ...prescription(ex, p.goal), unit: unitOf(ex) });
  }
  return { name: s.name, focus: s.focus, kind: 'strength', exercises };
}

function yogaSession(i: number, minutes: number): Template {
  const s = YOGA_SESSIONS[i % YOGA_SESSIONS.length];
  const share = [0.2, 0.35, 0.25, 0.2];
  return {
    name: s.name,
    focus: s.focus,
    kind: 'yoga',
    exercises: s.flows.map((name, k) => {
      const m = Math.max(5, Math.round((minutes * share[k]) / 5) * 5);
      return { name, sets: 1, reps: [m, m], unit: 'min' };
    }),
  };
}

/** Hard sets per muscle per week (primary muscle of each exercise). */
export function weeklyVolume(program: Template[]) {
  const v: Partial<Record<Muscle, number>> = {};
  for (const day of program) {
    if (day.kind !== 'strength') continue;
    for (const e of day.exercises) {
      const m = exerciseByName(e.name)?.muscles[0];
      if (m) v[m] = (v[m] ?? 0) + e.sets;
    }
  }
  return v;
}

/** Adds sets (up to 4–5 per exercise) where a muscle is below the weekly minimum for the goal. */
function balanceVolume(program: Template[], goal: GoalKind, experience: Profile['experience']) {
  // Beginners grow on less volume, so they start at the low end of the range.
  const min = weeklySetTarget(goal)[0] - (experience === 'beginner' ? 2 : 0);
  const cap = experience === 'beginner' ? 4 : 5;
  for (let guard = 0; guard < 40; guard++) {
    const v = weeklyVolume(program);
    const low = (Object.entries(v) as [Muscle, number][]).filter(([m, n]) => n < min && m !== 'calves' && m !== 'core').sort((a, b) => a[1] - b[1])[0];
    if (!low) return;
    const target = program
      .flatMap((d) => (d.kind === 'strength' ? d.exercises : []))
      .filter((e) => exerciseByName(e.name)?.muscles[0] === low[0] && e.sets < cap)
      .sort((a, b) => a.sets - b.sets)[0];
    if (!target) return;
    target.sets += 1;
  }
}

export function buildProgram(p: Profile): Template[] {
  const days = Math.min(6, Math.max(2, p.daysPerWeek));
  const onlyYoga = p.styles.length > 0 && p.styles.every((s) => s === 'yoga');
  if (onlyYoga) return Array.from({ length: days }, (_, i) => yogaSession(i, p.sessionMin));

  const equip = new Set<Equip>(p.equipment);
  const yogaDays = p.styles.includes('yoga') ? (days >= 5 ? 2 : 1) : 0;
  const strengthDays = days - yogaDays;
  const usedWeek = new Map<string, number>();
  const program = SPLITS[strengthDays].map((key) => strengthSession(key, p, equip, usedWeek));
  // Repeated day types (Upper/Lower ×2, PPL ×2) get a "B" label.
  const seen: Record<string, number> = {};
  for (const d of program) {
    seen[d.name] = (seen[d.name] ?? 0) + 1;
    if (seen[d.name] > 1) d.name = `${d.name} B`;
  }
  balanceVolume(program, p.goal, p.experience);
  for (let i = 0; i < yogaDays; i++) program.push(yogaSession(i, p.sessionMin));
  return program;
}

/** One-line rationale for the plan screen. */
export function programSummary(p: Profile, program: Template[]) {
  const body = analyzeBody(p);
  const [lo, hi] = weeklySetTarget(p.goal);
  const strength = program.filter((d) => d.kind === 'strength').length;
  return {
    split: program.every((d) => d.kind === 'yoga') ? 'Yoga practice' : splitName(strength),
    volumeTarget: `${lo}–${hi} sets per muscle per week`,
    leanKg: body.leanKg,
  };
}

/** Default rotation before the user finishes setup. */
export const TEMPLATES: Template[] = [
  {
    name: 'Push',
    focus: 'Chest & Shoulders',
    kind: 'strength',
    exercises: [
      { name: 'Barbell Bench Press', sets: 4, reps: [6, 10], kg: 72.5, unit: 'reps' },
      { name: 'Incline DB Press', sets: 3, reps: [8, 12], kg: 26, unit: 'reps' },
      { name: 'Overhead Press', sets: 3, reps: [6, 10], kg: 40, unit: 'reps' },
      { name: 'Lateral Raise', sets: 3, reps: [12, 15], kg: 8, unit: 'reps' },
      { name: 'Triceps Pushdown', sets: 3, reps: [10, 15], kg: 25, unit: 'reps' },
      { name: 'Dips', sets: 3, reps: [8, 12], unit: 'reps' },
    ],
  },
  {
    name: 'Pull',
    focus: 'Back & Biceps',
    kind: 'strength',
    exercises: [
      { name: 'Deadlift', sets: 3, reps: [5, 8], kg: 120, unit: 'reps' },
      { name: 'Barbell Row', sets: 4, reps: [6, 10], kg: 60, unit: 'reps' },
      { name: 'Lat Pulldown', sets: 3, reps: [8, 12], kg: 55, unit: 'reps' },
      { name: 'Pull-up', sets: 3, reps: [5, 10], unit: 'reps' },
      { name: 'Biceps Curl', sets: 3, reps: [10, 15], kg: 12, unit: 'reps' },
    ],
  },
  {
    name: 'Legs',
    focus: 'Quads & Hamstrings',
    kind: 'strength',
    exercises: [
      { name: 'Back Squat', sets: 4, reps: [5, 8], kg: 90, unit: 'reps' },
      { name: 'Romanian Deadlift', sets: 3, reps: [6, 10], kg: 80, unit: 'reps' },
      { name: 'Leg Press', sets: 3, reps: [10, 15], kg: 160, unit: 'reps' },
      { name: 'Reverse Lunge', sets: 3, reps: [8, 12], unit: 'reps' },
    ],
  },
];
