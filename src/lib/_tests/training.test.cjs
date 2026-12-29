/* global __dirname */
// What Coach makes of training in everyday words: cardio, sports, classes, lifts and mixtures.
// Run with: npm run test:app, then node src/lib/_tests/training.test.cjs (it uses the same
// compiled files as logger.test.cjs). Nothing in the app imports this file.
const assert = require('node:assert');
const Module = require('node:module');
const path = require('node:path');

const OUT = process.env.APP_TEST_OUT ?? path.join(__dirname, '../../../node_modules/.cache/app-test');
const resolve = Module._resolveFilename;
Module._resolveFilename = (id, ...rest) => {
  if (id.startsWith('@/')) return resolve(path.join(OUT, id.slice(2)), ...rest);
  if (id === 'expo-sqlite/kv-store') return path.join(__dirname, 'no-storage.cjs');
  return resolve(id, ...rest);
};
const lib = (f) => require(path.join(OUT, f));

const { parseLog, setsIn } = lib('lib/parse.js');
const { replyTo } = lib('lib/coach.js');
const { setsLine } = lib('lib/correct.js');
const { addDays, dayKey } = lib('lib/dates.js');
const { ALL_EXERCISES, ACTIVITIES, exerciseByName } = lib('lib/exercises.js');
const { burnOf, paceText, sessionLine, sessionTotals } = lib('lib/activities.js');
const { muscleLoad, weeklySets } = lib('lib/muscles.js');
const { compareToLast, recommend, strengthTrend } = lib('lib/progression.js');
const { analyzeProgress } = lib('lib/analysis.js');
const { buildProgram } = lib('lib/plan.js');
const { actions, getState, workoutVolume } = lib('store/index.js');

let passed = 0;
const failures = [];
function check(name, got, want) {
  try {
    if (want instanceof RegExp) assert.match(got, want);
    else assert.deepStrictEqual(got, want);
    passed++;
  } catch {
    failures.push(`${name}\n  got:  ${got instanceof Object ? JSON.stringify(got) : got}\n  want: ${want instanceof RegExp ? want : JSON.stringify(want)}`);
  }
}

/** "Run 5km/28min", "Barbell Bench Press 60x8 60x8", "Plank sec 0x60". */
const sets = (exercises) =>
  exercises
    .map((e) => `${e.name}${e.unit === 'sec' ? ' sec' : ''} ${e.sets.map((x) => (e.unit === 'min' ? [x.km && `${x.km}km`, x.reps && `${x.reps}min`].filter(Boolean).join('/') : `${x.kg}x${x.reps}`)).join(' ')}`)
    .join(', ');
const spoken = (p) => [...p.notes, ...p.unknown.map((u) => `unknown: ${u}`)].join(' ');
const times = (n, x) => Array(n).fill(x).join(' ');
const BENCH = 'Barbell Bench Press';

// [typed, sets, what the reply must mention (nothing if left out)]
const CARDIO = [
  ['walked 30 min', 'Walk 30min'],
  ['30 min walk', 'Walk 30min'],
  ['ran 5k in 28 minutes', 'Run 5km/28min'],
  ['ran 5 km in 28 min', 'Run 5km/28min'],
  ['went for a run, 5k in 27:45', 'Run 5km/27.75min'],
  ['cycled 10 km', 'Cycling 10km'],
  ['bike 45 min 20 km avg hr 140', 'Cycling 20km/45min', /“avg hr 140”/],
  ['jogged 20 mins', 'Jog 20min'],
  ['walked 2 miles', 'Walk 3.219km'],
  ['ran a mile in 7 min', 'Run 1.609km/7min'],
  ['walked an hour and 10 minutes', 'Walk 70min'],
  ['yoga for an hour and a half', 'Yoga 90min'],
  ['walked the dog 25 min', 'Walk 25min'],
  ['spin class 45 min', 'Spin Class 45min'],
  ['swimming 1500 m 40 mins', 'Swim 1.5km/40min'],
  ['swam 20 laps of 25m in 30 min', 'Swim 0.5km/30min', /20 × 25 m as 500 m/],
  ['40 lengths in a 25m pool', 'Swim 1km', /40 × 25 m as 1 km/],
  ['swam 20 laps', '', /How long was each lap/],
  ['rowed 2000m in 8:30', 'Rowing 2km/8.5min'],
  ['row 20 min', 'Rowing 20min'],
  ['rows 3x10 50', `Barbell Row ${times(3, '50x10')}`],
  ['elliptical 20 min level 8', 'Elliptical 20min', /“level 8”/],
  ['20 min treadmill', 'Treadmill 20min'],
  ['treadmill 20 min at 6 km/h incline 5', 'Treadmill 2km/20min', /worked out 2 km from 20 min at 6 km\/h.*“incline 5”/],
  ['treadmill 30 mins speed 5.5 incline 12%', 'Treadmill 2.75km/30min', /“incline 12%”/],
  ['walked on the treadmill for 25 min', 'Treadmill Walk 25min'],
  ['ran 3 miles on treadmill', 'Treadmill Run 4.828km'],
  ['walk 20 min treadmill', 'Treadmill Walk 20min'],
  ['skipping 10 min', 'Skipping 10min'],
  ['skipped for 10 minutes', 'Skipping 10min'],
  ['skipping 500', 'Skips 0x500'],
  ['3x100 skips', 'Skips 0x100 0x100 0x100'],
  ['stairs 15 min', 'Stairs 15min'],
  ['hiked 8 km in 2 hours 30 min', 'Hike 8km/150min'],
  ['hike 2:30', 'Hike 150min', /“2:30” as 2 h 30 min/],
  ['half marathon in 1:45', 'Run 21.1km/105min', /half marathon as 21.1 km.*1 h 45 min/],
  ['ran 10k at 5:30/km', 'Run 10km/55min', /worked out 55 min/],
  ['8x400m run', `Run ${times(8, '0.4km')}`],
  ['8x400m run in 20 min', 'Run 3.2km/20min', /3.2 km in total/],
  ['cycled 2x20 min', 'Cycling 20min 20min'],
  ['walk 30', 'Walk 30min', /“30” as minutes/],
  ['ran 5', '', /5 km or 5 minutes/],
  ['ran 50 km in 20 min', '', /looks wrong/],
  ['walked for 30-40 min', 'Walk 30min', /“30-40” as 30/],
  ['ran at 6am for 30 min', 'Run 30min', /“at 6am”/],
  ['30 min run 2 hours ago', 'Run 30min'],
  ['burned 300 calories cycling 30 min', 'Cycling 30min', /“burned 300 calories”/],
  // Classes and sports
  ['zumba class 1 hr', 'Zumba 60min'],
  ['dance practice 2 hrs', 'Dance 120min'],
  ['hiit 20 min and 10 min stretching', 'HIIT 20min, Stretching 10min'],
  ['boxing 3 rounds of 3 min', 'Boxing 3min 3min 3min'],
  ['pilates 45min', 'Pilates 45min'],
  ['played badminton for an hour', 'Badminton 60min'],
  ['played badminton with friends for 1.5 hours', 'Badminton 90min'],
  ['cricket 2 hours', 'Cricket 120min'],
  ['football match 90 min', 'Football 90min'],
  ['basketball 40 min', 'Basketball 40min'],
  ['table tennis 40 min', 'Table Tennis 40min'],
  ['volleyball for half an hour', 'Volleyball 30min'],
  ['kabaddi 30 min', 'Kabaddi 30min'],
  ['tennis 2 sets', '', /How long was the tennis/],
  ['played kho kho for 30 min', 'Kho Kho 30min'],
  ['surya namaskar 12 rounds', 'Sun Salutation Rounds 0x12'],
  ['sun salutation 15 min', 'Sun Salutation A 15min'],
];

const LIFTS = [
  // Mixed messages
  ['chest day: bench 4x8 70, incline db 3x10 22.5, flyes 3x12 then 20 min treadmill', `${BENCH} ${times(4, '70x8')}, Incline DB Press ${times(3, '22.5x10')}, Dumbbell Fly ${times(3, '0x12')}, Treadmill 20min`, /weight for Dumbbell Fly/],
  ['did legs squats 5x5 100kg leg press 3x12 150 and some calf raises 4x15', `Back Squat ${times(5, '100x5')}, Leg Press ${times(3, '150x12')}, Standing Calf Raise ${times(4, '0x15')}`],
  ['30 min walk and 3 sets of 15 push ups', `Walk 30min, Push-up ${times(3, '0x15')}`],
  ['bench 3x8 70 20 min treadmill', `${BENCH} ${times(3, '70x8')}, Treadmill 20min`],
  ['bench 3x8 70, 20 min walk, plank 60s', `${BENCH} ${times(3, '70x8')}, Walk 20min, Plank sec 0x60`],
  ['walk 30 min 20 min run', 'Walk 30min, Run 20min'],
  ['warm up 5 min, bench 3x8 70', `Warm-up 5min, ${BENCH} ${times(3, '70x8')}`],
  ['cardio: 20 min treadmill, 10 min cycling', 'Treadmill 20min, Cycling 10min'],
  ['bench 3x8 70, 20 min', `${BENCH} ${times(3, '70x8')}`, /“20 min”/],
  // Supersets and circuits
  ['superset: bench 3x10 60 with rows 3x10 50', `${BENCH} ${times(3, '60x10')}, Barbell Row ${times(3, '50x10')}`, /superset as separate/],
  ['superset curls 3x12 12kg and pushdowns 20kg', `Biceps Curl ${times(3, '12x12')}, Triceps Pushdown ${times(3, '20x12')}`, /same sets and reps for Triceps Pushdown/],
  ['3 rounds of 10 burpees, 15 squats, 20 sit ups', `Burpee ${times(3, '0x10')}, Bodyweight Squat ${times(3, '0x15')}, Sit-up ${times(3, '0x20')}`, /3 rounds as 3 sets.*bodyweight squats/],
  ['10 burpees, 15 squats, 20 sit ups x 3 rounds', `Burpee ${times(3, '0x10')}, Bodyweight Squat ${times(3, '0x15')}, Sit-up ${times(3, '0x20')}`, /3 rounds/],
  ['4 rounds: 400m run, 15 push ups and 30 sec plank', `Run ${times(4, '0.4km')}, Push-up ${times(4, '0x15')}, Plank sec ${times(4, '0x30')}`, /4 rounds/],
  // Sets that differ
  ['bench 60x10, 70x8, 80x6', `${BENCH} 60x10 70x8 80x6`],
  ['bench 10 at 60, 8 at 70, 6 at 80', `${BENCH} 60x10 70x8 80x6`],
  ['squats 100kg 5x5, 110x3', `Back Squat ${times(5, '100x5')} 110x3`],
  ['curls 3x12 15kg, drop set 10kg x 12', `Biceps Curl ${times(3, '15x12')} 10x12`],
  ['bench warm up 40x10, then 3x8 70', `${BENCH} 40x10 ${times(3, '70x8')}`, /logged the warm-up/],
  ['bench 3x8 at 70 with 2 warm up sets', `${BENCH} ${times(3, '70x8')}`, /“2 warm up sets”/],
  ['bench 4x8 70, last set 6 reps', `${BENCH} 70x8 70x8 70x8 70x6`],
  ['bench 4x8 70, last set was only 6', `${BENCH} 70x8 70x8 70x8 70x6`],
  ['bench 4x8 at 70 last set 75kg', `${BENCH} 70x8 70x8 70x8 75x8`],
  ['bench 60x10, 70x8, last set 80x6', `${BENCH} 60x10 70x8 80x6`],
  ['curls 3x8-10 at 15', `Biceps Curl ${times(3, '15x8')}`, /“8-10 reps” as 8/],
  // Weight per hand, per side, plates and added weight
  ['db press 3x10 22.5 each hand', `Dumbbell Bench Press ${times(3, '22.5x10')}`, /in one hand, 22.5 kg/],
  ['lunges 3x10 each leg', `Reverse Lunge ${times(3, '0x10')}`, /count for one side/],
  ['bss 3x10 each leg 12kg', `Bulgarian Split Squat ${times(3, '12x10')}`, /count for one side/],
  ['squat 5x5 20kg per side', `Back Squat ${times(5, '60x5')}`, /60 kg, with a 20 kg bar/],
  ['leg press 3x12 50kg each side', `Leg Press ${times(3, '100x12')}`, /100 kg for both sides/],
  ['squat 2 plates a side 5x5', `Back Squat ${times(5, '100x5')}`, /100 kg: 20 kg plates/],
  ['bench 1 plate 3x8', `${BENCH} ${times(3, '0x8')}`, /can’t tell the weight/],
  ['pull ups 3x5 bw+10', `Pull-up ${times(3, '10x5')}`],
  ['weighted dips 3x8 15kg', `Dips ${times(3, '15x8')}`],
  ['assisted pull ups 3x8 20kg', `Assisted Pull-up ${times(3, '0x8')}`, /help, not weight/],
  // Effort and rest
  ['push ups 3 x amrap', '', /“amrap”.*sets and reps/],
  ['pull ups 3 sets to failure', '', /“to failure”.*sets and reps/],
  ['pull ups 12, 10, 8 to failure', 'Pull-up 0x12 0x10 0x8', /“to failure”/],
  ['bench 4x8 at 70 rpe 8 rest 90 sec', `${BENCH} ${times(4, '70x8')}`, /“rest 90 sec” or “rpe 8”/],
  ['no rest bench 3x8 60', `${BENCH} ${times(3, '60x8')}`],
  // Names, short forms and typos
  ['rdl 3x10 80, ohp 3x8 40', `Romanian Deadlift ${times(3, '80x10')}, Overhead Press ${times(3, '40x8')}`],
  ['lat pull down 3x12 50', `Lat Pulldown ${times(3, '50x12')}`],
  ['skullcrushers 3x12 25', `Skull Crusher ${times(3, '25x12')}`],
  ['hammer curls 3x12 with 10 kg dumbbells', `Hammer Curl ${times(3, '10x12')}`],
  ['crunches 3x20, jumping jacks 50', `Crunch ${times(3, '0x20')}, Jumping Jack 0x50`],
  ['mountain climbers 3x30', `Mountain Climber ${times(3, '0x30')}`],
  ['wall sit 3x45 sec', `Wall Sit sec ${times(3, '0x45')}`],
  ['farmers walk 3x40 sec 24kg', `Farmer’s Walk sec ${times(3, '24x40')}`],
  ['farmers walk 3x40 m 24kg', '', /“40 metres”/],
  ['shoulder press 12kg dumbbells 3x12', `Dumbbell Shoulder Press ${times(3, '12x12')}`],
  ['shoulder press with dumbbells 3x12 12kg', `Dumbbell Shoulder Press ${times(3, '12x12')}`],
  ['50 burpees in 10 min', 'Burpee 0x50', /“in 10 min”/],
  ['side plank 30 sec each side', 'Side Plank sec 0x30', /one side/],
  ['500 m row, 20 push ups, 3 rounds', `Rowing ${times(3, '0.5km')}, Push-up ${times(3, '0x20')}`, /3 rounds/],
  ['bench 5 sets of 5 at 80 and 1 set of 12 at 60', `${BENCH} ${times(5, '80x5')} 60x12`],
  ['deadlfit 3x5 120', `Deadlift ${times(3, '120x5')}`, /“deadlfit” as deadlift/],
  ['latral raises 3x12 8kg', `Lateral Raise ${times(3, '8x12')}`, /“latral” as lateral/],
  ['badmintn 40 min', 'Badminton 40min', /“badmintn” as badminton/],
  ['swiming 30 min', 'Swim 30min', /“swiming” as swimming/],
];

const VAGUE = [
  ['did chest today', '', /What did you do in your chest workout\? Try “bench/],
  ['leg day done', '', /leg workout\? Try “squat/],
  ['did chest and triceps today', '', /chest & triceps workout/],
  ['went to the gym', '', /^What did you do\?/],
  ['worked out for an hour', 'Workout 60min'],
  ['went to the gym for 45 min', 'Workout 45min'],
  ['chest workout 45 min', 'Chest Workout 45min'],
  ['trained legs for 50 minutes', 'Leg Workout 50min'],
  ['hit the gym and did bench 3x8 60', `${BENCH} ${times(3, '60x8')}`],
  ['chest day bench 3x8 60, 1 hour workout', `${BENCH} ${times(3, '60x8')}`, /didn’t add 1 h/],
  ['went for a run', '', /How long was the run/],
  ['5k in 28 min', 'Run 5km/28min', /as a run/],
  ['10 km', '', /What was the “10 km”/],
  // Not something that happened
  ['rest day', '', /Rest days/],
  ['skipped the gym', '', /said it didn’t happen/],
  ['missed leg day', '', /said it didn’t happen/],
  ["didn't run today", '', /said it didn’t happen/],
  ['going to run tomorrow', '', /hasn’t happened yet/],
  ['going to the gym', '', /hasn’t happened yet/],
  ["I'm going to do bench 3x8, squats 5x5", '', /hasn’t happened yet/],
  ['should I run today?', ''],
  ['my knee hurts when I squat', '', /didn’t log anything/],
  ['chest pain when I run', '', /medical help/],
  ['bench 3x8 70, shoulder hurt a bit', `${BENCH} ${times(3, '70x8')}`, /“shoulder hurt a bit”/],
  ['walked 10000 steps', '', /connected health source/],
  ['walked 10k steps in 90 min', 'Walk 90min', /10,000 steps/],
  ['I run every day', '', /one session at a time/],
  // Words that only look like training
  ['2 spring rolls', '', /unknown/],
  ['2 crunchy tacos', '', /unknown/],
  ['100 g raisins', '', /unknown/],
  ['slept 8 hours', '', /unknown/],
];
const EVERYDAY = [
  // Several sets in one breath
  ['bench 60x10 70x8 80x5', `${BENCH} 60x10 70x8 80x5`],
  ['squat 60x5 100x5 140x3', 'Back Squat 60x5 100x5 140x3'],
  ['worked up 60x5, 100x5, 140x3 on squat', 'Back Squat 60x5 100x5 140x3'],
  ['squat day. worked up 60x5, 100x5, 140x3, 170x1, 190x1 then backoffs 150 3x5', `Back Squat 60x5 100x5 140x3 170x1 190x1 ${times(3, '150x5')}`],
  ['squat top set 100x3 then 3x8 at 80', `Back Squat 100x3 ${times(3, '80x8')}`],
  ['bench warm up 20x10 40x8 then 3x5 80', `${BENCH} 20x10 40x8 ${times(3, '80x5')}`, /warm-up/],
  ['chest press 3x12 60 dropset 40x10 30x10', `Machine Chest Press ${times(3, '60x12')} 40x10 30x10`],
  ['bench 50kg 10 8 6', `${BENCH} 50x10 50x8 50x6`],
  ['bench 50kg 10 8 6, curls 10 3x12', `${BENCH} 50x10 50x8 50x6, Biceps Curl ${times(3, '10x12')}`],
  ['curls 12 10 8 with 15kg', 'Biceps Curl 15x12 15x10 15x8'],
  ['bench 3x5 80 85 90', `${BENCH} 80x5 85x5 90x5`],
  ['bench 5 @ 60 5 @ 70 5 @ 80', `${BENCH} 60x5 70x5 80x5`],
  ['bench 8 reps 60, 6 reps 70, 4 reps 80', `${BENCH} 60x8 70x6 80x4`],
  ['i benched 60 for 10, 65 for 8 and 70 for 6', `${BENCH} 60x10 65x8 70x6`],
  ['squat 100/110/120 x 5', 'Back Squat 100x5 110x5 120x5'],
  ['bench 3 sets: 60x10, 70x8, 80x6', `${BENCH} 60x10 70x8 80x6`],
  ['bench 45 lbs x 12, 95 x 10, 135 x 8', `${BENCH} 20.5x12 43x10 61x8`, /in pounds/],
  ['deadlift 5 singles at 180', `Deadlift ${times(5, '180x1')}`],
  ['hit a heavy triple at 160 on squat then 3x5 140', `Back Squat 160x3 ${times(3, '140x5')}`],
  ['bench 100kg for a single, then 80kg 3x8', `${BENCH} 100x1 ${times(3, '80x8')}`],
  ['deadlift 120kgx5x3', `Deadlift ${times(3, '120x5')}`],
  ['dips bw x 10 x 3', `Dips ${times(3, '0x10')}`],
  ['did 3 sets of lat pulldown 12 reps each at 30kg', `Lat Pulldown ${times(3, '30x12')}`],
  // Pairs of dumbbells
  ['shoulder press 12.5s 3x10', `Dumbbell Shoulder Press ${times(3, '12.5x10')}`, /12.5 kg dumbbells/],
  ['incline db 22.5s 3x10', `Incline DB Press ${times(3, '22.5x10')}`, /22.5 kg dumbbells/],
  ['bulgarian split squats 3x10 20s', `Bulgarian Split Squat ${times(3, '20x10')}`, /20 kg dumbbells/],
  // Times and distances without a name
  ['plank 3 times 30 seconds', `Plank sec ${times(3, '0x30')}`],
  ['easy 8k this morning, 47:30', 'Run 8km/47.5min', /as a run/],
  ['8k in 47:30', 'Run 8km/47.5min', /as a run/],
  ['5k run 28:15', 'Run 5km/28.25min'],
  ['long run 21k in 1:58:00', 'Run 21km/118min'],
  ['tempo run 8k 38:20', 'Run 8km/38.33min'],
  ['warm up 1 km, 5x1km at 4:30/km, cool down 1 km', `Warm-up 1km, Run ${times(5, '1km/4.5min')}, Cool-down 1km`, /as a run/],
  ['intervals 6x800m', `Run ${times(6, '0.8km')}`, /as a run/],
  // Misspelled
  ['bnch pres 60kg 3x10', `${BENCH} ${times(3, '60x10')}`, /“bnch” as bench/],
  ['sqat 3x5 100', `Back Squat ${times(3, '100x5')}`, /“sqat” as squat/],
  ['dedlift 3x5 120', `Deadlift ${times(3, '120x5')}`, /as deadlift/],
  ['shulder press 3x10 30', `Overhead Press ${times(3, '30x10')}`, /as shoulder/],
  ['lat puldown 3x12 50', `Lat Pulldown ${times(3, '50x12')}`, /as pulldown/],
  ['bicep crul 3x12 10', `Biceps Curl ${times(3, '10x12')}`, /as curl/],
  ['tricep pushdwn 3x12 20', `Triceps Pushdown ${times(3, '20x12')}`, /as pushdown/],
  ['leg pres 3x10 150', `Leg Press ${times(3, '150x10')}`, /as press/],
  // Never an exercise
  ['backoffs 3x5 100', '', /Which exercise was “backoffs 3x5 100” for/],
  ['finisher 3x20', '', /Which exercise was “finisher/],
  ['main lift 5x5 100', '', /Which exercise was “main lift/],
  ['machine 3x10 40', '', /Which exercise/],
  ['bench 3x8 60, felt strong 2x5 70', `${BENCH} ${times(3, '60x8')} 70x5 70x5`],
  // Classes, sports and other people
  ['boxing class 1 hr 15 min', 'Boxing 75min'],
  ['body pump class 55 min', 'Body Pump 55min'],
  ['basketball with the boys 45 mins', 'Basketball 45min'],
  ['basketball with rahul 45 mins', 'Basketball 45min'],
  ['played a football match, 2 halves of 45 min', 'Football 45min 45min'],
  ['golf 18 holes', '', /How long was the golf/],
  ['crossfit class 1 hour: 5 rounds of 10 thrusters 40kg, 15 box jumps', `CrossFit 60min, Thruster ${times(5, '40x10')}, Box Jump ${times(5, '0x15')}`, /5 rounds/],
  ['i ran 5 km and my friend ran 10 km', 'Run 5km', /wasn’t you/],
  ['no cardio today but did bench 3x8 60', `${BENCH} ${times(3, '60x8')}`, /“no cardio”/],
  // At home and whole sessions
  ['100 push ups, 100 squats, 100 sit ups at home', 'Push-up 0x100, Bodyweight Squat 0x100, Sit-up 0x100', /bodyweight squats/],
  ['did 20 squats 20 pushups 20 situps x3', `Bodyweight Squat ${times(3, '0x20')}, Push-up ${times(3, '0x20')}, Sit-up ${times(3, '0x20')}`, /3 rounds/],
  ['treadmill 20 min 3x10 squats', `Treadmill 20min, Back Squat ${times(3, '0x10')}`, /weight for Back Squat/],
  ['hi coach first day at the gym, did leg press 3 sets of 10 with 40 kg and treadmill 15 min', `Leg Press ${times(3, '40x10')}, Treadmill 15min`],
  ['ok so today was chest and tris, started with flat bench 4x8 at 80, then incline dumbbell 3x10 30s, then some pec deck 3x15 50, finished with tricep rope pushdown 4x12 25 and 15 min incline walk. felt amazing', `${BENCH} ${times(4, '80x8')}, Incline DB Press ${times(3, '30x10')}, Pec Deck ${times(3, '50x15')}, Triceps Pushdown ${times(4, '25x12')}, Treadmill Walk 15min`, /30 kg dumbbells/],
  ['gym was packed so only did squats 60x8 80x8 100x6 and leg press 160 3x12, then walked home 20 min', `Back Squat 60x8 80x8 100x6, Leg Press ${times(3, '160x12')}, Walk 20min`],
  ['met rahul at the gym, benched 70kg for 3 sets of 8 then rows 60kg 4x10. knees felt weird so no squats', `${BENCH} ${times(3, '70x8')}, Barbell Row ${times(4, '60x10')}`, /“no squats”/],
];
for (const [typed, want, mention] of [...CARDIO, ...LIFTS, ...EVERYDAY, ...VAGUE]) {
  const p = parseLog(typed);
  check(typed, sets(p.exercises), want);
  // Other foods may be known by now; what matters here is that no training was made up.
  if (!(mention instanceof RegExp && mention.source === 'unknown')) check(`${typed} (says)`, spoken(p), mention ?? '');
}

// Foods around training stay foods.
for (const [typed, food, want] of [
  ['2 eggs after my run', 'Eggs', ''],
  ['banana before gym', 'Banana', ''],
  ['had 3 eggs, ran 5k and did 20 push ups', 'Eggs', 'Run 5km, Push-up 0x20'],
]) {
  const p = parseLog(typed);
  check(typed, [p.foods.map((f) => f.name).join(), sets(p.exercises)], [food, want]);
}
const two = parseLog('yesterday ran 5k in 30 min and today walked 20 min').workouts;
check('two days', two.map((w) => [w.date, sets(w.exercises)]), [[addDays(dayKey(), -1), 'Run 5km/30min'], [dayKey(), 'Walk 20min']]);

const days2 = parseLog('ran 5k in 25 min yesterday evening and 3k this morning in 15 min').workouts;
check('the same activity on two days', days2.map((w) => [w.date ?? dayKey(), sets(w.exercises)]), [[addDays(dayKey(), -1), 'Run 5km/25min'], [dayKey(), 'Run 3km/15min']]);
for (const [typed, want] of [
  ['did jumping jacks for 5 min', 'Jumping Jack 5min'], ['mountain climbers 30 sec', 'Mountain Climber sec 0x30'],
  ['long run today, 28k planned', ''], ['planned 5k', ''], ['supposed to run 10k', ''], ['5k scheduled', ''],
  ['Good morning. Doctor told me to walk more.', ''], ['good mornings 3x10 40', `Good Morning ${times(3, '40x10')}`],
  ['sqaut 60 8 8 6', 'Back Squat 60x8 60x8 60x6'], ['benhc 60 8 8 6', `${BENCH} 60x8 60x8 60x6`], ['dedlfit 3x5 100', `Deadlift ${times(3, '100x5')}`],
  ['plnak 60 sec', 'Plank sec 0x60'], ['puships 20', 'Push-up 0x20'], ['squat 100x5 200x1', 'Back Squat 100x5 200x1'],
  ['walked to the market and back 25 min', 'Walk 25min'], ['20 min walk with baby', 'Walk 20min'], ['went up and down stairs 10 min', 'Stairs 10min'],
]) check(typed, sets(parseLog(typed).exercises), want);
check('no rep advice for timed work', recommend(getState(), { name: 'Burpee', sets: 1, reps: [5, 7], unit: 'min' }).note, '');

// ---- Every name leads to its own entry, with a muscle unless it's an activity ---------------

for (const e of ALL_EXERCISES) {
  const active = ['activity', 'flow', 'count'].includes(e.kind);
  if (!active && e.name !== 'Wrist Curl') check(`${e.name} has muscles`, e.muscles.length > 0, true);
}
check('activities have none', ACTIVITIES.every((a) => !a.muscles.length), true);
const MUSCLE = { rdl: 'hamstrings', ohp: 'shoulders', bss: 'quads', 'pec deck': 'chest', 'face pulls': 'shoulders', 'hack squat': 'quads', shrugs: 'back', 'rear delt fly': 'shoulders', 'sit ups': 'core', 'russian twists': 'core', 'cable crossover': 'chest', 't bar row': 'back', 'preacher curls': 'biceps', 'tricep kickbacks': 'triceps', 'seated calf raises': 'calves', 'step ups': 'quads', 'good mornings': 'hamstrings', 'leg raises': 'core' };
for (const [typed, muscle] of Object.entries(MUSCLE)) check(`${typed} trains ${muscle}`, exerciseByName(parseLog(`${typed} 3x10`).exercises[0]?.name)?.muscles[0], muscle);

// ---- Showing ---------------------------------------------------------------------------

const SHOWN = [
  [[{ kg: 0, reps: 28, km: 5 }], '5 km in 28 min'],
  [[{ kg: 0, reps: 0, km: 10 }], '10 km'],
  [[{ kg: 0, reps: 90 }], '1 h 30 min'],
  [[{ kg: 0, reps: 27.75, km: 5 }], '5 km in 27:45 min'],
  [Array(3).fill({ kg: 0, reps: 0, km: 0.4 }), '3 × 400 m'],
  [[{ kg: 0, reps: 30 }, { kg: 0, reps: 20 }], '30 min, 20 min'],
];
for (const [xs, want] of SHOWN) check(`shows ${want}`, setsLine({ sets: xs, unit: 'min' }), want);
check('lifts as before', setsLine({ sets: Array(3).fill({ kg: 60, reps: 8 }), unit: 'reps' }), '3×8 at 60 kg');
check('pace', paceText('Run', SHOWN[0][0]), '5:36 per km');
check('speed', paceText('Cycling', [{ kg: 0, reps: 30, km: 10 }]), '20 km/h');
check('no pace for sports', paceText('Badminton', [{ kg: 0, reps: 30 }]), '');
const burn = (name, x, kg = 70) => burnOf([{ name, unit: 'min', sets: [{ kg: 0, done: true, ...x }] }], kg);
check('walk burn, 3.5 METs', burn('Walk', { reps: 60 }), 245);
check('run burn at 10.7 km/h', burn('Run', { reps: 28, km: 5 }), 345);
check('no weight, no estimate', burn('Walk', { reps: 60 }, null), 0);
check('no published effort, no estimate', burn('Kabaddi', { reps: 60 }), 0);

// ---- Corrections: what setsIn reads for an activity ------------------------------------------

const walk = exerciseByName('Walk');
check('it was 40 min', [setsIn('it was 40 min', walk).reps, setsIn('it was 40 min', walk).km], [[40], undefined]);
check('actually 6 km', [setsIn('actually 6 km', walk).reps, setsIn('actually 6 km', walk).km], [undefined, 6]);

// ---- In the log --------------------------------------------------------------------------

function send(text) {
  const reply = replyTo(text);
  actions.pushMessages({ id: `u${Math.random()}`, role: 'user', text }, ...reply);
  return reply.filter((m) => m.text).map((m) => m.text).join('\n');
}
const save = () => {
  for (const m of getState().chat) if (m.card && !m.card.saved) actions.saveCard(m.id);
};
const log = () => sets(getState().workouts.flatMap((w) => w.exercises));

actions.clearSampleData();
actions.setWeight(70);
const said = send('ran 5k in 28 minutes');
check('reply has pace', said, /5:36 per km/);
check('reply labels the estimate', said, /About 345 kcal, an estimate.*isn’t added to your burned calories/);
check('no rep advice', /aim for|Next time/.test(said), false);
save();
check('saved with its distance', log(), 'Run 5km/28min');
send('it was 40 min');
check('a new time keeps the distance', log(), 'Run 5km/40min');
send('walked 30 min');
save();
send('bench 3x8 60');
save();
const s = getState();
const [day] = s.workouts;
check('one session', s.workouts.length, 1);
check('sets and minutes apart', [sessionTotals(day).sets, sessionTotals(day).min, sessionLine(day)], [3, 70, '3 sets + 1 h 10 min']);
check('volume', workoutVolume(day), 1440);
check('muscle sets', Object.entries(weeklySets(s)).filter(([, n]) => n), [['chest', 3]]);
check('muscle map', muscleLoad(s).rows.filter((r) => r.sets).map((r) => r.muscle), ['chest']);
check('no estimated max', strengthTrend(s, 'Run'), []);
check('no targets', recommend(s, { name: 'Run', sets: 1, reps: [30, 32], unit: 'min' }).note, '');
check('counts have no targets', recommend(s, { name: 'Skips', sets: 1, reps: [500, 502], unit: 'reps' }).note, '');
check('compares distance', compareToLast(s, 'Run', [{ kg: 0, reps: 30, km: 6, done: true }]), /up from 5 km last time/);

// A run alone is a session trained.
actions.clearSampleData();
send('cycled 10 km');
save();
check('a ride is a session', analyzeProgress(getState()).some((i) => /No workouts logged/.test(i.title)), false);
check('yoga is no muscle set', (() => { send('sun salutation 20 min'); save(); return Object.values(weeklySets(getState())).every((n) => !n); })(), true);

// Activities and log-only moves never enter a plan.
const planned = new Set();
for (const styles of [['gym'], ['home'], ['calisthenics'], ['gym', 'yoga'], ['yoga']])
  for (const experience of ['beginner', 'intermediate', 'advanced'])
    for (const daysPerWeek of [2, 4, 6])
      for (const d of buildProgram({ styles, experience, daysPerWeek, sessionMin: 60, goal: 'build_muscle', equipment: ['barbell', 'rack', 'bench', 'dumbbells', 'cables', 'machines', 'pullup_bar', 'dip_bars', 'kettlebell', 'bands'], name: 'T', weightKg: 70, heightCm: 175, age: 30, sex: 'male', activity: 'moderate' })) for (const e of d.exercises) planned.add(e.name);
check('plans were built', planned.size > 20, true);
check('plan has no activities or log-only moves', [...planned].filter((n) => !exerciseByName(n)?.styles.length), []);

if (failures.length) {
  console.error(`${failures.join('\n')}\n\n${failures.length} failed, ${passed} passed`);
  process.exit(1);
}
console.log(`${passed} checks passed`);
process.exit(0);
