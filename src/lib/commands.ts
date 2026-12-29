// Requests to change something: edit, move, copy, save or delete what's logged, add water or a
// weigh-in, set a target. Everything runs on this device and says what it changed.
import { onlyAmount, setsLine } from './correct';
import { addDays, dayKey, fmtNum, fromKey, uid, clock } from './dates';
import { exerciseByName, matchExercise, unitOf } from './exercises';
import { findFood, FoodItem, scaleItem, totals, energy } from './foods';
import { dateIn, foodsIn, setsIn, slotIn, withoutDay } from './parse';
import { about, Entry, finished, foodLine, foodNames, isMeal, kcalOf, list, litres, NUM, SLOT_WORD, slotsIn, when, whose } from './say';
import { healthyKg } from './science';
import { missed, Focus, focusOf, isShelved, lastSaid, waiting } from './undo';
import { actions, dayTotals, getState, upNext, workoutOf } from '@/store';
import type { ChatCard, Meal, MealSlot, State, Workout, WorkoutExercise } from '@/store/types';

export type Done = {
  reply: string;
  /** Entries to delete together. */
  remove?: Entry[];
  /** Cards to confirm, as if they had been typed out. */
  cards?: ChatCard[];
  /** A screen to open: an entry's editor, or Train. */
  open?: { entry: string } | 'train';
  /** Words this command didn't use, to handle as usual. */
  rest?: string;
  /** Not sure what was meant, so nothing changed: offer it to Claude. */
  claude?: boolean;
};

/** "Which has more protein, eggs or paneer" asks; it changes nothing. */
const ASKS = /^(?:which|what|how|is|are|does|do|did|why|when|where|who|can|could|should|would|if|when)\b|\b(?:would|will|if|should) i\b/;
const CHANGE = '(?:change|make|set|update|edit|switch|turn|fix|correct|increase|reduce|raise|lower|bump|put)';
const card = (meal: Meal): ChatCard => ({ kind: 'meal', meal, saved: false });
const draft = (from: Meal, change: Partial<Meal>): Meal => ({ ...from, id: uid(), source: 'chat', editedAt: undefined, ...change });

/** The one meal meant, or a sentence saying why there isn't one. */
function mealFor(s: State, slot: MealSlot, date: string, named: FoodItem[] = []): Meal | string {
  const all = s.meals.filter((m) => m.date === date && m.slot === slot);
  const some = all.length > 1 && named.length ? all.filter((m) => m.items.some((i) => named.some((f) => f.name === i.name))) : all;
  if (some.length === 1) return some[0];
  const name = slot.toLowerCase();
  if (!all.length) return `There’s no ${name} logged for ${when(date)}.`;
  return `There are ${all.length} ${name} entries for ${when(date)}: ${list(all.map((m) => `${m.time} (${foodNames(m)})`))}. Name a food in the one you mean, or tap it in Fuel.`;
}

/** The latest meal on a day with this food in it, on a card or logged. */
function mealWith(s: State, name: string, date: string, slot?: MealSlot): Meal | undefined {
  return s.meals.filter((m) => m.date === date && (!slot || m.slot === slot) && m.items.some((i) => i.name === name)).sort((a, b) => a.time.localeCompare(b.time)).at(-1);
}
const waitingMeal = (s: State, name?: string) => {
  const m = waiting(s).findLast((x) => x.card!.kind === 'meal' && (!name || x.card!.meal.items.some((i) => i.name === name)));
  return m?.card?.kind === 'meal' ? { id: m.id, meal: m.card.meal, card: m.card } : undefined;
};

const now = (m: Meal) => `It’s now ${foodLine(m.items)}, about ${energy(m.items)}.`;

function saveMeal(meal: Meal, was: Meal): Done {
  if (!meal.items.length) return { reply: `That was all of your ${was.slot.toLowerCase()}, so I deleted it. Say “undo” to bring it back.`, remove: [was] };
  const same = JSON.stringify(meal.items) === JSON.stringify(was.items);
  actions.updateEntry({ ...meal, title: same ? was.title : meal.items.map((i) => i.name).join(', ') });
  const to = [meal.slot !== was.slot && meal.slot.toLowerCase(), meal.date !== was.date && when(meal.date)].filter(Boolean).join(', ');
  return { reply: `${to ? `Moved your ${was.slot.toLowerCase()} to ${to}.` : `Updated your ${was.slot.toLowerCase()}.`} ${now(meal)}` };
}
function saveDraft(id: string, meal: Meal, was: Extract<ChatCard, { kind: 'meal' }>): Done {
  if (!meal.items.length) {
    actions.dropCard(id);
    return { reply: 'That was all of it, so I dropped the card. Nothing was logged.' };
  }
  actions.amendCard(id, { ...was, meal: { ...meal, title: meal.items.map((i) => i.name).join(', ') } });
  return { reply: `Updated. ${now(meal)} Say “yes” or tap Save to log it.` };
}

/** A food in another amount: "4", "200 g", "2 cups". Null when the words aren't an amount. */
function amountOf(name: string, words: string): FoodItem | null {
  const food = findFood(name);
  words = words.replace(/\b(?:full|whole|big|small)\s+/, '');
  if (!food || !new RegExp(`^(?:about\\s+|just\\s+|only\\s+)?(?:${NUM}|an?|half)\\s*(?:x|kgs?|g|gm|grams?|oz|lbs?|ml|cups?|bowls?|katoris?|plates?|slices?|pieces?|pcs?|glass(?:es)?|tbsp|tsp|scoops?|servings?|kcals?|calories)?$`).test(words.trim())) return null;
  return foodsIn(`${words} ${food.aliases[0]}`)[0] ?? null;
}
const plus = (item: FoodItem, by: number) => (item.grams ? scaleItem(item, item.grams + by) : item);

// ---- Saving and dropping cards -------------------------------------------------------

const YES = new Set("y ya yes yep yeah yup haan ha haa sure ok okay okey k done save saved log confirm confirmed correct right perfect great good fine add alright theek thik go do".split(' '));
const ASSENT = new Set("it that this them those all both everything the my card cards please now thanks looks look that's thats is ahead workout meal food session entry entries ji hai karo kar lo also too to me for bro bhai yaar boss man dear love mate then cool nice just".split(' '));

export function confirmCards(typed: string, s: State): Done | null {
  const q = typed.replace(/[,!.]+/g, ' ').replace(/\s+/g, ' ').trim();
  // Every word is one of assent, and one of them means yes: "done save it", "haan save karo".
  const words = q.split(' ');
  const yes = words.every((w) => ASSENT.has(w) || YES.has(w)) && words.some((w) => YES.has(w));
  const no = /^(?:cancel|stop|never ?mind|forget it|forget that|scrap (?:it|that)|drop (?:it|that)|discard(?: (?:it|that))?|don't (?:save|log)(?: (?:it|that))?|dont (?:save|log)(?: (?:it|that))?|no don't|leave it|not now|delete|remove|(?:delete|remove|cancel) (?:it|that|this|the card|that card))$/.test(q);
  if (!yes && !no && !/^(?:n|no|nope|nah|wait|no wait|wait no|no no|hold on)$/.test(q)) return null;
  const all = /\b(?:all|both|everything|them)\b/.test(q);
  // "Delete that" is about the last thing done, not a card left waiting before it.
  const that = /^(?:delete|remove|cancel) (?:it|that|this)$/.test(q);
  const unsaved = s.chat.filter((m) => m.card && !m.card.saved && !isShelved(m));
  let cards = all ? unsaved : waiting(s, that);
  // Exercises told one by one are one session, so "save" means all of them.
  if (yes && cards.length && cards.every((m) => m.card!.kind === 'workout')) {
    const today = dayKey();
    cards = [...new Set([...unsaved.filter((m) => m.card!.kind === 'workout' && m.card!.workout.date === today), ...cards])];
  }
  const kind = /\b(?:workout|session)\b/.test(q) ? 'workout' : /\b(?:meal|food)\b/.test(q) ? 'meal' : null;
  if (yes && kind) cards = unsaved.filter((m) => m.card!.kind === kind);
  if (yes && !all && cards.length && missed(s)) return { reply: `I didn’t understand your last message, so I haven’t saved anything. Say “save all” to log ${list(cards.map((m) => (m.card!.kind === 'meal' ? foodNames(m.card!.meal) : 'the sets')))} on its own.` };
  if (yes) {
    if (!cards.length) return !kind && /\b(?:save|log|confirm|add)\b/.test(q) ? { reply: 'There’s nothing waiting to be saved. Tell me what you had or trained.' } : null;
    cards.forEach((m) => actions.saveCard(m.id));
    const still = unsaved.filter((m) => !cards.includes(m)).slice(-5);
    const rest = still.length ? ` Still not saved: ${list(still.map((m) => (m.card!.kind === 'meal' ? foodNames(m.card!.meal) : list(m.card!.workout.exercises.map((e) => e.name)))))}. Say “save all” to log ${still.length > 1 ? 'them' : 'it'} too.` : '';
    const t = dayTotals(getState(), dayKey());
    const meals = cards.filter((m) => m.card!.kind === 'meal');
    const names = cards.map((m) => (m.card!.kind === 'meal' ? `${m.card!.meal.slot.toLowerCase()} (${foodNames(m.card!.meal)})` : list(m.card!.workout.exercises.map((e) => e.name))));
    return { reply: `Saved ${list(names)}.${meals.length ? ` You’re at ${fmtNum(t.kcal)} of ${fmtNum(s.goals.kcal)} kcal and ${t.protein} of ${s.goals.protein} g protein today.` : ''}${rest}` };
  }
  if (no) {
    // Something already logged takes more than a bare "delete".
    if (!cards.length) return that ? null : { reply: /^(?:delete|remove)$/.test(q) ? 'What should I delete? For example “delete lunch”, “delete that” or “delete everything from today”.' : 'OK, nothing’s waiting. To take back the last change, say “undo”.' };
    cards.forEach((m) => actions.dropCard(m.id));
    return { reply: 'Dropped it. Nothing was logged.' };
  }
  return { reply: cards.length ? 'What should I change? For example “make it 3”, “that was breakfast” or “no broccoli”. Say “cancel” to drop it.' : 'OK. If I got something wrong, say “undo” to take back the last change.' };
}

/** "And a coffee", "with milk", said while a meal is waiting to be saved, joins it. */
export function joinCard(q: string, text: string, s: State): Done | null {
  if (focusOf(s) || !/^\s*(?:oh\s+)?(?:and|also|plus|with|n)\b/i.test(text) || slotIn(q) || dateIn(q) || /\b(?:had|ate|delete|remove|water)\b/.test(q)) return null;
  // The meal told last, saved or not: never an older card still waiting.
  const at = s.chat.slice(-8).some((m) => m.card?.kind === 'meal') ? latestMeal(s) : null;
  const foods = foodsIn(q.replace(/^(?:and|also|plus|with|n)\s+/, ''));
  if (!at || !foods.length || matchExercise(q)) return null;
  const items = [...at.meal.items];
  for (const f of foods) {
    const k = items.findIndex((i) => i.name === f.name);
    if (k < 0) items.push(f);
    else items[k] = plus(items[k], f.grams);
  }
  return at.pending ? saveDraft(at.pending.id, { ...at.meal, items }, at.pending.card) : saveMeal({ ...at.meal, items }, at.meal);
}

// ---- What "it" means after water or a weigh-in ------------------------------------------

export function followUp(q: string, s: State, focus: Focus): Done | null {
  if (!focus) return null;
  const drop = /^(?:delete|remove|cancel|scrap|take back)\s+(?:it|that|this)$/.test(q);
  // Short words about "it" mean the water, weigh-in or target just told, never an older entry.
  const unsure: Done | null = !foodsIn(q).length && !matchExercise(q) && !slotIn(q) && q.split(' ').length < 7 && !/\b(?:water|goal|target|protein|calories?|carbs?|fat|steps?|weigh|weight|limit|workout|everything|all)\b/.test(q) && /^(?:and|add|same|again|repeat|0\.5|half|double|it|that|make|actually|no|another|more|less|change|set|oops|sorry|wait)\b/.test(q)
    ? { reply: `I’m not sure what to change. The last thing was your ${focus.kind === 'goal' ? `${GOALS[focus.key][0]} target` : focus.kind === 'water' ? 'water' : 'weigh-in'}, so I left everything as it was.`, claude: true }
    : null;
  if (focus.kind === 'goal') {
    const to = q.match(new RegExp(`^(?:(?:no|sorry|actually|wait|oops|i meant|make it|make that|it should be|change it to|should be)\\b[\\s,]*)+(${NUM})\\s*(k|l|g|kcal|ml|steps|lit(?:er|re)s?)?$`));
    return to ? goal(`set my ${GOALS[focus.key][0]} goal to ${to[1]}${/^(?:k|l|lit)/.test(to[2] ?? '') && to[2] !== 'kcal' ? ` ${to[2]}` : ''}`, s) : unsure;
  }
  const n = q.match(new RegExp(`^(?:(?:no|nope|sorry|actually|wait|oops|i meant|make it|it was|it's|change it to|should be|more like|like|about|around|only)\\b[\\s,]*)+(${NUM})\\s*(ml|l|lit(?:er|re)s?|glass(?:es)?|cups?|bottles?|kgs?|lbs?)?(?:[\\s,]+not\\s+(?:a |an )?[\\d.]+.*)?$`));
  const day = /^(?:(?:that|it|this) (?:was|were) |(?:for|from) )?(?:yesterday|last night)$/.test(q) ? dateIn(q) : undefined;
  if (focus.kind === 'water') {
    const more = /^(?:(?:one|1|an?)\s+more|another(?: (?:one|1|glass|bottle))?|again|same|same again|(?:one|1) more (?:glass|bottle))$/.test(q);
    if (drop) { actions.addWater(-focus.ml, focus.date); return { reply: `Took off ${focus.ml} ml. You’re at ${litres(getState().waterMl[focus.date] ?? 0)} for ${when(focus.date)}.` }; }
    if (more) { actions.addWater(focus.ml, focus.date); return { reply: `Added another ${focus.ml} ml. You’re at ${litres(getState().waterMl[focus.date] ?? 0)} of ${litres(s.goals.waterMl)}.` }; }
    const extra = q.match(new RegExp(`^(?:add|plus|and)\\s+(?:another\\s+)?(${NUM})\\s*(?:ml)?$`));
    if (extra && Number(extra[1]) >= 50) return water(`add ${extra[1]} ml water`, s);
    if (/^(?:make it |only |it was |just )*(?:0\.5|half)(?: (?:of )?(?:that|it))?$/.test(q)) { actions.addWater(Math.round(focus.ml / 2) - focus.ml, focus.date); return { reply: `Changed it to ${Math.round(focus.ml / 2)} ml. You’re at ${litres(getState().waterMl[focus.date] ?? 0)} for ${when(focus.date)}.` }; }
    if (day) { actions.addWater(-focus.ml, focus.date); actions.addWater(focus.ml, day); return { reply: `Moved ${focus.ml} ml of water to ${when(day)}.` }; }
    if (n && !/^(?:kg|lb)/.test(n[2] ?? '')) {
      const ml = Math.round(Number(n[1]) * (/^l/.test(n[2] ?? '') ? 1000 : /^(?:glass|cup)/.test(n[2] ?? '') ? 250 : /^bottle/.test(n[2] ?? '') ? 500 : Number(n[1]) > 10 ? 1 : /\b(?:glass|cup|mug)/i.test(lastSaid(s)) ? 250 : /\bbottle/i.test(lastSaid(s)) ? 500 : 1000));
      if (ml > 6000) return { reply: 'That looks like too much water for one go, so I left it.' };
      actions.addWater(ml - focus.ml, focus.date);
      return { reply: `Changed it to ${ml} ml. You’re at ${litres(getState().waterMl[focus.date] ?? 0)} for ${when(focus.date)}.` };
    }
  } else {
    if (drop) { actions.setWeights(s.weights.filter((w) => w.date !== focus.date)); return { reply: `Removed the weigh-in for ${when(focus.date)}.` }; }
    if (n) return weight(`i weigh ${n[1]} ${n[2] ?? ''}${focus.date === dayKey() ? '' : ' yesterday'}`.trim(), s);
    const w = s.weights.find((x) => x.date === focus.date);
    const nums = q.match(/\d+(?:\.\d+)?/g);
    if (w && nums?.length === 1 && Math.abs(Number(nums[0]) - w.kg) < 10 && /\b(?:sorry|misread|meant|typo|wrong|mistake|actually|oops|no)\b/.test(q)) return weight(`i weigh ${nums[0]}`, s);
    if (day && w) { actions.setWeights([...s.weights.filter((x) => x !== w && x.date !== day), { date: day, kg: w.kg }].sort((a, b) => a.date.localeCompare(b.date))); return { reply: `Moved that weigh-in to ${when(day)}.` }; }
  }
  return unsure;
}

// ---- Food ------------------------------------------------------------------------

/** "8 am", "1:30", "13:30". Without am or pm, the hour that suits the meal. */
function timeIn(words: string, slot: MealSlot): string | null {
  const m = words.match(/\b(\d{1,2})(?:[:.](\d\d))?\s*([ap])?\.?(?:m\.?)?(?:\s*o'?clock)?$/);
  if (!m) return null;
  let hour = Number(m[1]);
  if (m[3]) hour = (hour % 12) + (m[3] === 'p' ? 12 : 0);
  else if ((slot === 'Lunch' && hour < 6) || (slot === 'Snack' && hour < 8) || (slot === 'Dinner' && hour < 12 && hour > 3)) hour += 12;
  if (hour > 23 || Number(m[2] ?? 0) > 59) return null;
  return `${String(hour).padStart(2, '0')}:${m[2] ?? '00'}`;
}

function mealTime(q: string, s: State): Done | null {
  const m = q.match(new RegExp(`^(?:${CHANGE}\\s+|move\\s+|i\\s+)?(?:had\\s+|ate\\s+)?(?:the |my |today's |yesterday's )?(${SLOT_WORD})(?:'s)?\\s*(?:time\\s*)?(?:(?:was|is|to|at|should be|around|about)\\s+)*(\\d{1,2}(?:[:.]\\d\\d)?\\s*(?:[ap]\\.?m\\.?)?(?:\\s*o'?clock)?)(?:\\s+(?:today|yesterday))?$`));
  if (!m) return null;
  const timed = /[:.]\d\d|[ap]\.?m|o'?clock|\btime\b|\bat\b/.test(q);
  if (!timed) return null;
  const slot = slotIn(m[1])!;
  const meal = mealFor(s, slot, dateIn(q) ?? dayKey());
  const time = timeIn(m[2].trim(), slot);
  if (!time) return null;
  if (typeof meal === 'string') return { reply: `${meal} Tell me what you had and I’ll log it.` };
  actions.updateEntry({ ...meal, time });
  return { reply: `Your ${meal.slot.toLowerCase()} is now at ${time}.` };
}

/** "One more egg", "add 2 rotis to breakfast", "remove one egg from lunch", "one less roti". */
function moreOrLess(q: string, s: State, focus: Focus): Done | null {
  const less = /\b(?:less|fewer)\b/.test(q) || /^(?:remove|delete|take (?:off|out|away)|minus|subtract)\b/.test(q);
  const more = /\b(?:more|another|extra)\b/.test(q) || /^add\b/.test(q);
  if ((!less && !more) || focus || ASKS.test(q)) return null;
  const slot = slotIn(q);
  const date = dateIn(q) ?? dayKey();
  const words = withoutDay(q).replace(new RegExp(`\\b(?:(?:to|from|in|for|at|off)\\s+)?(?:my |the )?${SLOT_WORD}\\b`, 'g'), ' ');
  const count = words.match(new RegExp(`\\b(${NUM})\\b`));
  const said = foodsIn(words.replace(/^(?:add|remove|delete|minus|subtract|take (?:off|out|away))\b/, ' ').replace(/\b(?:more|less|fewer|another|extra)\b/g, ' ').replace(/\b(?:i had|had|i ate|ate)\b/, ' ').trim());

  // "One more", with no food named: the one food on the last card or meal.
  if (!said.length) {
    if (!/^(?:add |had |i had )?(?:(?:an?|1|\d+) more|another(?: (?:one|1))?|1 less|one less)$/.test(q)) return null;
    const last = s.chat.findLast((m) => m.card);
    if (last?.card?.kind !== 'meal') return null;
    const was = last.card;
    const meal = was.saved ? s.meals.find((m) => m.id === was.meal.id) : was.meal;
    if (!meal) return null;
    if (meal.items.length !== 1) return { reply: `Which one: ${list(meal.items.map((i) => i.name.toLowerCase()))}? Say, for example, “one more ${meal.items[0].name.toLowerCase()}”.` };
    const [item] = meal.items;
    const unit = findFood(item.name) && foodsIn(`${count?.[1] ?? 1} ${findFood(item.name)!.aliases[0]}`)[0];
    if (!unit) return null;
    const next = item.grams + (less ? -unit.grams : unit.grams);
    const changed = { ...meal, items: next > 0 ? [scaleItem(item, next)] : [] };
    return was.saved ? saveMeal(changed, meal) : saveDraft(last.id, changed, was);
  }
  // Taking a food out with no number means all of it.
  const whole = less && !count && !/\b(?:less|fewer|an?|half)\b/.test(words);
  const pending = waitingMeal(s, said[0].name);
  const target = !slot && pending ? pending.meal : mealWith(s, said[0].name, date, slot);
  // "Add 2 bananas", said long after the last meal, is a new entry.
  const recent = s.chat.slice(-5).some((m) => m.card);
  if (!less && !slot && !pending && !/\b(?:more|another|extra)\b/.test(q) && !recent) return null;
  if (!target) {
    if (less) return { reply: `I can’t find ${said[0].name.toLowerCase()} in what’s logged for ${slot ? slot.toLowerCase() : when(date)}.` };
    if (!slot) return null;
    // Not in that meal yet: it joins it.
    const meal = mealFor(s, slot, date);
    return typeof meal === 'string' ? null : saveMeal({ ...meal, items: [...meal.items, ...said] }, meal);
  }
  let items = target.items;
  for (const f of said) {
    const has = items.find((i) => i.name === f.name);
    if (!has) items = less ? items : [...items, f];
    else if (whole || (less && f.grams >= has.grams)) items = items.filter((i) => i !== has);
    else items = items.map((i) => (i === has ? plus(i, less ? -f.grams : f.grams) : i));
  }
  return pending && target === pending.meal ? saveDraft(pending.id, { ...target, items }, pending.card) : saveMeal({ ...target, items }, target);
}

/** The latest food entry: the card waiting to be saved, or the last meal told today. */
function latestMeal(s: State): { meal: Meal; pending?: ReturnType<typeof waitingMeal> } | null {
  const live = (id: string) => s.meals.find((x) => x.id === id);
  const told = s.chat.findLast((m) => m.card?.kind === 'meal' && (!m.card.saved || live(m.card.meal.id)));
  if (told?.card?.kind !== 'meal') return null;
  const { meal } = told.card;
  return told.card.saved ? { meal: live(meal.id)! } : { meal, pending: { id: told.id, meal, card: told.card } };
}

/** "Double it", "make it half", "half the rice", "remove the second idli". */
function scale(q: string, s: State): Done | null {
  const all = q.match(/^(?:make (?:it|that) |i (?:only )?(?:had|ate) |only (?:had |ate )?|just )?(double|twice|half|0\.5|triple)(?: (?:it|that|the (?:amount|portion|quantity)|of (?:it|that)))?$/) ?? q.match(/^(double|half|0\.5|halve|triple) (?:it|that)$/);
  // Reworded from "half the rice" in rephrase.ts.
  const one = q.match(/^scale (.+) by (0\.\d+|double|twice)$/);
  const twin = q.match(/^remove the second (.+)$/);
  if (twin) {
    const [food] = foodsIn(twin[1]);
    const with2 = food ? s.meals.filter((m) => m.date === dayKey() && m.items.some((i) => i.name === food.name)) : [];
    if (with2.length > 1) {
      const meal = with2.at(-1)!;
      return saveMeal({ ...meal, items: meal.items.filter((i) => i.name !== food.name) }, meal);
    }
    return food ? { reply: `I only see ${food.name.toLowerCase()} once today. To lower the amount, say “half the ${food.name.toLowerCase()}”.` } : null;
  }
  const m = one ?? all;
  if (!m) return null;
  const by = one && /^0/.test(one[2]) ? Number(one[2]) : /half|halve|0\.5/.test(one ? one[2] : m[1]) ? 0.5 : m[1] === 'triple' ? 3 : 2;
  const name = one ? foodsIn(one[1])[0]?.name : undefined;
  if (one && !name) return null;
  const pending = name ? waitingMeal(s, name) : undefined;
  const logged = name && !pending ? mealWith(s, name, dayKey(), slotIn(q)) : undefined;
  const at = name ? (pending ? { meal: pending.meal, pending } : logged ? { meal: logged } : null) : latestMeal(s);
  if (!at) return name ? null : { reply: 'There’s no meal from today to change yet.' };
  const items = at.meal.items.map((i) => (name && i.name !== name ? i : i.grams ? scaleItem(i, Math.round(i.grams * by)) : { ...i, kcal: Math.round(i.kcal * by), protein: Math.round(i.protein * by), carbs: Math.round(i.carbs * by), fat: Math.round(i.fat * by) }));
  return at.pending ? saveDraft(at.pending.id, { ...at.meal, items }, at.pending.card) : saveMeal({ ...at.meal, items }, at.meal);
}

/** "Make dinner 700 calories", "make it 650 calories", "the stew was 400 kcal": the whole meal, or one food in it. */
function calories(q: string, s: State): Done | null {
  if (/^add\s+\d+(?:\.\d+)?\s*(?:g\s+)?(?:of\s+)?(?:protein|carbs?|fats?)\s+to\b/.test(q)) return { reply: 'Tell me the food it came from and I’ll add that, such as “add 1 scoop whey to dinner”.' };
  const m =
    q.match(new RegExp(`^(?:(?:no|actually|sorry)[,\\s]+)*(?:${CHANGE}\\s+)?(?:the |my |today's |yesterday's )*(.+?)\\s+(?:(?:to|was|were|is|should be|at|as|of|about|around|only|actually)\\s+)*(\\d{2,4})\\s*(?:kcals?|cals?|calories)$`)) ??
    q.match(new RegExp(`^(?:(?:no|actually|sorry)[,\\s]+)*(?:${CHANGE}\\s+)?(it|that)\\s+(?:(?:to|was|should be|only|actually)\\s+)*(\\d{2,4})$`));
  if (!m) return null;
  const unit = /cal/.test(q);
  const kcal = Number(m[2]);
  const date = dateIn(q) ?? dayKey();
  const slot = new RegExp(`^${SLOT_WORD}$`).test(m[1]) ? slotIn(m[1]) : undefined;
  const at = slot ? mealFor(s, slot, date) : /^(?:it|that)$/.test(m[1]) ? latestMeal(s) : null;
  if (typeof at === 'string') return at.startsWith('There’s no') ? null : { reply: at };
  let found = at && 'items' in at ? { meal: at } : at;
  let only: FoodItem | undefined;
  if (!found) {
    const same = (i: FoodItem) => i.name.toLowerCase() === m[1] || foodsIn(m[1])[0]?.name === i.name;
    const pending = waitingMeal(s);
    const meal = pending?.meal.items.some(same) ? pending.meal : s.meals.filter((x) => x.date === date && x.items.some(same)).at(-1);
    if (!meal) return null;
    only = meal.items.find(same);
    found = { meal, pending: pending?.meal === meal ? pending : undefined };
  }
  const { meal } = found;
  const pending = 'pending' in found ? (found.pending as ReturnType<typeof waitingMeal>) : undefined;
  // "Make it 4" of eggs is a count; "make it 700" of a 600 kcal dinner is calories.
  if (!unit && !(meal.items.length === 1 && !meal.items[0].grams && kcal >= 50)) return null;
  const was = only ? only.kcal : totals(meal.items).kcal;
  if (!was || kcal > 5000) return null;
  const by = kcal / was;
  const change = (i: FoodItem) => (only && i !== only ? i : i.grams ? scaleItem(i, Math.max(1, Math.round(i.grams * by))) : { ...i, kcal: Math.round(i.kcal * by), protein: Math.round(i.protein * by), carbs: Math.round(i.carbs * by), fat: Math.round(i.fat * by) });
  const items = meal.items.map(change);
  return pending ? saveDraft(pending.id, { ...meal, items }, pending.card) : saveMeal({ ...meal, items }, meal);
}

function editFood(q: string, s: State): Done | null {
  if (ASKS.test(q)) return null;
  const counted = calories(q, s);
  if (counted) return counted;
  const scaled = scale(q, s);
  if (scaled) return scaled;
  const date = dateIn(q) ?? dayKey();

  // "swap lunch and breakfast"
  let m = q.match(new RegExp(`^(?:swap|switch|exchange)\\s+(?:my |the )?(${SLOT_WORD})\\s+(?:and|with|for)\\s+(?:my |the )?(${SLOT_WORD})$`));
  if (m) {
    const [a, b] = [slotIn(m[1])!, slotIn(m[2])!];
    const [x, y] = [s.meals.filter((e) => e.date === date && e.slot === a), s.meals.filter((e) => e.date === date && e.slot === b)];
    if (!x.length && !y.length) return { reply: `There’s no ${a.toLowerCase()} or ${b.toLowerCase()} logged for ${when(date)}.` };
    x.forEach((e) => actions.updateEntry({ ...e, slot: b }));
    y.forEach((e) => actions.updateEntry({ ...e, slot: a }));
    return { reply: `Swapped ${a.toLowerCase()} and ${b.toLowerCase()}.` };
  }

  // "breakfast should be lunch", "that lunch was actually dinner", "put lunch in dinner"
  m =
    q.match(new RegExp(`^(?:the |my |that |this )*(${SLOT_WORD})(?: log| entry| meal)?\\s+(?:should (?:be|have been)|(?:was|is) (?:actually|really|meant to be)|was|is)\\s+(?:my |a |for )*(${SLOT_WORD})$`)) ??
    q.match(new RegExp(`^put\\s+(?:the |my )?(${SLOT_WORD})\\s+(?:in|into|under|as|to)\\s+(?:my |the )?(${SLOT_WORD})$`));
  if (m) {
    const meal = mealFor(s, slotIn(m[1])!, date);
    return typeof meal === 'string' ? { reply: meal } : saveMeal({ ...meal, slot: slotIn(m[2])! }, meal);
  }

  // "move lunch to dinner", "move yesterday's lunch to today", "change lunch to 2 eggs"
  m = q.match(new RegExp(`^(?:move|shift|replace|${CHANGE})\\s+(?:the |my )?((?:yesterday's |yesterdays |today's |todays )?${SLOT_WORD}(?:'s)?(?:\\s+(?:log|entry|meal))?(?:\\s+from\\s+yesterday)?)\\s+(?:(?:to|into|as|with|be|from)\\s+)?(.+)$`));
  if (m) {
    const meal = mealFor(s, slotIn(m[1])!, dateIn(m[1]) ?? dayKey());
    const slot = slotIn(m[2]);
    const day = dateIn(m[2]) ?? (/\btoday\b/.test(m[2]) ? dayKey() : undefined);
    const foods = foodsIn(withoutDay(m[2]));
    if (slot || day || foods.length) {
      if (typeof meal === 'string') return foods.length && meal.startsWith('There’s no') ? null : { reply: meal };
      return saveMeal({ ...meal, slot: slot ?? meal.slot, date: day ?? meal.date, items: foods.length ? foods : meal.items }, meal);
    }
  }

  // "move the eggs to dinner"
  m = q.match(new RegExp(`^(?:move|shift|put)\\s+(?:the |my )?(.+?)\\s+(?:to|into|in|under)\\s+(?:my |the )?(${SLOT_WORD})$`));
  if (m && foodsIn(m[1]).length) {
    const [food] = foodsIn(m[1]);
    const to = slotIn(m[2])!;
    const from = s.meals.filter((e) => e.date === date && e.slot !== to && e.items.some((i) => i.name === food.name)).at(-1);
    if (!from) return { reply: `I can’t find ${food.name.toLowerCase()} in another meal ${when(date)}.` };
    const item = from.items.find((i) => i.name === food.name)!;
    const into = s.meals.find((e) => e.date === date && e.slot === to);
    const left = from.items.filter((i) => i !== item);
    if (!left.length && !into) return saveMeal({ ...from, slot: to }, from);
    if (into) actions.updateEntry({ ...into, items: [...into.items, item], title: [...into.items, item].map((i) => i.name).join(', ') });
    else actions.addMeal(draft(from, { slot: to, items: [item], title: item.name }));
    if (left.length) actions.updateEntry({ ...from, items: left, title: left.map((i) => i.name).join(', ') });
    else actions.removeEntry(from.id);
    return { reply: `Moved ${item.name.toLowerCase()} from ${from.slot.toLowerCase()} to ${to.toLowerCase()}.` };
  }

  // "move the protein bar to yesterday"
  m = q.match(/^(?:move|shift|put)\s+(?:the |my )?(.+?)\s+(?:to|on|under)\s+(.+)$/);
  if (m && dateIn(m[2]) && foodsIn(m[1]).length && !slotIn(m[2])) {
    const [food] = foodsIn(m[1]);
    const to = dateIn(m[2])!;
    const pending = waitingMeal(s, food.name);
    const from = pending?.meal ?? mealWith(s, food.name, dateIn(m[1]) ?? dayKey());
    if (!from) return { reply: `I can’t find ${food.name.toLowerCase()} in what’s logged for ${when(dateIn(m[1]) ?? dayKey())}.` };
    if (from.items.length === 1) return pending ? saveDraft(pending.id, { ...from, date: to }, pending.card) : saveMeal({ ...from, date: to }, from);
    if (!pending) {
      const item = from.items.find((i) => i.name === food.name)!;
      const left = from.items.filter((i) => i !== item);
      actions.addMeal(draft(from, { date: to, items: [item], title: item.name }));
      actions.updateEntry({ ...from, items: left, title: left.map((i) => i.name).join(', ') });
      return { reply: `Moved ${item.name.toLowerCase()} to ${when(to)}. Your ${from.slot.toLowerCase()} is now ${foodLine(left)}.` };
    }
  }

  // "replace the eggs with chicken", "lunch was chicken not eggs"
  m = q.match(/^(?:replace|swap|change|switch|substitute|exchange)\s+(?:the |my )?(.+?)\s+(?:with|for|to|by)\s+(.+)$/);
  const instead = q.match(/^(?:(?:it|that|lunch|breakfast|dinner|snack) was\s+|i had\s+|i ate\s+)?(.+?),?\s+(?:not|instead of)\s+(?:the |any )?(.+)$/);
  // "change the eggs to 4", "the rotis were 3", "increase eggs to 4", "make the rotis 3"
  const n =
    q.match(new RegExp(`^(?:${CHANGE}\\s+)?(?:the |my )?([a-z][a-z' -]*?)\\s+(?:to|were|was|is|are|should be|should have been)\\s+(?:actually\\s+|only\\s+)?(.+)$`)) ??
    q.match(new RegExp(`^${CHANGE}\\s+(?:the |my )?([a-z][a-z' -]*?)\\s+(${NUM}\\b.*)$`));
  const swaps: [string, string, boolean][] = [];
  if (m) swaps.push([m[1], m[2], true]);
  if (instead) swaps.push([instead[2], instead[1], false]);
  if (n) swaps.push([n[1], n[2], new RegExp(`^${CHANGE}\\b`).test(q)]);
  for (const [was, becomes, asked] of swaps) {
    const old = foodsIn(was)[0];
    if (!old || new RegExp(`^${SLOT_WORD}$`).test(was)) continue;
    const slot = slotIn(q);
    const words = withoutDay(becomes).replace(/\s+(?:not|instead of)\s+.*$/, '').replace(new RegExp(`\\b(?:(?:for|at|in|from|on)\\s+)?(?:my\\s+|the\\s+)?${SLOT_WORD}\\b`), ' ').trim();
    const next = amountOf(old.name, words) ?? foodsIn(words)[0];
    if (!next || (!asked && becomes === n?.[2] && next.name !== old.name)) continue;
    const pending = !slot ? waitingMeal(s, old.name) : undefined;
    const meal = pending?.meal ?? mealWith(s, old.name, date, slot);
    if (!meal) return asked ? { reply: `I can’t find ${old.name.toLowerCase()} in what’s logged for ${when(date)}.` } : null;
    const items = meal.items.filter((i) => i.name === old.name || i.name !== next.name).map((i) => (i.name === old.name ? next : i));
    return pending ? saveDraft(pending.id, { ...meal, items }, pending.card) : saveMeal({ ...meal, items }, meal);
  }
  // An edit of a named meal that wasn't understood is never a move of the last one there.
  const named = q.match(new RegExp(`^${CHANGE}\\s+(?:the |my |today's )*(${SLOT_WORD})\\s+(?!to\\b|on\\b)\\S`));
  if (named && s.meals.some((x) => x.date === date && x.slot === slotIn(named[1]))) return { reply: `I couldn’t tell what to change in your ${named[1]}. Try “change ${named[1]} to 2 eggs”, “${named[1]} was 500 calories” or “move ${named[1]} to yesterday”.` };
  return null;
}

// ---- Repeating -------------------------------------------------------------------

function repeat(q: string, s: State): Done | null {
  if (!/\b(?:same|again|repeat|copy|duplicate|re-?log|usual|as (?:yesterday|usual))\b/.test(q) || /^(?:delete|remove)/.test(q)) return null;
  const today = dayKey();
  const slots = slotsIn(q);

  if (/\b(?:work ?out|session|training)\b/.test(q)) {
    const last = [...s.workouts].filter((w) => w.exercises.some((e) => e.sets.some((x) => x.done))).sort((a, b) => (a.finishedAt ?? 0) - (b.finishedAt ?? 0)).at(-1);
    if (!last) return { reply: 'There’s no earlier workout to repeat yet.' };
    const exercises = last.exercises.map((e) => ({ ...e, sets: e.sets.filter((x) => x.done).map((x) => ({ ...x, id: undefined })) })).filter((e) => e.sets.length);
    return { reply: `Here’s your workout from ${when(last.date)}. Say “yes” or tap Save to log it for today, or “start my workout” to do it set by set.`, cards: [{ kind: 'workout', saved: false, workout: { id: uid(), date: today, name: 'Logged workout', source: 'log', finishedAt: Date.now(), exercises } }] };
  }
  // Only words about repeating: "same coffee" is a coffee.
  const extra = withoutDay(q).replace(new RegExp(`\\b(?:${SLOT_WORD}|same|again|repeat|copy|duplicate|re-?log|usual|log|add|i|had|have|ate|eat|the|my|as|to|for|from|on|today|todays|yesterday|yesterdays|last|time|meals?|foods?|thing|things|everything|what|a|s|t|was|is|it|of|always|with)\\b`, 'g'), ' ').replace(/[^a-z0-9]+/g, '');
  if (extra) return null;

  const tail = (from: string, to: string) => `Here’s ${from}. Say “yes” or tap Save to log it${to}.`;
  // "copy lunch to dinner", "same as lunch for dinner", "same for dinner", "same lunch as breakfast"
  const pair = q.match(new RegExp(`\\b(${SLOT_WORD})\\b.*\\b(${SLOT_WORD})\\b`));
  const asSlot = q.match(new RegExp(`\\bas\\s+(?:my\\s+|today's\\s+)?(${SLOT_WORD})\\b`));
  if (pair || (slots.length === 1 && /\bfor\b/.test(q) && !/\busual\b/.test(q) && !dateIn(q))) {
    const from = pair ? (asSlot ? slotIn(asSlot[1])! : slotIn(pair[1])!) : undefined;
    const to = pair ? slots.find((x) => x !== from) ?? slots[0] : slots[0];
    const last = s.chat.findLast((m) => m.card?.kind === 'meal')?.card;
    const source = from ? s.meals.filter((m) => m.date === (dateIn(q) ?? today) && m.slot === from) : last?.kind === 'meal' ? [s.meals.find((m) => m.id === last.meal.id) ?? last.meal] : s.meals.filter((m) => m.date === today).slice(-1);
    if (!source.length) return { reply: from ? `There’s no ${from.toLowerCase()} logged for ${when(dateIn(q) ?? today)} to copy.` : 'There’s nothing logged today to copy yet.' };
    const items = source.flatMap((m) => m.items);
    return { reply: tail(`${foodLine(items)}, about ${kcalOf(items)}`, ` as ${to.toLowerCase()}`), cards: [card(draft(source[0], { slot: to, date: today, time: clock(), items }))] };
  }
  if (slots.length) {
    const [slot] = slots;
    const day = dateIn(q);
    const past = s.meals.filter((m) => m.slot === slot && (day ? m.date === day : m.date < today)).sort((a, b) => b.date.localeCompare(a.date));
    if (!past.length) return { reply: `I can’t find an earlier ${slot.toLowerCase()} to copy${day ? ` from ${when(day)}` : ''}.` };
    let items = past.filter((m) => m.date === past[0].date).flatMap((m) => m.items);
    let from = `your ${slot.toLowerCase()} from ${when(past[0].date)}`;
    if (/\busual\b/.test(q)) {
      // The one eaten most in the last month; the latest wins a tie.
      const since = addDays(today, -30);
      const seen = new Map<string, { n: number; items: FoodItem[] }>();
      for (const m of past.filter((x) => x.date >= since)) {
        const key = m.items.map((i) => i.name).sort().join('|');
        seen.set(key, { n: (seen.get(key)?.n ?? 0) + 1, items: seen.get(key)?.items ?? m.items });
      }
      const top = [...seen.values()].sort((a, b) => b.n - a.n)[0];
      if (top) { items = top.items; from = `your usual ${slot.toLowerCase()}`; }
    }
    return { reply: tail(`${from}: ${foodLine(items)}, about ${kcalOf(items)}`, ' for today'), cards: [card(draft(past[0], { date: today, time: clock(), items }))] };
  }
  if (/\b(?:yesterday|last night)\b/.test(q) || /\b(?:meals|food|foods|everything)\b/.test(q)) {
    const day = dateIn(q) ?? addDays(today, -1);
    const meals = s.meals.filter((m) => m.date === day).sort((a, b) => a.time.localeCompare(b.time));
    if (!meals.length) return { reply: `Nothing was logged ${when(day)} to copy.` };
    return { reply: `Here ${meals.length > 1 ? `are ${meals.length} meals` : 'is 1 meal'} from ${when(day)}. Say “save all” to log ${meals.length > 1 ? 'them' : 'it'} for today, or save the ones you want.`, cards: meals.map((m) => card(draft(m, { date: today }))) };
  }
  if (/^(?:same(?: again)?|again|repeat(?: that| it)?|same thing(?: again)?|i had (?:the )?same(?: thing)?(?: again)?)$/.test(q)) {
    const last = s.chat.findLast((m) => m.card?.kind === 'meal' && m.card.saved)?.card;
    if (last?.kind !== 'meal') return { reply: 'Same as what? For example “same breakfast as yesterday” or “same for dinner”.' };
    return { reply: tail(`${foodLine(last.meal.items)}, about ${kcalOf(last.meal.items)}`, ' again'), cards: [card(draft(last.meal, { date: today, time: clock() }))] };
  }
  return null;
}

// ---- Deleting --------------------------------------------------------------------

function deleteMany(q: string, s: State): Done | null {
  if (!/^(?:delete|remove|clear|erase|wipe|reset|get rid of|scrap)\b/.test(q)) return null;
  if (/\b(?:account|app|profile|data|history|chat|messages?)\b/.test(q)) return { reply: /\b(?:chat|messages?)\b/.test(q) ? 'I can’t clear this chat. Your log isn’t affected by it.' : 'I can’t do that from here. I only delete entries, a day at a time, such as “delete everything from today”.' };
  if (/\b(?:week|month|year|ever|days)\b/.test(q)) return { reply: 'I only clear one day at a time. Say which day, such as “delete everything from yesterday”.' };
  if (/^(?:delete|remove) (?:the |my )?(?:last|latest|previous) meal$/.test(q)) {
    const meal = s.meals.filter((m) => m.date === dayKey()).sort((a, b) => a.time.localeCompare(b.time)).at(-1);
    return meal ? { reply: `Deleted today’s ${about(meal)}. Say “undo” to bring it back.`, remove: [meal] } : { reply: 'There’s no meal logged today to delete.' };
  }
  // Part of a day by the clock, or all but some of a food, is more than these rules can be sure of.
  if (/\b(?:before|after|since|until|till|between|earlier|morning|afternoon|evening|last|first|but (?:1|one|\d+)|except (?:1|one|\d+)|most|some|few|half)\b/.test(q) && !matchExercise(q) && !/\bsets?\b/.test(q) && (/\b(?:all|everything|foods?|meals?|every)\b/.test(q)) && !/\blast night\b/.test(q)) return { reply: 'I couldn’t be sure which entries you mean, so I deleted nothing. Name the meals, such as “delete breakfast and lunch”.', claude: true };
  // "delete lunch not breakfast", "everything except lunch"
  const [main, ...keep] = q.split(/,?\s*\b(?:except|but not|but|apart from|other than|excluding|not|keep)\b\s*/);
  const kept = keep.join(' ');
  const all = /\b(?:all|both|every|everything|each|day)\b/.test(main) || /^(?:clear|wipe|reset)\b/.test(main);
  const slots = slotsIn(main);
  const ex = matchExercise(main);
  if (foodsIn(main).length || (ex && !keep.length)) return null;
  const words = /\b(?:foods?|meals?|diary|eaten|ate)\b/.test(main);
  const gym = /\b(?:work ?outs?|training|sets|exercises)\b/.test(main);
  const vague = /^(?:delete|remove|clear|reset|wipe)(?: (?:all|everything|it all|my day|the day|today|today's|my log|the log))?$/.test(main);
  if (/^(?:reset|clear|wipe)$/.test(q)) return { reply: 'Clear what? For example “delete everything from today”.' };
  if (!(slots.length > 1 || keep.length || all || words || (gym && /\b(?:work ?outs|all)\b/.test(main))) || (!slots.length && !words && !gym && !all)) return null;
  if (/^(?:clear|delete|remove) all$/.test(q)) return { reply: 'All of what? For example “delete everything from today” or “delete all my meals from yesterday”.' };
  if (/\bwater\b/.test(main)) return null;

  const date = dateIn(main) ?? dayKey();
  const food = words || (!gym && !slots.length);
  const lifts = gym || (!words && !slots.length);
  const keepSlots = slotsIn(kept);
  const keepFoods = foodsIn(kept).map((f) => f.name);
  const keepGym = /\b(?:work ?out|training|sets|gym)\b/.test(kept) || !!matchExercise(kept);
  const remove: Entry[] = [
    ...(food || slots.length ? s.meals.filter((m) => m.date === date && (!slots.length || slots.includes(m.slot)) && !keepSlots.includes(m.slot) && !m.items.some((i) => keepFoods.includes(i.name)) && !/\b(?:food|meals?)\b/.test(kept)) : []),
    ...(lifts && !keepGym && !ex ? finished(s, date) : []),
  ];
  if (!remove.length) return { reply: `There’s nothing like that logged for ${when(date)}.` };
  if (vague && !all) return null;
  const meals = remove.filter(isMeal).length;
  const count = [meals && `${meals} meal${meals > 1 ? 's' : ''}`, remove.length - meals && `${remove.length - meals} workout${remove.length - meals > 1 ? 's' : ''}`].filter((x): x is string => !!x);
  return { reply: `Deleted ${list(count)} from ${when(date)}${kept ? `, and kept ${kept.replace(/^(?:the|my)\s+/, '')}` : ''}. Say “undo” to bring ${remove.length > 1 ? 'them' : 'it'} back.`, remove };
}

// ---- Sets ------------------------------------------------------------------------

const ORDINAL: Record<string, number> = { first: 0, '1st': 0, second: 1, '2nd': 1, third: 2, '3rd': 2, fourth: 3, '4th': 3, fifth: 4, '5th': 4 };

type Log = { workout: Workout; draft?: { id: string; card: Extract<ChatCard, { kind: 'workout' }> } };

/** The workout sets are being added to or taken from: the card waiting to be saved, or the day's log. */
function currentLog(s: State, date: string, name?: string): Log | undefined {
  const m = waiting(s).findLast((x) => x.card!.kind === 'workout' && (!name || x.card!.workout.exercises.some((e) => e.name === name)));
  if (m?.card?.kind === 'workout') return { workout: m.card.workout, draft: { id: m.id, card: m.card } };
  const workout = finished(s, date).filter((w) => !name || w.exercises.some((e) => e.name === name)).sort((a, b) => (a.finishedAt ?? 0) - (b.finishedAt ?? 0)).at(-1);
  return workout && { workout };
}
function saveLog(log: Log, exercises: WorkoutExercise[]) {
  if (log.draft) actions.amendCard(log.draft.id, { ...log.draft.card, workout: { ...log.workout, exercises } });
  else actions.updateEntry({ ...log.workout, exercises });
}

/** The exercise meant: one already logged that day before any other of that name ("the shoulder press"). */
function exerciseIn(q: string, s: State, date: string) {
  const found = matchExercise(q);
  const told = [...finished(s, date), ...waiting(s).flatMap((m) => (m.card?.kind === 'workout' ? [m.card.workout] : []))].flatMap((w) => w.exercises.map((e) => e.name));
  if (!found || told.includes(found.name)) return found;
  const stem = (w: string) => w.replace(/ies$/, 'y').replace(/s$/, '');
  const said = new Set((q.match(/[a-z]+/g) ?? []).map(stem));
  const near = [...new Set(told)].filter((n) => { const last = n.toLowerCase().split(/[^a-z]+/).filter(Boolean).map(stem); return last.slice(-2).every((w) => said.has(w)) || (last.length <= 2 && said.has(last.at(-1)!)); });
  return near.length === 1 ? (exerciseByName(near[0]) ?? found) : found;
}

function editSets(q: string, s: State): Done | null {
  const found = exerciseIn(q, s, dateIn(q) ?? dayKey());
  const date = dateIn(q) ?? dayKey();

  // "rename bench to incline bench", "move bench to yesterday", "the workout was yesterday"
  const rename = q.match(/^(?:rename|change|swap|switch|replace)\s+(?:the |my )?(.+?)\s+(?:to|with|for)\s+(?:the |an? )?([a-z][a-z' -]+)$/);
  if (rename) {
    const [from, to] = [matchExercise(rename[1]), matchExercise(rename[2])];
    const log = from && currentLog(s, date, from.name);
    if (from && to && from.name !== to.name && log) {
      saveLog(log, log.workout.exercises.map((e) => (e.name === from.name ? { ...e, name: to.name, unit: unitOf(to) } : e)));
      return { reply: `Changed ${from.name} to ${to.name}.` };
    }
  }
  const move = q.match(/^(?:move|shift|put)\s+(?:the |my |today's )?(.+?)\s+(?:to|on|under)\s+(.+)$/) ?? q.match(/^(?:the |my |that )?(.+?)\s+(?:was|were)\s+(?:actually\s+|on\s+)*(yesterday|last night|today|(?:on )?\w+day)$/);
  if (move && (matchExercise(move[1]) || /^(?:work ?out|training|session|sets|log)$/.test(move[1]))) {
    const to = dateIn(move[2]) ?? (/\btoday\b/.test(move[2]) ? dayKey() : undefined);
    const ex = matchExercise(move[1]);
    const log = to && currentLog(s, dateIn(move[1]) ?? dayKey(), ex?.name);
    if (!to) return null;
    if (!log) return { reply: `There’s no ${ex?.name ?? 'workout'} logged for ${when(dateIn(move[1]) ?? dayKey())}.` };
    if (ex && log.workout.exercises.length > 1) return { reply: `${ex.name} is part of a workout with ${list(log.workout.exercises.filter((e) => e.name !== ex.name).map((e) => e.name))}. Say “move my workout to ${when(to)}” to move all of it, or edit it from Today.` };
    if (log.draft) actions.amendCard(log.draft.id, { ...log.draft.card, workout: { ...log.workout, date: to } });
    else {
      const shift = fromKey(to).getTime() - fromKey(log.workout.date).getTime();
      actions.updateEntry({ ...log.workout, date: to, startedAt: log.workout.startedAt && log.workout.startedAt + shift, finishedAt: log.workout.finishedAt && log.workout.finishedAt + shift });
    }
    return { reply: `Moved ${ex?.name ?? 'your workout'} to ${when(to)}.` };
  }

  // "Add 5 kg to bench", "last set was 5 kg heavier", "2 reps less on bench"
  const by = q.match(/^add\s+(\d+(?:\.\d+)?)\s*(kgs?|lbs?|reps?)\s+(?:to|on)\s+(.+)$/) ?? q.match(/^(.*?)\b(\d+(?:\.\d+)?)\s*(kgs?|lbs?|reps?)\s+(more|heavier|extra|less|lighter|fewer)\b(.*)$/);
  if (by && (found || /\b(?:sets?|it|that|bench)\b/.test(q)) && !ASKS.test(q)) {
    const adding = by.length === 4;
    const [n, unit] = adding ? [Number(by[1]), by[2]] : [Number(by[2]), by[3]];
    const sign = !adding && /less|lighter|fewer/.test(by[4]) ? -1 : 1;
    const log = currentLog(s, date, found?.name);
    if (!log) return { reply: `There’s no ${found?.name ?? 'workout'} logged for ${when(date)}.` };
    const old = found ? log.workout.exercises.find((e) => e.name === found.name)! : log.workout.exercises.at(-1)!;
    const only = /\b(?:last|final)\s+set\b/.test(q) ? old.sets.length - 1 : /\bfirst\s+set\b/.test(q) ? 0 : null;
    const change = sign * (/^lb/.test(unit) ? n * 0.4536 : n);
    const sets = old.sets.map((x, i) => (only !== null && i !== only ? x : /^rep/.test(unit) ? { ...x, reps: Math.max(1, x.reps + change) } : { ...x, kg: Math.max(0, Math.round((x.kg + change) * 100) / 100) }));
    saveLog(log, log.workout.exercises.map((e) => (e === old ? { ...e, sets } : e)));
    return { reply: `${old.name} is now ${setsLine({ ...old, sets })}.${log.draft ? ' Say “yes” or tap Save to log it.' : ''}` };
  }
  const drop = /^(?:delete|remove|drop|undo|cancel|scrap|take (?:off|out))\b/.test(q);
  const many = q.match(/\b(?:last\s+)?(\d+)\s+(?:more\s+|extra\s+)?sets?\b/);
  const nth = Object.keys(ORDINAL).find((k) => new RegExp(`\\b${k}\\s+set\\b`).test(q));
  const last = /\b(?:last|final|an?|one)\s+set\b/.test(q);
  const add = /^(?:add|do|did|had|log)?\s*(?:an?\s+|1\s+|\d+\s+)?(?:more\s+|another\s+|extra\s+)?sets?\b.*$/.test(q) && /\b(?:add|more|another|extra)\b/.test(q);
  const lifting = s.chat.findLast((m) => m.card)?.card?.kind === 'workout' && s.chat.slice(-14).some((m) => m.card?.kind === 'workout');
  const bare = lifting && !found ? q.match(/^((?:\d+(?:\.\d+)?)\s*(?:kgs?|lbs?)?\s*(?:x|×|for|by)\s*\d+(?:\s*reps?)?|\d+(?:\.\d+)?\s*(?:kgs?|lbs?)|\d+\s*reps?)$/) : null;
  const next = bare ?? q.match(/^(?:next|then|and then)\s*(?:set\s*)?(?:was\s+|at\s+|with\s+)?(\d.*)$/);
  const fix = q.match(/^(?:my |the )?(last|final|first|second|third|fourth|fifth|\d(?:st|nd|rd|th))\s+set\s+(?:was|were|is|should be|had|of [a-z -]+? (?:was|were|is|should be))\s+(?:only |actually )*(.+)$/);
  const again = /^(?:(?:one|1|an?) more|another(?: (?:one|1))?|again|same|same again|same weight(?: again)?|repeat(?: that)?)$/.test(q) && s.chat.findLast((m) => m.card)?.card?.kind === 'workout';
  const same = q.match(/^(?:same|the same)\s+(?:for|with|on)\s+(.+)$/);
  const whole = drop && found && !/\bset\b/.test(q) && !many;
  if (!whole && !(drop && (last || nth || many)) && !add && !next && !fix && !again && !(same && matchExercise(same[1]))) return null;

  if (add && found && !currentLog(s, date, found.name)) return { reply: `There’s no ${found.name} logged for ${when(date)} yet. Tell me the sets, such as “${found.name.toLowerCase()} 2x8 at 40”.` };
  const log = currentLog(s, date, same ? undefined : found?.name);
  if (!log) return drop || fix ? { reply: `${found ? `There’s no ${found.name}` : 'There are no sets'} logged for ${when(date)}.` } : null;
  const { workout: w } = log;
  const lately = [...s.chat].reverse().find((m) => m.card?.kind === 'workout' && (log.draft ? m.id === log.draft.id : m.card.saved && workoutOf(s, m.card.workout)?.id === w.id))?.card;
  const latest = lately?.kind === 'workout' ? lately.workout.exercises.at(-1)?.name : undefined;
  const name = (!same && found?.name) || (w.exercises.some((e) => e.name === latest) ? latest! : w.exercises.at(-1)!.name);
  const old = w.exercises.find((e) => e.name === name)!;
  const ask = log.draft ? ' Say “yes” or tap Save to log it.' : '';

  if (same) {
    const ex = matchExercise(same[1])!;
    const copied: WorkoutExercise = { name: ex.name, unit: unitOf(ex), sets: old.sets.map((x) => ({ ...x, id: undefined })) };
    saveLog(log, [...w.exercises, copied]);
    return { reply: `Added ${ex.name} ${setsLine(copied)}.${ask}` };
  }
  let sets = old.sets;
  const read = (words: string) => setsIn(words, matchExercise(name), old.unit);
  if (drop) {
    const at = nth ? ORDINAL[nth] : -1;
    if (nth && at >= sets.length) return { reply: `${name} only has ${sets.length} set${sets.length > 1 ? 's' : ''}.` };
    sets = whole ? [] : nth ? sets.filter((_, i) => i !== at) : sets.slice(0, -(many ? Number(many[1]) : 1) || undefined);
    if (many && Number(many[1]) >= old.sets.length) sets = [];
  } else if (fix) {
    const at = /last|final/.test(fix[1]) ? sets.length - 1 : (ORDINAL[fix[1]] ?? sets.length - 1);
    if (at >= sets.length) return { reply: `${name} only has ${sets.length} set${sets.length > 1 ? 's' : ''}.` };
    const said = read(fix[2].replace(/,?\s*(?:and )?not .*$/, ''));
    if (!said.reps && !said.kgs) return null;
    sets = sets.map((x, i) => (i === at ? { ...x, kg: said.kgs?.[0] ?? x.kg, reps: said.reps?.[0] ?? x.reps } : x));
  } else {
    const said = again ? {} as ReturnType<typeof read> : read(next ? next[1] : q.replace(/^.*?\bsets?\b(?:\s+(?:of|to|for|on)\s+[a-z ]+)?/, ''));
    const was = sets.at(-1)!;
    const n = add && many ? Math.min(10, Number(many[1])) : 1;
    sets = [...sets, ...Array.from({ length: n }, () => ({ ...was, id: undefined, done: true, kg: said.kgs?.[0] ?? was.kg, reps: said.reps?.[0] ?? was.reps }))];
    if (sets.length > 20) return { reply: `${name} already has ${old.sets.length} sets, so I left it.` };
  }
  const exercises = w.exercises.map((e) => (e === old ? { ...e, sets } : e)).filter((e) => e.sets.length);
  if (!exercises.length) {
    if (log.draft) { actions.dropCard(log.draft.id); return { reply: 'That was all of it, so I dropped the card. Nothing was logged.' }; }
    return { reply: `That was all of ${whose(date)} workout, so I deleted it. Say “undo” to bring it back.`, remove: [w] };
  }
  saveLog(log, exercises);
  return { reply: sets.length ? `${name} is now ${setsLine({ ...old, sets })}.${ask}` : `Removed ${name}. Still there: ${list(exercises.map((e) => e.name))}.${ask}` };
}

// ---- Water, weight and targets ---------------------------------------------------------

const WATER_ML: [RegExp, number][] = [[/^(?:ml|millilit)/, 1], [/^(?:l|lit)/, 1000], [/^(?:oz|ounce)/, 29.57], [/^bottle/, 500], [/^(?:glass|cup|mug|tumbler)/, 250]];

function water(q: string, s: State): Done | null {
  const plain = /^(?:i\s+)?(?:drank|drunk)\s+(?:about |around |like |almost |nearly |roughly )?\d+(?:\.\d+)?\s*(?:l|lit(?:er|re)s?|ml)(?:\s+(?:in total|total|so far))?$/.test(withoutDay(q).trim());
  if (!plain && (!/(?<!\b(?:coconut|tonic|soda|rose|rice|barley|lemon|lime|jeera|sparkling|in)\s)\bwater\b(?!\s+(?:melon|chestnut))/.test(q) || /\b(?:goal|target)\b/.test(q))) return null;
  if (/^(?:how|what|did|show|is|am|should|why|when)\b/.test(q)) return null;
  // Only water this person drank, or a change to what's logged.
  if (/\b(?:if|will|i'll|would|could|should|later|tomorrow|going to|gonna|want|need|spilled|spilt|enough|boring|good|better|bad|healthy|plants?|dog|cat|bath|shower)\b|\bwater bottle (?:is|holds|was)\b|\bwater is (?!\d|(?:now |at )?\d)/.test(q)) return null;
  if (!/^(?:i|we|just|also|already|drank|drunk|drink|had|have|finished|drinking|log|add|logged|added|remove|delete|minus|undo|take|subtract|set|change|make|update|water|my water|today's water|todays water|total|a|an|0\.5|half|some|another|one|more|\d[\d.]*|yesterday|today|last night|and|then|so far|bottle|glass|plain|cold|warm|hot|maybe|about|around|roughly|almost|only|all)\b/.test(q)) return null;
  const date = dateIn(q) ?? dayKey();
  const text = `${withoutDay(q).trim()}${plain ? ' water' : ''}`.replace(/(\d(?:\.\d+)?\s*(?:l|lit(?:er|re)s?|ml))\s+bottles?\s+(?:of\s+)?water/, '$1 water').replace(/(\d|\b(?:an?|half|one))\s+(?:(?:more|another|large|big|small|full|whole|extra|tall|little|huge|tiny)\s+)+(?=(?:glass|bottle|cup|mug|tumbler|l\b|lit|ml))/g, '$1 ').replace(/\b(?:maybe|roughly|about|around|approx(?:imately)?|almost|nearly|probably|like)\s+(?=\d|an?\b|half\b)/g, '').replace(/^(?:0\.5|half)\s+(?:of\s+)?(\d+(?:\.\d+)?)\s*(l|ml|lit\w*)/, (_, n, u) => `${Number(n) / 2} ${u}`).replace(/\bwater\s+(bottles?|glass(?:es)?)\s*x\s*(\d+)/, '$2 $1 water').replace(/(\d)\s*x\s*(?=(?:glass|bottle))/, '$1 ').replace(/\s+(?:in total|total|so far)\b/, '');
  const unit = '(ml|millilit(?:er|re)s?|l|lit(?:er|re)s?|oz|ounces?|bottles?|glass(?:es)?|cups?|mugs?|tumblers?)';
  const m =
    text.match(new RegExp(`(?:\\b(${NUM}|an?|half an?|half|some)\\s*)?\\b${unit}\\s*(?:of\\s+)?(?:plain\\s+|cold\\s+|warm\\s+|hot\\s+)?water\\b`)) ??
    text.match(new RegExp(`(${NUM})${unit}\\s*(?:of\\s+)?water\\b`)) ??
    text.match(new RegExp(`\\bwater\\b(?:\\s+(?:intake|was|is|to|today|by|-|:|of))*\\s*(${NUM}|an?|half an?)?\\s*${unit}\\b`)) ??
    text.match(new RegExp(`^(?:log |add |drank |had )?water\\s+(?:was |to |: ?|- ?)?(${NUM})()$`)) ??
    // "Drank water" is a glass; "eggs boiled in water" isn't a drink.
    text.match(/^(?:i\s+)?(?:just\s+)?(?:drank|drink|had|have|add|log|remove|delete)?\s*(?:some|my|the|more|all(?: the)?)?\s*water\b/);
  if (!m) return null;
  const many = !m[1] || m[1] === 'some' ? 1 : /^half/.test(m[1]) ? 0.5 : /^an?$/.test(m[1]) ? 1 : Number(m[1]);
  // "Water 500" is ml; "water 2" is glasses.
  const each = m[2] ? WATER_ML.find(([r]) => r.test(m[2]))![1] : m[1] && many >= 50 ? 1 : 250;
  const had = s.waterMl[date] ?? 0;
  const less = /^(?:remove|delete|minus|undo|take|subtract)\b/.test(q);
  const set = /^(?:set|change|make|update)\b|\bwater\b\s+(?:intake\s+|total\s+|today\s+)*(?:was|is|to|should be)\s+(?:now\s+|at\s+|only\s+)*\d|\bin total\b|\btotal\b|\bso far\b/.test(q);
  const ml = Math.round(many * each);
  const next = less && !m[1] ? 0 : less ? Math.max(0, had - ml) : set ? ml : had + ml;
  if (ml > 6000 || next > 12000) return { reply: `${litres(set ? ml : next)} of water in a day looks wrong, so I didn’t log it. Check the number and send it again.` };
  if (less && !had) return { reply: `There’s no water logged for ${when(date)}.` };
  actions.addWater(next - had, date);
  const rest = text.replace(m[0], ' ').replace(/^(?:i\s+)?(?:drank|drink|had|have|log|add|logged)\b/, ' ').replace(/\b(?:and|with|plus)\s*$/, '').replace(/^[\s,]*(?:and|with|plus)\b/, '').trim();
  return {
    reply: `${less ? 'Took that off.' : set ? 'Set.' : `Added ${ml >= 1000 ? litres(ml) : `${ml} ml`} of water.`} You’re at ${litres(next)} of ${litres(s.goals.waterMl)} for ${when(date)}.`,
    rest: !less && !set && !plain && (foodsIn(rest).length || matchExercise(rest) || /\d/.test(rest)) ? rest : undefined,
  };
}

function weight(q: string, s: State): Done | null {
  if (/^(?:delete|remove|clear)\s+(?:my |today's |yesterday's |the |last )*(?:weight|weigh-?in)(?:\s+(?:today|yesterday|entry|log))*$/.test(q)) {
    const date = dateIn(q) ?? dayKey();
    if (!s.weights.some((w) => w.date === date)) return { reply: `There’s no weigh-in for ${when(date)}.` };
    actions.setWeights(s.weights.filter((w) => w.date !== date));
    return { reply: `Removed the weigh-in for ${when(date)}.` };
  }
  // "I want to weigh 70", "goal weight 70 kg"
  const aim = q.match(new RegExp(`\\b(?:(?:want|wanna|like|trying|hope|need) (?:to )?(?:weigh|be|reach|get to|hit)|(?:goal|target)(?: body)?(?: weight)?(?: is| of| to)?|weigh|reach|weight goal(?: is| to)?|goal is)\\s*:?\\s*(${NUM})\\s*(kgs?|kilos?|lbs?|pounds?)?$`));
  if (aim && /\b(?:want|wanna|like|trying|hope|need|goal|target|reach)\b/.test(q) && (/\bweigh|\bkg|\blb|\bkilo|\bpound/.test(q))) {
    const kg = Math.round((/^(?:lb|pound)/.test(aim[2] ?? '') ? Number(aim[1]) * 0.4536 : Number(aim[1])) * 10) / 10;
    if (!s.profile) return { reply: 'Finish setting up your profile first, then I can set a goal weight.' };
    const low = healthyKg(s.profile.heightCm);
    if (kg < low || kg > 300) return { reply: `For your height, a healthy goal weight is ${low} kg or more, so I left it as it was.` };
    actions.saveProfile({ ...s.profile, targetKg: kg, weightKg: s.weights.at(-1)?.kg ?? s.profile.weightKg });
    return { reply: `Your goal weight is now ${kg} kg.` };
  }
  if (/\b(?:want|goal|target|college|school|year|month|ago|used to|before)\b/.test(q)) return null;
  const text = withoutDay(q).trim().replace(/^bw\b/, 'weight').replace(/,\s*/g, ' ').replace(/^(?:the )?scale (?:says|said|shows|showed|read)\s+/, 'weight ').replace(/(\d(?:\s*(?:kgs?|lbs?|pounds?|kilos?))?)(?:\s+(?:on the (?:weighing )?(?:scale|machine)|(?:in the|this|early) morning|before (?:breakfast|food)|after (?:gym|(?:my )?workout|the gym)|fasted|empty stomach))+$/, (_, n) => (/on the/.test(q) && !/weigh|^bw/.test(q) ? `${n} scale` : n)).replace(/^(\d.*) scale$/, 'weight $1');
  const m =
    text.match(new RegExp(`^(?:log |add |set |update |change )?(?:i(?:'m| am| was)?\\s+(?:now\\s+|currently\\s+)?(?:weigh(?:ed|ing|s)?(?: myself)?|at)|weigh(?:ed)?(?: myself)?(?:[ -]in)?|(?:my |today's |body ?|the )*weight)\\b(?:\\s+(?:is|was|in|at|to|now|today|of|this|morning|came|out))*\\s*[:=-]?\\s*(${NUM})\\s*(kgs?|kilos?|lbs?|pounds?)?(?:\\s+(?:today|this morning|now))*$`)) ??
    text.match(new RegExp(`^(?:i'm|i am|im)\\s+(?:now\\s+)?(${NUM})\\s*(kgs?|kilos?|lbs?|pounds?)(?:\\s+(?:today|this morning|now))*$`)) ??
    text.match(new RegExp(`^(${NUM})\\s*(kgs?|kilos?|lbs?|pounds?)(?:\\s+(?:today|this morning|now))*$`));
  // "Weighed myself 71.8 after the run": nothing else in it is a number.
  const loose = m ?? text.match(new RegExp(`^(?:i\\s+)?(?:weighed(?: myself)?(?:[ -]in)?|weigh(?:[ -]in)?|(?:my )?weight(?: is| was)?)\\s*(?:at |in at )?(${NUM})\\s*(kgs?|kilos?|lbs?|pounds?)?\\s+(?!reps?|sets?|x\\b|for\\b)[^\\d]{1,40}$`));
  return loose && (m || !matchExercise(q.replace(/\b(?:run|walk|gym|workout)\b/g, ''))) ? weighed(q, text, loose, s) : null;
}

function weighed(q: string, text: string, m: RegExpMatchArray, s: State): Done | null {
  if (/^\d/.test(text) && matchExercise(q)) return null;
  // A bare "65 kg" after sets is about the sets.
  if (/^\d/.test(text) && !/\b(?:morning|today|now|scale)\b/.test(q) && s.chat.findLast((x) => x.card)?.card?.kind === 'workout' && s.chat.slice(-3).some((x) => x.card)) return null;
  const kg = Math.round((/^(?:lb|pound)/.test(m[2] ?? '') ? Number(m[1]) * 0.4536 : Number(m[1])) * 10) / 10;
  const date = dateIn(q) ?? dayKey();
  if (kg < 25 || kg > 350) return { reply: `${kg} kg doesn’t look like a body weight, so I didn’t log it.` };
  const before = [...s.weights].filter((w) => w.date < date).at(-1);
  const known = before ?? s.weights.at(-1);
  if (known && Math.abs(kg - known.kg) > known.kg * 0.2) return { reply: `${kg} kg is far from your last weigh-in of ${known.kg} kg, so I didn’t log it. If it’s in pounds, add “lb”. If it’s right, change it in Profile.` };
  actions.setWeight(kg, date);
  const diff = before ? Math.round((kg - before.kg) * 10) / 10 : 0;
  return { reply: `Logged ${kg} kg for ${when(date)}.${before ? ` That’s ${diff ? `${diff > 0 ? 'up' : 'down'} ${Math.abs(diff)} kg from` : 'the same as'} ${when(before.date)}.` : ''}` };
}

const GOALS = { kcal: ['calorie', 1200, 6000, 'kcal'], protein: ['protein', 30, 400, 'g'], carbs: ['carb', 20, 900, 'g'], fat: ['fat', 20, 300, 'g'], steps: ['step', 1000, 60000, 'steps'], waterMl: ['water', 500, 8000, 'ml'] } as const;

function goal(q: string, s: State): Done | null {
  // Talking about a goal isn't changing it.
  if (/\b(?:ate|eaten|went|over|under|should i|should my|if|wife|husband|his|her|their|friend|hit|reached|missed|close|left|away|from my)\b/.test(q) && !new RegExp(`^${CHANGE}\\b`).test(q)) return null;
  // "Set my calories to 1800 and protein to 150"
  const pairs = new RegExp(`^${CHANGE}\\b|\\b(?:goals?|targets?)\\b`).test(q) ? [...q.replace(/\bkcals?\b/g, ' ').matchAll(new RegExp(`\\b(calorie|protein|carb|fat|step|water)s?(?:\\s+(?:goal|target|intake|limit))?(?:\\s+(?:to|at|of|is|be|should be))?\\s*[:=]?\\s*(${NUM}\\s*(?:k\\b|l\\b|lit(?:er|re)s?)?)`, 'g'))] : [];
  if (pairs.length > 1) return { reply: pairs.map(([, name, n]) => goal(`set my ${name} goal to ${n}`, s)?.reply.replace(' Editing your profile answers works it out again.', '')).filter(Boolean).join(' ') };
  const daily = /\b(?:eat|have|drink|get|hit)\b.*\b(?:a|per|every|each) day\b|\bdaily\b/.test(q) && /\d/.test(q);
  const direct = new RegExp(`^${CHANGE}\\s+(?:my |the )?(?:daily )?(?:calories|protein|carbs|steps)\\s+(?:to|by|at)\\s+\\d`).test(q);
  if (!/\b(?:goals?|targets?|limit)\b/.test(q) && !daily && !direct) return null;
  if (/^(?:did|do|have|is|are|am|was|what|how|show|i (?:hit|reached|met|missed|crossed|beat)|hit|reached|missed|met)\b/.test(q)) return null;
  const text = q.replace(/\bkcals?\b/g, ' calorie ');
  const key = (Object.keys(GOALS) as (keyof typeof GOALS)[]).find((k) => new RegExp(`\\b${GOALS[k][0]}s?\\b`).test(text));
  if (!key && /\d/.test(q) && /\b(?:weigh|weight|kgs?|lbs?)\b/.test(q)) return null;
  if (!key) return /\b(?:lose|gain|build|muscle|fat|weight|bulk|cut)\b/.test(q) ? { reply: 'Your main goal sets your whole plan, so change it in Profile, under Edit answers. I can change single targets here, such as “set my protein goal to 150”.' } : null;
  const [name, min, max, unit] = GOALS[key];
  // "From 140 to 160" ends at 160.
  const m = text.replace(new RegExp(`\\bfrom\\s+${NUM}[a-z ]*?\\s+to\\b`), 'to').match(new RegExp(`(${NUM})\\s*(k\\b|l\\b|lit(?:er|re)s?)?(glass(?:es)?|cups?|bottles?)?`));
  if (!m) return { reply: `Your ${name} target is ${fmtNum(s.goals[key])} ${unit} a day. To change it, say “set my ${name} goal to ${fmtNum(s.goals[key])}” with your number.` };
  let value = Number(m[1]) * (m[2] ? 1000 : m[3] ? (/^bottle/.test(m[3]) ? 500 : 250) : 1);
  if (key === 'waterMl' && !m[3] && value <= 10) value *= 1000;
  if (/\bby\s+\d/.test(q)) value = s.goals[key] + (/\b(?:reduce|lower|decrease|cut|drop)\b/.test(q) ? -value : value);
  value = Math.round(value);
  if (value < min || value > max) return { reply: `I can set a ${name} target between ${fmtNum(min)} and ${fmtNum(max)} ${unit}, so I left it at ${fmtNum(s.goals[key])}.` };
  actions.setGoals({ [key]: value });
  return { reply: `Your ${name} target is now ${fmtNum(value)} ${unit} a day. Editing your profile answers works it out again.` };
}

// ---- Training sessions and opening the editor ---------------------------------------------

function session(q: string, s: State): Done | null {
  if (/^(?:start|begin|resume|continue|open)\s+(?:my |the |a |today's |next )*(?:work ?out|training|session)\b/.test(q)) {
    const running = !!s.activeWorkout;
    actions.startWorkout();
    return { reply: running ? 'Picking up where you left off.' : `Started ${upNext(s).name}. It’s open in Train.`, open: 'train' };
  }
  if (/^(?:i(?:'m| am)?\s+)?(?:finish(?:ed)?|done(?: with)?|completed?|end(?:ed)?|stop(?:ped)?)\s+(?:my |the |today's )*(?:work ?out|training|session|gym)$/.test(q)) {
    const w = s.activeWorkout;
    if (!w) return finished(s, dayKey()).length ? { reply: 'Nice work. It’s in your log for today.' } : { reply: 'Nice work. Tell me what you did, such as “bench 4x8 at 70, then 20 min walk”, and I’ll log it.' };
    if (!w.exercises.some((e) => e.sets.some((x) => x.done))) return { reply: 'No sets are ticked in the workout that’s open. Tick them in Train, or tell me what you did.', open: 'train' };
    actions.finishWorkout();
    return { reply: `Finished ${w.name.split(' ·')[0]}. Nice work.` };
  }
  if (new RegExp(`^(?:edit|open|fix|change|update|modify|show me|let me edit)\\s+(?:the |my |today's |yesterday's |last )*(?:${SLOT_WORD}|work ?out|training|session)(?:\\s+(?:log|entry|from yesterday|yesterday|today))*$`).test(q)) {
    const date = dateIn(q) ?? dayKey();
    const slot = slotIn(q);
    const entry = slot ? mealFor(s, slot, date) : (finished(s, date).at(-1) ?? `There’s no workout logged for ${when(date)}.`);
    return typeof entry === 'string' ? { reply: entry } : { reply: `Opening your ${slot ? slot.toLowerCase() : 'workout'} to edit.`, open: { entry: entry.id } };
  }
  return null;
}

/** "Bench was 65" corrects today's bench when there is one; otherwise it's news. */
export function asCorrection(q: string, text: string, s: State): string {
  const m = q.match(/^(?:the |my )?(.+?)\s+(?:was|were|should be|should have been)\s+(?:only |actually )*\d/);
  const ex = m && matchExercise(m[1]);
  // "Bench was 70 last week" and "the bench was 45 degrees" aren't about today's sets.
  if (ex && !onlyAmount(q.slice(m.index! + m[1].length).replace(/^\s*(?:was|were|should be|should have been)\b/, ''))) return text;
  return ex && currentLog(s, dayKey(), ex.name) ? `correction ${text.replace(/\b(?:was|were|should be|should have been)\b/i, ' ')}` : text;
}

export function command(q: string, s: State, focus: Focus): Done | null {
  if (!q) return null;
  return (
    confirmCards(q, s) ?? followUp(q, s, focus) ?? session(q, s) ?? goal(q, s) ?? water(q, s) ?? weight(q, s) ?? deleteMany(q, s) ?? editSets(q, s) ??
    mealTime(q, s) ?? repeat(q, s) ?? moreOrLess(q, s, focus) ?? editFood(q, s)
  );
}

export { about };
