// Exercise library: what each movement trains, what it needs, and how it progresses.
// The plan generator picks from here; the log parser matches names and aliases here.
import { aliasFinder } from './foods';
import type { Equip, Style } from './profile';

export type Muscle = 'chest' | 'back' | 'shoulders' | 'quads' | 'hamstrings' | 'glutes' | 'biceps' | 'triceps' | 'core' | 'calves';
export type Pattern =
  | 'squat'
  | 'hinge'
  | 'lunge'
  | 'push_h'
  | 'push_v'
  | 'pull_h'
  | 'pull_v'
  | 'legs_iso'
  | 'shoulders_iso'
  | 'biceps'
  | 'triceps'
  | 'core'
  | 'calves'
  | 'flow';

/** load: weight × reps · bodyweight: reps · hold: seconds · flow: minutes. */
export type Kind = 'load' | 'bodyweight' | 'hold' | 'flow';

export type Exercise = {
  name: string;
  aliases: string[];
  pattern: Pattern;
  muscles: Muscle[];
  kind: Kind;
  styles: Style[];
  equipment: Equip[];
  level: 1 | 2 | 3;
  /** Lower-body loads go up in bigger jumps. */
  lower?: boolean;
  /** Harder variation to move to once the top of the rep range is easy. */
  next?: string;
};

const G: Style[] = ['gym'];
const GH: Style[] = ['gym', 'home'];
const ALL: Style[] = ['gym', 'home', 'calisthenics'];
const CAL: Style[] = ['calisthenics', 'home'];
const YOGA: Style[] = ['yoga'];

export const EXERCISES: Exercise[] = [
  // Squat pattern
  { name: 'Back Squat', aliases: ['squat', 'squats', 'back squat', 'barbell squat'], pattern: 'squat', muscles: ['quads', 'glutes'], kind: 'load', styles: G, equipment: ['barbell', 'rack'], level: 2, lower: true },
  { name: 'Front Squat', aliases: ['front squat'], pattern: 'squat', muscles: ['quads', 'glutes', 'core'], kind: 'load', styles: G, equipment: ['barbell', 'rack'], level: 3, lower: true },
  { name: 'Goblet Squat', aliases: ['goblet squat'], pattern: 'squat', muscles: ['quads', 'glutes'], kind: 'load', styles: GH, equipment: ['dumbbells'], level: 1, lower: true },
  { name: 'Leg Press', aliases: ['leg press'], pattern: 'squat', muscles: ['quads', 'glutes'], kind: 'load', styles: G, equipment: ['machines'], level: 1, lower: true },
  { name: 'Bodyweight Squat', aliases: ['air squat', 'bodyweight squat', 'bw squat'], pattern: 'squat', muscles: ['quads', 'glutes'], kind: 'bodyweight', styles: CAL, equipment: [], level: 1, lower: true, next: 'Bulgarian Split Squat' },
  { name: 'Pistol Squat', aliases: ['pistol squat', 'pistols', 'single leg squat'], pattern: 'squat', muscles: ['quads', 'glutes'], kind: 'bodyweight', styles: CAL, equipment: [], level: 3, lower: true },

  // Hinge
  { name: 'Deadlift', aliases: ['deadlift', 'deadlifts', 'dl', 'conventional deadlift'], pattern: 'hinge', muscles: ['hamstrings', 'glutes', 'back'], kind: 'load', styles: G, equipment: ['barbell'], level: 2, lower: true },
  { name: 'Romanian Deadlift', aliases: ['romanian deadlift', 'rdl', 'rdls', 'stiff leg deadlift'], pattern: 'hinge', muscles: ['hamstrings', 'glutes'], kind: 'load', styles: G, equipment: ['barbell'], level: 2, lower: true },
  { name: 'Dumbbell Romanian Deadlift', aliases: ['db rdl', 'dumbbell rdl', 'dumbbell romanian deadlift'], pattern: 'hinge', muscles: ['hamstrings', 'glutes'], kind: 'load', styles: GH, equipment: ['dumbbells'], level: 1, lower: true },
  { name: 'Kettlebell Swing', aliases: ['kettlebell swing', 'kb swing', 'swings'], pattern: 'hinge', muscles: ['glutes', 'hamstrings'], kind: 'load', styles: GH, equipment: ['kettlebell'], level: 1, lower: true },
  { name: 'Hip Thrust', aliases: ['hip thrust', 'hip thrusts', 'barbell hip thrust'], pattern: 'hinge', muscles: ['glutes'], kind: 'load', styles: G, equipment: ['barbell', 'bench'], level: 1, lower: true },
  { name: 'Glute Bridge', aliases: ['glute bridge', 'bridges', 'hip bridge'], pattern: 'hinge', muscles: ['glutes', 'hamstrings'], kind: 'bodyweight', styles: CAL, equipment: [], level: 1, lower: true, next: 'Single-leg Glute Bridge' },
  { name: 'Single-leg Glute Bridge', aliases: ['single leg glute bridge', 'single-leg bridge'], pattern: 'hinge', muscles: ['glutes', 'hamstrings'], kind: 'bodyweight', styles: CAL, equipment: [], level: 2, lower: true, next: 'Nordic Curl' },
  { name: 'Nordic Curl', aliases: ['nordic curl', 'nordics', 'nordic hamstring curl'], pattern: 'hinge', muscles: ['hamstrings'], kind: 'bodyweight', styles: CAL, equipment: [], level: 3, lower: true },

  // Lunge
  { name: 'Reverse Lunge', aliases: ['lunge', 'lunges', 'reverse lunge'], pattern: 'lunge', muscles: ['quads', 'glutes'], kind: 'bodyweight', styles: CAL, equipment: [], level: 1, lower: true, next: 'Bulgarian Split Squat' },
  { name: 'Bulgarian Split Squat', aliases: ['bulgarian split squat', 'split squat', 'bss'], pattern: 'lunge', muscles: ['quads', 'glutes'], kind: 'bodyweight', styles: CAL, equipment: [], level: 2, lower: true, next: 'Pistol Squat' },
  { name: 'Dumbbell Lunge', aliases: ['dumbbell lunge', 'db lunge', 'walking lunge'], pattern: 'lunge', muscles: ['quads', 'glutes'], kind: 'load', styles: GH, equipment: ['dumbbells'], level: 1, lower: true },

  // Horizontal push
  { name: 'Barbell Bench Press', aliases: ['bench', 'bench press', 'barbell bench', 'flat bench'], pattern: 'push_h', muscles: ['chest', 'triceps', 'shoulders'], kind: 'load', styles: G, equipment: ['barbell', 'bench', 'rack'], level: 2 },
  { name: 'Incline Bench Press', aliases: ['incline bench', 'incline bench press', 'incline barbell'], pattern: 'push_h', muscles: ['chest', 'shoulders', 'triceps'], kind: 'load', styles: G, equipment: ['barbell', 'bench', 'rack'], level: 2 },
  { name: 'Dumbbell Bench Press', aliases: ['db bench', 'dumbbell bench', 'dumbbell bench press', 'dumbbell press'], pattern: 'push_h', muscles: ['chest', 'triceps', 'shoulders'], kind: 'load', styles: GH, equipment: ['dumbbells', 'bench'], level: 1 },
  { name: 'Incline DB Press', aliases: ['incline db press', 'incline dumbbell press', 'incline dumbbell bench', 'incline dumbbell bench press', 'incline db bench', 'incline db'], pattern: 'push_h', muscles: ['chest', 'shoulders', 'triceps'], kind: 'load', styles: GH, equipment: ['dumbbells', 'bench'], level: 1 },
  { name: 'Dumbbell Floor Press', aliases: ['floor press', 'dumbbell floor press'], pattern: 'push_h', muscles: ['chest', 'triceps'], kind: 'load', styles: ['home'], equipment: ['dumbbells'], level: 1 },
  { name: 'Incline Push-up', aliases: ['incline push up', 'incline pushup', 'incline push-up'], pattern: 'push_h', muscles: ['chest', 'triceps'], kind: 'bodyweight', styles: CAL, equipment: [], level: 1, next: 'Push-up' },
  { name: 'Push-up', aliases: ['push up', 'push ups', 'pushup', 'pushups', 'push-up', 'push-ups'], pattern: 'push_h', muscles: ['chest', 'triceps', 'shoulders'], kind: 'bodyweight', styles: ALL, equipment: [], level: 1, next: 'Diamond Push-up' },
  { name: 'Diamond Push-up', aliases: ['diamond push up', 'diamond pushups', 'close grip push up'], pattern: 'push_h', muscles: ['triceps', 'chest'], kind: 'bodyweight', styles: CAL, equipment: [], level: 2, next: 'Archer Push-up' },
  { name: 'Archer Push-up', aliases: ['archer push up', 'archer pushups'], pattern: 'push_h', muscles: ['chest', 'triceps'], kind: 'bodyweight', styles: CAL, equipment: [], level: 3 },
  { name: 'Dips', aliases: ['dip', 'dips', 'parallel bar dips'], pattern: 'push_h', muscles: ['chest', 'triceps'], kind: 'bodyweight', styles: ['gym', 'calisthenics'], equipment: ['dip_bars'], level: 2 },

  // Vertical push
  { name: 'Overhead Press', aliases: ['ohp', 'overhead press', 'shoulder press', 'military press', 'barbell press'], pattern: 'push_v', muscles: ['shoulders', 'triceps'], kind: 'load', styles: G, equipment: ['barbell'], level: 2 },
  { name: 'Dumbbell Shoulder Press', aliases: ['db shoulder press', 'dumbbell shoulder press', 'seated dumbbell press'], pattern: 'push_v', muscles: ['shoulders', 'triceps'], kind: 'load', styles: GH, equipment: ['dumbbells'], level: 1 },
  { name: 'Pike Push-up', aliases: ['pike push up', 'pike pushups', 'pike push-up'], pattern: 'push_v', muscles: ['shoulders', 'triceps'], kind: 'bodyweight', styles: CAL, equipment: [], level: 2, next: 'Handstand Push-up' },
  { name: 'Handstand Push-up', aliases: ['handstand push up', 'hspu'], pattern: 'push_v', muscles: ['shoulders', 'triceps'], kind: 'bodyweight', styles: ['calisthenics'], equipment: [], level: 3 },

  // Horizontal pull
  { name: 'Barbell Row', aliases: ['row', 'rows', 'barbell row', 'bent over row', 'bb row'], pattern: 'pull_h', muscles: ['back', 'biceps'], kind: 'load', styles: G, equipment: ['barbell'], level: 2 },
  { name: 'Seated Cable Row', aliases: ['cable row', 'seated row', 'seated cable row'], pattern: 'pull_h', muscles: ['back', 'biceps'], kind: 'load', styles: G, equipment: ['cables'], level: 1 },
  { name: 'One-arm Dumbbell Row', aliases: ['db row', 'dumbbell row', 'one arm row', 'one-arm dumbbell row'], pattern: 'pull_h', muscles: ['back', 'biceps'], kind: 'load', styles: GH, equipment: ['dumbbells'], level: 1 },
  { name: 'Band Row', aliases: ['band row', 'banded row'], pattern: 'pull_h', muscles: ['back', 'biceps'], kind: 'bodyweight', styles: ['home'], equipment: ['bands'], level: 1 },
  { name: 'Inverted Row', aliases: ['inverted row', 'australian pull up', 'table row', 'body row'], pattern: 'pull_h', muscles: ['back', 'biceps'], kind: 'bodyweight', styles: CAL, equipment: [], level: 1, next: 'Pull-up' },
  { name: 'Face Pull', aliases: ['face pull', 'face pulls'], pattern: 'pull_h', muscles: ['shoulders', 'back'], kind: 'load', styles: G, equipment: ['cables'], level: 1 },

  // Vertical pull
  { name: 'Lat Pulldown', aliases: ['lat pulldown', 'pulldown', 'pull down', 'lat pull'], pattern: 'pull_v', muscles: ['back', 'biceps'], kind: 'load', styles: G, equipment: ['cables'], level: 1 },
  { name: 'Negative Pull-up', aliases: ['negative pull up', 'pull up negative', 'eccentric pull up'], pattern: 'pull_v', muscles: ['back', 'biceps'], kind: 'bodyweight', styles: CAL, equipment: ['pullup_bar'], level: 1, next: 'Pull-up' },
  { name: 'Pull-up', aliases: ['pull up', 'pull ups', 'pullup', 'pullups', 'pull-up', 'pull-ups'], pattern: 'pull_v', muscles: ['back', 'biceps'], kind: 'bodyweight', styles: ALL, equipment: ['pullup_bar'], level: 2, next: 'Archer Pull-up' },
  { name: 'Chin-up', aliases: ['chin up', 'chin ups', 'chinup', 'chinups', 'chin-up'], pattern: 'pull_v', muscles: ['back', 'biceps'], kind: 'bodyweight', styles: ALL, equipment: ['pullup_bar'], level: 2 },
  { name: 'Archer Pull-up', aliases: ['archer pull up'], pattern: 'pull_v', muscles: ['back', 'biceps'], kind: 'bodyweight', styles: ['calisthenics'], equipment: ['pullup_bar'], level: 3 },

  // Isolation
  { name: 'Leg Curl', aliases: ['leg curl', 'hamstring curl', 'lying leg curl'], pattern: 'legs_iso', muscles: ['hamstrings'], kind: 'load', styles: G, equipment: ['machines'], level: 1, lower: true },
  { name: 'Leg Extension', aliases: ['leg extension', 'leg extensions'], pattern: 'legs_iso', muscles: ['quads'], kind: 'load', styles: G, equipment: ['machines'], level: 1, lower: true },
  { name: 'Lateral Raise', aliases: ['lateral raise', 'side raise', 'lateral raises', 'db lateral raise'], pattern: 'shoulders_iso', muscles: ['shoulders'], kind: 'load', styles: GH, equipment: ['dumbbells'], level: 1 },
  { name: 'Band Pull-apart', aliases: ['band pull apart', 'pull aparts'], pattern: 'shoulders_iso', muscles: ['shoulders', 'back'], kind: 'bodyweight', styles: ['home'], equipment: ['bands'], level: 1 },
  { name: 'Biceps Curl', aliases: ['curl', 'curls', 'bicep curl', 'biceps curl', 'db curl', 'dumbbell curl'], pattern: 'biceps', muscles: ['biceps'], kind: 'load', styles: GH, equipment: ['dumbbells'], level: 1 },
  { name: 'Triceps Pushdown', aliases: ['tricep pushdown', 'triceps pushdown', 'pushdown', 'rope pushdown'], pattern: 'triceps', muscles: ['triceps'], kind: 'load', styles: G, equipment: ['cables'], level: 1 },
  { name: 'Overhead Triceps Extension', aliases: ['overhead tricep extension', 'triceps extension', 'skull crusher', 'skullcrusher'], pattern: 'triceps', muscles: ['triceps'], kind: 'load', styles: GH, equipment: ['dumbbells'], level: 1 },
  { name: 'Bench Dip', aliases: ['bench dip', 'chair dip', 'bench dips'], pattern: 'triceps', muscles: ['triceps'], kind: 'bodyweight', styles: CAL, equipment: [], level: 1, next: 'Dips' },
  { name: 'Standing Calf Raise', aliases: ['calf raise', 'calf raises', 'standing calf raise'], pattern: 'calves', muscles: ['calves'], kind: 'bodyweight', styles: ALL, equipment: [], level: 1, lower: true },

  // Core
  { name: 'Plank', aliases: ['plank', 'planks', 'front plank'], pattern: 'core', muscles: ['core'], kind: 'hold', styles: ALL, equipment: [], level: 1, next: 'Hollow Body Hold' },
  { name: 'Side Plank', aliases: ['side plank'], pattern: 'core', muscles: ['core'], kind: 'hold', styles: ALL, equipment: [], level: 1 },
  { name: 'Dead Bug', aliases: ['dead bug', 'deadbug'], pattern: 'core', muscles: ['core'], kind: 'bodyweight', styles: ALL, equipment: [], level: 1 },
  { name: 'Hollow Body Hold', aliases: ['hollow hold', 'hollow body hold', 'hollow body'], pattern: 'core', muscles: ['core'], kind: 'hold', styles: CAL, equipment: [], level: 2 },
  { name: 'Hanging Knee Raise', aliases: ['hanging knee raise', 'knee raise', 'hanging leg raise', 'leg raise'], pattern: 'core', muscles: ['core'], kind: 'bodyweight', styles: ['gym', 'calisthenics'], equipment: ['pullup_bar'], level: 2 },

  // Yoga flows (minutes)
  { name: 'Sun Salutation A', aliases: ['sun salutation', 'surya namaskar', 'sun salutations'], pattern: 'flow', muscles: ['shoulders', 'core', 'hamstrings'], kind: 'flow', styles: YOGA, equipment: [], level: 1 },
  { name: 'Warrior Strength Flow', aliases: ['warrior flow', 'standing flow', 'warrior sequence'], pattern: 'flow', muscles: ['quads', 'glutes', 'shoulders'], kind: 'flow', styles: YOGA, equipment: [], level: 1 },
  { name: 'Balance Flow', aliases: ['balance flow', 'tree pose', 'balance poses'], pattern: 'flow', muscles: ['core', 'calves'], kind: 'flow', styles: YOGA, equipment: [], level: 1 },
  { name: 'Hip Mobility Flow', aliases: ['hip mobility', 'hip opener', 'hip openers', 'pigeon pose'], pattern: 'flow', muscles: ['glutes', 'hamstrings'], kind: 'flow', styles: YOGA, equipment: [], level: 1 },
  { name: 'Core Yoga Flow', aliases: ['core flow', 'boat pose', 'yoga core'], pattern: 'flow', muscles: ['core'], kind: 'flow', styles: YOGA, equipment: [], level: 1 },
  { name: 'Restorative Stretch', aliases: ['restorative yoga', 'stretching', 'stretch', 'yin yoga'], pattern: 'flow', muscles: ['hamstrings', 'back'], kind: 'flow', styles: YOGA, equipment: [], level: 1 },
];

const byName = new Map(EXERCISES.map((e) => [e.name, e]));

export function exerciseByName(name: string): Exercise | undefined {
  return byName.get(name);
}

/** Every exercise named in a lowercase text, with where it is. */
export const findExercises = aliasFinder(EXERCISES, (e) => [e.name, ...e.aliases]);

/** Longest alias contained in the text, so "incline bench" beats "bench". */
export function matchExercise(text: string): Exercise | undefined {
  const hits = findExercises(text.toLowerCase());
  return hits.sort((a, b) => b.end - b.start - (a.end - a.start))[0]?.of;
}

export const unitOf = (ex: Exercise | undefined) => (ex?.kind === 'hold' ? 'sec' : ex?.kind === 'flow' ? 'min' : 'reps');
