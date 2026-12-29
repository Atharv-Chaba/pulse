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
  | 'flow'
  | 'cardio';

/**
 * load: weight × reps · bodyweight: reps · hold: seconds · flow: minutes ·
 * activity: minutes and km (a run, a match, a class) · count: an activity counted, not timed.
 */
export type Kind = 'load' | 'bodyweight' | 'hold' | 'flow' | 'activity' | 'count';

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
  /** Typical effort in METs, from the 2024 Adult Compendium of Physical Activities (pacompendium.com). */
  met?: number;
  /** How its speed is told: minutes per km, or km per hour. */
  speed?: 'pace' | 'kmh';
  /** The name it is logged under when counted instead of timed. */
  counted?: string;
};

const G: Style[] = ['gym'];
const GH: Style[] = ['gym', 'home'];
const ALL: Style[] = ['gym', 'home', 'calisthenics'];
const CAL: Style[] = ['calisthenics', 'home'];
const YOGA: Style[] = ['yoga'];

export const EXERCISES: Exercise[] = [
  // Squat pattern
  { name: 'Back Squat', aliases: ['squat', 'squats', 'squatted', 'back squat', 'barbell squat'], pattern: 'squat', muscles: ['quads', 'glutes'], kind: 'load', styles: G, equipment: ['barbell', 'rack'], level: 2, lower: true },
  { name: 'Front Squat', aliases: ['front squat'], pattern: 'squat', muscles: ['quads', 'glutes', 'core'], kind: 'load', styles: G, equipment: ['barbell', 'rack'], level: 3, lower: true },
  { name: 'Goblet Squat', aliases: ['goblet squat'], pattern: 'squat', muscles: ['quads', 'glutes'], kind: 'load', styles: GH, equipment: ['dumbbells'], level: 1, lower: true },
  { name: 'Leg Press', aliases: ['leg press'], pattern: 'squat', muscles: ['quads', 'glutes'], kind: 'load', styles: G, equipment: ['machines'], level: 1, lower: true },
  { name: 'Bodyweight Squat', aliases: ['air squat', 'bodyweight squat', 'bw squat'], pattern: 'squat', muscles: ['quads', 'glutes'], kind: 'bodyweight', styles: CAL, equipment: [], level: 1, lower: true, next: 'Bulgarian Split Squat' },
  { name: 'Pistol Squat', aliases: ['pistol squat', 'pistols', 'single leg squat'], pattern: 'squat', muscles: ['quads', 'glutes'], kind: 'bodyweight', styles: CAL, equipment: [], level: 3, lower: true },

  // Hinge
  { name: 'Deadlift', aliases: ['deadlift', 'deadlifts', 'deadlifted', 'dl', 'dead lift', 'barbell deadlift', 'conventional deadlift'], pattern: 'hinge', muscles: ['hamstrings', 'glutes', 'back'], kind: 'load', styles: G, equipment: ['barbell'], level: 2, lower: true },
  { name: 'Romanian Deadlift', aliases: ['romanian deadlift', 'rdl', 'rdls', 'barbell rdl', 'stiff leg deadlift', 'romanian dead lift'], pattern: 'hinge', muscles: ['hamstrings', 'glutes'], kind: 'load', styles: G, equipment: ['barbell'], level: 2, lower: true },
  { name: 'Dumbbell Romanian Deadlift', aliases: ['db rdl', 'dumbbell rdl', 'dumbbell romanian deadlift'], pattern: 'hinge', muscles: ['hamstrings', 'glutes'], kind: 'load', styles: GH, equipment: ['dumbbells'], level: 1, lower: true },
  { name: 'Kettlebell Swing', aliases: ['kettlebell swing', 'kb swing', 'swings'], pattern: 'hinge', muscles: ['glutes', 'hamstrings'], kind: 'load', styles: GH, equipment: ['kettlebell'], level: 1, lower: true },
  { name: 'Hip Thrust', aliases: ['hip thrust', 'hip thrusts', 'barbell hip thrust'], pattern: 'hinge', muscles: ['glutes'], kind: 'load', styles: G, equipment: ['barbell', 'bench'], level: 1, lower: true },
  { name: 'Glute Bridge', aliases: ['glute bridge', 'bridges', 'hip bridge'], pattern: 'hinge', muscles: ['glutes', 'hamstrings'], kind: 'bodyweight', styles: CAL, equipment: [], level: 1, lower: true, next: 'Single-leg Glute Bridge' },
  { name: 'Single-leg Glute Bridge', aliases: ['single leg glute bridge', 'single-leg bridge'], pattern: 'hinge', muscles: ['glutes', 'hamstrings'], kind: 'bodyweight', styles: CAL, equipment: [], level: 2, lower: true, next: 'Nordic Curl' },
  { name: 'Nordic Curl', aliases: ['nordic curl', 'nordics', 'nordic hamstring curl'], pattern: 'hinge', muscles: ['hamstrings'], kind: 'bodyweight', styles: CAL, equipment: [], level: 3, lower: true },

  // Lunge
  { name: 'Reverse Lunge', aliases: ['lunge', 'lunges', 'reverse lunge'], pattern: 'lunge', muscles: ['quads', 'glutes'], kind: 'bodyweight', styles: CAL, equipment: [], level: 1, lower: true, next: 'Bulgarian Split Squat' },
  { name: 'Bulgarian Split Squat', aliases: ['bulgarian split squat', 'split squat', 'bss'], pattern: 'lunge', muscles: ['quads', 'glutes'], kind: 'bodyweight', styles: CAL, equipment: [], level: 2, lower: true, next: 'Pistol Squat' },
  { name: 'Dumbbell Lunge', aliases: ['dumbbell lunge', 'db lunge', 'walking lunge', 'lunge walk'], pattern: 'lunge', muscles: ['quads', 'glutes'], kind: 'load', styles: GH, equipment: ['dumbbells'], level: 1, lower: true },

  // Horizontal push
  { name: 'Barbell Bench Press', aliases: ['bench', 'bench press', 'barbell bench', 'flat bench', 'benched', 'benchpress', 'bench pressed'], pattern: 'push_h', muscles: ['chest', 'triceps', 'shoulders'], kind: 'load', styles: G, equipment: ['barbell', 'bench', 'rack'], level: 2 },
  { name: 'Incline Bench Press', aliases: ['incline bench', 'incline bench press', 'incline barbell'], pattern: 'push_h', muscles: ['chest', 'shoulders', 'triceps'], kind: 'load', styles: G, equipment: ['barbell', 'bench', 'rack'], level: 2 },
  { name: 'Dumbbell Bench Press', aliases: ['db bench', 'db bench press', 'dumbbell bench', 'dumbbell bench press', 'dumbbell press', 'db press', 'flat db press', 'flat dumbbell press'], pattern: 'push_h', muscles: ['chest', 'triceps', 'shoulders'], kind: 'load', styles: GH, equipment: ['dumbbells', 'bench'], level: 1 },
  { name: 'Incline DB Press', aliases: ['incline db press', 'incline dumbbell press', 'incline dumbbell bench', 'incline dumbbell bench press', 'incline db bench', 'incline db', 'incline dumbbell'], pattern: 'push_h', muscles: ['chest', 'shoulders', 'triceps'], kind: 'load', styles: GH, equipment: ['dumbbells', 'bench'], level: 1 },
  { name: 'Dumbbell Floor Press', aliases: ['floor press', 'dumbbell floor press'], pattern: 'push_h', muscles: ['chest', 'triceps'], kind: 'load', styles: ['home'], equipment: ['dumbbells'], level: 1 },
  { name: 'Incline Push-up', aliases: ['incline push up', 'incline pushup', 'incline push-up'], pattern: 'push_h', muscles: ['chest', 'triceps'], kind: 'bodyweight', styles: CAL, equipment: [], level: 1, next: 'Push-up' },
  { name: 'Push-up', aliases: ['push up', 'push ups', 'pushup', 'pushups', 'push-up', 'push-ups', 'press up', 'pressup'], pattern: 'push_h', muscles: ['chest', 'triceps', 'shoulders'], kind: 'bodyweight', styles: ALL, equipment: [], level: 1, next: 'Diamond Push-up' },
  { name: 'Diamond Push-up', aliases: ['diamond push up', 'diamond pushups', 'close grip push up'], pattern: 'push_h', muscles: ['triceps', 'chest'], kind: 'bodyweight', styles: CAL, equipment: [], level: 2, next: 'Archer Push-up' },
  { name: 'Archer Push-up', aliases: ['archer push up', 'archer pushups'], pattern: 'push_h', muscles: ['chest', 'triceps'], kind: 'bodyweight', styles: CAL, equipment: [], level: 3 },
  { name: 'Dips', aliases: ['dip', 'dips', 'parallel bar dips'], pattern: 'push_h', muscles: ['chest', 'triceps'], kind: 'bodyweight', styles: ['gym', 'calisthenics'], equipment: ['dip_bars'], level: 2 },

  // Vertical push
  { name: 'Overhead Press', aliases: ['ohp', 'overhead press', 'shoulder press', 'military press', 'oh press', 'over head press', 'standing press', 'barbell press', 'strict press'], pattern: 'push_v', muscles: ['shoulders', 'triceps'], kind: 'load', styles: G, equipment: ['barbell'], level: 2 },
  { name: 'Dumbbell Shoulder Press', aliases: ['db shoulder press', 'dumbbell shoulder press', 'seated dumbbell press', 'seated db press', 'seated shoulder press', 'dumbbell overhead press', 'db ohp'], pattern: 'push_v', muscles: ['shoulders', 'triceps'], kind: 'load', styles: GH, equipment: ['dumbbells'], level: 1 },
  { name: 'Pike Push-up', aliases: ['pike push up', 'pike pushups', 'pike push-up'], pattern: 'push_v', muscles: ['shoulders', 'triceps'], kind: 'bodyweight', styles: CAL, equipment: [], level: 2, next: 'Handstand Push-up' },
  { name: 'Handstand Push-up', aliases: ['handstand push up', 'hspu'], pattern: 'push_v', muscles: ['shoulders', 'triceps'], kind: 'bodyweight', styles: ['calisthenics'], equipment: [], level: 3 },

  // Horizontal pull
  { name: 'Barbell Row', aliases: ['row', 'rows', 'barbell row', 'bent over row', 'bent over barbell row', 'bb row'], pattern: 'pull_h', muscles: ['back', 'biceps'], kind: 'load', styles: G, equipment: ['barbell'], level: 2 },
  { name: 'Seated Cable Row', aliases: ['cable row', 'seated row', 'seated cable row'], pattern: 'pull_h', muscles: ['back', 'biceps'], kind: 'load', styles: G, equipment: ['cables'], level: 1 },
  { name: 'One-arm Dumbbell Row', aliases: ['db row', 'dumbbell row', 'one arm row', 'single arm row', 'one-arm dumbbell row', 'one arm db row', 'single arm dumbbell row', 'single arm db row'], pattern: 'pull_h', muscles: ['back', 'biceps'], kind: 'load', styles: GH, equipment: ['dumbbells'], level: 1 },
  { name: 'Band Row', aliases: ['band row', 'banded row', 'resistance band row'], pattern: 'pull_h', muscles: ['back', 'biceps'], kind: 'bodyweight', styles: ['home'], equipment: ['bands'], level: 1 },
  { name: 'Inverted Row', aliases: ['inverted row', 'australian pull up', 'table row', 'body row'], pattern: 'pull_h', muscles: ['back', 'biceps'], kind: 'bodyweight', styles: CAL, equipment: [], level: 1, next: 'Pull-up' },
  { name: 'Face Pull', aliases: ['face pull', 'face pulls'], pattern: 'pull_h', muscles: ['shoulders', 'back'], kind: 'load', styles: G, equipment: ['cables'], level: 1 },

  // Vertical pull
  { name: 'Lat Pulldown', aliases: ['lat pulldown', 'lat pull down', 'pulldown', 'pull down', 'lat pull', 'wide grip pulldown'], pattern: 'pull_v', muscles: ['back', 'biceps'], kind: 'load', styles: G, equipment: ['cables'], level: 1 },
  { name: 'Negative Pull-up', aliases: ['negative pull up', 'pull up negative', 'eccentric pull up'], pattern: 'pull_v', muscles: ['back', 'biceps'], kind: 'bodyweight', styles: CAL, equipment: ['pullup_bar'], level: 1, next: 'Pull-up' },
  { name: 'Pull-up', aliases: ['pull up', 'pull ups', 'pullup', 'pullups', 'pull-up', 'pull-ups'], pattern: 'pull_v', muscles: ['back', 'biceps'], kind: 'bodyweight', styles: ALL, equipment: ['pullup_bar'], level: 2, next: 'Archer Pull-up' },
  { name: 'Chin-up', aliases: ['chin up', 'chin ups', 'chinup', 'chinups', 'chin-up'], pattern: 'pull_v', muscles: ['back', 'biceps'], kind: 'bodyweight', styles: ALL, equipment: ['pullup_bar'], level: 2 },
  { name: 'Archer Pull-up', aliases: ['archer pull up'], pattern: 'pull_v', muscles: ['back', 'biceps'], kind: 'bodyweight', styles: ['calisthenics'], equipment: ['pullup_bar'], level: 3 },

  // Isolation
  { name: 'Leg Curl', aliases: ['leg curl', 'hamstring curl', 'ham curl', 'lying leg curl', 'seated leg curl'], pattern: 'legs_iso', muscles: ['hamstrings'], kind: 'load', styles: G, equipment: ['machines'], level: 1, lower: true },
  { name: 'Leg Extension', aliases: ['leg extension', 'leg extensions', 'leg ext', 'quad extension'], pattern: 'legs_iso', muscles: ['quads'], kind: 'load', styles: G, equipment: ['machines'], level: 1, lower: true },
  { name: 'Lateral Raise', aliases: ['lateral raise', 'side raise', 'side lateral raise', 'side lateral', 'lat raise', 'lateral raises', 'db lateral raise', 'dumbbell lateral raise'], pattern: 'shoulders_iso', muscles: ['shoulders'], kind: 'load', styles: GH, equipment: ['dumbbells'], level: 1 },
  { name: 'Band Pull-apart', aliases: ['band pull apart', 'pull aparts'], pattern: 'shoulders_iso', muscles: ['shoulders', 'back'], kind: 'bodyweight', styles: ['home'], equipment: ['bands'], level: 1 },
  { name: 'Biceps Curl', aliases: ['curl', 'curls', 'curled', 'bicep curl', 'biceps curl', 'db curl', 'dumbbell curl', 'db bicep curl', 'dumbbell bicep curl'], pattern: 'biceps', muscles: ['biceps'], kind: 'load', styles: GH, equipment: ['dumbbells'], level: 1 },
  { name: 'Triceps Pushdown', aliases: ['tricep pushdown', 'triceps pushdown', 'pushdown', 'push down', 'tricep push down', 'rope pushdown', 'tricep rope pushdown', 'triceps rope pushdown', 'cable pushdown'], pattern: 'triceps', muscles: ['triceps'], kind: 'load', styles: G, equipment: ['cables'], level: 1 },
  { name: 'Overhead Triceps Extension', aliases: ['overhead tricep extension', 'overhead extension', 'triceps extension', 'tricep extension'], pattern: 'triceps', muscles: ['triceps'], kind: 'load', styles: GH, equipment: ['dumbbells'], level: 1 },
  { name: 'Bench Dip', aliases: ['bench dip', 'chair dip', 'bench dips'], pattern: 'triceps', muscles: ['triceps'], kind: 'bodyweight', styles: CAL, equipment: [], level: 1, next: 'Dips' },
  { name: 'Standing Calf Raise', aliases: ['calf raise', 'calf raises', 'standing calf raise', 'standing calves', 'calves'], pattern: 'calves', muscles: ['calves'], kind: 'bodyweight', styles: ALL, equipment: [], level: 1, lower: true },

  // Core
  { name: 'Plank', aliases: ['plank', 'planks', 'front plank'], pattern: 'core', muscles: ['core'], kind: 'hold', styles: ALL, equipment: [], level: 1, next: 'Hollow Body Hold' },
  { name: 'Side Plank', aliases: ['side plank'], pattern: 'core', muscles: ['core'], kind: 'hold', styles: ALL, equipment: [], level: 1 },
  { name: 'Dead Bug', aliases: ['dead bug', 'deadbug'], pattern: 'core', muscles: ['core'], kind: 'bodyweight', styles: ALL, equipment: [], level: 1 },
  { name: 'Hollow Body Hold', aliases: ['hollow hold', 'hollow body hold', 'hollow body'], pattern: 'core', muscles: ['core'], kind: 'hold', styles: CAL, equipment: [], level: 2 },
  { name: 'Hanging Knee Raise', aliases: ['hanging knee raise', 'knee raise', 'hanging leg raise'], pattern: 'core', muscles: ['core'], kind: 'bodyweight', styles: ['gym', 'calisthenics'], equipment: ['pullup_bar'], level: 2 },

  // Yoga flows (minutes)
  { name: 'Sun Salutation A', aliases: ['sun salutation', 'surya namaskar', 'suryanamaskar', 'surya namaskara', 'surya namaskaram', 'sun salutations'], pattern: 'flow', muscles: ['shoulders', 'core', 'hamstrings'], kind: 'flow', styles: YOGA, equipment: [], level: 1, met: 3.5, counted: 'Sun Salutation Rounds' },
  { name: 'Warrior Strength Flow', aliases: ['warrior flow', 'standing flow', 'warrior sequence'], pattern: 'flow', muscles: ['quads', 'glutes', 'shoulders'], kind: 'flow', styles: YOGA, equipment: [], level: 1 },
  { name: 'Balance Flow', aliases: ['balance flow', 'tree pose', 'balance poses'], pattern: 'flow', muscles: ['core', 'calves'], kind: 'flow', styles: YOGA, equipment: [], level: 1 },
  { name: 'Hip Mobility Flow', aliases: ['hip mobility', 'hip opener', 'hip openers', 'pigeon pose'], pattern: 'flow', muscles: ['glutes', 'hamstrings'], kind: 'flow', styles: YOGA, equipment: [], level: 1 },
  { name: 'Core Yoga Flow', aliases: ['core flow', 'boat pose', 'yoga core'], pattern: 'flow', muscles: ['core'], kind: 'flow', styles: YOGA, equipment: [], level: 1 },
  { name: 'Restorative Stretch', aliases: ['restorative yoga', 'yin yoga'], pattern: 'flow', muscles: ['hamstrings', 'back'], kind: 'flow', styles: YOGA, equipment: [], level: 1 },
];

type Row = [name: string, aliases: string[], pattern: Pattern, muscles: Muscle[], kind?: Kind];
const LOWER = new Set<Pattern>(['squat', 'hinge', 'lunge', 'legs_iso', 'calves']);
const known = ([name, aliases, pattern, muscles, kind = 'load']: Row): Exercise => ({ name, aliases, pattern, muscles, kind, styles: [], equipment: [], level: 1, ...(LOWER.has(pattern) && { lower: true }) });

/** Understood when told, with the right muscles, but never put into a plan. */
const MORE: Exercise[] = (
  [
    // Legs
    ['Hack Squat', ['hack squat'], 'squat', ['quads', 'glutes']],
    ['Smith Machine Squat', ['smith squat', 'smith machine squat'], 'squat', ['quads', 'glutes']],
    ['Box Squat', ['box squat'], 'squat', ['quads', 'glutes']],
    ['Sumo Squat', ['sumo squat', 'plie squat'], 'squat', ['quads', 'glutes']],
    ['Dumbbell Squat', ['dumbbell squat', 'db squat'], 'squat', ['quads', 'glutes']],
    ['Belt Squat', ['belt squat'], 'squat', ['quads', 'glutes']],
    ['Pendulum Squat', ['pendulum squat'], 'squat', ['quads', 'glutes']],
    ['Jump Squat', ['jump squat', 'squat jump'], 'squat', ['quads', 'glutes'], 'bodyweight'],
    ['Box Jump', ['box jump'], 'squat', ['quads', 'glutes'], 'bodyweight'],
    ['Wall Sit', ['wall sit', 'wall squat'], 'squat', ['quads'], 'hold'],
    ['Thruster', ['thruster'], 'squat', ['quads', 'shoulders']],
    ['Step-up', ['step up', 'stepup'], 'lunge', ['quads', 'glutes'], 'bodyweight'],
    ['Side Lunge', ['side lunge', 'lateral lunge', 'cossack squat'], 'lunge', ['quads', 'glutes'], 'bodyweight'],
    ['Barbell Lunge', ['barbell lunge'], 'lunge', ['quads', 'glutes']],
    ['Hip Adduction', ['hip adduction', 'adductor', 'adductor machine', 'inner thigh machine'], 'legs_iso', ['quads']],
    ['Hip Abduction', ['hip abduction', 'abductor', 'abductor machine', 'outer thigh machine'], 'legs_iso', ['glutes']],
    ['Glute Kickback', ['glute kickback', 'cable kickback', 'donkey kick'], 'legs_iso', ['glutes']],
    ['Seated Calf Raise', ['seated calf raise', 'seated calves'], 'calves', ['calves']],
    ['Leg Press Calf Raise', ['leg press calf raise', 'calf press'], 'calves', ['calves']],
    ['Sumo Deadlift', ['sumo deadlift'], 'hinge', ['glutes', 'hamstrings', 'back']],
    ['Trap Bar Deadlift', ['trap bar deadlift', 'hex bar deadlift'], 'hinge', ['quads', 'glutes', 'hamstrings']],
    ['Dumbbell Deadlift', ['dumbbell deadlift', 'db deadlift'], 'hinge', ['hamstrings', 'glutes']],
    ['Single-leg Romanian Deadlift', ['single leg rdl', 'one leg rdl', 'single leg deadlift', 'single leg romanian deadlift'], 'hinge', ['hamstrings', 'glutes']],
    ['Good Morning', ['good mornings', 'barbell good morning'], 'hinge', ['hamstrings', 'glutes']],
    ['Power Clean', ['power clean', 'hang clean', 'clean and jerk'], 'hinge', ['glutes', 'hamstrings', 'back']],
    ['Snatch', ['snatch', 'power snatch', 'kettlebell snatch'], 'hinge', ['glutes', 'hamstrings', 'shoulders']],
    // Back
    ['Rack Pull', ['rack pull'], 'hinge', ['back', 'glutes']],
    ['Back Extension', ['back extension', 'hyperextension', 'hyper extension', 'superman'], 'hinge', ['back', 'glutes'], 'bodyweight'],
    ['T-Bar Row', ['t bar row', 'tbar row', 't bar'], 'pull_h', ['back', 'biceps']],
    ['Machine Row', ['machine row', 'chest supported row', 'hammer strength row', 'high row', 'low row'], 'pull_h', ['back', 'biceps']],
    ['Pendlay Row', ['pendlay row'], 'pull_h', ['back', 'biceps']],
    ['Straight-arm Pulldown', ['straight arm pulldown', 'straight arm pull down', 'lat prayer'], 'pull_v', ['back']],
    ['Pullover', ['pullover', 'dumbbell pullover', 'db pullover'], 'pull_v', ['back', 'chest']],
    ['Assisted Pull-up', ['assisted pull up', 'assisted pullup', 'assisted chin up', 'band assisted pull up'], 'pull_v', ['back', 'biceps'], 'bodyweight'],
    ['Muscle-up', ['muscle up', 'muscleup'], 'pull_v', ['back', 'chest', 'triceps'], 'bodyweight'],
    ['Dead Hang', ['dead hang', 'bar hang'], 'pull_v', ['back'], 'hold'],
    ['Shrug', ['shrug', 'barbell shrug', 'dumbbell shrug', 'db shrug'], 'pull_h', ['back']],
    // Chest
    ['Decline Bench Press', ['decline bench', 'decline bench press', 'decline press'], 'push_h', ['chest', 'triceps']],
    ['Machine Chest Press', ['chest press', 'machine chest press', 'chest press machine', 'seated chest press', 'machine press'], 'push_h', ['chest', 'triceps', 'shoulders']],
    ['Smith Machine Bench Press', ['smith bench', 'smith machine bench', 'smith machine bench press'], 'push_h', ['chest', 'triceps', 'shoulders']],
    ['Close-grip Bench Press', ['cgbp', 'close grip bench press'], 'push_h', ['triceps', 'chest']],
    ['Cable Fly', ['cable fly', 'cable flyes', 'cable flies', 'cable crossover', 'cable cross over', 'crossover'], 'push_h', ['chest']],
    ['Pec Deck', ['pec deck', 'pec dec', 'peck deck', 'machine fly', 'chest fly machine', 'pec fly'], 'push_h', ['chest']],
    ['Incline Dumbbell Fly', ['incline fly', 'incline flyes', 'incline flies', 'incline dumbbell fly', 'incline db fly'], 'push_h', ['chest', 'shoulders']],
    ['Dumbbell Fly', ['fly', 'flys', 'flye', 'flies', 'dumbbell fly', 'dumbbell flyes', 'dumbbell flies', 'db fly', 'db flyes', 'chest fly', 'chest flyes', 'chest flies'], 'push_h', ['chest']],
    ['Knee Push-up', ['knee push up', 'knee pushup'], 'push_h', ['chest', 'triceps'], 'bodyweight'],
    ['Wall Push-up', ['wall push up', 'wall pushup'], 'push_h', ['chest', 'triceps'], 'bodyweight'],
    ['Wide Push-up', ['wide push up', 'wide pushup', 'wide grip push up'], 'push_h', ['chest', 'triceps'], 'bodyweight'],
    ['Decline Push-up', ['decline push up', 'decline pushup'], 'push_h', ['chest', 'shoulders', 'triceps'], 'bodyweight'],
    // Shoulders
    ['Arnold Press', ['arnold press', 'arnolds'], 'push_v', ['shoulders', 'triceps']],
    ['Machine Shoulder Press', ['machine shoulder press', 'shoulder press machine'], 'push_v', ['shoulders', 'triceps']],
    ['Push Press', ['push press'], 'push_v', ['shoulders', 'triceps']],
    ['Landmine Press', ['landmine press'], 'push_v', ['shoulders', 'chest']],
    ['Cable Lateral Raise', ['cable lateral raise', 'cable side raise'], 'shoulders_iso', ['shoulders']],
    ['Front Raise', ['front raise', 'db front raise', 'dumbbell front raise', 'plate raise'], 'shoulders_iso', ['shoulders']],
    ['Rear Delt Fly', ['rear delt fly', 'rear delt flyes', 'rear delt flies', 'rear delt', 'rear delt raise', 'reverse fly', 'reverse flyes', 'reverse pec deck', 'bent over lateral raise'], 'shoulders_iso', ['shoulders', 'back']],
    ['Upright Row', ['upright row'], 'shoulders_iso', ['shoulders']],
    // Arms
    ['Hammer Curl', ['hammer curl', 'db hammer curl', 'dumbbell hammer curl', 'hammers', 'rope hammer curl'], 'biceps', ['biceps']],
    ['Barbell Curl', ['barbell curl', 'bb curl', 'ez bar curl', 'ez curl', 'barbell bicep curl'], 'biceps', ['biceps']],
    ['Preacher Curl', ['preacher curl', 'preachers'], 'biceps', ['biceps']],
    ['Cable Curl', ['cable curl', 'cable bicep curl', 'rope curl'], 'biceps', ['biceps']],
    ['Concentration Curl', ['concentration curl'], 'biceps', ['biceps']],
    ['Incline Curl', ['incline curl', 'incline dumbbell curl', 'incline db curl'], 'biceps', ['biceps']],
    ['Reverse Curl', ['reverse curl'], 'biceps', ['biceps']],
    ['Skull Crusher', ['skull crusher', 'skullcrusher', 'skull crushers', 'lying triceps extension', 'lying tricep extension'], 'triceps', ['triceps']],
    ['Triceps Kickback', ['tricep kickback', 'triceps kickback', 'kickback'], 'triceps', ['triceps']],
    ['Cable Triceps Extension', ['rope extension', 'cable tricep extension', 'cable triceps extension', 'overhead cable extension'], 'triceps', ['triceps']],
    ['Wrist Curl', ['wrist curl', 'forearm curl'], 'biceps', []],
    // Core
    ['Crunch', ['crunch', 'ab crunch', 'abs crunch'], 'core', ['core'], 'bodyweight'],
    ['Cable Crunch', ['cable crunch', 'machine crunch', 'crunch machine', 'ab machine'], 'core', ['core']],
    ['Bicycle Crunch', ['bicycle crunch', 'cross crunch'], 'core', ['core'], 'bodyweight'],
    ['Sit-up', ['sit up', 'situp'], 'core', ['core'], 'bodyweight'],
    ['Russian Twist', ['russian twist'], 'core', ['core'], 'bodyweight'],
    ['Leg Raise', ['leg raise', 'lying leg raise', 'leg lift'], 'core', ['core'], 'bodyweight'],
    ['V-up', ['v up', 'vup', 'v sit up'], 'core', ['core'], 'bodyweight'],
    ['Ab Wheel Rollout', ['ab wheel', 'ab roller', 'ab rollout', 'ab wheel rollout'], 'core', ['core'], 'bodyweight'],
    ['Flutter Kick', ['flutter kick', 'scissor kick'], 'core', ['core'], 'bodyweight'],
    ['Toe Touch', ['toe touch', 'heel touch', 'heel tap'], 'core', ['core'], 'bodyweight'],
    ['Toes-to-bar', ['toes to bar', 't2b'], 'core', ['core'], 'bodyweight'],
    ['Bird Dog', ['bird dog'], 'core', ['core'], 'bodyweight'],
    ['Woodchop', ['woodchop', 'wood chop', 'cable woodchop'], 'core', ['core']],
    ['Pallof Press', ['pallof press'], 'core', ['core']],
    ['L-sit', ['l sit'], 'core', ['core'], 'hold'],
    ['Farmer’s Walk', ["farmer's walk", 'farmers walk', 'farmer walk', "farmer's carry", 'farmers carry', 'farmer carry'], 'core', ['core', 'back']],
    // Whole body
    ['Burpee', ['burpee', 'burpies', 'burpie'], 'squat', ['quads', 'chest', 'core'], 'bodyweight'],
    ['Mountain Climber', ['mountain climber'], 'core', ['core', 'shoulders'], 'bodyweight'],
    ['Jumping Jack', ['jumping jack', 'star jump'], 'calves', ['calves', 'shoulders'], 'bodyweight'],
    ['High Knees', ['high knees', 'high knee'], 'core', ['core', 'quads'], 'bodyweight'],
    ['Bear Crawl', ['bear crawl'], 'core', ['core', 'shoulders'], 'bodyweight'],
    ['Battle Ropes', ['battle rope'], 'shoulders_iso', ['shoulders', 'core'], 'bodyweight'],
    ['Wall Ball', ['wall ball'], 'squat', ['quads', 'shoulders']],
  ] satisfies Row[]
).map(known);

type Does = [name: string, aliases: string[], met?: number, speed?: Exercise['speed'], counted?: string];
/** Timed or measured by distance. They train no muscle in the weekly set counts and are never planned. */
export const ACTIVITIES: Exercise[] = (
  [
    ['Walk', ['walk', 'walked', 'walking', 'brisk walk', 'stroll', 'strolled', 'nordic walking'], 3.5, 'pace'],
    ['Run', ['run', 'ran', 'running', 'sprint', 'sprinted', 'sprinting', 'half marathon', 'marathon', 'parkrun', 'park run', 'fartlek', 'tempo run', 'threshold run', 'threshold', 'long run', 'trail run', 'cross country run', 'rann', 'runn'], 8, 'pace'],
    ['Jog', ['jog', 'jogged', 'jogging'], 7.5, 'pace'],
    ['Treadmill Walk', ['treadmill walk', 'treadmill walking', 'incline walk', 'incline walking', 'incline treadmill walk'], 3.8, 'pace'],
    ['Treadmill Run', ['treadmill run', 'treadmill running', 'treadmill jog'], 8, 'pace'],
    ['Treadmill', ['treadmill', 'tread mill', 'incline treadmill'], undefined, 'pace'],
    ['Cycling', ['cycle', 'cycled', 'cycling', 'bike', 'biked', 'biking', 'bicycle', 'bicycling', 'bike ride', 'cycle ride', 'bicycle ride', 'rode my bike', 'rode my bicycle', 'rode my cycle', 'rode a bike', 'rode'], 7, 'kmh'],
    ['Stationary Bike', ['stationary bike', 'exercise bike', 'gym bike', 'indoor cycling', 'stationary cycling', 'stationary cycle', 'assault bike', 'air bike'], 6.8, 'kmh'],
    ['Spin Class', ['spin', 'spinning', 'spin class', 'spin bike'], 9, 'kmh'],
    ['Swim', ['swim', 'swam', 'swum', 'swimming'], 5.8],
    ['Rowing', ['rowing', 'rowed', 'rower', 'rowing machine', 'row machine', 'indoor rowing', 'row erg', 'rowing erg', 'erg'], 5],
    ['Elliptical', ['elliptical', 'elliptical machine', 'cross trainer', 'crosstrainer'], 5],
    ['Stair Climber', ['stair climber', 'stairclimber', 'stair master', 'stairmaster', 'stair machine', 'step mill', 'stepmill', 'stepper'], 9.3],
    ['Stairs', ['stair', 'stairs', 'climbed stairs', 'climbed the stairs', 'stair climbing', 'climbing stairs'], 6.8],
    ['Skipping', ['skipping', 'skipping rope', 'rope skipping', 'jump rope', 'jumped rope', 'jumping rope', 'rope jumping'], 11, undefined, 'Skips'],
    ['Hike', ['hike', 'hiked', 'hiking', 'trek', 'trekked', 'trekking'], 5.3, 'pace'],
    ['Dance', ['dance', 'danced', 'dancing', 'dance class', 'bhangra', 'garba', 'bollywood dance', 'salsa dancing'], 5],
    ['Zumba', ['zumba', 'zumba class'], 6.5],
    ['Aerobics', ['aerobics', 'aerobic', 'step aerobics'], 7.3],
    ['Water Aerobics', ['water aerobics', 'aqua aerobics'], 5.5],
    ['HIIT', ['hiit', 'hiit class', 'hiit workout', 'tabata', 'interval training'], 7],
    ['CrossFit', ['crossfit', 'cross fit'], 7.5],
    ['Circuit Training', ['circuit training'], 5],
    ['Boxing', ['boxing', 'boxed', 'heavy bag', 'punching bag', 'sparring'], 7.8],
    ['Kickboxing', ['kickboxing', 'kick boxing', 'muay thai'], 7.3],
    ['Martial Arts', ['martial arts', 'karate', 'judo', 'taekwondo', 'bjj', 'jiu jitsu', 'mma'], 5.3],
    ['Yoga', ['yoga', 'yoga class', 'yga', 'yogaa', 'hatha yoga', 'morning yoga'], 2.3],
    ['Power Yoga', ['power yoga'], 4],
    ['Vinyasa Yoga', ['vinyasa', 'vinyasa yoga', 'vinyasa flow'], 2.7],
    ['Hot Yoga', ['hot yoga', 'bikram yoga'], 4],
    ['Pilates', ['pilates', 'pilates class'], 2.8],
    ['Stretching', ['stretch', 'stretched', 'stretching', 'mobility', 'foam rolling'], 2.3],
    ['Cricket', ['cricket', 'box cricket'], 4.8],
    ['Badminton', ['badminton', 'badminton match'], 5.5],
    ['Football', ['football', 'soccer', 'five a side', 'futsal'], 7],
    ['Tennis', ['tennis', 'lawn tennis'], 6.8],
    ['Basketball', ['basketball', 'basket ball'], 7.5],
    ['Table Tennis', ['table tennis', 'ping pong', 'tt'], 4],
    ['Volleyball', ['volleyball', 'volley ball'], 4],
    ['Kabaddi', ['kabaddi', 'kabbadi', 'kabadi']],
    ['Squash (sport)', ['played squash', 'squash match', 'squash game', 'squash court'], 7.3],
    ['Hockey', ['hockey', 'field hockey'], 7.8],
    ['Rugby', ['rugby'], 6.3],
    ['Golf', ['golf', 'golfed', 'golfing'], 4.5],
    ['Pickleball', ['pickleball', 'pickle ball']],
    ['Padel', ['padel']],
    ['Skating', ['skating', 'roller skating', 'rollerblading', 'skated'], 7],
    ['Climbing', ['rock climbing', 'bouldering', 'wall climbing'], 5.8],
    ['Kayaking', ['kayaking', 'kayaked', 'canoeing'], 5],
    ['Chair Exercises', ['chair exercise', 'chair workout', 'seated exercise']],
    ['Breathing Exercises', ['breathing exercise', 'pranayama']],
    ['Cardio', ['cardio']],
    ['Warm-up', ['warm up', 'warmup', 'warmed up', 'warming up']],
    ['Cool-down', ['cool down', 'cooldown', 'cooled down']],
  ] satisfies Does[]
).map(([name, aliases, met, speed, counted]: Does): Exercise => ({ name, aliases, pattern: 'cardio', muscles: [], kind: 'activity', styles: [], equipment: [], level: 1, met, speed, counted }));

/** Activities told as a number of times. A name of their own keeps them apart from the timed ones. */
const COUNTED: Exercise[] = (
  [
    ['Skips', ['skips', 'rope skips', 'rope jumps', 'jump rope skips', 'double unders'], 'cardio', [], 'count'],
    ['Sun Salutation Rounds', [], 'cardio', [], 'count'],
  ] satisfies Row[]
).map(known);

/** Everything the logger knows. The plan picks from EXERCISES alone. */
export const ALL_EXERCISES: Exercise[] = [...EXERCISES, ...MORE, ...ACTIVITIES, ...COUNTED];

const byName = new Map(ALL_EXERCISES.map((e) => [e.name, e]));

export function exerciseByName(name: string): Exercise | undefined {
  return byName.get(name);
}

/** Every exercise named in a lowercase text, with where it is. */
const findNames = aliasFinder(ALL_EXERCISES, (e) => [e.name.replace('’', "'"), ...e.aliases]);
/** "Good morning" is a greeting unless sets, reps or a weight stand next to it. */
const LIFTED_MORNING = /\d\s*(?:x\s*\d+|sets?|reps?)?(?:\s+of)?\s*(?:barbell\s+)?good[\s-]mornings?|good[\s-]mornings?\s*(?:with|at|@|:|-)?\s*\d+(?:\.\d+)?\s*(?:x|kgs?|lbs?|sets?|reps?|\d)/;
export const findExercises = (text: string) => {
  const hits = findNames(text);
  return hits.some((h) => h.of.name === 'Good Morning') && !LIFTED_MORNING.test(text) ? hits.filter((h) => h.of.name !== 'Good Morning') : hits;
};

/** Longest alias contained in the text, so "incline bench" beats "bench". */
export function matchExercise(text: string): Exercise | undefined {
  const hits = findExercises(text.toLowerCase());
  return hits.sort((a, b) => b.end - b.start - (a.end - a.start))[0]?.of;
}

export const unitOf = (ex: Exercise | undefined) => (ex?.kind === 'hold' ? 'sec' : ex?.kind === 'flow' || ex?.kind === 'activity' ? 'min' : 'reps');
