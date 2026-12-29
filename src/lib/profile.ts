// What the user tells Pulse during setup. Everything personal flows from this.
export type Sex = 'male' | 'female';
export type GoalKind = 'lose_fat' | 'build_muscle' | 'gain_weight' | 'recomp' | 'maintain' | 'assess';
export type Activity = 'sedentary' | 'light' | 'moderate' | 'very';
export type Experience = 'beginner' | 'intermediate' | 'advanced';
export type Style = 'gym' | 'calisthenics' | 'home' | 'yoga';
export type Equip =
  | 'barbell'
  | 'rack'
  | 'bench'
  | 'dumbbells'
  | 'kettlebell'
  | 'cables'
  | 'machines'
  | 'pullup_bar'
  | 'dip_bars'
  | 'bands'
  | 'mat';

export type Profile = {
  name: string;
  sex: Sex;
  age: number;
  heightCm: number;
  weightKg: number;
  targetKg: number | null;
  /** Optional tape measurements (cm) for a body-fat estimate. */
  waistCm: number | null;
  neckCm: number | null;
  hipCm: number | null;
  goal: GoalKind;
  activity: Activity;
  experience: Experience;
  /** What they've done before, e.g. running, team sports. */
  history: string[];
  /** How many times a week they currently train. */
  currentSessions: number;
  styles: Style[];
  equipment: Equip[];
  daysPerWeek: number; // 2–6
  sessionMin: 30 | 45 | 60 | 75;
};

export const GOAL_LABEL: Record<GoalKind, string> = {
  lose_fat: 'Lose fat',
  build_muscle: 'Build muscle',
  gain_weight: 'Gain weight',
  recomp: 'Lose fat and build muscle',
  maintain: 'Stay healthy and fit',
  assess: 'Understand my body first',
};

export const GOAL_HINT: Record<GoalKind, string> = {
  lose_fat: 'A steady calorie deficit while keeping your muscle',
  build_muscle: 'A small surplus and progressive strength training',
  gain_weight: 'A larger surplus to add body weight',
  recomp: 'Train hard at roughly maintenance calories',
  maintain: 'Keep your weight, get stronger and fitter',
  assess: 'Get your numbers, then choose a goal',
};

export const ACTIVITY_LABEL: Record<Activity, string> = {
  sedentary: 'Mostly sitting',
  light: 'On my feet sometimes',
  moderate: 'On my feet a lot',
  very: 'Physical job',
};

export const STYLE_LABEL: Record<Style, string> = {
  gym: 'Gym',
  calisthenics: 'Calisthenics',
  home: 'Home workouts',
  yoga: 'Yoga',
};

export const EQUIP_LABEL: Record<Equip, string> = {
  barbell: 'Barbell & plates',
  rack: 'Squat rack',
  bench: 'Bench',
  dumbbells: 'Dumbbells',
  kettlebell: 'Kettlebell',
  cables: 'Cable machine',
  machines: 'Leg press / leg curl machines',
  pullup_bar: 'Pull-up bar',
  dip_bars: 'Dip bars',
  bands: 'Resistance bands',
  mat: 'Mat',
};

export const HISTORY_OPTIONS = ['Gym', 'Running', 'Cycling', 'Swimming', 'Team sports', 'Martial arts', 'Yoga', 'Calisthenics', 'Hiking', 'None yet'];

/** A full gym is assumed when someone picks "Gym", so they don't tick ten boxes. */
export const GYM_EQUIPMENT: Equip[] = ['barbell', 'rack', 'bench', 'dumbbells', 'kettlebell', 'cables', 'machines', 'pullup_bar', 'dip_bars', 'mat'];

export const DEFAULT_PROFILE: Profile = {
  name: '',
  sex: 'male',
  age: 25,
  heightCm: 175,
  weightKg: 75,
  targetKg: null,
  waistCm: null,
  neckCm: null,
  hipCm: null,
  goal: 'build_muscle',
  activity: 'light',
  experience: 'beginner',
  history: [],
  currentSessions: 0,
  styles: ['gym'],
  equipment: GYM_EQUIPMENT,
  daysPerWeek: 3,
  sessionMin: 60,
};

/** Older saved profiles (before setup v2) get sensible values for the new fields. */
export function upgradeProfile(p: Partial<Profile> & Record<string, unknown>): Profile {
  const legacyGoal: Record<string, GoalKind> = { lose: 'lose_fat', gain: 'build_muscle', recomp: 'recomp', maintain: 'maintain' };
  const goal = (legacyGoal[p.goal as string] ?? p.goal ?? DEFAULT_PROFILE.goal) as GoalKind;
  return { ...DEFAULT_PROFILE, ...p, goal } as Profile;
}
