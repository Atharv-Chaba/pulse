// Small built-in food table (per 100 g) used by the text logger and the demo.
// Values are typical USDA-style averages.
export type FoodInfo = {
  name: string;
  aliases: string[];
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
  /** Grams in one default unit ("1 egg", "1 slice"), or a usual portion. */
  unitGrams: number;
  /** Grams of a single one, for foods eaten by the handful ("10 almonds"). */
  piece?: number;
  /** Grams in named units, singular, e.g. { slice: 50, cup: 160 }. "whole" is what "half a pizza" is half of. */
  units?: Record<string, number>;
};

export const FOODS: FoodInfo[] = [
  { name: 'Eggs', aliases: ['egg', 'scrambled egg', 'boiled egg', 'omelette', 'omelet', 'omlette', 'omlet', 'omelete'], kcal: 148, protein: 12.6, carbs: 0.7, fat: 10, unitGrams: 50 },
  { name: 'Egg whites', aliases: ['egg white'], kcal: 52, protein: 10.9, carbs: 0.7, fat: 0.2, unitGrams: 33, units: { cup: 243 } },
  { name: 'Sourdough', aliases: ['sourdough', 'sourdough toast', 'sourdough bread'], kcal: 260, protein: 10, carbs: 51, fat: 2.4, unitGrams: 50, units: { slice: 50 } },
  { name: 'Bread', aliases: ['bread', 'toast', 'slice of bread', 'bread toast', 'white bread', 'brown bread'], kcal: 265, protein: 9, carbs: 49, fat: 3.2, unitGrams: 35, units: { slice: 35 } },
  { name: 'Bagel', aliases: ['bagel'], kcal: 257, protein: 10, carbs: 50, fat: 1.7, unitGrams: 100 },
  { name: 'Oat latte', aliases: ['oat latte', 'oat milk latte'], kcal: 43, protein: 0.9, carbs: 5.7, fat: 1.9, unitGrams: 350 },
  { name: 'Latte', aliases: ['latte', 'cappuccino', 'flat white', 'milk coffee', 'coffee with milk'], kcal: 54, protein: 3, carbs: 4.5, fat: 2.8, unitGrams: 350 },
  { name: 'Black coffee', aliases: ['black coffee', 'americano', 'espresso', 'coffee'], kcal: 2, protein: 0.3, carbs: 0, fat: 0, unitGrams: 250, units: { cup: 250, mug: 300, shot: 30 } },
  { name: 'Tea', aliases: ['tea', 'black tea', 'green tea'], kcal: 1, protein: 0, carbs: 0.3, fat: 0, unitGrams: 250, units: { cup: 250, mug: 300 } },
  { name: 'Milk tea', aliases: ['chai', 'masala chai', 'milk tea'], kcal: 45, protein: 1.5, carbs: 6.5, fat: 1.5, unitGrams: 200, units: { cup: 200, mug: 300 } },
  { name: 'Chicken breast', aliases: ['chicken breast', 'grilled chicken', 'grilled chicken breast', 'chicken'], kcal: 165, protein: 31, carbs: 0, fat: 3.6, unitGrams: 150, units: { cup: 140, breast: 150 } },
  { name: 'Chicken thigh', aliases: ['chicken thigh'], kcal: 209, protein: 26, carbs: 0, fat: 10.9, unitGrams: 100 },
  { name: 'Chicken curry', aliases: ['chicken curry', 'butter chicken'], kcal: 150, protein: 13, carbs: 5, fat: 9, unitGrams: 250, units: { bowl: 250, cup: 240 } },
  { name: 'Chicken biryani', aliases: ['biryani', 'chicken biryani'], kcal: 165, protein: 8, carbs: 20, fat: 6, unitGrams: 300, units: { plate: 350, bowl: 300, cup: 200 } },
  { name: 'Turkey breast', aliases: ['turkey', 'turkey breast'], kcal: 135, protein: 30, carbs: 0, fat: 0.7, unitGrams: 120, units: { slice: 28 } },
  { name: 'Beef steak', aliases: ['steak', 'beef steak', 'beef', 'sirloin'], kcal: 217, protein: 26, carbs: 0, fat: 12, unitGrams: 200 },
  { name: 'Minced beef', aliases: ['ground beef', 'minced beef', 'beef mince'], kcal: 250, protein: 26, carbs: 0, fat: 15, unitGrams: 125 },
  { name: 'Pork', aliases: ['pork', 'pork chop', 'pork loin'], kcal: 231, protein: 26, carbs: 0, fat: 14, unitGrams: 150 },
  { name: 'Bacon', aliases: ['bacon'], kcal: 541, protein: 37, carbs: 1.4, fat: 42, unitGrams: 24, piece: 8, units: { slice: 8, rasher: 15, strip: 8 } },
  { name: 'White rice', aliases: ['rice', 'white rice', 'basmati', 'basmati rice'], kcal: 130, protein: 2.7, carbs: 28, fat: 0.3, unitGrams: 200, units: { cup: 160, bowl: 200, plate: 250 } },
  { name: 'Brown rice', aliases: ['brown rice'], kcal: 123, protein: 2.7, carbs: 26, fat: 1, unitGrams: 200, units: { cup: 195, bowl: 200, plate: 250 } },
  { name: 'Rice cakes', aliases: ['rice cake'], kcal: 387, protein: 8, carbs: 82, fat: 2.8, unitGrams: 9 },
  { name: 'Quinoa', aliases: ['quinoa'], kcal: 120, protein: 4.4, carbs: 21, fat: 1.9, unitGrams: 185, units: { cup: 185, bowl: 200 } },
  { name: 'Potato', aliases: ['potato', 'boiled potato', 'baked potato', 'mashed potato'], kcal: 87, protein: 1.9, carbs: 20, fat: 0.1, unitGrams: 170, units: { cup: 156 } },
  { name: 'Sweet potato', aliases: ['sweet potato'], kcal: 90, protein: 2, carbs: 21, fat: 0.2, unitGrams: 130, units: { cup: 200 } },
  { name: 'French fries', aliases: ['fries', 'french fries'], kcal: 312, protein: 3.4, carbs: 41, fat: 15, unitGrams: 117 },
  { name: 'Broccoli', aliases: ['broccoli', 'greens', 'veggies', 'vegetables', 'vegetable'], kcal: 35, protein: 2.4, carbs: 7.2, fat: 0.4, unitGrams: 80, units: { cup: 90, bowl: 150 } },
  { name: 'Spinach', aliases: ['spinach', 'palak'], kcal: 23, protein: 2.9, carbs: 3.6, fat: 0.4, unitGrams: 30, units: { cup: 30, bowl: 60 } },
  { name: 'Salmon', aliases: ['salmon'], kcal: 208, protein: 20, carbs: 0, fat: 13, unitGrams: 150, units: { fillet: 150 } },
  { name: 'Tuna', aliases: ['tuna', 'canned tuna', 'tinned tuna'], kcal: 116, protein: 26, carbs: 0, fat: 0.8, unitGrams: 100, units: { can: 110, tin: 110 } },
  { name: 'Prawns', aliases: ['prawn', 'shrimp'], kcal: 99, protein: 24, carbs: 0.2, fat: 0.3, unitGrams: 100, piece: 10 },
  { name: 'White fish', aliases: ['fish', 'cod', 'tilapia'], kcal: 105, protein: 23, carbs: 0, fat: 0.9, unitGrams: 150, units: { fillet: 150 } },
  { name: 'Tofu', aliases: ['tofu'], kcal: 144, protein: 17, carbs: 2.8, fat: 8.7, unitGrams: 100, units: { cup: 250 } },
  { name: 'Banana', aliases: ['banana'], kcal: 89, protein: 1.1, carbs: 23, fat: 0.3, unitGrams: 118 },
  { name: 'Apple', aliases: ['apple'], kcal: 52, protein: 0.3, carbs: 14, fat: 0.2, unitGrams: 180 },
  { name: 'Orange', aliases: ['orange'], kcal: 47, protein: 0.9, carbs: 12, fat: 0.1, unitGrams: 130 },
  { name: 'Orange juice', aliases: ['orange juice', 'oj', 'juice'], kcal: 45, protein: 0.7, carbs: 10, fat: 0.2, unitGrams: 250, units: { glass: 250, cup: 248 } },
  { name: 'Apple juice', aliases: ['apple juice'], kcal: 46, protein: 0.1, carbs: 11, fat: 0.1, unitGrams: 250, units: { glass: 250, cup: 248 } },
  { name: 'Mango', aliases: ['mango'], kcal: 60, protein: 0.8, carbs: 15, fat: 0.4, unitGrams: 200, units: { cup: 165 } },
  { name: 'Grapes', aliases: ['grape'], kcal: 69, protein: 0.7, carbs: 18, fat: 0.2, unitGrams: 100, piece: 5, units: { cup: 150 } },
  { name: 'Strawberries', aliases: ['strawberry', 'strawberries'], kcal: 32, protein: 0.7, carbs: 7.7, fat: 0.3, unitGrams: 100, piece: 12, units: { cup: 150 } },
  { name: 'Blueberries', aliases: ['blueberry', 'blueberries', 'berries'], kcal: 57, protein: 0.7, carbs: 14, fat: 0.3, unitGrams: 75, piece: 1.4, units: { cup: 148 } },
  { name: 'Almonds', aliases: ['almond', 'badam'], kcal: 579, protein: 21, carbs: 22, fat: 50, unitGrams: 28, piece: 1.2, units: { handful: 28, cup: 143 } },
  { name: 'Cashews', aliases: ['cashew', 'cashew nut'], kcal: 553, protein: 18, carbs: 30, fat: 44, unitGrams: 28, piece: 1.6, units: { handful: 28, cup: 137 } },
  { name: 'Walnuts', aliases: ['walnut'], kcal: 654, protein: 15, carbs: 14, fat: 65, unitGrams: 28, piece: 4, units: { handful: 28, cup: 100 } },
  { name: 'Peanuts', aliases: ['peanut'], kcal: 567, protein: 26, carbs: 16, fat: 49, unitGrams: 28, piece: 0.8, units: { handful: 28, cup: 146 } },
  { name: 'Mixed nuts', aliases: ['mixed nuts', 'nuts'], kcal: 607, protein: 20, carbs: 21, fat: 54, unitGrams: 28, piece: 1.5, units: { handful: 28, cup: 137 } },
  { name: 'Greek yogurt', aliases: ['greek yogurt', 'greek yoghurt'], kcal: 73, protein: 10, carbs: 3.9, fat: 2, unitGrams: 200, units: { cup: 200, bowl: 200, tbsp: 15 } },
  { name: 'Yogurt', aliases: ['yogurt', 'yoghurt', 'curd', 'dahi'], kcal: 61, protein: 3.5, carbs: 4.7, fat: 3.3, unitGrams: 200, units: { cup: 245, bowl: 200, tbsp: 15 } },
  { name: 'Cottage cheese', aliases: ['cottage cheese'], kcal: 98, protein: 11, carbs: 3.4, fat: 4.3, unitGrams: 113, units: { cup: 225 } },
  { name: 'Cheese', aliases: ['cheese', 'cheddar', 'mozzarella'], kcal: 403, protein: 23, carbs: 3.1, fat: 33, unitGrams: 28, units: { slice: 21, cup: 113 } },
  { name: 'Whey protein', aliases: ['whey', 'whey protein', 'whey shake', 'protein powder', 'protein shake', 'scoop of protein', 'scoop protein', 'shake'], kcal: 400, protein: 80, carbs: 8, fat: 6, unitGrams: 30, units: { scoop: 30 } },
  { name: 'Milkshake', aliases: ['milkshake', 'milk shake', 'banana shake', 'mango shake', 'chocolate shake'], kcal: 112, protein: 3.9, carbs: 18, fat: 3, unitGrams: 300, units: { glass: 300, cup: 250 } },
  { name: 'Oats', aliases: ['oats', 'oat', 'oatmeal', 'porridge'], kcal: 389, protein: 17, carbs: 66, fat: 7, unitGrams: 40, units: { cup: 80, bowl: 40, tbsp: 5 } },
  { name: 'Granola', aliases: ['granola', 'muesli'], kcal: 450, protein: 10, carbs: 64, fat: 17, unitGrams: 50, units: { cup: 110, bowl: 60 } },
  { name: 'Corn flakes', aliases: ['corn flakes', 'cornflakes', 'cereal'], kcal: 370, protein: 7, carbs: 84, fat: 0.6, unitGrams: 30, units: { cup: 28, bowl: 40 } },
  { name: 'Milk', aliases: ['milk', 'whole milk'], kcal: 61, protein: 3.2, carbs: 4.8, fat: 3.3, unitGrams: 250, units: { glass: 250, cup: 250, tbsp: 15 } },
  { name: 'Skimmed milk', aliases: ['skimmed milk', 'skim milk', 'fat free milk'], kcal: 34, protein: 3.4, carbs: 5, fat: 0.1, unitGrams: 250, units: { glass: 250, cup: 250, tbsp: 15 } },
  { name: 'Almond milk', aliases: ['almond milk', 'unsweetened almond milk'], kcal: 15, protein: 0.6, carbs: 0.3, fat: 1.2, unitGrams: 250, units: { glass: 250, cup: 240, tbsp: 15 } },
  { name: 'Oat milk', aliases: ['oat milk'], kcal: 48, protein: 0.8, carbs: 6.7, fat: 2, unitGrams: 250, units: { glass: 250, cup: 240, tbsp: 15 } },
  { name: 'Soy milk', aliases: ['soy milk', 'soya milk'], kcal: 43, protein: 3.3, carbs: 2.5, fat: 1.8, unitGrams: 250, units: { glass: 250, cup: 240, tbsp: 15 } },
  { name: 'Coconut milk', aliases: ['coconut milk'], kcal: 197, protein: 2, carbs: 2.8, fat: 21, unitGrams: 60, units: { cup: 226, tbsp: 15, can: 400 } },
  { name: 'Chocolate milk', aliases: ['chocolate milk'], kcal: 83, protein: 3.2, carbs: 10.3, fat: 3.4, unitGrams: 250, units: { glass: 250, cup: 250 } },
  { name: 'Pasta', aliases: ['pasta', 'spaghetti', 'penne', 'noodle'], kcal: 158, protein: 5.8, carbs: 31, fat: 0.9, unitGrams: 220, units: { bowl: 220, plate: 300, cup: 140 } },
  { name: 'Mac and cheese', aliases: ['mac cheese'], kcal: 164, protein: 6.4, carbs: 20, fat: 6.5, unitGrams: 200, units: { cup: 200, bowl: 250 } },
  { name: 'Peanut butter', aliases: ['peanut butter', 'pb'], kcal: 588, protein: 25, carbs: 20, fat: 50, unitGrams: 16, units: { tbsp: 16, spoon: 16, tsp: 5 } },
  { name: 'Almond butter', aliases: ['almond butter'], kcal: 614, protein: 21, carbs: 19, fat: 56, unitGrams: 16, units: { tbsp: 16, spoon: 16, tsp: 5 } },
  { name: 'Avocado', aliases: ['avocado', 'avo'], kcal: 160, protein: 2, carbs: 8.5, fat: 14.7, unitGrams: 150, units: { slice: 20, cup: 150 } },
  { name: 'Protein bar', aliases: ['protein bar'], kcal: 360, protein: 33, carbs: 38, fat: 11, unitGrams: 60 },
  { name: 'Chocolate', aliases: ['chocolate', 'chocolate bar', 'milk chocolate'], kcal: 535, protein: 7.7, carbs: 59, fat: 30, unitGrams: 45, units: { square: 7, piece: 7 } },
  { name: 'Dark chocolate', aliases: ['dark chocolate'], kcal: 598, protein: 7.8, carbs: 46, fat: 43, unitGrams: 30, units: { square: 10, piece: 10 } },
  { name: 'Pizza', aliases: ['pizza'], kcal: 266, protein: 11, carbs: 33, fat: 10, unitGrams: 107, units: { slice: 107, whole: 856 } },
  { name: 'Burger', aliases: ['burger', 'cheeseburger', 'hamburger'], kcal: 254, protein: 13, carbs: 24, fat: 12, unitGrams: 220 },
  { name: 'Dal', aliases: ['dal', 'daal', 'dhal', 'lentil'], kcal: 116, protein: 9, carbs: 20, fat: 0.4, unitGrams: 200, units: { bowl: 200, katori: 150, cup: 200 } },
  { name: 'Chickpeas', aliases: ['chickpea', 'chana', 'chole'], kcal: 164, protein: 8.9, carbs: 27, fat: 2.6, unitGrams: 160, units: { cup: 164, bowl: 200, katori: 150, can: 240 } },
  { name: 'Kidney beans', aliases: ['rajma', 'kidney beans', 'beans', 'black beans'], kcal: 127, protein: 8.7, carbs: 23, fat: 0.5, unitGrams: 170, units: { cup: 177, bowl: 200, katori: 150, can: 240 } },
  { name: 'Hummus', aliases: ['hummus'], kcal: 166, protein: 7.9, carbs: 14, fat: 9.6, unitGrams: 30, units: { tbsp: 15, cup: 246 } },
  { name: 'Roti', aliases: ['roti', 'chapati', 'chapathi', 'phulka'], kcal: 300, protein: 9, carbs: 46, fat: 9, unitGrams: 40 },
  { name: 'Naan', aliases: ['naan', 'nan bread'], kcal: 291, protein: 9.6, carbs: 50, fat: 5.7, unitGrams: 90 },
  { name: 'Paratha', aliases: ['paratha', 'parantha'], kcal: 326, protein: 6.4, carbs: 45, fat: 13, unitGrams: 80 },
  { name: 'Idli', aliases: ['idli', 'idly'], kcal: 135, protein: 4.5, carbs: 28, fat: 0.5, unitGrams: 40 },
  { name: 'Dosa', aliases: ['dosa', 'plain dosa'], kcal: 168, protein: 3.9, carbs: 29, fat: 3.7, unitGrams: 100 },
  { name: 'Paneer', aliases: ['paneer'], kcal: 265, protein: 18, carbs: 1.2, fat: 20, unitGrams: 100, units: { cup: 150, piece: 20 } },
  { name: 'Paneer butter masala', aliases: ['paneer butter masala', 'butter paneer', 'paneer makhani'], kcal: 200, protein: 8, carbs: 7, fat: 16, unitGrams: 200, units: { bowl: 200, katori: 150, cup: 240 } },
  { name: 'Butter', aliases: ['butter'], kcal: 717, protein: 0.9, carbs: 0.1, fat: 81, unitGrams: 14, units: { tbsp: 14, tsp: 5 } },
  { name: 'Cooking oil', aliases: ['oil', 'olive oil', 'coconut oil', 'ghee'], kcal: 884, protein: 0, carbs: 0, fat: 100, unitGrams: 14, units: { tbsp: 14, tsp: 5 } },
  { name: 'Sugar', aliases: ['sugar'], kcal: 387, protein: 0, carbs: 100, fat: 0, unitGrams: 4, units: { tsp: 4, tbsp: 12, cup: 200 } },
  { name: 'Honey', aliases: ['honey'], kcal: 304, protein: 0.3, carbs: 82, fat: 0, unitGrams: 21, units: { tbsp: 21, tsp: 7 } },
  { name: 'Ice cream', aliases: ['ice cream'], kcal: 207, protein: 3.5, carbs: 24, fat: 11, unitGrams: 100, units: { scoop: 65, cup: 132 } },
  { name: 'Cola', aliases: ['coke', 'cola', 'coca cola', 'pepsi', 'soda'], kcal: 42, protein: 0, carbs: 10.6, fat: 0, unitGrams: 330, units: { can: 330, bottle: 500, glass: 250 } },
  { name: 'Diet cola', aliases: ['diet coke', 'coke zero', 'diet cola', 'diet pepsi', 'pepsi max', 'diet soda'], kcal: 0.4, protein: 0, carbs: 0.1, fat: 0, unitGrams: 330, units: { can: 330, bottle: 500, glass: 250 } },
  { name: 'Beer', aliases: ['beer'], kcal: 43, protein: 0.5, carbs: 3.6, fat: 0, unitGrams: 330, units: { can: 330, bottle: 330, pint: 568 } },
  { name: 'Wine', aliases: ['wine', 'red wine', 'white wine'], kcal: 84, protein: 0.1, carbs: 2.6, fat: 0, unitGrams: 150, units: { glass: 150, bottle: 750 } },
];

export type Hit<T> = { of: T; start: number; end: number };

/**
 * Finds every alias in a lowercase text: longest first, never overlapping, in the order written.
 * A hyphen counts as a space and a plural as its singular.
 */
export function aliasFinder<T>(entries: T[], aliasesOf: (x: T) => string[]) {
  const all = entries
    .flatMap((of) => [...new Set(aliasesOf(of).map((a) => a.toLowerCase().replace(/-/g, ' ')))].map((a) => ({ of, a })))
    .sort((x, y) => y.a.length - x.a.length)
    // The character before is part of the match, because older Safari can't look behind.
    .map(({ of, a }) => ({ of, re: new RegExp(`(^|[^a-z0-9])${a.split(' ').map((w) => `${w}(?:e?s)?`).join('[\\s-]+')}(?![a-z0-9])`, 'g') }));
  return (text: string): Hit<T>[] => {
    const hits: Hit<T>[] = [];
    for (const { of, re } of all) {
      for (const m of text.matchAll(re)) {
        const start = m.index + m[1].length;
        const end = m.index + m[0].length;
        if (!hits.some((h) => start < h.end && end > h.start)) hits.push({ of, start, end });
      }
    }
    return hits.sort((x, y) => x.start - y.start);
  };
}

export const findFoods = aliasFinder(FOODS, (f) => f.aliases);

export type FoodItem = {
  name: string;
  grams: number;
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
};

export function itemFor(food: FoodInfo, grams: number): FoodItem {
  const k = grams / 100;
  return {
    name: food.name,
    grams: Math.round(grams),
    kcal: Math.round(food.kcal * k),
    protein: Math.round(food.protein * k),
    carbs: Math.round(food.carbs * k),
    fat: Math.round(food.fat * k),
  };
}

/** The same food in another amount. Foods from the table are worked out afresh, so rounding never builds up. */
export function scaleItem(base: FoodItem, grams: number): FoodItem {
  const food = findFood(base.name);
  if (food && itemFor(food, base.grams).kcal === base.kcal) return itemFor(food, grams);
  const k = base.grams ? grams / base.grams : 1;
  return { name: base.name, grams: Math.round(grams), kcal: Math.round(base.kcal * k), protein: Math.round(base.protein * k), carbs: Math.round(base.carbs * k), fat: Math.round(base.fat * k) };
}

export function findFood(name: string): FoodInfo | undefined {
  return FOODS.find((f) => f.name === name);
}

export function totals(items: FoodItem[]) {
  return items.reduce(
    (t, i) => ({
      kcal: t.kcal + i.kcal,
      protein: t.protein + i.protein,
      carbs: t.carbs + i.carbs,
      fat: t.fat + i.fat,
    }),
    { kcal: 0, protein: 0, carbs: 0, fat: 0 }
  );
}
