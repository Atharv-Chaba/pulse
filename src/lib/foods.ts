// Small built-in food table (per 100 g) used by the offline parser and photo demo.
// Values are typical USDA-style averages; the backend will use a full food database.
export type FoodInfo = {
  name: string;
  aliases: string[];
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
  /** Grams in one default unit ("1 egg", "1 slice"). */
  unitGrams: number;
  /** Extra named units, e.g. { slice: 50, cup: 160 }. */
  units?: Record<string, number>;
};

export const FOODS: FoodInfo[] = [
  { name: 'Eggs', aliases: ['egg', 'eggs', 'scrambled eggs', 'omelette', 'omelet'], kcal: 148, protein: 12.6, carbs: 0.7, fat: 10, unitGrams: 50 },
  { name: 'Sourdough', aliases: ['sourdough', 'sourdough toast'], kcal: 260, protein: 10, carbs: 51, fat: 2.4, unitGrams: 50, units: { slice: 50, slices: 50 } },
  { name: 'Bread', aliases: ['bread', 'toast', 'slice of bread'], kcal: 265, protein: 9, carbs: 49, fat: 3.2, unitGrams: 35, units: { slice: 35, slices: 35 } },
  { name: 'Oat latte', aliases: ['oat latte', 'oat milk latte'], kcal: 43, protein: 0.9, carbs: 5.7, fat: 1.9, unitGrams: 350 },
  { name: 'Latte', aliases: ['latte', 'cappuccino', 'flat white'], kcal: 54, protein: 3, carbs: 4.5, fat: 2.8, unitGrams: 350 },
  { name: 'Black coffee', aliases: ['black coffee', 'americano', 'espresso', 'coffee'], kcal: 2, protein: 0.3, carbs: 0, fat: 0, unitGrams: 250 },
  { name: 'Chicken breast', aliases: ['chicken breast', 'grilled chicken', 'chicken'], kcal: 165, protein: 31, carbs: 0, fat: 3.6, unitGrams: 150 },
  { name: 'Chicken curry', aliases: ['chicken curry', 'butter chicken'], kcal: 150, protein: 13, carbs: 5, fat: 9, unitGrams: 250, units: { bowl: 250 } },
  { name: 'White rice', aliases: ['rice', 'white rice', 'basmati'], kcal: 130, protein: 2.7, carbs: 28, fat: 0.3, unitGrams: 200, units: { cup: 160, cups: 160, bowl: 200 } },
  { name: 'Broccoli', aliases: ['broccoli', 'greens', 'veggies', 'vegetables'], kcal: 35, protein: 2.4, carbs: 7.2, fat: 0.4, unitGrams: 80 },
  { name: 'Salmon', aliases: ['salmon'], kcal: 208, protein: 20, carbs: 0, fat: 13, unitGrams: 150 },
  { name: 'Banana', aliases: ['banana', 'bananas'], kcal: 89, protein: 1.1, carbs: 23, fat: 0.3, unitGrams: 118 },
  { name: 'Apple', aliases: ['apple', 'apples'], kcal: 52, protein: 0.3, carbs: 14, fat: 0.2, unitGrams: 180 },
  { name: 'Almonds', aliases: ['almonds', 'almond'], kcal: 579, protein: 21, carbs: 22, fat: 50, unitGrams: 28, units: { handful: 28 } },
  { name: 'Greek yogurt', aliases: ['greek yogurt', 'greek yoghurt', 'yogurt', 'yoghurt', 'curd', 'dahi'], kcal: 73, protein: 10, carbs: 3.9, fat: 2, unitGrams: 200, units: { cup: 200, bowl: 200 } },
  { name: 'Whey protein', aliases: ['whey', 'protein shake', 'shake', 'protein'], kcal: 400, protein: 80, carbs: 8, fat: 6, unitGrams: 30, units: { scoop: 30, scoops: 30 } },
  { name: 'Oats', aliases: ['oats', 'oatmeal', 'porridge'], kcal: 389, protein: 17, carbs: 66, fat: 7, unitGrams: 40, units: { cup: 80, bowl: 40 } },
  { name: 'Milk', aliases: ['milk'], kcal: 61, protein: 3.2, carbs: 4.8, fat: 3.3, unitGrams: 250, units: { glass: 250, cup: 250 } },
  { name: 'Pasta', aliases: ['pasta', 'spaghetti', 'penne'], kcal: 158, protein: 5.8, carbs: 31, fat: 0.9, unitGrams: 220, units: { bowl: 220, plate: 300 } },
  { name: 'Peanut butter', aliases: ['peanut butter', 'pb'], kcal: 588, protein: 25, carbs: 20, fat: 50, unitGrams: 16, units: { tbsp: 16, spoon: 16 } },
  { name: 'Avocado', aliases: ['avocado', 'avo'], kcal: 160, protein: 2, carbs: 8.5, fat: 14.7, unitGrams: 75 },
  { name: 'Protein bar', aliases: ['protein bar', 'bar'], kcal: 360, protein: 33, carbs: 38, fat: 11, unitGrams: 60 },
  { name: 'Pizza', aliases: ['pizza'], kcal: 266, protein: 11, carbs: 33, fat: 10, unitGrams: 107, units: { slice: 107, slices: 107 } },
  { name: 'Burger', aliases: ['burger', 'cheeseburger'], kcal: 254, protein: 13, carbs: 24, fat: 12, unitGrams: 220 },
  { name: 'Dal', aliases: ['dal', 'daal', 'lentils'], kcal: 116, protein: 9, carbs: 20, fat: 0.4, unitGrams: 200, units: { bowl: 200, katori: 150 } },
  { name: 'Roti', aliases: ['roti', 'rotis', 'chapati', 'chapatis', 'phulka'], kcal: 300, protein: 9, carbs: 46, fat: 9, unitGrams: 40 },
  { name: 'Paneer', aliases: ['paneer'], kcal: 265, protein: 18, carbs: 1.2, fat: 20, unitGrams: 100 },
  { name: 'Cooking oil', aliases: ['oil', 'olive oil', 'ghee', 'butter'], kcal: 884, protein: 0, carbs: 0, fat: 100, unitGrams: 14, units: { tbsp: 14, tsp: 5 } },
];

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
