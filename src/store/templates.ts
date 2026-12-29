import { exerciseByName, unitOf } from '@/lib/exercises';
import { TEMPLATES, Template } from '@/lib/plan';
import { recommend } from '@/lib/progression';
import type { State, WorkoutExercise } from './types';

export { TEMPLATES };
export type { Template };

/** The day after the last one trained, cycling through the program. */
export function nextTemplate(lastName: string | undefined, program: Template[] | null | undefined): Template {
  const days = program?.length ? program : TEMPLATES;
  const i = days.findIndex((t) => lastName === `${t.name} · ${t.focus}`);
  return days[(i + 1) % days.length];
}

/** Session exercises with targets from the progression engine (history beats the template). */
export function templateExercises(t: Template, s: State): WorkoutExercise[] {
  return t.exercises.map((pe) => {
    const r = recommend(s, pe);
    const name = r.switchTo ?? pe.name;
    const unit = r.switchTo ? unitOf(exerciseByName(r.switchTo)) : pe.unit;
    const range = `${pe.reps[0]}${pe.reps[1] !== pe.reps[0] ? `–${pe.reps[1]}` : ''}`;
    return {
      name,
      unit,
      note: r.note,
      target: `${pe.sets} × ${range}${unit === 'reps' ? '' : ` ${unit}`}${r.kg ? ` · ${r.kg} kg` : ''}`,
      reps: pe.reps,
      sets: Array.from({ length: pe.sets }, () => ({ kg: r.kg, reps: r.reps, done: false })),
    };
  });
}
