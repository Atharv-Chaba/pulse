// What someone is likely to say next, from the time of day and what's already logged.
import { addDays, dayKey } from './dates';
import { waiting } from './undo';
import type { MealSlot, State } from '@/store/types';

export function suggestions(s: State, hour: number): string[] {
  const today = dayKey();
  // A card is waiting: finish that first.
  if (waiting(s).length) return ['Yes, save it', 'Cancel'];
  const slot: MealSlot = hour < 11 ? 'Breakfast' : hour < 16 ? 'Lunch' : hour < 19 ? 'Snack' : 'Dinner';
  const name = slot.toLowerCase();
  const logged = s.meals.some((m) => m.date === today && m.slot === slot);
  const usual = s.meals.some((m) => m.slot === slot && m.date < today && m.date >= addDays(today, -30));
  const trained = s.workouts.some((w) => w.date === today);
  return [
    !logged && usual && `My usual ${name}`,
    'A glass of water',
    !trained && !s.activeWorkout && hour >= 5 && hour < 21 && 'Start my workout',
    !logged && hour >= 11 && 'What should I eat?',
    s.meals.some((m) => m.date === today) && 'What did I eat today?',
    hour >= 19 && 'How was my week?',
  ].filter((x): x is string => !!x).slice(0, 4);
}
