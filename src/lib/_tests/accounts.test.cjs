/* global __dirname */
// One device, several people: nothing of one account may reach, or wipe, another.
// Run with: npm run test:app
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
const { actions, getState, mergeStates, sync } = require(path.join(OUT, 'store/index.js'));
const { dayKey } = require(path.join(OUT, 'lib/dates.js'));

const copy = () => JSON.parse(JSON.stringify(getState()));
const later = () => { const until = Date.now() + 3; while (Date.now() < until); };
const PROFILE = { name: 'Test', sex: 'female', age: 35, heightCm: 165, weightKg: 70, targetKg: 62, waistCm: null, neckCm: null, hipCm: null, goal: 'lose_fat', activity: 'light', experience: 'beginner', history: [], currentSessions: 1, styles: [], equipment: [], daysPerWeek: 3, sessionMin: 45 };
const eggs = (id) => ({ id, date: dayKey(), time: '13:00', slot: 'Lunch', title: 'Eggs', source: 'chat', items: [{ name: 'Eggs', grams: 150, kcal: 222, protein: 19, carbs: 1, fat: 15 }] });
let n = 0;
const ok = (what, test) => { assert.ok(test, what); n++; };

/** An account with a plan, a workout in progress, a health link and a meal. */
function setUp(id, weightKg) {
  sync.attach(id, null);
  later();
  actions.saveProfile({ ...PROFILE, weightKg });
  actions.startWorkout();
  actions.setHealthLink({ provider: 'google', connectedAt: Date.now(), lastSync: 1 });
  actions.addMeal(eggs(`${id}-eggs`));
  return copy();
}
function whole(who, saved) {
  const s = getState();
  ok(`${who} keeps the profile`, s.profile?.heightCm === 165);
  ok(`${who} keeps the targets`, s.goals.kcal === saved.goals.kcal);
  ok(`${who} keeps the plan`, !!s.program?.length);
  ok(`${who} keeps the open workout`, !!s.activeWorkout);
  ok(`${who} keeps the health link`, s.healthLink?.provider === 'google');
  ok(`${who} sees only their meal`, s.meals.length === 1 && s.meals[0].id === `${who}-eggs`);
}

const bea = setUp('bea', 70);
sync.detach();
ok('signing out leaves nothing', !getState().profile && !getState().meals.length && !getState().profileAt && !getState().activeAt && !getState().linkAt && !getState().accountId);
later();
setUp('ann', 95);
actions.finishWorkout();
actions.setHealthLink(null);
sync.detach();
later();
sync.attach('bea', bea);
whole('bea', bea);

// After looking around the demo and changing the plan there.
sync.detach();
sync.startDemo();
later();
actions.saveProfile({ ...PROFILE, weightKg: 95 });
actions.startWorkout();
sync.detach();
sync.attach('bea', bea);
whole('bea', bea);

// A device an older version left with no data but the last person's timestamps.
sync.detach();
const stale = { ...copy(), accountId: 'bea', savedAt: Date.now() + 1e6, profileAt: Date.now() + 1e6 };
const merged = mergeStates(stale, bea);
ok('a blank copy never replaces a plan', merged.profile?.heightCm === 165 && merged.goals.kcal === bea.goals.kcal);

// Straight from one account to another, with no sign-out between.
sync.attach('bea', bea);
later();
sync.attach('cat', null);
ok('a new account starts empty', !getState().profile && !getState().meals.length && !getState().activeWorkout);

// Two real edits on two devices: the later plan wins, as before.
const older = { ...bea, goals: { ...bea.goals, kcal: 1500 }, profileAt: bea.profileAt + 10 };
ok('the later plan still wins', mergeStates(older, { ...bea, savedAt: bea.savedAt + 1e6 }).goals.kcal === 1500);

console.log(`accounts: ${n} checks passed`);
process.exit(0);
