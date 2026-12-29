import type { FoodItem } from '@/lib/foods';
import type { Template } from '@/lib/plan';
import type { Profile } from '@/lib/profile';

export type MealSlot = 'Breakfast' | 'Lunch' | 'Snack' | 'Dinner';
export type LogSource = 'chat' | 'photo' | 'manual' | 'claude';

export type Meal = {
  id: string;
  date: string; // YYYY-MM-DD
  time: string; // HH:MM
  slot: MealSlot;
  title: string;
  items: FoodItem[];
  source: LogSource;
  /** Last edit after logging (ms), so a sync keeps the newest version. */
  editedAt?: number;
};

/** `id`: given to sets told to Coach, so two devices can add to the same day's log. */
export type WorkoutSet = {
  kg: number;
  /** Seconds or minutes when the exercise's unit says so. 0 for a distance told without its time. */
  reps: number;
  /** Distance of an activity, when it was told. */
  km?: number;
  done: boolean;
  id?: string;
};
export type WorkoutExercise = {
  name: string;
  sets: WorkoutSet[];
  target?: string;
  /** reps for reps, seconds for holds, minutes for yoga flows. */
  unit?: 'reps' | 'sec' | 'min';
  /** Planned rep range, used by the progression engine. */
  reps?: [number, number];
  /** Why the targets are what they are (from the progression engine). */
  note?: string;
};

export type Workout = {
  id: string;
  date: string;
  name: string;
  startedAt?: number;
  finishedAt?: number;
  exercises: WorkoutExercise[];
  /** plan = started from the program; log = sets told to Coach. */
  source?: 'plan' | 'log';
  /** Set when Claude added it through the connector. */
  by?: 'claude';
  /** Ids of sets edited out of a Coach log, so a merge doesn't bring them back. */
  droppedSets?: string[];
  /** Last edit after logging (ms), so a sync keeps the newest version. */
  editedAt?: number;
};

/** One day of data from Apple Health / Health Connect. Sample values until sync is built. */
export type DayHealth = {
  date: string;
  steps: number;
  restingKcal: number;
  activeKcal: number;
  sleepMin: number;
  hrv: number;
  restingHr: number;
  source: 'sample' | 'healthkit' | 'healthconnect' | 'googlehealth' | 'applehealth';
};

export type Goals = {
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
  steps: number;
  waterMl: number;
};

export type ChatCard =
  | { kind: 'meal'; meal: Meal; saved: boolean }
  | { kind: 'workout'; workout: Workout; saved: boolean };

export type ChatMessage = {
  id: string;
  role: 'user' | 'coach';
  text?: string;
  card?: ChatCard;
  /** A question to offer the person's own Claude, word for word. */
  claude?: string;
  /** The last message when this card was last corrected: what "it" means next. */
  touched?: string;
  /** Last correction (ms), so a sync keeps the newest version. */
  editedAt?: number;
};

export type HealthLink = {
  provider: 'healthkit' | 'healthconnect' | 'googlehealth' | 'applehealth';
  connectedAt: number;
  lastSync: number | null;
  error: string | null;
};

export type State = {
  /** Account this data belongs to; local data is cleared when a different account signs in. */
  accountId: string | null;
  /** Last local change (ms), used to merge with the server copy. */
  savedAt: number;
  healthLink: HealthLink | null;
  profileName: string;
  profile: Profile | null;
  /** Generated from the profile; null means the default Push/Pull/Legs rotation. */
  program: Template[] | null;
  goals: Goals;
  meals: Meal[];
  workouts: Workout[];
  /** Ids of deleted meals and workouts, so a merge never brings them back. */
  removed: string[];
  activeWorkout: Workout | null;
  /** Last change to activeWorkout (ms): it merges on its own clock, not savedAt. */
  activeAt?: number;
  /** Last change to the profile, targets and program (ms): they merge on their own clock too. */
  profileAt?: number;
  /** Last time a health source was connected or disconnected (ms). */
  linkAt?: number;
  health: Record<string, DayHealth>;
  waterMl: Record<string, number>;
  weights: { date: string; kg: number }[];
  chat: ChatMessage[];
};
