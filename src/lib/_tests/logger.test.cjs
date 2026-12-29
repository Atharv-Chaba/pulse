/* global __dirname */
// What Coach makes of typed food and sets. Run with: npm run test:app
// (that compiles lib/ and the store into node_modules/.cache/app-test first; types are
// checked by `npx tsc --noEmit`). Nothing in the app imports this file.
const assert = require('node:assert');
const Module = require('node:module');
const path = require('node:path');

const OUT = process.env.APP_TEST_OUT ?? path.join(__dirname, '../../../node_modules/.cache/app-test');
const resolve = Module._resolveFilename;
// "@/lib/x" is the compiled src/lib/x.
Module._resolveFilename = (id, ...rest) => {
  if (id.startsWith('@/')) return resolve(path.join(OUT, id.slice(2)), ...rest);
  // Storage needs a phone or a browser; without one the store runs in memory.
  if (id === 'expo-sqlite/kv-store') return path.join(__dirname, 'no-storage.cjs');
  return resolve(id, ...rest);
};
const lib = (f) => require(path.join(OUT, f));

const { parseLog } = lib('lib/parse.js');
const { replyTo } = lib('lib/coach.js');
const { addDays, dayKey } = lib('lib/dates.js');
const { matchExercise } = lib('lib/exercises.js');
const { actions, getState, mergeStates, sync } = lib('store/index.js');

const today = dayKey();
const ago = (n) => addDays(today, -n);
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

// ---- Short forms: "Eggs 150" and "Barbell Bench Press 60x8 60x8" --------------------

const foods = (items) => items.map((i) => `${i.name} ${i.grams}`).join(', ');
const sets = (exercises) => exercises.map((e) => `${e.name}${e.unit === 'reps' ? '' : ` ${e.unit}`} ${e.sets.map((x) => `${x.kg}x${x.reps}`).join(' ')}`).join(', ');
const spoken = (p) => [...p.notes, ...p.unknown.map((u) => `unknown: ${u}`)].join(' ');

// [typed, foods, what the reply must mention (nothing if left out)]
const FOOD = [
  // Weights and volumes
  ['8 oz chicken breast', 'Chicken breast 227'],
  ['1kg chicken', 'Chicken breast 1000'],
  ['0.5 kg chicken', 'Chicken breast 500'],
  ['half a kilo of chicken', 'Chicken breast 500'],
  ['1 lb salmon', 'Salmon 454'],
  ['200g rice', 'White rice 200'],
  ['2 x 150g chicken', 'Chicken breast 300'],
  ['almond milk 250ml', 'Almond milk 250'],
  ['1 litre milk', 'Milk 1000'],
  ['100 kcal of rice', 'White rice 77'],
  ['chicken 200', 'Chicken breast 200', /read “200” as 200 g/],
  // Counts, fractions and number words
  ['10 almonds', 'Almonds 12'],
  ['almonds', 'Almonds 28'],
  ['a handful of almonds', 'Almonds 28'],
  ['1/2 avocado', 'Avocado 75'],
  ['½ avocado', 'Avocado 75'],
  ['half an avocado', 'Avocado 75'],
  ['an avocado', 'Avocado 150'],
  ['1 1/2 cups of rice', 'White rice 240'],
  ['1½ cups of rice', 'White rice 240'],
  ['one and a half cups of rice', 'White rice 240'],
  ['a cup and a half of rice', 'White rice 240'],
  ['1.5 cups oats', 'Oats 120'],
  ['2 and a half rotis', 'Roti 100'],
  ['a dozen eggs', 'Eggs 600'],
  ['half a dozen eggs', 'Eggs 300'],
  ['two dozen almonds', 'Almonds 29'],
  ['twelve eggs', 'Eggs 600'],
  ['twenty-five almonds', 'Almonds 30'],
  ['a couple of eggs', 'Eggs 100'],
  ['eggs x3', 'Eggs 150'],
  ['3x eggs', 'Eggs 150'],
  ['2 scoops of protein', 'Whey protein 60'],
  ['half a pizza', 'Pizza 428'],
  ['pizza', 'Pizza 107'],
  ['2 tablespoons of peanut butter', 'Peanut butter 32'],
  ['1 cup of chicken curry', 'Chicken curry 240'],
  ['2 cups of prawns', 'Prawns 300', /cup of prawns as 150 g, which is a guess/],
  // Several foods
  ['2 slices of toast', 'Bread 70'],
  ['3 eggs with veggies', 'Eggs 150, Vegetables 100'],
  ['2 rotis and dal', 'Roti 80, Dal 200'],
  ['3 eggs, 2 slices sourdough and an oat latte', 'Eggs 150, Sourdough 100, Oat latte 350'],
  ['2 eggs 1 toast', 'Eggs 100, Bread 35'],
  ['toast 2 eggs', 'Bread 35, Eggs 100'],
  ['chicken 200g rice 100g', 'Chicken breast 200, White rice 100'],
  ['200g chicken 100g rice', 'Chicken breast 200, White rice 100'],
  ['3 egg omelette', 'Eggs 150'],
  ['peanut butter toast', 'Peanut butter 16, Bread 35'],
  ['mac and cheese', 'Mac and cheese 200'],
  ['coffee with milk', 'Latte 350'],
  // Near matches that used to mislead
  ['oat milk', 'Oat milk 250'],
  ['banana shake', 'Milkshake 300'],
  ['2 egg whites', 'Egg whites 66'],
  ['sweet potato', 'Sweet potato 130'],
  ['egg sandwich', 'Egg sandwich 140'],
  ['almond croissant', 'Almond croissant 90'],
  ['had 30g of protein', '', /unknown: .*30g/],
  // Unused words, unknown foods and implausible amounts are mentioned
  ['2 eggs and moussaka', 'Eggs 100', /unknown: moussaka/],
  ['cauliflower rice', 'Cauliflower rice 120'],
  ['3 eggs without yolk', 'Eggs 150', /“without yolk”/],
  ['3 eggs at 8am', 'Eggs 150', /“at 8am”/],
  ['5kg chicken', '', /5,000 g and 8,250 kcal, which looks wrong/],
  ['1 kg almonds', '', /5,790 kcal, which looks wrong/],
  ['2 litres of water', '', /glass of water/],
  ["I didn't eat chicken", '', /didn’t log/],
];
for (const [typed, want, mention] of FOOD) {
  const p = parseLog(typed);
  check(typed, foods(p.foods), want);
  check(`${typed} (exercises)`, sets(p.exercises), '');
  check(`${typed} (says)`, spoken(p), mention ?? '');
}

const BENCH = 'Barbell Bench Press';
const SETS = [
  ['bench 4x8 at 70', `${BENCH} 70x8 70x8 70x8 70x8`],
  ['bench 2x8 with 70', `${BENCH} 70x8 70x8`],
  ['bench 2 x 8 @ 70 kg', `${BENCH} 70x8 70x8`],
  ['bench 2×8, 70 kg', `${BENCH} 70x8 70x8`],
  ['bench 3x8 60, squat 5x5 100', `${BENCH} 60x8 60x8 60x8, Back Squat 100x5 100x5 100x5 100x5 100x5`],
  ['bench 3x8 60 squat 2x5 100', `${BENCH} 60x8 60x8 60x8, Back Squat 100x5 100x5`],
  ['bench 70 for 8, 8, 6', `${BENCH} 70x8 70x8 70x6`],
  ['bench 70 for 8, 8 and 6', `${BENCH} 70x8 70x8 70x6`],
  ['bench 8, 8, 6 at 70', `${BENCH} 70x8 70x8 70x6`],
  ['bench 3x10, 8, 6 at 60', `${BENCH} 60x10 60x8 60x6`],
  ['bench 70kg 8 reps', `${BENCH} 70x8`],
  ['bench 70, 8 reps', `${BENCH} 70x8`],
  ['bench 135 lbs 5 reps', `${BENCH} 61x5`],
  ['squat 140 for 5', 'Back Squat 140x5'],
  ['squat 100kg 5 reps', 'Back Squat 100x5'],
  // Weight × reps, as on the Train screen
  ['bench 60x8', `${BENCH} 60x8`],
  ['bench 62.5x8', `${BENCH} 62.5x8`],
  ['bench 60x8, 65x6, 70x4', `${BENCH} 60x8 65x6 70x4`],
  ['bench 60x8 3 sets', `${BENCH} 60x8 60x8 60x8`],
  ['bench 60kg x 8 x 2', `${BENCH} 60x8 60x8`],
  ['bench 60kg x 8, 65kg x 6', `${BENCH} 60x8 65x6`],
  ['bench 3x8x60', `${BENCH} 60x8 60x8 60x8`],
  ['bench 10x3', Array(10).fill('0x3').reduce((a, x) => `${a} ${x}`, BENCH), /read 10x3 as 10 sets of 3.*weight for/],
  ['bench 3x8', `${BENCH} 0x8 0x8 0x8`, /didn’t give a weight/],
  // Bodyweight
  ['pull ups 10, 8, 6', 'Pull-up 0x10 0x8 0x6'],
  ['pull ups 10 8 6', 'Pull-up 0x10 0x8 0x6'],
  ['3 sets of 12 push ups', 'Push-up 0x12 0x12 0x12'],
  ['20 push ups', 'Push-up 0x20'],
  ['20 push ups 10 pull ups', 'Push-up 0x20, Pull-up 0x10'],
  ['push ups 20x3', 'Push-up 0x20 0x20 0x20'],
  ['pull ups 2x5 +20kg', 'Pull-up 20x5 20x5'],
  // Time
  ['plank 60s', 'Plank sec 0x60'],
  ['plank 60', 'Plank sec 0x60'],
  ['plank 3x1 min', 'Plank sec 0x60 0x60 0x60'],
  ['3x45s plank', 'Plank sec 0x45 0x45 0x45'],
  ['plank 1:30', 'Plank sec 0x90'],
  ['plank 1 min 30 sec', 'Plank sec 0x90'],
  ['plank 1 min and 30 sec', 'Plank sec 0x90'],
  ['plank 2 min', 'Plank sec 0x120'],
  ['plank one and a half minutes', 'Plank sec 0x90'],
  ['plank 60s, 45s, 30s', 'Plank sec 0x60 0x45 0x30'],
  ['plank 2', '', /seconds or minutes/],
  ['yoga 30 min', 'Yoga min 0x30'],
  ['30 min walk', 'Walk min 0x30'],
  ['ran 5 km in 30 min', 'Run min 0x30'],
  ['sun salutation 20 min', 'Sun Salutation A min 0x20'],
  // Names
  ['cable fly 2x12 at 15', 'Cable Fly 15x12 15x12'],
  ['incline push-ups 12', 'Incline Push-up 0x12'],
  ['close grip bench 1x8 at 70', `${BENCH} 70x8`, /“close grip”/],
  // Extras are mentioned, never turned into an exercise
  ['bench 4 x 8 @ 70 kg, 2 min rest', `${BENCH} 70x8 70x8 70x8 70x8`, /“2 min rest”/],
  ['bench 2x8 at 70 rpe 8', `${BENCH} 70x8 70x8`, /“rpe 8”/],
  ['rest 90s', '', /unknown: rest 90s/],
  ['3x8 at 60', '', /unknown: 3x8 at 60/],
  ['did some squats', '', /sets and reps for Back Squat/],
  ['bench 70', '', /sets and reps for Barbell Bench Press.*3x8 at 70/],
  ['bench 3x8 at 7000', '', /7,000 kg.*looks wrong/],
];
for (const [typed, want, mention] of SETS) {
  const p = parseLog(typed);
  check(typed, sets(p.exercises), want);
  check(`${typed} (foods)`, foods(p.foods), '');
  check(`${typed} (says)`, spoken(p), mention ?? '');
}

// ---- Days and meals: [typed, "days ago/meal: foods"] ---------------------------------

const GROUPS = [
  ['breakfast: 3 eggs lunch: chicken', '0/Breakfast: Eggs 150; 0/Lunch: Chicken breast 150'],
  ['breakfast 3 eggs, toast. lunch chicken and rice', '0/Breakfast: Eggs 150, Bread 35; 0/Lunch: Chicken breast 150, White rice 200'],
  ['3 eggs for breakfast, chicken and rice for lunch', '0/Breakfast: Eggs 150; 0/Lunch: Chicken breast 150, White rice 200'],
  ['3 eggs and toast for breakfast', '0/Breakfast: Eggs 150, Bread 35'],
  ['an apple for dinner', '0/Dinner: Apple 180'],
  ['3 eggs', '0/-: Eggs 150'],
  ['Yesterday I had 3 eggs', '1/-: Eggs 150'],
  ['I had 3 eggs and toast yesterday', '1/-: Eggs 150, Bread 35'],
  ['last night dinner was pizza', '1/Dinner: Pizza 107'],
  ['pizza last night', '1/Dinner: Pizza 107'],
  ['yesterday I had 3 eggs, today 2 bananas', '1/-: Eggs 150; 0/-: Banana 236'],
  ['2 days ago I had 3 eggs for lunch', '2/Lunch: Eggs 150'],
  ['the day before yesterday 3 eggs', '2/-: Eggs 150'],
  ['yesterday: breakfast 3 eggs, lunch chicken', '1/Breakfast: Eggs 150; 1/Lunch: Chicken breast 150'],
];
const daysAgo = (date) => [0, 1, 2, 3, 4, 5, 6, 7].find((n) => ago(n) === (date ?? today));
for (const [typed, want] of GROUPS) {
  const p = parseLog(typed);
  check(typed, p.meals.map((m) => `${daysAgo(m.date)}/${m.slot ?? '-'}: ${foods(m.items)}`).join('; '), want);
  check(`${typed} (says)`, spoken(p), '');
}
check('bench yesterday', parseLog('yesterday bench 3x8 at 60').workouts[0].date, ago(1));
const weekday = new Date(new Date().setDate(new Date().getDate() - 3)).toLocaleDateString('en-US', { weekday: 'long' });
check('on a weekday', parseLog(`3 eggs on ${weekday}`).meals[0].date, ago(3));

// ---- Conversations: each message, then the card it leaves and what Coach says ----------

/** The newest card, as "[saved ]meal date/slot: foods" or "[saved ]workout date: sets". */
function newest() {
  const card = getState().chat.findLast((m) => m.card)?.card;
  if (!card) return 'none';
  const at = card.saved ? 'saved ' : '';
  if (card.kind === 'meal') return `${at}${daysAgo(card.meal.date)}/${card.meal.slot}: ${foods(card.meal.items)}`;
  return `${at}${daysAgo(card.workout.date)}: ${sets(card.workout.exercises.map((e) => ({ ...e, unit: e.unit ?? 'reps' })))}`;
}
function send(text) {
  const reply = replyTo(text);
  actions.pushMessages({ id: `u${Math.random()}`, role: 'user', text }, ...reply);
  return reply.filter((m) => m.text).map((m) => m.text).join('\n');
}
const cards = () => getState().chat.filter((m) => m.card).length;
const save = () => {
  for (const m of getState().chat) if (m.card && !m.card.saved) actions.saveCard(m.id);
};

// [first message, correction, the card afterwards]. Each runs on an unsaved and a saved card.
const FIXES = [
  ['3 eggs for lunch', 'correction that was breakfast', '0/Breakfast: Eggs 150'],
  ['3 eggs for lunch', '2 eggs, not 3', '0/Lunch: Eggs 100'],
  ['3 eggs with veggies for lunch', 'no veggies', '0/Lunch: Eggs 150'],
  ['2 slices of toast for lunch', 'rice instead of toast', '0/Lunch: White rice 200'],
  ['3 eggs for lunch', 'make it 2', '0/Lunch: Eggs 100'],
  ['10 almonds for lunch', 'make it 20', '0/Lunch: Almonds 24'],
  ['rice for lunch', 'actually 1 1/2 cups', '0/Lunch: White rice 240'],
  ['3 eggs for lunch', 'that was yesterday', '1/Lunch: Eggs 150'],
  ['3 eggs for lunch', 'actually that was dinner yesterday', '1/Dinner: Eggs 150'],
  ['yesterday I had 3 eggs for lunch', 'no, 2 eggs', '1/Lunch: Eggs 100'],
  ['yesterday I had 3 eggs for lunch', 'that was today', '0/Lunch: Eggs 150'],
  ['bench 2x8 at 70', 'actually 80 kg', `0: ${BENCH} 80x8 80x8`],
  ['bench 2x8 at 70', 'it was 3 sets', `0: ${BENCH} 70x8 70x8 70x8`],
  ['bench 2x8 at 70', 'that was squat', '0: Back Squat 70x8 70x8'],
  ['bench 2x8 at 70', 'bench was wrong, 80 kg', `0: ${BENCH} 80x8 80x8`],
  ['bench 2x8 at 70', 'actually 60x8', `0: ${BENCH} 60x8 60x8`],
  ['bench 2x8 at 70', 'actually it was 8, 8, 6', `0: ${BENCH} 70x8 70x8 70x6`],
  ['bench 2x8 at 70', 'that was yesterday', `1: ${BENCH} 70x8 70x8`],
  ['bench 2x8 at 70', 'actually that was yesterday at 80 kg', `1: ${BENCH} 80x8 80x8`],
  ['bench 1x8 at 70, plank 60s', 'actually plank was 2 min', `0: ${BENCH} 70x8, Plank sec 0x120`],
  ['plank 60s', 'actually plank was 2 min', '0: Plank sec 0x120'],
  ['plank 60s', 'it was 1:30', '0: Plank sec 0x90'],
  ['walk 30 min', 'actually 45 min', '0: Walk min 0x45'],
];
for (const saved of [false, true]) {
  for (const [first, then, want] of FIXES) {
    actions.clearSampleData();
    send(first);
    if (saved) save();
    const before = cards();
    const reply = send(then);
    const name = `${first} > ${then}${saved ? ' (saved)' : ''}`;
    check(name, newest(), `${saved ? 'saved ' : ''}${want}`);
    check(`${name} (one card)`, cards(), before);
    check(`${name} (reply)`, reply, /^(?:Updated|Moved)/);
    if (saved && /yesterday$/.test(then)) {
      const s = getState();
      check(`${name} (entry)`, [...s.meals, ...s.workouts].map((x) => x.date), [ago(1)]);
    }
  }
}

actions.clearSampleData();
send('bench 2x8 at 70');
check('reps are not seconds', [/couldn’t tell/.test(send('that was plank')), newest()], [true, `0: ${BENCH} 70x8 70x8`]);

// [message after "3 eggs", cards added, the reply]
const NEW = [
  ['i also had a banana', 1, /Here's what I found/],
  ['what should I eat for dinner?', 0, /left today/],
  ['how much protein is left?', 0, /g protein left today/],
  ['how much protein is left', 0, /g protein left today/],
  ['how many calories in 2 eggs?', 0, /148 kcal.*haven’t logged/],
  ['should I eat rice or pasta?', 0, /either fits/],
  ['did I eat enough chicken?', 0, /./],
  ['2 bananas. how much protein is left?', 1, /g protein left today/],
  ['can you log 2 bananas?', 1, /Here's what I found/],
  ['I ate moussaka', 0, /don’t know “moussaka”/],
  ['tomorrow I will have chicken', 0, /./],
  ['yesterday I had 2 bananas', 1, /for yesterday/],
  ['bench 3x8 60 and moussaka', 1, /moussaka/],
  ['breakfast: 3 eggs lunch: chicken', 2, /Check the 2 cards/],
  ['pull ups 10, 8, 6', 1, /Pull-up: 10, 8, 6\./],
];
for (const [typed, added, reply] of NEW) {
  actions.clearSampleData();
  send('3 eggs for breakfast');
  const before = cards();
  const said = send(typed);
  check(`${typed} (cards)`, cards() - before, added);
  check(`${typed} (reply)`, said, reply);
}

// Saving puts each card on its own day.
actions.clearSampleData();
send('yesterday I had 3 eggs and bench 2x8 at 70');
save();
check('saved to yesterday', [getState().meals[0].date, getState().workouts[0].date], [ago(1), ago(1)]);

// A correction finds the entry it names, not just the newest.
const logOf = () => sets(getState().workouts.flatMap((w) => w.exercises).map((e) => ({ ...e, unit: e.unit ?? 'reps' })));
const mealsOf = () => getState().meals.map((m) => `${m.slot}: ${foods(m.items)}`).sort().join(' | ');
function told(...messages) {
  actions.clearSampleData();
  for (const m of messages) { send(m); save(); }
}
told('2 rotis for breakfast', '3 eggs for lunch');
send('actually 4 rotis');
check('the meal with rotis', mealsOf(), 'Breakfast: Roti 160 | Lunch: Eggs 150');
send('it was 2 eggs');
check('the latest meal', mealsOf(), 'Breakfast: Roti 160 | Lunch: Eggs 100');
told('squat 1x5 at 100', 'bench 1x8 at 60');
send('actually squat was 110 kg');
check('the squats', logOf(), `Back Squat 110x5, ${BENCH} 60x8`);
check('nothing by that name (reply)', send('actually deadlift was 150 kg'), /can’t find Deadlift/);
check('nothing by that name', logOf(), `Back Squat 110x5, ${BENCH} 60x8`);

// A second correction goes on about the entry the first one fixed.
told('squat 1x5 at 100', 'bench 1x8 at 60');
send('actually squat was 110 kg');
send('sorry, 115 kg');
check('then the same squats', logOf(), `Back Squat 115x5, ${BENCH} 60x8`);
send('actually bench was 65 kg');
send('make it 70 kg');
check('then the same bench', logOf(), `Back Squat 115x5, ${BENCH} 70x8`);
told('2 rotis for breakfast', '3 eggs for lunch');
send('actually 4 rotis');
send('make it 2');
check('then the same rotis', mealsOf(), 'Breakfast: Roti 80 | Lunch: Eggs 150');
send('a banana for snack');
save();
send('make it 2');
check('until something newer is logged', mealsOf(), 'Breakfast: Roti 80 | Lunch: Eggs 150 | Snack: Banana 236');
told('bench 1x8 at 60');
send('actually squat 1x5 at 100');
check('another exercise is a new card', [logOf(), newest()], [`${BENCH} 60x8`, '0: Back Squat 100x5']);
told('yesterday I had 2 rotis for lunch', '2 rotis for lunch');
send('actually yesterday was 5 rotis');
check('yesterday’s rotis', getState().meals.map((m) => `${daysAgo(m.date)} ${foods(m.items)}`).sort(), ['0 Roti 80', '1 Roti 200']);

// Deleting by asking.
const oneLine = () => mealsOf() || 'nothing';
told('3 eggs for lunch', 'breakfast was omlette with some veggies in it.');
check('omelette', oneLine(), 'Breakfast: Eggs 100, Vegetables 100 | Lunch: Eggs 150');
check('says what it deleted', send('remove the lunch log'), /Deleted today’s lunch \(eggs, 222 kcal\)/);
check('the lunch log', oneLine(), 'Breakfast: Eggs 100, Vegetables 100');
check('nothing left there', send('delete lunch'), /no lunch logged for today/);
send('no veggies');
check('still a food edit', oneLine(), 'Breakfast: Eggs 100');
send('delete that');
check('that', oneLine(), 'nothing');
for (const ask of ['please delete my lunch', 'can you remove lunch?', 'remove today’s lunch entry', 'delete the lunch I logged', 'actually remove the lunch', 'undo lunch', 'get rid of the lunch log', 'remove the eggs']) {
  told('2 rotis for dinner', '3 eggs for lunch');
  send(ask);
  check(ask, oneLine(), 'Dinner: Roti 80');
}
for (const ask of ['i didn’t have lunch', 'don’t delete lunch', 'what did I have for lunch?', 'remove the sauce from lunch', 'I didn’t like lunch', 'should I delete lunch?']) {
  told('2 rotis for dinner', '3 eggs for lunch');
  send(ask);
  check(`${ask} (keeps it)`, oneLine(), 'Dinner: Roti 80 | Lunch: Eggs 150');
}
told('3 eggs and toast for lunch', '2 rotis for dinner');
send('remove the toast from lunch');
check('a food from a meal', oneLine(), 'Dinner: Roti 80 | Lunch: Eggs 150');
told('3 eggs for lunch', 'a banana for lunch');
check('two lunches (asks)', send('delete lunch'), /2 lunch entries for today/);
check('two lunches (keeps)', getState().meals.length, 2);
told('yesterday I had 3 eggs for lunch', '2 rotis for lunch');
send('delete yesterday’s lunch');
check('yesterday’s', getState().meals.map((m) => foods(m.items)), ['Roti 80']);
told('bench 1x8 at 60', 'squat 1x5 at 100');
check('part of a workout (asks)', send('delete that'), /part of a longer workout/);
send('remove the workout');
check('the workout', getState().workouts.length, 0);
told('bench 2x8 at 60');
send('remove the last set');
check('not the whole workout', getState().workouts.length, 1);
actions.clearSampleData();
send('3 eggs for lunch');
check('an unsaved card', [send('delete that'), getState().chat.some((m) => m.card)], ['Dropped it. Nothing was logged.', false]);
told('2 omelettes for lunch');
check('two omelettes', oneLine(), 'Lunch: Eggs 200');
told('an omelette of 3 eggs for lunch');
check('eggs said', oneLine(), 'Lunch: Eggs 150');

// Everything else people ask: [message, what's logged after, the reply].
const water = () => getState().waterMl[ago(0)] ?? 0;
const DAY = ['yesterday I had 3 rotis for breakfast', '3 eggs for lunch', '2 rotis for breakfast', 'bench 2x8 at 60'];
const all = () => [...getState().meals.map((m) => `${daysAgo(m.date)} ${m.slot}: ${foods(m.items)}`), ...getState().workouts.map((w) => sets(w.exercises.map((e) => ({ ...e, unit: e.unit ?? 'reps' }))))].sort().join(' | ');
const [BASE, YB, L, B2, W] = ['', '1 Breakfast: Roti 120', '0 Lunch: Eggs 150', '0 Breakfast: Roti 80', `${BENCH} 60x8 60x8`];
const logged = (...xs) => xs.filter(Boolean).sort().join(' | ');
const SAME = logged(BASE, YB, L, B2, W);
const ASKS = [
  ['change lunch to 2 eggs', logged(YB, '0 Lunch: Eggs 100', B2, W)],
  ['change the eggs to 4', logged(YB, '0 Lunch: Eggs 200', B2, W)],
  ['the rotis were 3', logged(YB, L, '0 Breakfast: Roti 120', W)],
  ['lunch was 2 eggs not 3', logged(YB, '0 Lunch: Eggs 100', B2, W)],
  ['make lunch 200 g chicken', logged(YB, '0 Lunch: Chicken breast 200', B2, W)],
  ['replace the eggs with chicken', logged(YB, '0 Lunch: Chicken breast 150', B2, W)],
  ['swap eggs for tofu', logged(YB, '0 Lunch: Tofu 100', B2, W)],
  ['Move lunch to dinner', logged(YB, '0 Dinner: Eggs 150', B2, W)],
  ['move lunch to yesterday', logged(YB, '1 Lunch: Eggs 150', B2, W)],
  ["move yesterday's breakfast to today", logged('0 Breakfast: Roti 120', L, B2, W)],
  ['add toast to breakfast', logged(YB, L, '0 Breakfast: Roti 80, Bread 35', W)],
  ['delete everything from today', YB, /2 meals and 1 workout/],
  ["clear today's food", logged(YB, W)],
  ['delete all my meals from yesterday', logged(L, B2, W)],
  ['remove the last set', logged(YB, L, B2, `${BENCH} 60x8`)],
  ['add another set of bench', logged(YB, L, B2, `${BENCH} 60x8 60x8 60x8`)],
  ['add a set', logged(YB, L, B2, `${BENCH} 60x8 60x8 60x8`)],
  ['change bench to 80 kg', logged(YB, L, B2, `${BENCH} 80x8 80x8`)],
  ['delete bench', logged(YB, L, B2)],
  ['delete lunch and add a banana to breakfast', logged(YB, '0 Breakfast: Roti 80, Banana 118', W)],
  ['delete everything this month', SAME, /one day at a time/],
  ['what did I eat today?', SAME, /roti 80 g.*eggs 150 g|eggs 150 g[^]*roti 80 g/],
  ['what did I eat yesterday', SAME, /roti 120 g/],
  ['show my lunch', SAME, /eggs 150 g/],
  ['what did I train today', SAME, /2×8 at 60 kg/],
  ["what's my workout today", SAME, /Next up/],
  ['how much did I bench last time', SAME, /2×8 at 60 kg/],
  ["what's my best bench?", SAME, /estimated max/],
  ['how much water did I drink', SAME, /0 L of water/],
  ['same breakfast as yesterday', SAME, /tap Save/],
  ['edit lunch', SAME, /Opening/],
  ['hi', SAME, /^Hi/],
  ['thanks', SAME, /Anytime/],
  ['help', SAME, /text a friend/],
  ['I ate too much', SAME, /rarely matters/],
  ['should I delete my lunch?', SAME, /./],
  ['i weigh 740', SAME, /doesn’t look like/],
];
for (const [ask, after, reply] of ASKS) {
  told(...DAY);
  const said = send(ask);
  check(ask, all(), after);
  if (reply) check(`${ask} (reply)`, said, reply);
  if (after !== SAME) {
    send('undo');
    check(`${ask}, undone`, all(), SAME);
  }
}
told('3 eggs for lunch', 'a banana for lunch');
send('delete both lunches');
check('both lunches', oneLine(), 'nothing');
told('3 eggs for lunch');
for (const [ask, ml] of [['drank 500 ml of water', 500], ['had 2 glasses of water', 1000], ['a glass of water', 1250], ['remove 250 ml water', 1000], ['undo', 1250], ['set water to 2 litres', 2000], ['drank water', 2250], ['drank 90 litres of water', 2250], ['2 eggs boiled in water', 2250], ['coconut water', 2250]]) {
  send(ask);
  check(ask, water(), ml);
}
actions.clearSampleData();
const mixed = replyTo('3 eggs and a glass of water');
check('food and water', [water(), mixed.filter((m) => m.card).length], [250, 1]);
const kg = () => getState().weights.at(-1)?.kg;
for (const [ask, now] of [['i weigh 74.5 kg', 74.5], ['my weight is 74', 74], ['undo', 74.5], ['weight 165 lb', 74.8], ['i weigh 50', 74.8]]) {
  send(ask);
  check(ask, kg(), now);
}
send('set my protein goal to 150');
check('a target', getState().goals.protein, 150);
send('set calorie goal to 300');
check('not a dangerous one', getState().goals.kcal >= 1200, true);
told('3 eggs for lunch');
send('bench 2x8 at 60');
save();
send('undo');
check('undo a saved card', all(), L);
told('3 eggs for lunch');
send('delete lunch');
sync.detach();
sync.attach('b', null);
send('undo');
check('undo never crosses accounts', getState().meals.length, 0);
sync.detach();

// Two devices: each starts from the same copy, changes it, and the copies are merged.
const copy = () => ({ ...JSON.parse(JSON.stringify(getState())), accountId: 'a' });
const names = (s) => s.workouts.flatMap((w) => w.exercises.map((e) => `${e.name} ${e.sets.length}`)).sort().join(', ');
/** Runs `change` as one device starting from `from`, and gives that device's copy. */
function device(from, change) {
  sync.detach();
  sync.attach('a', from);
  change();
  return { ...copy(), savedAt: from.savedAt + Math.random() * 10 };
}
function start(...messages) {
  sync.detach();
  sync.attach('a', copy());
  told(...messages);
  return copy();
}
let from = start('bench 2x8 at 70');
const pullUps = () => { send('pull ups 3x8'); save(); };
const deletes = device(from, () => actions.removeEntry(getState().workouts[0].id));
const adds = device(from, pullUps);
for (const [a, b] of [[deletes, adds], [adds, deletes]]) check('sets added elsewhere survive a delete', names(mergeStates(a, b)), 'Pull-up 3');
const after = mergeStates(deletes, adds);
const addsMore = device(adds, () => { send('dips 2x8'); save(); });
const twice = mergeStates(after, addsMore);
check('a second late sync', [names(twice), new Set(twice.workouts.map((w) => w.id)).size === twice.workouts.length], ['Dips 2, Pull-up 3', true]);
check('merging again changes nothing', names(mergeStates(twice, addsMore)), 'Dips 2, Pull-up 3');
const moves = device(from, () => send('that was yesterday'));
const moved = mergeStates(moves, adds);
check('and a move', moved.workouts.map((w) => `${daysAgo(w.date)} ${w.exercises.map((e) => e.name)}`).sort(), ['0 Pull-up', `1 ${BENCH}`]);

const shifts = device(from, () => { const w = getState().workouts[0]; actions.updateEntry({ ...w, date: ago(1) }); });
const days = (s) => s.workouts.map((w) => `${daysAgo(w.date)} ${w.exercises.map((e) => e.name)}`).sort();
for (const [a, b] of [[shifts, adds], [adds, shifts]]) check('and a new day in the editor', days(mergeStates(a, b)), ['0 Pull-up', `1 ${BENCH}`]);
check('synced again', days(mergeStates(mergeStates(shifts, adds), adds)), ['0 Pull-up', `1 ${BENCH}`]);

sync.detach();
sync.attach('a', copy());
actions.clearSampleData();
send('3 eggs for lunch');
send('bench 2x8 at 70');
from = copy();
const saves = device(from, save);
const stale = { ...device(from, () => actions.addWater(250)), savedAt: saves.savedAt + 1000 };
for (const [a, b] of [[saves, stale], [stale, saves]]) check('a saved card stays saved', mergeStates(a, b).chat.filter((m) => m.card).every((m) => m.card.saved), true);
const both = mergeStates(saves, device(from, save));
check('a card saved on two devices counts once', [both.meals.length, names(both)], [1, `${BENCH} 2`]);
sync.detach();

check('longest alias wins', matchExercise('incline bench').name, 'Incline Bench Press');

if (failures.length) {
  console.error(`${failures.join('\n')}\n\n${failures.length} failed, ${passed} passed`);
  process.exit(1);
}
console.log(`${passed} checks passed`);
process.exit(0);
