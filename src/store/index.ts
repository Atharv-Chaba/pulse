// App state: a tiny external store persisted on the device (SQLite on phones, localStorage on web).
import { useSyncExternalStore } from 'react';

import { addDays, dayKey, fromKey, uid } from '@/lib/dates';
import { totals } from '@/lib/foods';
import { buildProgram, computeTargets } from '@/lib/plan';
import { Profile, upgradeProfile } from '@/lib/profile';
import { DEMO_ID, demoState } from './demo';
import { readSaved, writeSaved } from './persist';
import { seedState, withoutSampleWeights } from './seed';
import { nextTemplate, templateExercises } from './templates';
import type { ChatCard, ChatMessage, DayHealth, Goals, HealthLink, Meal, State, Workout, WorkoutExercise } from './types';

const KEY = 'pulse-state-v1';

/** Brings data saved by older versions up to the current shape. */
function upgrade(s: State): State {
  const profile = s.profile ? upgradeProfile(s.profile as unknown as Record<string, unknown>) : null;
  // Programs from before setup v2 stored exercises as tuples; rebuild them from the profile.
  const oldProgram = s.program?.some((d) => d.exercises.some((e) => Array.isArray(e)));
  return {
    ...s,
    removed: Array.isArray(s.removed) ? s.removed : [],
    activeAt: s.activeAt ?? s.activeWorkout?.startedAt ?? 0,
    profile,
    // Accounts made before this was fixed were saved with the sample weigh-ins.
    weights: s.accountId && s.accountId !== DEMO_ID ? withoutSampleWeights(s.weights, !!profile) : s.weights,
    program: oldProgram ? (profile ? buildProgram(profile) : null) : s.program,
  };
}

function load(): State {
  try {
    const raw = readSaved(KEY);
    if (raw) return upgrade({ ...seedState(), ...JSON.parse(raw) });
  } catch {
    // Fall through to a fresh state if storage is unavailable or corrupt.
  }
  return seedState();
}

let state: State = load();
const listeners = new Set<() => void>();
const changeListeners = new Set<() => void>();
let saveTimer: ReturnType<typeof setTimeout> | undefined;

/**
 * Local changes are stamped and announced (cloud sync listens); remote merges are neither.
 * Background changes (health sync) upload too, but don't count as the user's latest edit.
 */
function set(update: Partial<State> | ((s: State) => Partial<State>), opts: { remote?: boolean; background?: boolean; /** The patch is everything: keep nothing of what was here. */ whole?: boolean } = {}) {
  const patch = typeof update === 'function' ? update(state) : update;
  const at = Date.now();
  state = {
    ...(opts.whole ? seedState({ sample: false }) : state),
    ...patch,
    ...(opts.remote || opts.background ? null : { savedAt: at }),
    ...(!opts.remote && 'activeWorkout' in patch ? { activeAt: at } : null),
  };
  listeners.forEach((l) => l());
  if (!opts.remote) changeListeners.forEach((l) => l());
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => writeSaved(KEY, JSON.stringify(state)), 300);
}

export function getState() {
  return state;
}

export const isDemo = (s: State) => s.accountId === DEMO_ID;

/** Called after every local change (not after merges from the server). */
export function onLocalChange(fn: () => void) {
  changeListeners.add(fn);
  return () => {
    changeListeners.delete(fn);
  };
}

// ---- Merging with the server copy ----------------------------------------------------

/** Both lists, one entry per id: the later edit wins, otherwise `b`. */
function unionById<T extends { id: string; editedAt?: number }>(a: T[], b: T[]) {
  const map = new Map(a.map((x) => [x.id, x]));
  for (const x of b) if ((x.editedAt ?? 0) >= (map.get(x.id)?.editedAt ?? 0)) map.set(x.id, x);
  return [...map.values()];
}

const setIds = (w: Workout) => w.exercises.flatMap((e) => e.sets.map((x) => x.id));

/**
 * One day's Coach log from two devices: the later edit decides the sets both have, and sets
 * only one of them has are kept unless they were edited out. If the log was moved to another day
 * meanwhile, those stay on the day they were told, as a log of their own.
 */
function mergeLog(a: Workout, b: Workout): Workout[] {
  const [other, later] = (a.editedAt ?? 0) > (b.editedAt ?? 0) ? [b, a] : [a, b];
  // Logs from before sets had ids can't be told apart, so the later copy stands.
  if ([...setIds(a), ...setIds(b)].includes(undefined)) return [later];
  const droppedSets = [...new Set([...(a.droppedSets ?? []), ...(b.droppedSets ?? [])])];
  const skip = new Set<string | undefined>([...droppedSets, ...setIds(later)]);
  const exercises = later.exercises.map((e) => ({ ...e, sets: e.sets.filter((x) => !droppedSets.includes(x.id!)) }));
  const own: WorkoutExercise[] = [];
  for (const e of other.exercises) {
    const sets = e.sets.filter((x) => !skip.has(x.id));
    if (!sets.length) continue;
    if (other.date !== later.date) {
      own.push({ ...e, sets });
      continue;
    }
    const same = exercises.find((x) => x.name === e.name);
    if (same) same.sets.push(...sets);
    else exercises.push({ ...e, sets });
  }
  const finishedAt = other.date === later.date ? Math.max(a.finishedAt ?? 0, b.finishedAt ?? 0) : later.finishedAt;
  const merged = { ...later, droppedSets, exercises: exercises.filter((e) => e.sets.length), finishedAt };
  // The same id on every device, so later syncs find the same log.
  return own.length ? [merged, { ...other, id: `${other.id}~${other.date}`, editedAt: undefined, droppedSets: [], exercises: own }] : [merged];
}

function mergeWorkouts(older: Workout[], newer: Workout[]) {
  return unionById(older, newer).flatMap((w) => {
    const a = older.find((x) => x.id === w.id);
    const b = newer.find((x) => x.id === w.id);
    return a && b && a !== b && w.source === 'log' ? mergeLog(a, b) : [w];
  });
}

/** Chat from two copies. A card saved on either is saved, so it can't be saved twice. */
function mergeChat(older: ChatMessage[], newer: ChatMessage[]) {
  const was = new Map(older.map((m) => [m.id, m]));
  return unionById(older, newer).map((m) => {
    const o = was.get(m.id);
    return m.card && !m.card.saved && o?.card?.saved ? o : m;
  });
}

/**
 * Takes out deleted workouts. A deleted Coach log keeps any sets added on a device that hadn't
 * heard of the delete, under a new id that every device works out the same way. A set that ended
 * up in two logs, because its card was saved on two devices, stays in one.
 */
function withoutDeleted(workouts: Workout[], gone: Set<string>): Workout[] {
  const seen = new Set<string>();
  const kept = workouts.flatMap((w) => {
    if (w.source !== 'log' || w.by) return gone.has(w.id) ? [] : [w];
    let { id } = w;
    while (gone.has(id)) id += '+';
    const exercises = w.exercises
      .map((e) => ({
        ...e,
        sets: e.sets.filter((x) => {
          if (!x.id) return id === w.id;
          if (seen.has(x.id) || (id !== w.id && gone.has(x.id))) return false;
          seen.add(x.id);
          return true;
        }),
      }))
      .filter((e) => e.sets.length);
    if (!exercises.length) return [];
    return id === w.id && exercises.length === w.exercises.length && exercises.every((e, i) => e.sets.length === w.exercises[i].sets.length) ? [w] : [{ ...w, id, exercises }];
  });
  // Sets rescued from a device that syncs again later join the ones rescued before.
  const byId = new Map<string, Workout>();
  for (const w of kept) {
    const first = byId.get(w.id);
    if (!first) byId.set(w.id, w);
    else {
      const names = [...new Set([...first.exercises, ...w.exercises].map((e) => e.name))];
      const sets = (from: Workout, name: string) => from.exercises.filter((e) => e.name === name).flatMap((e) => e.sets);
      byId.set(w.id, { ...first, exercises: names.map((name) => ({ ...[...first.exercises, ...w.exercises].find((e) => e.name === name)!, sets: [...sets(first, name), ...sets(w, name)] })) });
    }
  }
  return [...byId.values()];
}

/** What the server held at the last sync: shows which side changed a day's water or weight. */
type SyncBase = Pick<State, 'waterMl' | 'weights'>;
let syncBase: SyncBase | null = null;

const MAX_REMOVED = 2000;
const byDate = (ws: State['weights']) => Object.fromEntries(ws.map((w) => [w.date, w.kg]));

type ByDate = Record<string, number>;
/** One number per date. The side that changed since the last sync wins; otherwise the newer copy. */
function mergeDates(local: ByDate, remote: ByDate, remoteNewer: boolean, base?: ByDate): ByDate {
  const out = remoteNewer ? { ...local, ...remote } : { ...remote, ...local };
  if (!base) return out;
  for (const d of Object.keys(out)) {
    if (!(d in local) || !(d in remote)) continue;
    if (local[d] === base[d]) out[d] = remote[d];
    else if (remote[d] === base[d]) out[d] = local[d];
  }
  return out;
}

/**
 * Combines two copies of a user's data. Logs (meals, workouts, chat) are unioned so nothing
 * logged on either device is lost, minus what was deleted on either; settings come from
 * whichever copy changed last.
 */
export function mergeStates(localCopy: State, remoteCopy: State, base?: SyncBase | null): State {
  const local = upgrade(localCopy);
  const remote = upgrade(remoteCopy);
  const newer = remote.savedAt >= local.savedAt ? remote : local;
  const older = newer === remote ? local : remote;
  const removed = [...new Set([...older.removed, ...newer.removed])].slice(-MAX_REMOVED);
  const gone = new Set(removed);
  const workouts = withoutDeleted(mergeWorkouts(older.workouts, newer.workouts), gone);

  // A workout in progress follows its own clock, so other edits elsewhere can't end it.
  const activeFrom = (older.activeAt ?? 0) > (newer.activeAt ?? 0) ? older : newer;
  const active = activeFrom.activeWorkout;

  // Health days come from the copy that read them last.
  const synced = (s: State) => s.healthLink?.lastSync ?? 0;
  const healthFrom = synced(older) > synced(newer) ? older : newer;
  // Answers and targets come from the copy that changed them last, whatever else it did since.
  // A copy with no answers never replaces one that has them, whatever its clock says.
  const planFrom = !older.profile !== !newer.profile ? (older.profile ? older : newer) : (older.profileAt ?? 0) > (newer.profileAt ?? 0) ? older : newer;
  const linkFrom = (older.linkAt ?? 0) > (newer.linkAt ?? 0) ? older : newer;
  const sameLink = older.healthLink && newer.healthLink && older.healthLink.provider === newer.healthLink.provider;

  const weights = mergeDates(byDate(local.weights), byDate(remote.weights), newer === remote, base ? byDate(base.weights) : undefined);
  return {
    ...newer,
    profile: planFrom.profile,
    profileName: planFrom.profileName,
    program: planFrom.program,
    goals: planFrom.goals,
    profileAt: planFrom.profileAt,
    linkAt: linkFrom.linkAt,
    meals: unionById(older.meals, newer.meals).filter((m) => !gone.has(m.id)),
    workouts,
    removed,
    activeWorkout: active && (gone.has(active.id) || workouts.some((w) => w.id === active.id)) ? null : active,
    activeAt: activeFrom.activeAt,
    chat: mergeChat(older.chat, newer.chat).filter((m) => m.card?.saved || !gone.has(m.id)).slice(-200),
    healthLink: sameLink ? healthFrom.healthLink : linkFrom.healthLink,
    health: { ...older.health, ...newer.health, ...healthFrom.health },
    waterMl: mergeDates(local.waterMl, remote.waterMl, newer === remote, base?.waterMl),
    weights: Object.entries(weights).map(([date, kg]) => ({ date, kg })).sort((a, b) => a.date.localeCompare(b.date)),
    savedAt: Math.max(local.savedAt, remote.savedAt),
  };
}

/** Strips the demo history the app ships with. */
function withoutSamples(s: State): State {
  return {
    ...s,
    workouts: s.workouts.filter((w) => !w.id.startsWith('seed-')),
    health: Object.fromEntries(Object.entries(s.health).filter(([, d]) => d.source !== 'sample')),
    weights: withoutSampleWeights(s.weights, !!s.profile),
    chat: s.chat.length ? s.chat : seedState({ sample: false }).chat,
  };
}

export const sync = {
  /**
   * Called when an account signs in. Data already on this device with no account (first
   * sign-in) moves into the account; another account's local data is replaced.
   */
  attach(accountId: string, remote: State | null) {
    const local = state.accountId === accountId || state.accountId === null ? withoutSamples(state) : seedState({ sample: false });
    // Clocks left with nothing to date (by versions before this one, at sign-out) must not win a merge.
    const base = { ...local, accountId, activeAt: local.activeWorkout || state.accountId === accountId ? local.activeAt : 0, linkAt: local.healthLink || state.accountId === accountId ? local.linkAt : 0 };
    const next = remote ? mergeStates(base, { ...seedState({ sample: false }), ...remote, accountId }) : base;
    set(next, { remote: true, whole: true });
    syncBase = remote ? { waterMl: remote.waterMl ?? {}, weights: remote.weights ?? [] } : null;
  },
  /** Fills this device with the demo person's data. Nothing in demo mode is uploaded. */
  startDemo() {
    set(demoState(), { remote: true, whole: true });
    syncBase = null;
  },
  applyRemote(remote: State) {
    const copy = { ...seedState({ sample: false }), ...remote, accountId: state.accountId };
    const merged = mergeStates(state, copy, syncBase);
    // A workout edited elsewhere (by Claude, say): the Coach cards it came from show the edit too.
    const chat = merged.workouts
      .filter((w) => w.source === 'log' && w.editedAt && w.editedAt !== state.workouts.find((x) => x.id === w.id)?.editedAt)
      .reduce((c, w) => syncWorkoutCards({ ...merged, chat: c }, w), merged.chat);
    set({ ...merged, chat }, { remote: true });
    syncBase = copy;
  },
  /** The server now holds this copy. */
  markSynced(saved: State) {
    syncBase = saved;
  },
  /** Signs out: this device keeps nothing of the account's data. */
  detach() {
    set(seedState({ sample: false }), { remote: true, whole: true });
    syncBase = null;
  },
};

export function useStore<T>(selector: (s: State) => T): T {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => selector(state),
    () => selector(state)
  );
}

// ---- Derived data -------------------------------------------------------------

export function dayTotals(s: State, date: string) {
  return totals(s.meals.filter((m) => m.date === date).flatMap((m) => m.items));
}

export function workoutVolume(w: Workout) {
  return w.exercises.reduce(
    (v, e) => v + e.sets.filter((x) => x.done).reduce((a, x) => a + x.kg * x.reps, 0),
    0
  );
}

export function doneSets(w: Workout) {
  return w.exercises.reduce((n, e) => n + e.sets.filter((x) => x.done).length, 0);
}

export function lastWorkout(s: State) {
  return [...s.workouts].sort((a, b) => (b.finishedAt ?? 0) - (a.finishedAt ?? 0))[0];
}

export function upNext(s: State) {
  // Sets logged in words aren't a program day, so they don't move the rotation.
  return nextTemplate(lastWorkout({ ...s, workouts: s.workouts.filter((w) => w.source !== 'log') })?.name, s.program);
}

export function previousSetsFor(s: State, exercise: string) {
  const done = (w: Workout) => w.exercises.find((e) => e.name === exercise)?.sets.filter((x) => x.done) ?? [];
  const w = [...s.workouts].sort((a, b) => (b.finishedAt ?? 0) - (a.finishedAt ?? 0)).find((x) => done(x).length);
  return w ? done(w) : [];
}

/** Gives every set its own id; a set copied from another gets a new one. */
function withSetIds(exercises: WorkoutExercise[]): WorkoutExercise[] {
  const seen = new Set<string>();
  return exercises.map((e) => ({
    ...e,
    sets: e.sets.map((x) => {
      const id = x.id && !seen.has(x.id) ? x.id : uid();
      seen.add(id);
      return { ...x, id };
    }),
  }));
}

/** An edited Coach log, noting which sets the edit took out. */
function editedLog(was: Workout | undefined, now: Workout): Workout {
  const left = new Set(setIds(now));
  const gone = was ? setIds(was).filter((id): id is string => !!id && !left.has(id)) : [];
  return { ...now, editedAt: Date.now(), droppedSets: [...(was?.droppedSets ?? []), ...gone] };
}

/** The saved workout a Coach card went into; cards from before they kept its id are matched by day. */
export function workoutOf(s: State, card: Workout) {
  return s.workouts.find((w) => w.id === card.id) ?? s.workouts.find((w) => w.date === card.date && w.source === 'log' && !w.by);
}

/** Brings the Coach cards behind an edited workout up to date. An exercise told in two messages can't be split, so those stay. */
function syncWorkoutCards(s: State, edited: Workout): ChatMessage[] {
  const mine = (c?: ChatCard) => c?.kind === 'workout' && c.saved && workoutOf(s, c.workout)?.id === edited.id;
  const told = s.chat.flatMap((m) => (mine(m.card) && m.card?.kind === 'workout' ? m.card.workout.exercises.map((e) => e.name) : []));
  return s.chat.map((m) => {
    if (!mine(m.card) || m.card?.kind !== 'workout') return m;
    const exercises = m.card.workout.exercises.flatMap((e) =>
      told.filter((n) => n === e.name).length > 1 ? [e] : edited.exercises.filter((x) => x.name === e.name)
    );
    return { ...m, editedAt: edited.editedAt, card: { ...m.card, workout: { ...m.card.workout, id: edited.id, date: edited.date, exercises } } };
  });
}

/** Takes one logged group of sets out of a day's exercises and puts another in its place. */
function swapSets(day: WorkoutExercise[], out: WorkoutExercise[], into: WorkoutExercise[]): WorkoutExercise[] | null {
  const next = day.map((e) => ({ ...e, sets: [...e.sets] }));
  const key = (sets: WorkoutExercise['sets']) => sets.map((x) => `${x.kg}x${x.reps}x${x.km ?? ''}`).join();
  for (const e of out) {
    const at = next.find((x) => x.name === e.name);
    const n = e.sets.length;
    let from = (at?.sets.length ?? 0) - n;
    while (at && from >= 0 && key(at.sets.slice(from, from + n)) !== key(e.sets)) from--;
    if (!at || from < 0) return null;
    const replacement = into.find((x) => x.name === e.name);
    at.sets.splice(from, n, ...(replacement?.sets ?? []));
  }
  for (const e of into) {
    if (out.some((x) => x.name === e.name)) continue;
    const at = next.find((x) => x.name === e.name);
    if (at) at.sets.push(...e.sets);
    else next.push({ ...e, sets: [...e.sets] });
  }
  return next.filter((e) => e.sets.length);
}

// ---- Actions ------------------------------------------------------------------

/** What came back after a delete gets a new id, so whatever still knows the old one can find it. */
const renamed = new Map<string, string>();
export function currentId(id: string) {
  while (renamed.has(id)) id = renamed.get(id)!;
  return id;
}

export const actions = {
  addMeal(meal: Meal) {
    set((s) => ({ meals: [...s.meals.filter((m) => m.id !== meal.id), meal] }));
  },

  addWorkout(w: Workout) {
    set((s) => ({ workouts: [...s.workouts, w] }));
  },

  /** Deletes a logged meal or finished workout, on every device. */
  removeEntry(old: string) {
    const id = currentId(old);
    set((s) => {
      const w = s.workouts.find((x) => x.id === id);
      // For a Coach log, also which sets went: another device may have added more to it.
      const ids = [id, ...(w?.source === 'log' ? setIds(w).filter((x): x is string => !!x) : [])];
      return {
        meals: s.meals.filter((m) => m.id !== id),
        workouts: s.workouts.filter((x) => x.id !== id),
        removed: [...s.removed.filter((x) => !ids.includes(x)), ...ids].slice(-MAX_REMOVED),
      };
    });
  },

  /** Saves an edited meal or workout, putting it back if it was deleted meanwhile. */
  updateEntry(told: Meal | Workout) {
    const entry = { ...told, id: currentId(told.id) };
    const edited = { ...entry, editedAt: Date.now() };
    if (!state.meals.some((m) => m.id === entry.id) && !state.workouts.some((w) => w.id === entry.id)) return actions.restoreEntry(edited);
    // What "it" means next in Coach, wherever the edit was made.
    const touch = (chat: ChatMessage[]) => chat.map((m) => (m.card?.saved && (m.card.kind === 'meal' ? m.card.meal.id : m.card.workout.id) === entry.id ? { ...m, touched: chat.at(-1)?.id, ...(m.card!.kind === 'meal' && 'slot' in edited ? { card: { ...m.card!, meal: edited } } : null) } : m));
    if ('slot' in edited) return set((s) => ({ meals: s.meals.map((m) => (m.id === edited.id ? edited : m)), chat: touch(s.chat) }));
    const workout = edited.source === 'log' ? editedLog(state.workouts.find((w) => w.id === entry.id), { ...edited, exercises: withSetIds(edited.exercises) }) : edited;
    set((s) => ({
      workouts: s.workouts.map((w) => (w.id === workout.id ? workout : w)),
      chat: touch(workout.source === 'log' ? syncWorkoutCards(s, workout) : s.chat),
    }));
  },

  /** Undoes a delete. It gets a new id, because other devices were told to drop the old one. */
  restoreEntry(entry: Meal | Workout) {
    // Already back, by "undo" in Coach or the other way round.
    const at = currentId(entry.id);
    if (at !== entry.id && [...state.meals, ...state.workouts].some((e) => e.id === at)) return;
    const back = { ...entry, id: uid() };
    renamed.set(at, back.id);
    set((s) => {
      const chat = s.chat.map((m): ChatMessage => {
        if (m.card?.kind === 'meal' && 'slot' in back && [entry.id, at].includes(m.card.meal.id)) return { ...m, card: { ...m.card, meal: back } };
        if (m.card?.kind === 'workout' && !('slot' in back) && [entry.id, at].includes(m.card.workout.id)) return { ...m, card: { ...m.card, workout: { ...m.card.workout, id: back.id } } };
        return m;
      });
      return 'slot' in back ? { chat, meals: [...s.meals, back] } : { chat, workouts: [...s.workouts, back] };
    });
  },

  /** A weigh-in told to Coach. */
  setWeight(kg: number, date = dayKey()) {
    actions.setWeights([...state.weights.filter((w) => w.date !== date), { date, kg }].sort((a, b) => a.date.localeCompare(b.date)));
  },
  setWeights(weights: State['weights']) {
    set({ weights });
  },

  /** Daily targets set by hand; they last until the profile answers change. */
  setGoals(goals: Partial<Goals>) {
    set((s) => ({ goals: { ...s.goals, ...goals }, profileAt: Date.now() }));
  },

  addWater(ml: number, date = dayKey()) {
    set((s) => ({ waterMl: { ...s.waterMl, [date]: Math.max(0, (s.waterMl[date] ?? 0) + ml) } }));
  },

  setHealthLink(link: HealthLink | null, opts: { background?: boolean } = {}) {
    const changed = link?.connectedAt !== state.healthLink?.connectedAt;
    set({ healthLink: link, ...(changed ? { linkAt: Date.now() } : null) }, opts);
  },

  /** Merges synced health days and weigh-ins. The first real sync drops the sample history. */
  mergeHealth(days: DayHealth[], weights: { date: string; kg: number }[]) {
    set((s) => {
      const base = Object.fromEntries(Object.entries(s.health).filter(([, d]) => d.source !== 'sample'));
      for (const d of days) base[d.date] = d;
      const kgByDate = new Map(s.weights.map((w) => [w.date, w.kg]));
      if (weights.length) {
        // Real weigh-ins replace sample weights; same-day entries keep the latest reading.
        if (s.healthLink && Object.values(s.health).some((d) => d.source === 'sample')) kgByDate.clear();
        for (const w of weights) kgByDate.set(w.date, w.kg);
      }
      const merged = [...kgByDate.entries()].map(([date, kg]) => ({ date, kg })).sort((a, b) => a.date.localeCompare(b.date));
      return {
        health: base,
        weights: merged,
        healthLink: s.healthLink ? { ...s.healthLink, lastSync: Date.now(), error: null } : null,
      };
    }, { background: true });
  },

  pushMessages(...msgs: ChatMessage[]) {
    set((s) => ({ chat: [...s.chat, ...msgs].slice(-200) }));
  },

  /**
   * Adds sets told to Coach to that day's log. Several messages in a day build one session,
   * and repeated exercises extend the same exercise rather than starting a new one.
   */
  logSets(told: WorkoutExercise[], date = dayKey()): string {
    const logged = withSetIds(told);
    // A past day keeps the time of day it was told.
    const at = Date.now() - (fromKey(dayKey()).getTime() - fromKey(date).getTime());
    let id = '';
    set((s) => {
      const existing = s.workouts.find((w) => w.date === date && w.source === 'log' && !w.by);
      const merge = (into: WorkoutExercise[]) => {
        const out = into.map((e) => ({ ...e, sets: [...e.sets] }));
        for (const e of logged) {
          // A minute of jumping jacks isn't one rep of them.
          const same = out.find((x) => x.name === e.name && (x.unit ?? 'reps') === (e.unit ?? 'reps'));
          const fresh = e.sets.filter((x) => !out.some((o) => o.sets.some((y) => y.id === x.id)));
          if (!fresh.length) continue;
          if (same) same.sets.push(...fresh);
          else out.push({ ...e, sets: fresh });
        }
        return out;
      };
      if (existing) {
        id = existing.id;
        return { workouts: s.workouts.map((w) => (w === existing ? { ...w, finishedAt: at, exercises: merge(w.exercises) } : w)) };
      }
      const w: Workout = { id: uid(), date, name: 'Logged workout', source: 'log', startedAt: at, finishedAt: at, exercises: merge([]) };
      id = w.id;
      return { workouts: [...s.workouts, w] };
    });
    return id;
  },

  /** Puts back a card that wasn't saved, as it was. */
  putDraft(told: ChatMessage) {
    // It may have come back before, under another id.
    const was = { ...told, id: currentId(told.id) };
    set((s) => {
      const there = s.chat.some((m) => m.id === was.id);
      // New ids for whatever other devices may have been told to drop.
      const card = was.card?.kind === 'meal' ? { ...was.card, meal: { ...was.card.meal, id: uid() } } : was.card;
      const message = { ...was, card, id: there ? was.id : uid() };
      if (!there) renamed.set(was.id, message.id);
      return {
        chat: there ? s.chat.map((m) => (m.id === message.id ? message : m)) : [...s.chat, message],
        removed: s.removed.filter((id) => id !== message.id),
      };
    });
  },

  /** Takes back a Coach card that was never saved. */
  dropCard(messageId: string) {
    set((s) => ({ chat: s.chat.filter((m) => m.id !== messageId || m.card?.saved), removed: [...s.removed, messageId].slice(-MAX_REMOVED) }));
  },

  /** Confirm a draft card from Coach: saves the meal/workout and marks the card saved. */
  saveCard(messageId: string) {
    const msg = state.chat.find((m) => m.id === messageId);
    if (!msg?.card || msg.card.saved) return;
    let card: ChatCard = { ...msg.card, saved: true };
    if (card.kind === 'meal') actions.addMeal(card.meal);
    // The card points at the day's log its sets went into.
    else {
      // Ids that come from the card, so saving it on two devices gives the same sets.
      const exercises = withSetIds(card.workout.exercises.map((e, i) => ({ ...e, sets: e.sets.map((x, j) => ({ ...x, id: x.id ?? `${messageId}-${i}-${j}` })) })));
      card = { ...card, workout: { ...card.workout, exercises, id: actions.logSets(exercises, card.workout.date) } };
    }
    set((s) => ({
      chat: s.chat.map((m) => (m.id === messageId ? { ...m, card } : m)),
    }));
  },

  /** Replaces a Coach card, and the entry it was saved as. False when that entry has since changed. */
  amendCard(messageId: string, card: ChatCard): boolean {
    const was = state.chat.find((m) => m.id === messageId)?.card;
    if (!was || was.kind !== card.kind) return false;
    const patch: Partial<State> = {};
    if (was.saved && card.kind === 'meal') {
      const { meal } = card;
      patch.meals = state.meals.map((m) => (m.id === meal.id ? { ...meal, editedAt: Date.now() } : m));
    } else if (was.saved && was.kind === 'workout' && card.kind === 'workout') {
      // Saved sets were merged into the day's log, so swap exactly the ones this card added.
      const log = workoutOf(state, was.workout);
      const moved = card.workout.date !== was.workout.date;
      card = { ...card, workout: { ...card.workout, exercises: withSetIds(card.workout.exercises) } };
      const exercises = log && swapSets(log.exercises, was.workout.exercises, moved ? [] : card.workout.exercises);
      if (!exercises) return false;
      if (!exercises.length) actions.removeEntry(log.id);
      else patch.workouts = state.workouts.map((w) => (w === log ? editedLog(w, { ...w, exercises }) : w));
      if (moved) {
        set(patch);
        delete patch.workouts;
        card = { ...card, workout: { ...card.workout, id: actions.logSets(card.workout.exercises, card.workout.date) } };
      }
    }
    set((s) => ({ ...patch, chat: s.chat.map((m) => (m.id === messageId ? { ...m, card, touched: s.chat.at(-1)?.id, editedAt: Date.now() } : m)) }));
    return true;
  },

  startWorkout() {
    if (state.activeWorkout) return;
    const t = upNext(state);
    set({
      activeWorkout: {
        id: uid(),
        date: dayKey(),
        name: `${t.name} · ${t.focus}`,
        source: 'plan',
        startedAt: Date.now(),
        exercises: templateExercises(t, state),
      },
    });
  },

  /** Saves the profile, then recomputes daily targets and the training program from it. */
  saveProfile(profile: Profile) {
    const { goals } = computeTargets(profile);
    const today = dayKey();
    const known = state.weights.at(-1)?.kg;
    set((s) => ({
      profile,
      profileAt: Date.now(),
      profileName: profile.name.trim(),
      goals,
      program: buildProgram(profile),
      // Only a new number is a weigh-in; saving other answers leaves the history alone.
      weights: known === profile.weightKg ? s.weights : [...s.weights.filter((w) => w.date !== today), { date: today, kg: profile.weightKg }],
    }));
  },

  toggleSet(ei: number, si: number) {
    set((s) => {
      if (!s.activeWorkout) return {};
      const exercises = s.activeWorkout.exercises.map((e, i) =>
        i !== ei ? e : { ...e, sets: e.sets.map((x, j) => (j === si ? { ...x, done: !x.done } : x)) }
      );
      return { activeWorkout: { ...s.activeWorkout, exercises } };
    });
  },

  adjustSet(ei: number, si: number, field: 'kg' | 'reps', delta: number) {
    set((s) => {
      if (!s.activeWorkout) return {};
      const exercises = s.activeWorkout.exercises.map((e, i) =>
        i !== ei
          ? e
          : { ...e, sets: e.sets.map((x, j) => (j === si ? { ...x, [field]: Math.max(0, x[field] + delta) } : x)) }
      );
      return { activeWorkout: { ...s.activeWorkout, exercises } };
    });
  },

  addSet(ei: number) {
    set((s) => {
      if (!s.activeWorkout) return {};
      const exercises = s.activeWorkout.exercises.map((e, i) => {
        if (i !== ei) return e;
        const last = e.sets[e.sets.length - 1] ?? { kg: 0, reps: 8 };
        return { ...e, sets: [...e.sets, { kg: last.kg, reps: last.reps, done: false }] };
      });
      return { activeWorkout: { ...s.activeWorkout, exercises } };
    });
  },

  finishWorkout() {
    const w = state.activeWorkout;
    if (!w) return;
    const finished = {
      ...w,
      finishedAt: Date.now(),
      exercises: w.exercises.filter((e) => e.sets.some((x) => x.done)),
    };
    set((s) => ({
      activeWorkout: null,
      workouts: finished.exercises.length ? [...s.workouts, finished] : s.workouts,
    }));
  },

  discardWorkout() {
    set({ activeWorkout: null });
  },

  /** Wipes sample history so real logging starts clean. */
  clearSampleData() {
    set((s) => ({
      meals: [],
      workouts: [],
      weights: s.profile ? [{ date: dayKey(), kg: s.profile.weightKg }] : [],
      chat: [],
      health: {},
      waterMl: {},
      activeWorkout: null,
    }));
  },
};

export { addDays, dayKey };
