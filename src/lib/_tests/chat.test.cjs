/* global __dirname */
// Whole conversations with Coach: what's logged after each message, from real phrasings.
// Run with: npm run test:app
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
const { replyTo } = lib('lib/coach.js');
const { addDays, dayKey } = lib('lib/dates.js');
const { actions, getState, sync } = lib('store/index.js');

let passed = 0;
const failures = [];
const today = dayKey();
const yesterday = addDays(today, -1);
const day = (d) => (d === today ? '' : d === yesterday ? 'Y ' : `${d} `);
/** Everything logged, in a line: "Lunch Eggs 150 | bench 60x8 60x8 | water 500 | 74 kg". */
function log() {
  const s = getState();
  return [
    ...s.meals.map((m) => `${day(m.date)}${m.slot} ${m.items.map((i) => `${i.name} ${i.grams}`).join('+')}`),
    ...s.workouts.map((w) => `${day(w.date)}${w.exercises.map((e) => `${e.name.replace('Barbell Bench Press', 'bench').replace('Back Squat', 'squat')} ${e.sets.map((x) => `${x.kg}x${x.reps}`).join(' ')}`).join(', ')}`),
    ...Object.entries(s.waterMl).filter(([, v]) => v).map(([d, v]) => `${day(d)}water ${v}`),
    ...s.weights.map((w) => `${day(w.date)}${w.kg} kg`),
  ].sort().join(' | ');
}
function send(text) {
  const reply = replyTo(text);
  actions.pushMessages({ id: `u${Math.random()}`, role: 'user', text }, ...reply);
  return reply;
}
const DAY = ['yesterday I had 3 rotis for breakfast', '3 eggs for lunch', '2 rotis for breakfast', 'bench 2x8 at 60'];
let account = 0;
function start(messages) {
  sync.detach();
  sync.attach(`t${++account}`, null);
  for (const m of messages) { send(m); for (const x of getState().chat) if (x.card && !x.card.saved) actions.saveCard(x.id); }
}
const [YB, L, B, W] = ['Y Breakfast Roti 120', 'Lunch Eggs 150', 'Breakfast Roti 80', 'bench 60x8 60x8'];
const is = (...xs) => xs.filter(Boolean).flatMap((x) => x.split(' | ')).sort().join(' | ');
const SAME = is(YB, L, B, W);

// From QA, living through whole days as different people.
const DINNER = ['3 rotis and dal for dinner'];
const D = (items) => `Dinner ${items}`;
/** [conversation, what's logged at the end, the last reply]. ">" separates messages. */
const TALKS = [
  // Remarks, plans, questions and other people's food change nothing.
  ...['I didn’t like lunch', 'I love eggs', 'eggs are good for protein', 'my wife had 2 eggs', 'my son ate 3 rotis for lunch', 'I cooked 4 eggs for my kids', 'I almost ate a pizza', 'i want to eat 2 rotis', 'i will have 2 eggs for dinner', 'I wish I had 2 eggs for lunch', 'the eggs were cold', 'lunch was great', 'it was delicious', 'no eggs at home', 'no more rotis for me', 'i skipped lunch', 'i never eat breakfast', 'i didnt have lunch', 'i forgot lunch', 'no workout today', 'rest day', 'don’t delete lunch', 'do not remove the eggs', 'i don’t want to delete everything', 'should I delete lunch?', 'how do i delete lunch', 'why did you delete lunch', 'delete', 'clear all', 'reset', 'cancel', 'no', 'wait', 'yes', 'this is wrong', 'delete my account', 'delete all my data', 'clear chat', 'i need to drink water', 'i didn’t drink any water today', 'remind me to drink water', 'i was 80 kg last year', 'i lost 2 kg', 'i hit my protein goal', 'slept 7 hours', 'walked 10000 steps', 'my knee hurts', 'woke up tired', 'can i have pizza?', 'should I eat rice or pasta?', 'what should i eat for dinner', 'how was my week', 'help', 'good night'].map((m) => [m, SAME]),
  // Deleting.
  ['remove the lunch log', is(YB, B, W)],
  ['delet lunch', is(YB, B, W)],
  ['delete brekfast', is(YB, L, W)],
  ['delete lunch and dinner', is(YB, B, W)],
  ['delete breakfast and lunch', is(YB, W)],
  ['delete everything except lunch', is(YB, L)],
  ['remove all meals except breakfast', is(YB, B, W)],
  ['clear today except the workout', is(YB, W)],
  ['delete lunch not breakfast', is(YB, B, W)],
  ['remove rotis from yesterday', is(L, B, W)],
  ['delete everything from today', YB],
  ['take out the eggs', is(YB, B, W)],
  // Amounts, more and less.
  ['add one more egg to lunch', is(YB, 'Lunch Eggs 200', B, W)],
  ['add a roti to breakfast', is(YB, L, 'Breakfast Roti 120', W)],
  ['add 2 more rotis to breakfast', is(YB, L, 'Breakfast Roti 160', W)],
  ['one less roti', is(YB, L, 'Breakfast Roti 40', W)],
  ['remove one egg from lunch', is(YB, 'Lunch Eggs 100', B, W)],
  ['it was 4 eggs', is(YB, 'Lunch Eggs 200', B, W)],
  ['lunch was chicken not eggs', is(YB, 'Lunch Chicken breast 150', B, W)],
  ['add banana to yesterday’s breakfast', is('Y Breakfast Roti 120+Banana 118', L, B, W)],
  // Moving.
  ['breakfast should be lunch', is(YB, L, 'Lunch Roti 80', W)],
  ['that lunch was actually dinner', is(YB, 'Dinner Eggs 150', B, W)],
  ['swap lunch and breakfast', is(YB, 'Breakfast Eggs 150', 'Lunch Roti 80', W)],
  ['move the rotis to lunch', is(YB, 'Lunch Eggs 150+Roti 80', W)],
  ['move my workout to yesterday', is(YB, L, B, `Y ${W}`)],
  // Sets.
  ['bench was 65kg', is(YB, L, B, 'bench 65x8 65x8')],
  ['last set was 6 reps', is(YB, L, B, 'bench 60x8 60x6')],
  ['delete the first set', is(YB, L, B, 'bench 60x8')],
  ['add 2 more sets', is(YB, L, B, 'bench 60x8 60x8 60x8 60x8')],
  ['next set 65 for 6', is(YB, L, B, 'bench 60x8 60x8 65x6')],
  ['same for squat', is(YB, L, B, 'bench 60x8 60x8, squat 60x8 60x8')],
  ['rename bench to incline bench', is(YB, L, B, 'Incline Bench Press 60x8 60x8')],
  ['delete all bench sets', is(YB, L, B)],
  // Undo, however it's said, and more than once.
  ...['undo', 'undo that', 'undo last', 'oops undo', 'no go back', 'bring it back', 'bring back lunch', 'put lunch back', 'restore lunch', 'undo lunch', 'sorry didnt mean that', 'i didn’t mean to delete that', 'cancel that'].map((u) => [`delete lunch > ${u}`, SAME]),
  ['delete lunch > delete breakfast > undo > undo > undo', SAME.replace(` | ${W}`, '')],
  ['delete lunch > no i meant breakfast', is(YB, L, W)],
  ['delete lunch > no i meant breakfast > undo', SAME],
  ['move lunch to dinner > change it back', SAME],
  ['drank 500 ml water > delete that', SAME],
  ['drank 500 ml water > make it 750', is(SAME, 'water 750')],
  ['drank 500 ml water > one more', is(SAME, 'water 1000')],
  ['drank 500 ml water > that was yesterday', is(SAME, 'Y water 500')],
  ['i weigh 74 > no 73.5', is(SAME, '73.5 kg')],
  ['i weigh 74 > delete that', SAME],
  ['i weigh 74 > actually 73.5 > undo > undo', SAME],
  // Saving by reply.
  ...['yes', 'Yes, save it', 'yes, save it!', 'ok', 'save it', 'log it', 'looks good', 'yes please'].map((y) => [`2 bananas for snack > ${y}`, is(SAME, 'Snack Banana 236')]),
  ...['cancel', 'never mind', 'dont save that', 'delete that'].map((n) => [`2 bananas for snack > ${n}`, SAME]),
  ['2 bananas for snack > another one > yes', is(SAME, 'Snack Banana 354')],
  ['2 bananas for snack > and a coffee > yes', is(SAME, 'Snack Banana 236+Black coffee 250')],
  ['2 bananas for snack > yes > undo', SAME],
  ['2 bananas for snack > yes > undo > yes', is(SAME, 'Snack Banana 236')],
  ['2 bananas for snack > make it 3 > undo > yes', is(SAME, 'Snack Banana 236')],
  ['2 bananas for snack > 3 eggs for dinner > save all', is(SAME, 'Snack Banana 236', 'Dinner Eggs 150')],
  ['2 bananas for snack > i weigh 74 > yes', is(SAME, 'Snack Banana 236', '74 kg')],
  ['bench 1x8 at 60 > next set 65 for 6 > one more > done', is(YB, L, B, 'bench 60x8 60x8 60x8 65x6 65x6')],
  // Repeating.
  ['usual breakfast > yes', is(SAME, 'Breakfast Roti 120')],
  ['copy lunch to dinner > yes', is(SAME, 'Dinner Eggs 150')],
  ['2 bananas for snack > yes > same for dinner > yes', is(SAME, 'Snack Banana 236', 'Dinner Banana 236')],
  ['same as yesterday > save all', is(SAME, 'Breakfast Roti 120')],
  // Calories with no food named.
  ['had 600 calories for dinner > yes', is(SAME, 'Dinner Quick entry 0')],
  ['lunch was 600 calories', SAME],
  // Runs, sport and mixtures.
  ['ran 5k in 28 min > actually 6 km > yes > undo', SAME],
  ['bench 1x8 at 60 then ran 5k in 28 minutes and had 2 bananas for snack > yes', is(YB, L, B, 'Snack Banana 236', 'bench 60x8 60x8 60x8, Run 0x28')],
  ['did chest today', SAME],
  // Several things at once.
  ['delete lunch and add a banana to breakfast', is(YB, 'Breakfast Roti 80+Banana 118', W)],
  ['2 eggs for dinner and 2 glasses of water > yes', is(SAME, 'Dinner Eggs 100', 'water 500')],
];
/** The same, for a day with only dinner logged: 3 rotis and dal. */
const LATER = [
  ['i only had 2 rotis', D('Roti 80+Dal 200')],
  ['dinner was 2 rotis', D('Roti 80+Dal 200')],
  ['i actually ate 4 rotis', D('Roti 160+Dal 200')],
  ['take one roti out', D('Roti 80+Dal 200')],
  ['actually rice too', D('Roti 120+Dal 200+White rice 200')],
  ['the dal was actually sambar', D('Roti 120+Sambar 150')],
  ['it wasn’t dal it was sambar', D('Roti 120+Sambar 150')],
  ['remove dal and put sambar', D('Roti 120+Sambar 150')],
  ['delete dal, had sambar', D('Roti 120+Sambar 150')],
  ['didn’t eat the dal', D('Roti 120')],
  ['i didn’t finish the dal, only half', D('Roti 120+Dal 100')],
  ['double it', D('Roti 240+Dal 400')],
  ['make it half > undo', D('Roti 120+Dal 200')],
  ['dal hata do', D('Roti 120')],
  ['which has more protein, eggs or paneer', D('Roti 120+Dal 200')],
  ['is tofu better than paneer', D('Roti 120+Dal 200')],
  ['husband had chicken curry, i just had egg curry for lunch > yes', is(D('Roti 120+Dal 200'), 'Lunch Egg curry 200')],
  ['my friend ate 3 samosas, i had 1 > cancel', D('Roti 120+Dal 200')],
  ['subah poha khaya > yes', is(D('Roti 120+Dal 200'), 'Breakfast Poha 200')],
  ['kal raat 2 roti khayi > yes', is(D('Roti 120+Dal 200'), 'Y Dinner Roti 80')],
  ['2 more glasses of water', is(D('Roti 120+Dal 200'), 'water 500')],
  ['water bottle x2', is(D('Roti 120+Dal 200'), 'water 1000')],
  ['drank 1 litre > no 750ml > delete that', D('Roti 120+Dal 200')],
  ['2 bananas for snack > drank 1 litre > delete that > yes', is(D('Roti 120+Dal 200'), 'Snack Banana 236')],
  ['2 bananas for snack > had a protein bar for lunch > yes > remove it', D('Roti 120+Dal 200')],
  ['2 bananas for snack > had 1 zorgblat > yes', D('Roti 120+Dal 200')],
  ['3 eggs for lunch > cancel that, i had 2 bananas for lunch > save all', is(D('Roti 120+Dal 200'), 'Lunch Banana 236')],
  ['bench 60 3x10 > yes > bench last set was only 8', is(D('Roti 120+Dal 200'), 'bench 60x10 60x10 60x8')],
  ['bw 74.4', is(D('Roti 120+Dal 200'), '74.4 kg')],
  ['73.8 on the scale today', is(D('Roti 120+Dal 200'), '73.8 kg')],
  ['weight yesterday was 74.1 and today 73.9', is(D('Roti 120+Dal 200'), 'Y 74.1 kg', '73.9 kg')],
];
const BASE = D('Roti 120+Dal 200');
LATER.push(
  // Round two of QA.
  ['2 bananas for lunch > can i fit 30g dark chocolate for snack > ok log it', is(BASE, 'Snack Dark chocolate 30')],
  ['protein bar for snack > yes > remove the protein bar, that was yesterday', is(BASE, 'Y Snack Protein bar 60')],
  ['oops 70.8', BASE],
  ['weighed myself 71.8 ugh > oops 70.8', is(BASE, '70.8 kg')],
  ['weight 74,5', is(BASE, '74.5 kg')],
  ['weight 74.1 after the run', is(BASE, '74.1 kg')],
  ['dinner should be 2 rotis and 150g rice', D('Roti 80+White rice 150')],
  ['glass of milk for snack > biryani for lunch > save > and raita', is(BASE, 'Lunch Chicken biryani 300+Raita 150')],
  ['500 ml water > 1.5 liters of water so far', is(BASE, 'water 1500')],
  ['10 pushups > 15 squats > 30 sec plank > save', is(BASE, 'Push-up 0x10, Bodyweight Squat 0x15, Plank 0x30')],
  ['15 squats > actually i did 20 squats > save', is(BASE, 'Bodyweight Squat 0x20')],
  ...['yes please save it', 'done save it', 'haan save karo', 'theek hai save karo', 'yse', 'save meal'].map((y) => [`2 bananas for snack > ${y}`, is(BASE, 'Snack Banana 236')]),
  ['squat 100x5 200x1 > save workout', is(BASE, 'squat 100x5 200x1')],
  ['squat 100x5 200x1 > save > last squat single was 205 not 200', is(BASE, 'squat 100x5 205x1')],
  ['rdl 140 1x8 > swap the rdl to deadlift > save', is(BASE, 'Deadlift 140x8')],
  ['delete dinner > undo > redo', ''],
  ['delete dinner > undo > redo > undo', BASE],
  ['2 bananas for snack > yes > undo > put it back', is(BASE, 'Snack Banana 236')],
  ['chai for snack > yes > galti se save ho gaya, hatao', BASE],
  ['roti 3 nahi 2 thi', D('Roti 80+Dal 200')],
  ['2.5l water > no more like 2', is(BASE, 'water 2000')],
  ['make dinner 296 calories', D('Roti 60+Dal 100')],
  ['add 20 g protein to dinner', BASE],
  ['no time for gym today', BASE],
  // Never damages the log quietly: each of these once did.
  ...['swap my rotis for something like tofu scramble maybe', 'combine my dinner and lunch into one', 'split dinner into two meals', 'change dinner to be healthier'].map((m) => [`${m} > yes`, BASE]),
  ['restore dinner', BASE], ['put dinner back', BASE], ['i didn’t mean to eat 3 rotis', BASE],
  ['make it half > delete dinner > undo > undo', BASE],
  ['pizza for lunch > cancel > undo > undo', BASE],
  ['deadlift 1x5 at 140 > that was yesterday > delete that > undo > undo > save all', is(BASE, 'Deadlift 140x5')],
  ['delete everything before dinner', BASE], ['delete the food from this morning', BASE], ['delete all but one roti', BASE],
  ['bench 1x8 at 60 > yes > delete dinner and bench', ''],
  ['bench 1x8 at 60 > yes > delete dinner > delete that', 'bench 60x8'],
  ['bench 1x8 at 60 > yes > set my protein goal to 150 > make it 160', is(BASE, 'bench 60x8')],
  ['bench 1x8 at 60 > yes > 500 ml water > same', is(BASE, 'bench 60x8', 'water 1000')],
  ['bench 1x8 at 60 > yes > 500 ml water > add 250', is(BASE, 'bench 60x8', 'water 750')],
  ['500 ml water > and 2 eggs for lunch > yes', is(BASE, 'Lunch Eggs 100', 'water 500')],
  ['2 l water > half of that', is(BASE, 'water 1000')], ['2 l water > make it half', is(BASE, 'water 1000')],
  ['1 glass water > it was 2 glasses not 1', is(BASE, 'water 500')],
  ['bench 1x8 at 60 > yes > i weigh 74 > again', is(BASE, 'bench 60x8', '74 kg')],
  ...['wait 5 min', 'actually i’m 30', 'actually 200 kcal', 'it was 5 dollars', 'wait, 10 minutes until dinner', 'the bench was 45 degrees', 'bench was 80 for my friend', 'add 2 sets of squats'].map((m) => [`bench 1x8 at 60 > yes > ${m}`, is(BASE, 'bench 60x8')]),
  ...['if I drink 2 l water will I lose weight', 'i’ll drink 1 l water later', 'rahul drank 2 l water', 'i spilled 500 ml water', 'maybe 2 l water is enough', 'my water bottle is 1 litre'].map((m) => [m, BASE]),
  ['500 ml water > water is boring', is(BASE, 'water 500')],
  ['had 1 l bottle of water', is(BASE, 'water 1000')],
  ['bench 1x8 at 60 > yes > add 5 kg to bench', is(BASE, 'bench 65x8')],
  ['bench 60 2x8 > yes > last set was 5 kg heavier', is(BASE, 'bench 60x8 65x8')],
  ['bench 60 2x8 > yes > add 2 reps to last set', is(BASE, 'bench 60x8 60x10')],
  ['change rotis to 2 and dal to 1 bowl', D('Roti 80+Dal 200')],
  ['remove 1 roti and the dal', D('Roti 80')],
  ...['i never eat dal', 'left 3 rotis at home', 'i left 2 rotis in the fridge', 'actually, the rotis were great', 'actually I hate dal', 'if I had 2 more rotis would I hit my protein', 'do eggs have protein', 'eggs or chicken', 'protein in 100g paneer', 'i stopped eating rice', 'won’t eat eggs again'].map((m) => [`${m} > ok`, BASE]),
  ['didn’t eat dal, ate rajma', D('Roti 120+Rajma masala 200')],
  // Round four of QA.
  ['bench 1x8 at 70, ran 3km in 18 min > yes > no the run was 4 km', is(BASE, 'bench 70x8, Run 0x18')],
  ['chicken sandwich for lunch > yes > it was tuna not chicken', is(BASE, 'Lunch Tuna sandwich 180')],
  ['toast with butter and jam for breakfast > yes > take the jam off breakfast, it was just butter', is(BASE, 'Breakfast Bread 35+Butter 7')],
  ['an apple as a snack > yes > delete apple and dal', D('Roti 120')],
  ['i weigh 74.4 > 20 min walk > i meant 73.4 this morning not 74.4', is(BASE, '73.4 kg')],
  ['oh dear no i did not have the dal', D('Roti 120')],
  ['fish and chips for tea > yes', is(BASE, 'Snack Fish and chips 350')],
  ['glass of water > make it 2', is(BASE, 'water 500')],
  ['500ml water > -500ml water', BASE],
  ['water 500, water 300', is(BASE, 'water 800')],
  ['2 bottles of water > undo that water, it was only one bottle', is(BASE, 'water 500')],
  ['i had seconds, so double it', D('Roti 240+Dal 400')],
  ['weight 74.5, bench 1x8 at 70 > yes', is(BASE, '74.5 kg', 'bench 70x8')],
  ['no i dont want to delete dinner', BASE],
  // Round three of QA.
  ['biryani and a coke for lunch > save > it was a diet coke', is(BASE, 'Lunch Chicken biryani 300+Diet cola 330')],
  ['cheese sandwich and apple for lunch > save > it was pasta', is(BASE, 'Lunch Cheese sandwich 120+Apple 180')],
  ['galti se 3 likha, 2 roti thi', D('Roti 80+Dal 200')],
  ['dinner was yesterday, not today', 'Y Dinner Roti 120+Dal 200'],
  ['breakfast was yesterday, not today', BASE],
  ['i left a quarter of the dal', D('Roti 120+Dal 150')],
  ['2 bananas for snack > yes > undo that > 2 eggs for lunch > save all', is(BASE, 'Lunch Eggs 100')],
  ['someone brought donuts, had one donut for snack > yes', is(BASE, 'Snack Donut 60')],
  ['a biscuit, well 2 biscuits for snack > yes', is(BASE, 'Snack Biscuits 14')],
  ['subway 6 inch turkey sandwich for lunch > yes', is(BASE, 'Lunch Sub 230')],
  ['handful of almonds for snack > yes > that was more like 15 almonds', is(BASE, 'Snack Almonds 18')],
  ['bench 60 x 10 > 80 x 8 > again > save', is(BASE, 'bench 60x10 80x8 80x8')],
  ['incline db press 30s for 10 > yes', is(BASE, 'Incline DB Press 30x10')],
  ['walked 40 min > 2 eggs for lunch, please add that > yes', is(BASE, 'Lunch Eggs 100')],
  ['water maybe 1.5 litres', is(BASE, 'water 1500')],
  ['bought a 1.5l bottle of water and drank half', is(BASE, 'water 750')],
  ['remve dal > undoo', BASE],
  ['my weight is 71.8 > sorry, I misread the scale. 70.8', is(BASE, '70.8 kg')],
  ['my weight is 71.8 > 70.8 sorry', is(BASE, '70.8 kg')],
  ['made dal tadka: 1 cup toor dal, 1 tbsp ghee, serves 4', BASE],
  ['samosa aur chai for snack > samosa nahi kachori thi > haan bhai', is(BASE, 'Snack Kachori 60+Milk tea 200')],
  ['5k pb 24:30 > yes', is(BASE, 'Run 0x24.5')],
  ['tredmil 20 min > yes', is(BASE, 'Treadmill 0x20')],
  ['hlf plate rice for lunch > yes', is(BASE, 'Lunch White rice 125')],
  ['lunch dal 1 bowl 2 roti > yes', is(BASE, 'Lunch Dal 200+Roti 80')],
  ['ate a lot today: pizza 3 slices for lunch > yes', is(BASE, 'Lunch Pizza 321')],
  ['aloo gobi ki sabzi for lunch > yes', is(BASE, 'Lunch Aloo gobi 150')],
  ['long run today, 28k planned', BASE],
  ['did jumping jacks for 5 min > yes > 20 jumping jacks > yes', is(BASE, 'Jumping Jack 0x5, Jumping Jack 0x20')],
);
const ALL = [...TALKS.map((t) => [DAY, ...t]), ...LATER.map((t) => [DINNER, ...t])];
for (const [day0, talk, want] of ALL) {
  start(day0);
  for (const m of talk.split(' > ')) send(m);
  if (log() === want) passed++;
  else failures.push(`${talk}\n  got:  ${log()}\n  want: ${want}\n  said: ${getState().chat.at(-1).text}`);
}

/** [message, the reply, whether it's offered to Claude]. */
const SAYS = [
  ['what did I eat today?', /Total 462 of/, false],
  ['how much do I have left?', /1,888 kcal/, false],
  ['can I have a banana?', /Banana 118 g is about 105 kcal.*That fits/, false],
  ['what’s my best bench?', /60 kg × 8/, false],
  ['how many workouts this week', /1 workout, 2 sets/, false],
  ['average calories this week', /a day on average over 2 logged days/, false],
  ['when did I last train chest', /last trained chest today/, false],
  ['what is my goal', /2,350 kcal/, false],
  ['can i delete lunch?', /Say it directly/, false],
  ['why am i not losing weight', /Claude/, true],
  ['write me a poem', /help/, true],
  ...['i ate 1500 calories, limit is 2000', 'i went over my calorie limit by 300', 'my wife’s calorie goal is 1500', 'should my calorie goal be 1800'].map((m) => [m, /(?!target is now)./, true]),
  ['had 1 zorgblat', /don’t know/, true],
  ['increase protein goal from 140 to 160', /now 160 g/, false],
  ['how do i get more protein in a hostel', /Claude/, true],
  ['did i eat enough carbs today', /g carbs/, false],
  ['kal kya khaya tha', /roti 120 g/, false],
  ['change breakfast to 2 rotis', /changed nothing/, true],
  ['how many carbs left', /g of carbs left/, false],
  ['what can i do for legs that wont hurt my knee', /Claude|doctor/, true],
  ['thank you good night', /Good night/, false],
  ['set a goal of 8 glasses of water a day', /2,000 ml/, false],
];
for (const [m, reply, claude] of SAYS) {
  start(DAY);
  const [last] = send(m).slice(-1);
  if (reply.test(last.text) && !!last.claude === claude) passed++;
  else failures.push(`${m}\n  said: ${last.text}\n  claude: ${!!last.claude}, want ${claude}`);
}

// What goes to Claude carries what it leans on, and nothing else.
const { handoff } = lib('lib/handoff.js');
for (const [got, want] of [
  [handoff('why am i tired', 'had 2 eggs'), 'Using my Pulse data: why am i tired'],
  [handoff('make it 3', 'had 2 eggs'), 'Please do this in Pulse: “make it 3”. Just before that, I told Pulse’s Coach: “had 2 eggs”. Today’s entries may be part of it, so look them up first.'],
  [handoff('swap my lunch rice for quinoa', 'hi'), 'Please do this in Pulse: “swap my lunch rice for quinoa”. Today’s entries may be part of it, so look them up first.'],
]) {
  if (got === want) passed++;
  else failures.push(`handoff\n  got:  ${got}\n  want: ${want}`);
}

if (failures.length) {
  console.error(`${failures.join('\n')}\n\nchat: ${failures.length} failed, ${passed} passed`);
  process.exit(1);
}
console.log(`chat: ${passed} checks passed`);
process.exit(0);
