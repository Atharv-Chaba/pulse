// App state: a tiny external store persisted on the device (SQLite on phones, localStorage on web).
import { useSyncExternalStore } from 'react';

import { addDays, dayKey, uid } from '@/lib/dates';
import { totals } from '@/lib/foods';
import { buildProgram, computeTargets } from '@/lib/plan';
import { Profile, upgradeProfile } from '@/lib/profile';
import { DEMO_ID, demoState } from './demo';
import { readSaved, writeSaved } from './persist';
import { seedState, withoutSampleWeights } from './seed';
import { nextTemplate, templateExercises } from './templates';
import type { ChatMessage, DayHealth, HealthLink, Meal, State, Workout, WorkoutExercise } from './types';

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
function set(update: Partial<State> | ((s: State) => Partial<State>), opts: { remote?: boolean; background?: boolean } = {}) {
  const patch = typeof update === 'function' ? update(state) : update;
  const at = Date.now();
  state = {
    ...state,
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

function unionById<T extends { id: string }>(a: T[], b: T[]) {
  const map = new Map(a.map((x) => [x.id, x]));
  for (const x of b) map.set(x.id, x);
  return [...map.values()];
}

/** What the server held at the last sync: shows which side changed a day's water or weight. */
type SyncBase = Pick<State, 'waterMl' | 'weights'>;
let syncBase: SyncBase | null = null;

const MAX_REMOVED = 500;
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
  const workouts = unionById(older.workouts, newer.workouts).filter((w) => !gone.has(w.id));

  // A workout in progress follows its own clock, so other edits elsewhere can't end it.
  const activeFrom = (older.activeAt ?? 0) > (newer.activeAt ?? 0) ? older : newer;
  const active = activeFrom.activeWorkout;

  // Health days come from the copy that read them last.
  const synced = (s: State) => s.healthLink?.lastSync ?? 0;
  const healthFrom = synced(older) > synced(newer) ? older : newer;
  const sameLink = older.healthLink && newer.healthLink && older.healthLink.provider === newer.healthLink.provider;

  const weights = mergeDates(byDate(local.weights), byDate(remote.weights), newer === remote, base ? byDate(base.weights) : undefined);
  return {
    ...newer,
    meals: unionById(older.meals, newer.meals).filter((m) => !gone.has(m.id)),
    workouts,
    removed,
    activeWorkout: active && (gone.has(active.id) || workouts.some((w) => w.id === active.id)) ? null : active,
    activeAt: activeFrom.activeAt,
    chat: unionById(older.chat, newer.chat).slice(-200),
    healthLink: sameLink ? healthFrom.healthLink : newer.healthLink,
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
    const base = { ...local, accountId };
    const next = remote ? mergeStates(base, { ...seedState({ sample: false }), ...remote, accountId }) : base;
    set(next, { remote: true });
    syncBase = remote ? { waterMl: remote.waterMl ?? {}, weights: remote.weights ?? [] } : null;
  },
  /** Fills this device with the demo person's data. Nothing in demo mode is uploaded. */
  startDemo() {
    set(demoState(), { remote: true });
    syncBase = null;
  },
  applyRemote(remote: State) {
    const copy = { ...seedState({ sample: false }), ...remote, accountId: state.accountId };
    set(mergeStates(state, copy, syncBase), { remote: true });
    syncBase = copy;
  },
  /** The server now holds this copy. */
  markSynced(saved: State) {
    syncBase = saved;
  },
  /** Signs out: this device keeps nothing of the account's data. */
  detach() {
    set(seedState({ sample: false }), { remote: true });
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
  const w = [...s.workouts]
    .sort((a, b) => (b.finishedAt ?? 0) - (a.finishedAt ?? 0))
    .find((x) => x.exercises.some((e) => e.name === exercise));
  return w?.exercises.find((e) => e.name === exercise)?.sets ?? [];
}

// ---- Actions ------------------------------------------------------------------

export const actions = {
  addMeal(meal: Meal) {
    set((s) => ({ meals: [...s.meals, meal] }));
  },

  addWorkout(w: Workout) {
    set((s) => ({ workouts: [...s.workouts, w] }));
  },

  /** Deletes a logged meal or finished workout, on every device. */
  removeEntry(id: string) {
    set((s) => ({
      meals: s.meals.filter((m) => m.id !== id),
      workouts: s.workouts.filter((w) => w.id !== id),
      removed: [...s.removed.filter((x) => x !== id), id].slice(-MAX_REMOVED),
    }));
  },

  addWater(ml: number, date = dayKey()) {
    set((s) => ({ waterMl: { ...s.waterMl, [date]: Math.max(0, (s.waterMl[date] ?? 0) + ml) } }));
  },

  setHealthLink(link: HealthLink | null, opts: { background?: boolean } = {}) {
    set({ healthLink: link }, opts);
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
   * Adds sets told to Coach to today's log. Several messages in a day build one session,
   * and repeated exercises extend the same exercise rather than starting a new one.
   */
  logSets(logged: WorkoutExercise[]) {
    const today = dayKey();
    set((s) => {
      const existing = s.workouts.find((w) => w.date === today && w.source === 'log' && !w.by);
      const merge = (into: WorkoutExercise[]) => {
        const out = into.map((e) => ({ ...e, sets: [...e.sets] }));
        for (const e of logged) {
          const same = out.find((x) => x.name === e.name);
          if (same) same.sets.push(...e.sets);
          else out.push({ ...e, sets: [...e.sets] });
        }
        return out;
      };
      if (existing) {
        return { workouts: s.workouts.map((w) => (w === existing ? { ...w, finishedAt: Date.now(), exercises: merge(w.exercises) } : w)) };
      }
      const w: Workout = { id: uid(), date: today, name: 'Logged workout', source: 'log', startedAt: Date.now(), finishedAt: Date.now(), exercises: merge([]) };
      return { workouts: [...s.workouts, w] };
    });
  },

  /** Confirm a draft card from Coach: saves the meal/workout and marks the card saved. */
  saveCard(messageId: string) {
    const msg = state.chat.find((m) => m.id === messageId);
    if (!msg?.card || msg.card.saved) return;
    if (msg.card.kind === 'meal') actions.addMeal(msg.card.meal);
    else actions.logSets(msg.card.workout.exercises);
    set((s) => ({
      chat: s.chat.map((m) => (m.id === messageId && m.card ? { ...m, card: { ...m.card, saved: true } } : m)),
    }));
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
    set((s) => ({
      profile,
      profileName: profile.name.trim(),
      goals,
      program: buildProgram(profile),
      weights: [...s.weights.filter((w) => w.date !== today), { date: today, kg: profile.weightKg }],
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
