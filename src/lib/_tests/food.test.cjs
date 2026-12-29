/* global __dirname */
// What Coach makes of food as people type it, and whether the food table adds up.
// Run with: npm run test:app (it compiles lib/ and the store first).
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

const { FOODS, findFoods, singulars } = lib('lib/foods.js');
const { parseLog, foodsIn } = lib('lib/parse.js');
const { meant } = lib('lib/parse-food.js');
const { replyTo } = lib('lib/coach.js');
const { actions, getState } = lib('store/index.js');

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

// ---- The table -----------------------------------------------------------------------

/** Most of these calories are alcohol, which protein, carbs and fat don't show. */
const ALCOHOL = new Set(['Beer', 'Strong beer', 'Wine', 'Whisky', 'Rum', 'Vodka', 'Gin', 'Brandy', 'Tequila', 'Gin and tonic', 'Cocktail', 'Margarita', 'Champagne', 'Cider']);
const owners = new Map();
for (const f of FOODS) {
  const macros = 4 * f.protein + 4 * f.carbs + 9 * f.fat;
  if (ALCOHOL.has(f.name)) check(`${f.name} has alcohol`, f.kcal > macros && f.kcal <= 300, true);
  // Fibre gives about half the energy of other carbs, so the macros may run a little high.
  else check(`${f.name}: ${f.kcal} kcal, ${macros.toFixed(0)} from macros`, Math.abs(macros - f.kcal) <= Math.max(0.15 * f.kcal, 7), true);
  check(`${f.name} fits in 100 g`, f.protein + f.carbs + f.fat <= 103 && f.unitGrams > 0 && f.unitGrams <= 700, true);
  check(`${f.name} serving`, (f.kcal * f.unitGrams) / 100 <= 1100 && (!f.piece || f.piece <= f.unitGrams * 2), true);
  check(`${f.name} finds itself`, findFoods(f.aliases[0])[0]?.of.name, f.name);
  for (const alias of f.aliases) {
    const key = alias.toLowerCase().replace(/-/g, ' ').split(' ').map((w) => singulars(w).at(-1)).join(' ');
    check(`“${alias}” is one food`, owners.get(key) ?? f.name, f.name);
    owners.set(key, f.name);
  }
}
check('a few hundred foods', FOODS.length >= 400, true);

// ---- Messages ------------------------------------------------------------------------

const foods = (items) => items.map((i) => `${i.name} ${i.grams}`).join(', ');
const spoken = (p) => [...p.notes, ...p.unknown.map((u) => `unknown: ${u}`)].join(' ');

// [typed, foods, what the reply must mention (nothing if left out)]
const FOOD = [
  // Indian breakfasts
  ['had 2 idlis and sambar for breakfast', 'Idli 80, Sambar 150'],
  ['2 idli sambhar', 'Idli 80, Sambar 150'],
  ['idli sambar', 'Idli 80, Sambar 150', /didn’t say how much idli, so I counted 2/],
  ['an idli', 'Idli 40'],
  ['masala dosa', 'Masala dosa 180'],
  ['2 plain dosa and chutney', 'Dosa 200, Coconut chutney 30'],
  ['rava dosa', 'Rava dosa 120'],
  ['1 plate poha', 'Poha 250'],
  ['ate poha this morning', 'Poha 200'],
  ['upma for bfast', 'Upma 200'],
  ['aloo paratha 2', 'Aloo paratha 240'],
  ['2 gobi parathas with curd', 'Gobi paratha 240, Yogurt 200'],
  ['paneer paratha', 'Paneer paratha 120'],
  ['methi thepla 2', 'Thepla 90'],
  ['dhokla 4 pcs', 'Dhokla 120'],
  ['3 idli 2 vada sambar chutney', 'Idli 120, Medu vada 90, Sambar 150, Coconut chutney 30'],
  ['khakhra', 'Khakhra 15'],
  ['besan chilla 2', 'Besan chilla 140'],
  // Mains
  ['1 katori dal 2 roti sabzi', 'Dal 150, Roti 80, Mixed sabzi 150'],
  ['2 roti sabji', 'Roti 80, Mixed sabzi 150'],
  ['dal makhani 1 bowl', 'Dal makhani 200'],
  ['2 chapati and paneer bhurji', 'Roti 80, Paneer bhurji 150'],
  ['palak paneer with 2 naan', 'Palak paneer 200, Naan 180'],
  ['butter chicken and 1 butter naan', 'Butter chicken 250, Butter naan 100'],
  ['kadhai paneer half katori', 'Kadai paneer 75'],
  ['bhindi and 3 roti', 'Bhindi masala 150, Roti 120'],
  ['okra 100g', 'Bhindi masala 100'],
  ['aloo gobi 1 katori', 'Aloo gobi 150'],
  ['mixed veg', 'Mixed veg 150'],
  ['mutton curry 200g', 'Mutton curry 200'],
  ['egg curry and 2 rice', 'Egg curry 200, White rice 400'],
  ['egg bhurji 3 eggs', 'Egg bhurji 165'],
  ['soya chunks 50g', 'Soya chunks 50'],
  ['rajma', 'Rajma masala 200'],
  ['chole', 'Chole 200'],
  ['veg biriyani', 'Veg biryani 300'],
  ['mutton biryani half plate', 'Mutton biryani 175'],
  ['1 bowl khichdi', 'Khichdi 250'],
  // Typed as one phrase
  ['dal chawal for lunch', 'Dal chawal 350'],
  ['rajma chawal', 'Rajma chawal 350'],
  ['one plate chole chawal', 'Chole chawal 350'],
  ['chole bhature', 'Chole bhature 350'],
  ['curd rice', 'Curd rice 250'],
  ['fish curry rice', 'Fish curry 200, White rice 200'],
  ['bread butter 2 slices', 'Bread and butter 84'],
  ['bread and butter', 'Bread and butter 42'],
  ['bread and butter chicken', 'Bread 35, Butter chicken 250'],
  ['fish and chips', 'Fish and chips 350'],
  ['ham and cheese sandwich', 'Ham sandwich 150'],
  ['roti sabji dal chawal', 'Roti 40, Mixed sabzi 150, Dal chawal 350'],
  ['roti 2, dal 1 bowl, rice 1 cup, curd', 'Roti 80, Dal 200, White rice 160, Yogurt 200'],
  ['2 roti/dal/rice', 'Roti 80, Dal 200, White rice 200'],
  ['oats 50g milk 200ml whey 1 scoop', 'Oats 50, Milk 200, Whey protein 30'],
  // Street food, snacks and sweets
  ['2 vada pav', 'Vada pav 280'],
  ['pav bhaji', 'Pav bhaji 350'],
  ['pani puri 1 plate', 'Pani puri 120'],
  ['5 golgappe', 'Pani puri 100'],
  ['2 samosas and chai', 'Samosa 160, Milk tea 200'],
  ['kachori', 'Kachori 60'],
  ['chicken momos 6 pieces', 'Chicken momos 150'],
  ['1 packet maggi', 'Instant noodles 70'],
  ['1 chai 2 biscuits', 'Milk tea 200, Biscuits 14'],
  ['makhana', 'Makhana 25'],
  ['1 gulab jamun', 'Gulab jamun 50'],
  ['2 jalebi', 'Jalebi 60'],
  ['1 cookie', 'Cookies 30'],
  ['2 dates', 'Dates 16'],
  // Drinks
  ['cup of chai', 'Milk tea 200'],
  ['green tea', 'Tea 250'],
  ['filter coffee', 'Filter coffee 150'],
  ['glass of chaas', 'Buttermilk 250'],
  ['nimbu pani', 'Lemonade 250'],
  ['chai without sugar', 'Milk tea, no sugar 200'],
  ['2 cups masala chai no sugar', 'Milk tea, no sugar 400'],
  ['green tea without sugar', 'Tea 250'],
  ['whiskey 60ml', 'Whisky 60'],
  ['2 pegs whisky', 'Whisky 60'],
  ['1 large peg rum', 'Rum 60'],
  ['beer 650ml', 'Beer 650'],
  // Western and Chinese
  ['grilled chicken salad', 'Chicken salad 250'],
  ['chicken wrap', 'Chicken wrap 200'],
  ['grilled cheese sandwich', 'Cheese sandwich 120'],
  ['spaghetti bolognese', 'Bolognese 350'],
  ['sushi 6 pieces', 'Sushi 180'],
  ['tacos 3', 'Tacos 300'],
  ['hot and sour soup', 'Hot and sour soup 250'],
  ['hakka noodles 1 plate', 'Hakka noodles 350'],
  ['water melon', 'Watermelon 280'],
  ['raw chicken 200g', 'Raw chicken 200'],
  // What's in it
  ['sandwich with paneer and cheese', 'Bread 70, Paneer 50, Cheese 21', /sandwich as its bread plus paneer and cheese/],
  ['2 sandwiches with cheese', 'Bread 140, Cheese 42', /as its bread/],
  ['sandwich with cheese and coffee', 'Bread 70, Cheese 21, Black coffee 250', /as its bread plus cheese,/],
  ['sandwich with fries', 'Sandwich 150, French fries 117'],
  ['wrap with 100 g chicken and lettuce', 'Tortilla 60, Chicken breast 100, Lettuce 15', /as its bread/],
  ['salad with chicken', 'Green salad 150, Chicken breast 80', /usual amount of chicken breast/],
  ['burger with cheese', 'Burger 220, Cheese 21', /usual amount of cheese/],
  ['oats with milk and a banana', 'Oats 40, Milk 250, Banana 118'],
  ['omelette with 2 eggs and cheese', 'Eggs 100, Cheese 28'],
  ['egg white omelette', 'Egg whites 99', /3 egg whites/],
  ['bread omelette', 'Bread omelette 190'],
  ['thali with 3 rotis, dal, sabzi and rice', 'Roti 120, Dal 200, Mixed sabzi 150, White rice 200', /dishes you named in the thali/],
  ['veg thali', 'Veg thali 650'],
  ['2 rotis with ghee', 'Roti 80, Ghee 10'],
  // Spelling
  ['chapathi 2', 'Roti 80'],
  ['chiken breast 200gm', 'Chicken breast 200', /I read “chiken” as chicken/],
  ['bolied eggs 2', 'Eggs 100', /“bolied” as boiled/],
  ['brocoli 100g', 'Broccoli 100', /“brocoli” as broccoli/],
  ['100g panner', 'Paneer 100', /“panner” as paneer/],
  ['samossa 2', 'Samosa 160', /“samossa” as samosa/],
  ['strawbery 5', 'Strawberries 60', /“strawbery” as strawberry/],
  ['2 egg omlette', 'Eggs 100'],
  // Amounts
  ['half plate biryani', 'Chicken biryani 175'],
  ['quarter plate rice', 'White rice 63'],
  ['a quarter of a pizza', 'Pizza 214'],
  ['three quarters of a cup of rice', 'White rice 120'],
  ['a little rice', 'White rice 100', /half a usual serving/],
  ['lots of rice', 'White rice 300', /one and a half times/],
  ['2-3 rotis', 'Roti 100', /“2-3” of roti as 2.5/],
  ['2 to 3 idlis', 'Idli 100', /as 2.5/],
  ['a couple of samosas', 'Samosa 160'],
  ['one and a half parathas', 'Paratha 120'],
  ['small bowl of dal', 'Dal 150', /small bowl of dal as 0.75/],
  ['large banana', 'Banana 153', /1.3 times/],
  ['2 large eggs', 'Eggs 100'],
  ['150gm paneer', 'Paneer 150'],
  ['paneer 150gm', 'Paneer 150'],
  ['250ml milk', 'Milk 250'],
  ['rotis x2', 'Roti 80'],
  ['x2 rotis', 'Roti 80'],
  ['2eggs', 'Eggs 100'],
  ['half boiled egg', 'Eggs 50'],
  ['rotis and dal', 'Roti 80, Dal 200', /how many rotis, so I counted 2/],
  ['paneer 50', 'Paneer 50', /read “50” as 50 g/],
  ['a pizza', 'Pizza 107', /1 slice of pizza/],
  ['1 whole pizza', 'Pizza 856', /2,277 kcal of pizza, so check/],
  ['20 rotis', 'Roti 800', /check the amount/],
  ['50 rotis', '', /looks wrong/],
  // Left out or unknown
  ['moussaka and 2 eggs', 'Eggs 100', /unknown: moussaka/],
  ['mushroom croissant', '', /unknown: mushroom croissant/],
  ['xyz curry with 2 rotis', 'Roti 80', /unknown: xyz curry/],
  ['rice instead of roti', 'White rice 200'],
  ['coffee without milk', 'Black coffee 250', /“without milk”/],
  ['i went to the store and bought bread', '', /buying it isn’t eating/],
  ['ordered a chicken biryani', 'Chicken biryani 300'],
  ['2 eggs bro', 'Eggs 100'],
  ['i feel grate today', '', /./],
];
for (const [typed, want, mention] of FOOD) {
  const p = parseLog(typed);
  check(typed, foods(p.foods), want);
  check(`${typed} (exercises)`, p.exercises.length, 0);
  check(`${typed} (says)`, spoken(p), mention ?? '');
}

// Stated figures: [typed, "name grams kcal/protein/carbs/fat", what it says].
const FIGURES = [
  ['protein bar 200 kcal 20g protein', 'Protein bar 56 200/20/21/6'],
  ['protein bar with 200 kcal and 20 g protein', 'Protein bar 56 200/20/21/6'],
  ['protein bar, 200 kcal, 20g protein', 'Protein bar 56 200/20/21/6'],
  ['paneer tikka roll 450 kcal', 'Paneer roll 183 450/17/48/21'],
  ['homemade energy bites 300 kcal', 'Homemade energy bites 0 300/0/0/0'],
  ['100g moussaka 160 kcal', 'Moussaka 100 160/0/0/0'],
  ['moussaka 400 kcal, 20g protein', 'Moussaka 0 400/20/0/0'],
  ['moussaka calories 400 protein 20 carbs 30 fat 10', 'Moussaka 0 400/20/30/10'],
  ['moussaka protein 20g carbs 30g fat 10g', 'Moussaka 0 290/20/30/10', /worked out the calories/],
  ['moussaka 20g protein', 'Moussaka 0 0/20/0/0', /didn’t give calories/],
  ['2 moussaka 300 kcal each', 'Moussaka 0 600/0/0/0'],
  ['2 moussaka 300 kcal', 'Moussaka 0 300/0/0/0', /total for 2/],
  ['moussaka 100 kcal 80g protein', 'Moussaka 0 100/80/0/0', /may be off/],
  ['mushroom burger 500 kcal', 'Mushroom burger 0 500/0/0/0'],
  ['2 rotis 100 kcal each', 'Roti 80 200/7/37/7'],
  ['1 scoop whey 24g protein', 'Whey protein 30 120/24/2/2'],
  ['paneer 100g 800 kcal', 'Paneer 100 800/18/1/20', /usually about 265 kcal/],
  ['granola 450 kcal per 100g 50g', 'Granola 50 225/5/32/9'],
  ['2 eggs and toast, 300 kcal', 'Eggs 100 148/13/1/10, Bread 35 93/3/17/1', /couldn’t tell which food/],
  ['moussaka 9000 kcal', '', /looks wrong/],
  ['burned 300 kcal', '', /unknown/],
  ['450 kcal', '', /unknown/],
];
for (const [typed, want, mention] of FIGURES) {
  const p = parseLog(typed);
  check(typed, p.foods.map((i) => `${i.name} ${i.grams} ${i.kcal}/${i.protein}/${i.carbs}/${i.fat}`).join(', '), want);
  check(`${typed} (says)`, spoken(p), mention ?? '');
}

// Everyday messages: what was eaten counts, not what was cooked or ordered, and each meal is
// its own card: [typed, "meal time: foods; next meal"].
const EVERYDAY = [
  ['cooked 500g rice, i ate 150g', 'White rice 150'],
  ['made khichdi for 4 people, i ate one bowl', 'Khichdi 250'],
  ['we shared a large pizza, i ate 3 slices', 'Pizza 321'],
  ['ordered 2 burgers but ate only one', 'Burger 220'],
  ['boiled 6 eggs, ate 3', 'Eggs 150'],
  ['chicken biryani 1 plate, ate half', 'Chicken biryani 175'],
  ['finished the leftover fries, maybe 10', 'French fries 60'],
  ['i didnt finish the rice, only half', 'White rice 100'],
  ['9am idli, 1pm thali, 5pm chai, 9pm roti sabzi', 'Breakfast 09:00: Idli 80; Lunch 13:00: Veg thali 650; Snack 17:00: Milk tea 200; Dinner 21:00: Roti 40, Mixed sabzi 150'],
  ['morning 2 eggs, afternoon rice and fish, night 2 rotis', 'Breakfast: Eggs 100; Lunch: White rice 200, White fish 150; Dinner: Roti 80'],
  ['breakfast 2 dosas, lunch biryani, evening chai with 2 samosas, dinner 2 rotis', 'Breakfast: Dosa 200; Lunch: Chicken biryani 300; Snack: Milk tea 200, Samosa 160; Dinner: Roti 80'],
  ['fish oil', 'Fish oil 1'],
  ['1 fish oil capsule', 'Fish oil 1'],
  ['had 1 scoop vanilla ice cream anyway', 'Ice cream 65'],
  ['coffee black', 'Black coffee 250'],
  ['tuna wrap', 'Tuna wrap 200'],
  ['lunch at a restaurant, 900 cals', 'Lunch: Quick entry 0'],
  ['khaya 2 roti', 'Roti 80'],
  ['khayi 2 roti', 'Roti 80'],
  ['post gym shake with 2 scoops whey and a banana', 'Whey protein 60, Banana 118'],
  ['diwali sweets: 2 kaju katli, 1 gulab jamun and some namkeen', 'Kaju katli 40, Gulab jamun 50, Namkeen 30'],
  ['mess food today: rice, sambar, poriyal and curd', 'White rice 200, Sambar 150, Mixed sabzi 150, Yogurt 200'],
  ["ate mom's rajma chawal", 'Rajma chawal 350'],
  ['free pizza at office, had 4 slices', 'Pizza 428'],
  ['skipped breakfast, just had chai', 'Milk tea 200'],
  ['only coffee till noon', 'Black coffee 250'],
  ['had nothing but an apple', 'Apple 180'],
  ['2 beers and peanuts with friends', 'Beer 660, Peanuts 28'],
  ['smoothie with banana, oats and peanut butter', 'Banana 118, Oats 40, Peanut butter 16'],
  ['3 egg cheese omelette', 'Cheese 28, Eggs 150'],
  ['3 egg masala omelette', 'Eggs 150'],
  ['chicken curry (2 pieces) with 3 chapatis', 'Chicken curry 150, Roti 120'],
  ['kfc bucket shared with 3 friends', 'Fried chicken 200'],
  ['shared a large pizza', 'Pizza 450'],
  ['shared a pizza', 'Pizza 107'],
  ['subway 6 inch chicken sub', 'Chicken sub 240'],
  ['subway', 'Sub 230'],
  ['green tea twice', 'Tea 500'],
  ['onam sadhya', 'Veg thali 650'],
  ['bought 2 samosas and ate them', 'Samosa 160'],
  ['bought a pizza, had 2 slices', 'Pizza 214'],
  ['opened a bag of chips, ate a few', 'Potato chips 6'],
  ['a bag of chips', 'Potato chips 50'],
  ['navratri fast: sabudana khichdi and a banana', 'Sabudana khichdi 200, Banana 118'],
  ['iftar: 3 dates, fruit salad, 2 pakoras and sherbet', 'Dates 24, Fruit salad 200, Pakora 40, Aam panna 250'],
  ['breakfast: idli, lunch: rice and dal', 'Breakfast: Idli 80; Lunch: White rice 200, Dal 200'],
  ['cooked 500g rice for dinner, i ate 150g', 'Dinner: White rice 150'],
  ['bench 3x8 60, only 2 sets', ''],
  ['squat 5x5 100 and then ate 3 eggs', 'Eggs 150'],
  ['ordered butter chicken with 3 naan, had only 1', 'Butter chicken 250, Naan 90'],
  ['office canteen lunch - 2 roti, dal, sabzi, rice and buttermilk', 'Lunch: Roti 80, Dal 200, Mixed sabzi 150, White rice 200, Buttermilk 250'],
  ['had maggi at 11pm in the hostel', 'Dinner 23:00: Instant noodles 70'],
  ['grandma made 3 puran polis for me, had all with ghee', 'Puran poli 240, Ghee 14'],
  ['pre workout banana and black coffee', 'Banana 118, Black coffee 250'],
  ["colleague's birthday so had a slice of cake and 2 samosas", 'Cake 80, Samosa 160'],
  ['4 pieces of soan papdi', 'Soan papdi 100'],
  ['wedding buffet - paneer tikka, dal makhani, 2 butter naan and gulab jamun', 'Paneer tikka 150, Dal makhani 200, Butter naan 200, Gulab jamun 50'],
  ['airport coffee and a croissant', 'Black coffee 250, Croissant 57'],
  ['on the train: 2 cutlets and tea', 'Veg cutlet 120, Milk tea 200'],
  ['flight meal was chicken biryani and a coke', 'Chicken biryani 300, Cola 330'],
  ['breakfast at 8:30am 2 eggs and toast', 'Breakfast 08:30: Eggs 100, Bread 35'],
  ['lunch 1:30 pm chicken curry with rice', 'Lunch 13:30: Chicken curry 250, White rice 200'],
  ['dinner around 9pm 3 rotis with paneer', 'Dinner 21:00: Roti 120, Paneer 100'],
  ['3 eggs at 8am and chai at 10:30am', 'Breakfast 08:00: Eggs 150; Breakfast 10:30: Milk tea 200'],
  ['snacked on some chips and coke', 'Potato chips 30, Cola 330'],
  ['3 pegs of rum with coke', 'Rum 90, Cola 330'],
  ['half a plate of momos with chutney', 'Veg momos 75, Coconut chutney 30'],
  ['one bowl oats with almonds and honey', 'Oats 40, Almonds 28, Honey 21'],
  ['protein shake with 300ml milk', 'Whey protein 30, Milk 300'],
  ['1 scoop whey in water', 'Whey protein 30'],
  ['200 gm curd with 1 tbsp honey', 'Yogurt 200, Honey 21'],
  ['100 g chicken breast, 1 cup rice, 1/2 avocado', 'Chicken breast 100, White rice 160, Avocado 75'],
  ['6 egg whites and 1 whole egg', 'Egg whites 198, Eggs 50'],
  ['4 egg whites 2 whole eggs', 'Egg whites 132, Eggs 100'],
  ['4 boiled eggs without yolk', 'Eggs 200'],
  ['2 brown bread toast with 2 eggs omelette', 'Bread 70, Eggs 100'],
  ['2 piece chicken and rice', 'Chicken breast 120, White rice 200'],
  ['split a large pizza with my wife', 'Pizza 450'],
  ["domino's medium pizza, ate half", 'Pizza 325'],
  ['dominos pizza 4 slices', 'Pizza 428'],
  ['mcdonalds burger with medium fries and a coke', 'Burger 220, French fries 117, Cola 330'],
  ['starbucks cold coffee', 'Cold coffee 300'],
  ['ate out at a dhaba: dal fry, 2 tandoori roti, lassi', 'Dal tadka 200, Tandoori roti 120, Lassi 250'],
  ["friend's place dinner, about 800 kcal", 'Dinner: Quick entry 0'],
  ['hotel breakfast 700 kcal', 'Breakfast: Quick entry 0'],
  ['fruits and milk for dinner because fasting', 'Dinner: Fruit salad 200, Milk 250'],
  ['holi thandai 1 glass', 'Thandai 250'],
  ['pongal and vada for breakfast', 'Breakfast: Pongal 200, Medu vada 90'],
  ['corn on the cob at the beach', 'Sweet corn 100'],
  ['two cups of filter coffee today', 'Filter coffee 300'],
  ['black coffee x3', 'Black coffee 750'],
  ['one more roti', 'Roti 40'],
  ['just a light salad for dinner', 'Dinner: Green salad 150'],
  ['cheat meal: burger, fries and milkshake', 'Burger 220, French fries 117, Milkshake 300'],
  ['i had 2 dosas and then later 1 vada', 'Dosa 200, Medu vada 45'],
  ['idli (3) with sambar', 'Idli 120, Sambar 150'],
  ['rice - 200g, chicken - 150g', 'White rice 200, Chicken breast 150'],
  ['paneer 200 grams & 4 rotis', 'Paneer 200, Roti 160'],
  ['1 medium bowl of dal', 'Dal 200'],
  ['1 big glass of lassi', 'Lassi 325'],
  ['small packet of lays', 'Potato chips 38'],
  ['a bar of dairy milk', 'Chocolate 45'],
  ['1 multivitamin and 1 omega 3', 'Vitamins 1, Fish oil 1'],
  ['5g creatine and 1 scoop whey', 'Creatine 5, Whey protein 30'],
  ['vitamin d3 60000 iu', 'Vitamins 1'],
  ['fish oil 1000mg 2 capsules', 'Fish oil 2'],
  ['electral 1 packet', 'ORS 1000'],
  ['jeera rice with dal tadka from swiggy', 'Jeera rice 200, Dal tadka 200'],
  ['chapati 3 nos, sabzi 1 vati', 'Roti 120, Mixed sabzi 150'],
  ['made 5 parathas, ate 2 with curd', 'Paratha 160, Yogurt 200'],
  ['cooked chicken 1kg, had around 250g', 'Chicken breast 250'],
  ['ordered fried rice and manchurian, ate half', 'Veg fried rice 150, Gobi manchurian 100'],
  ['got 6 momos, finished 4', 'Veg momos 100'],
  ['ate 2 of the 5 rotis', 'Roti 80'],
  ['evening snack: roasted chana and chai', 'Snack: Roasted chana 30, Milk tea 200'],
  ['midnight snack ice cream', 'Snack 00:00: Ice cream 100'],
  ['morning run 5k then 2 bananas', 'Banana 236'],
  ['gym chest day bench 3x8 60, then protein shake', 'Whey protein 30'],
  ['walked 30 min in the evening, dinner was soup', 'Dinner: Vegetable soup 250'],
  ['evening 2 samosas', 'Snack: Samosa 160'],
  ['poha 9 am', 'Breakfast 09:00: Poha 200'],
  ['tea and toast at 7', 'Milk tea 200, Bread 35'],
];
for (const [typed, want] of EVERYDAY) {
  const { meals } = parseLog(typed);
  check(typed, meals.map((m) => `${m.slot || m.time ? `${m.slot ?? ''}${m.time ? ` ${m.time}` : ''}: ` : ''}${foods(m.items)}`).join('; '), want);
}
check('a time decides the meal', parseLog('poha 9 am').notes.join(), /under breakfast, from “9 am”/);
check('a shared bucket', parseLog('kfc bucket shared with 3 friends').notes.join(), /1 of 4/);
check('calories eaten out', parseLog('lunch at a restaurant, 900 cals').foods.map((i) => [i.name, i.kcal]), [['Quick entry', 900]]);
for (const typed of ['khaya 2 roti', 'khayi 2 roti', '2 roti khaye']) check(typed, [foods(parseLog(typed).foods), parseLog(typed).notes], ['Roti 80', []]);

// Food and training in one message.
const both = parseLog('2 rotis and dal then bench 3x8 at 60');
check('food then sets', [foods(both.foods), both.exercises.map((e) => `${e.name} ${e.sets.length}`)], ['Roti 80, Dal 200', ['Barbell Bench Press 3']]);
check('named to leave out', foods(foodsIn('without the apple')), 'Apple 180');

// Ordinary words are never read as food, and close slips are.
for (const w of 'grape bread water money break great friend steal beach sample peace party paste plan curious salary carry teach waist board bench squat plank ample based bothered bacteria apply maria creative channel status milestone complaint'.split(' ')) check(`“${w}” stays`, meant(w), null);
for (const [typed, word] of [['chiken', 'chicken'], ['panner', 'paneer'], ['brocolli', 'broccoli'], ['yogrut', 'yogurt'], ['sandwhich', 'sandwich'], ['bananna', 'banana'], ['biscut', 'biscuit'], ['avacado', 'avocado']]) check(`“${typed}”`, meant(typed), word);

// Nothing eaten, nothing logged.
for (const typed of ['can I have pizza?', 'should I eat 2 samosas?', 'I skipped lunch', 'no eggs at home', 'I want to eat 2 rotis', 'I will have biryani for dinner', 'I cooked 4 eggs for my kids', 'my wife had 2 eggs', 'I love gulab jamun', "I didn't eat the samosa", 'is paneer good for protein?', 'how many calories in a vada pav?', 'no more chai for me']) {
  actions.clearSampleData();
  const cards = replyTo(typed).filter((m) => m.card).length;
  check(`${typed} (logs nothing)`, [cards, getState().meals.length], [0, 0]);
}

if (failures.length) {
  console.error(`${failures.join('\n')}\n\n${failures.length} failed, ${passed} passed`);
  process.exit(1);
}
console.log(`food: ${passed} checks passed (${FOODS.length} foods, ${FOOD.length + FIGURES.length + EVERYDAY.length} messages)`);
process.exit(0);
