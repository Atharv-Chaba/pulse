// Edit something already logged: a meal's foods, amounts, slot and day, or a workout's sets.
import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Platform, Pressable, useWindowDimensions, View } from 'react-native';

import { Amount } from '@/components/amount';
import { Field, TextField } from '@/components/form';
import { Icon } from '@/components/icon';
import { MacroLine } from '@/components/log-cards';
import { removeWithUndo } from '@/components/undo';
import { Button, Card, Chip, IconButton, Row, Screen, Segmented, T } from '@/components/ui';
import { isActivity } from '@/lib/activities';
import { confirmThen } from '@/lib/confirm';
import { addDays, fmtNum, fromKey, uid } from '@/lib/dates';
import { ALL_EXERCISES, matchExercise, unitOf } from '@/lib/exercises';
import { FoodItem, FOODS, itemFor, scaleItem, totals, onlyKcal } from '@/lib/foods';
import { goBack } from '@/lib/nav';
import { parseLog } from '@/lib/parse';
import { useToday } from '@/lib/today';
import { actions, useStore } from '@/store';
import type { Meal, MealSlot, Workout, WorkoutExercise } from '@/store/types';
import { colors } from '@/theme/tokens';

const SLOTS = ['Breakfast', 'Lunch', 'Snack', 'Dinner'] as const satisfies readonly MealSlot[];

function dayName(key: string, today: string) {
  if (key === today) return 'Today';
  if (key === addDays(today, -1)) return 'Yesterday';
  return fromKey(key).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
}

/** Moves an entry to another day; never into the future. */
function DayPicker({ value, onChange }: { value: string; onChange: (key: string) => void }) {
  const today = useToday();
  const last = value >= today;
  return (
    <Row style={{ justifyContent: 'space-between' }}>
      <T v="strong">Day</T>
      <Row gap={4}>
        <IconButton label="Day before" onPress={() => onChange(addDays(value, -1))}>
          <Icon name="back" size={18} />
        </IconButton>
        <T v="number" style={{ minWidth: 96, textAlign: 'center' }}>{dayName(value, today)}</T>
        <IconButton label="Day after" onPress={() => !last && onChange(addDays(value, 1))} style={{ opacity: last ? 0.3 : 1 }}>
          <Icon name="chevron" size={18} />
        </IconButton>
      </Row>
    </Row>
  );
}

function RemoveButton({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={{ width: 44, height: 44, marginRight: -10, alignItems: 'center', justifyContent: 'center' }}>
      <Icon name="close" size={16} color={colors.muted} />
    </Pressable>
  );
}

function Frame({ title, dirty, pending, canSave, blocked, gone, onSave, onDelete, children }: { title: string; dirty: boolean; /** Typed in the add box but not added. */ pending: string; canSave: boolean; blocked: string; gone: boolean; onSave: () => void; onDelete: () => void; children: React.ReactNode }) {
  const [asked, setAsked] = useState('');
  return (
    <Screen>
      <Row gap={12}>
        <IconButton label="Back" onPress={() => (dirty || pending ? confirmThen('Discard your changes?', 'This entry stays as it was.', 'Discard', goBack) : goBack())}>
          <Icon name="back" size={20} />
        </IconButton>
        <T v="title" style={{ flex: 1, fontSize: 24 }}>{title}</T>
      </Row>
      {children}
      {gone && <T accessibilityRole="alert" style={{ color: colors.carbs, lineHeight: 20 }}>This entry was deleted on another device. Saving adds it back.</T>}
      {!canSave && <T accessibilityRole="alert" style={{ color: colors.carbs, lineHeight: 20 }}>{blocked}</T>}
      {!!pending && asked === pending && <T accessibilityRole="alert" style={{ color: colors.carbs, lineHeight: 20 }}>“{pending}” isn’t added yet. Add it, or clear the box to save without it.</T>}
      <Button title="Save changes" onPress={() => (pending ? setAsked(pending) : onSave())} disabled={!canSave || (!dirty && !gone && !pending)} />
      {!gone && <Button title="Delete" kind="ghost" onPress={onDelete} />}
    </Screen>
  );
}

// ---- Meals -----------------------------------------------------------------------

type FoodRow = { key: string; base: FoodItem; item: FoodItem };
const foodRow = (item: FoodItem): FoodRow => ({ key: uid(), base: item, item });

function OwnFood({ name, onAdd }: { name: string; onAdd: (item: FoodItem) => void }) {
  const [v, setV] = useState({ grams: 100, kcal: 0, protein: 0, carbs: 0, fat: 0 });
  const field = (k: keyof typeof v, label: string, step: number, max: number) => (
    <Row style={{ justifyContent: 'space-between' }}>
      <T>{label}</T>
      <Amount label={label} value={v[k]} step={step} min={k === 'grams' ? 1 : 0} max={max} onChange={(n) => setV((x) => ({ ...x, [k]: Math.round(n) }))} />
    </Row>
  );
  return (
    <View style={{ gap: 8 }}>
      <T style={{ color: colors.textSoft, lineHeight: 20 }}>“{name}” isn’t in Pulse’s food list. Enter what’s on the label for the amount you ate.</T>
      {field('grams', 'Amount, g', 10, 5000)}
      {field('kcal', 'Calories', 10, 10000)}
      {field('protein', 'Protein, g', 1, 1000)}
      {field('carbs', 'Carbs, g', 1, 1000)}
      {field('fat', 'Fat, g', 1, 1000)}
      <Button title={`Add ${name}`} kind="secondary" disabled={!v.kcal && !v.protein && !v.carbs && !v.fat} onPress={() => onAdd({ name, ...v })} />
    </View>
  );
}

function AddFood({ text, setText, onAdd }: { text: string; setText: (t: string) => void; onAdd: (items: FoodItem[]) => void }) {
  const [unknown, setUnknown] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const q = text.trim().toLowerCase();
  const matches = q.length > 1 ? FOODS.filter((f) => [f.name.toLowerCase(), ...f.aliases].some((a) => a.includes(q))).slice(0, 4) : [];
  function add(items: FoodItem[]) {
    onAdd(items);
    setText('');
    setUnknown(null);
    setNote('');
  }
  function submit() {
    const { foods: found, notes, unknown: missed } = parseLog(text);
    if (found.length) {
      add(found);
      setNote([...notes, ...(missed.length ? [`Not added: ${missed.join(', ')}.`] : [])].join(' '));
    } else if (notes.length) setNote(notes.join(' '));
    else if (q) setUnknown(text.trim());
  }
  return (
    <Field label="Add food" hint={note}>
      <Row>
        <TextField label="Food to add" value={text} onChangeText={(t) => { setText(t); setUnknown(null); }} placeholder="2 slices of toast" onSubmitEditing={submit} submitBehavior="submit" returnKeyType="done" style={{ flex: 1, minWidth: 0 }} />
        <Button title="Add" kind="secondary" onPress={submit} disabled={!q} />
      </Row>
      {matches.length > 0 && !unknown && (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {matches.map((f) => <Chip key={f.name} label={f.name} onPress={() => add([itemFor(f, f.unitGrams)])} />)}
        </View>
      )}
      {unknown && <OwnFood key={unknown} name={unknown} onAdd={(i) => add([i])} />}
    </Field>
  );
}

function EditMeal({ meal, gone }: { meal: Meal; gone: boolean }) {
  const [text, setText] = useState('');
  const [slot, setSlot] = useState<MealSlot>(meal.slot);
  const [date, setDate] = useState(meal.date);
  const [rows, setRows] = useState(() => meal.items.map(foodRow));
  const items = rows.map((r) => r.item);
  const foodsChanged = JSON.stringify(items) !== JSON.stringify(meal.items);
  const dirty = foodsChanged || slot !== meal.slot || date !== meal.date;

  function add(found: FoodItem[]) {
    setRows((xs) => {
      const next = [...xs];
      for (const f of found) {
        const at = next.findIndex((r) => r.item.name === f.name && r.item.grams > 0);
        if (at < 0) next.push(foodRow(f));
        else next[at] = { ...next[at], item: scaleItem(next[at].base, next[at].item.grams + f.grams) };
      }
      return next;
    });
  }
  function save() {
    const names = (xs: FoodItem[]) => xs.map((i) => i.name).join(', ');
    // A name someone gave the meal ("Chicken rice bowl") stays while its foods do.
    const title = names(items) === names(meal.items) ? meal.title : names(items);
    actions.updateEntry({ ...meal, slot, date, items, title });
    goBack();
  }

  return (
    <Frame title="Edit meal" dirty={dirty} pending={text.trim()} canSave={items.length > 0} blocked="Add at least one food, or delete this meal." gone={gone} onSave={save} onDelete={() => { removeWithUndo(meal); goBack(); }}>
      <Card>
        <Segmented label="Meal" options={SLOTS} value={slot} onChange={setSlot} />
        <DayPicker value={date} onChange={setDate} />
      </Card>
      <Card style={{ gap: 12 }}>
        {rows.map((r) => (
          <Row key={r.key} gap={8} style={{ minHeight: 48 }}>
            <View style={{ flex: 1, gap: 2 }}>
              <T v="strong">{r.item.name}</T>
              <T v="small">{r.base.grams > 0 ? `${fmtNum(r.item.kcal)} kcal · ${r.item.protein} g protein` : onlyKcal(r.item) ? 'Calories only' : `${r.item.protein} g protein`}</T>
            </View>
            {!r.base.grams && (
              <>
                <Amount label={`${r.item.name}, calories`} value={r.item.kcal} step={50} min={1} max={10000} onChange={(kcal) => setRows((xs) => xs.map((x) => (x.key === r.key ? { ...x, item: { ...x.item, kcal: Math.round(kcal) } } : x)))} />
                <T v="small">kcal</T>
              </>
            )}
            {r.base.grams > 0 && (
              <>
                <Amount
                  label={`${r.item.name}, grams`}
                  value={r.item.grams}
                  step={r.item.grams >= 100 ? 25 : 10}
                  min={1}
                  max={5000}
                  onChange={(g) => setRows((xs) => xs.map((x) => (x.key === r.key ? { ...x, item: scaleItem(x.base, g) } : x)))}
                />
                <T v="small">g</T>
              </>
            )}
            <RemoveButton label={`Remove ${r.item.name}`} onPress={() => setRows((xs) => xs.filter((x) => x.key !== r.key))} />
          </Row>
        ))}
        {items.length > 0 && <MacroLine {...totals(items)} bare={items.every(onlyKcal)} />}
        <AddFood text={text} setText={setText} onAdd={add} />
      </Card>
    </Frame>
  );
}

// ---- Workouts --------------------------------------------------------------------

/** `id` stays with a saved set, so a merge with another device knows which sets were edited. */
type SetRow = { key: string; id?: string; kg: number; reps: number; km?: number };
type ExerciseRow = { key: string; from: WorkoutExercise; sets: SetRow[] };
const exerciseRow = (e: WorkoutExercise): ExerciseRow => ({ key: uid(), from: e, sets: e.sets.filter((x) => x.done).map((x) => ({ key: uid(), id: x.id, kg: x.kg, reps: x.reps, km: x.km })) });
const toExercise = (r: ExerciseRow): WorkoutExercise => ({ ...r.from, sets: r.sets.map(({ id, kg, reps, km }) => ({ ...(id && { id }), kg, reps, ...(km && { km }), done: true })) });
const UNIT = { reps: 'reps', sec: 'sec', min: 'min' } as const;

function AddExercise({ text, setText, onAdd }: { text: string; setText: (t: string) => void; onAdd: (xs: WorkoutExercise[]) => void }) {
  const [note, setNote] = useState('');
  const q = text.trim().toLowerCase();
  const matches = q.length > 1 ? ALL_EXERCISES.filter((e) => [e.name.toLowerCase(), ...e.aliases].some((a) => a.includes(q))).slice(0, 4) : [];
  const blank = (name: string): WorkoutExercise => {
    const unit = unitOf(ALL_EXERCISES.find((e) => e.name === name));
    return { name, unit, sets: [{ kg: 0, reps: unit === 'reps' ? 10 : 30, done: true }] };
  };
  function add(xs: WorkoutExercise[]) {
    onAdd(xs);
    setText('');
  }
  function submit() {
    const { exercises: found, notes } = parseLog(text);
    const named = matchExercise(q);
    setNote('');
    if (found.length) {
      add(found.map((e) => ({ name: e.name, unit: e.unit, sets: e.sets.map((x) => ({ ...x, done: true })) })));
      setNote(notes.join(' '));
    } else if (named) add([blank(named.name)]);
    else setNote(notes.join(' ') || 'I didn’t recognise that. Try “squat 3x8 at 80” or “ran 5 km in 30 min”.');
  }
  return (
    <Field label="Add exercise" hint={note}>
      <Row>
        <TextField label="Exercise to add" value={text} onChangeText={(t) => { setText(t); setNote(''); }} placeholder="squat 3x8 at 80" onSubmitEditing={submit} submitBehavior="submit" returnKeyType="done" style={{ flex: 1, minWidth: 0 }} />
        <Button title="Add" kind="secondary" onPress={submit} disabled={!q} />
      </Row>
      {matches.length > 0 && (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {matches.map((e) => <Chip key={e.name} label={e.name} onPress={() => add([blank(e.name)])} />)}
        </View>
      )}
    </Field>
  );
}

function EditWorkout({ workout, gone }: { workout: Workout; gone: boolean }) {
  // Weight and reps don't fit beside a set's number and remove button on the smallest phones.
  const narrow = useWindowDimensions().width < 360;
  const [text, setText] = useState('');
  const [date, setDate] = useState(workout.date);
  const [rows, setRows] = useState(() => workout.exercises.map(exerciseRow).filter((r) => r.sets.length));
  const [first] = useState(() => JSON.stringify(rows.map(toExercise)));
  const exercises = rows.map(toExercise);
  const setsChanged = JSON.stringify(exercises) !== first;
  const dirty = setsChanged || date !== workout.date;
  const empty = rows.find((r) => r.sets.some((x) => !x.reps && !x.km));

  const change = (key: string, fn: (sets: SetRow[]) => SetRow[]) =>
    setRows((xs) => xs.map((x) => (x.key === key ? { ...x, sets: fn(x.sets) } : x)).filter((x) => x.sets.length));

  /** An exercise already here gets the new sets, rather than a second block. */
  function add(found: WorkoutExercise[]) {
    setRows((rs) => {
      const next = [...rs];
      for (const r of found.map(exerciseRow)) {
        const at = next.findIndex((x) => x.from.name === r.from.name && (x.from.unit ?? 'reps') === (r.from.unit ?? 'reps'));
        if (at < 0) next.push(r);
        else next[at] = { ...next[at], sets: [...next[at].sets, ...r.sets] };
      }
      return next;
    });
  }
  function save() {
    // Keep the clock time; only the day moves.
    const shift = fromKey(date).getTime() - fromKey(workout.date).getTime();
    actions.updateEntry({
      ...workout,
      date,
      startedAt: workout.startedAt && workout.startedAt + shift,
      finishedAt: workout.finishedAt && workout.finishedAt + shift,
      exercises: setsChanged ? exercises : workout.exercises,
    });
    goBack();
  }

  return (
    <Frame title="Edit workout" dirty={dirty} pending={text.trim()} canSave={rows.length > 0 && !empty} blocked={empty ? `Enter minutes or km for ${empty.from.name}, or remove it.` : 'Add at least one exercise, or delete this workout.'} gone={gone} onSave={save} onDelete={() => { removeWithUndo(workout); goBack(); }}>
      <Card>
        <T v="strong">{workout.name}</T>
        <DayPicker value={date} onChange={setDate} />
      </Card>
      {rows.map((r) => {
        const unit = r.from.unit ?? 'reps';
        // Activities have minutes and km; only lifts have a weight.
        const activity = isActivity(r.from);
        const far = activity && unit === 'min';
        const weighted = !activity && (unit === 'reps' || r.sets.some((x) => x.kg > 0));
        return (
          <Card key={r.key} style={{ gap: 8 }}>
            <Row>
              <T v="strong" style={{ flex: 1 }}>{r.from.name}</T>
              <RemoveButton label={`Remove ${r.from.name}`} onPress={() => setRows((xs) => xs.filter((x) => x.key !== r.key))} />
            </Row>
            <Row gap={6}>
              {!narrow && <View style={{ width: 16 }} />}
              {weighted && <T v="small" style={{ flex: 1, textAlign: 'center' }}>kg</T>}
              <T v="small" style={{ flex: 1, textAlign: 'center' }}>{UNIT[unit]}</T>
              {far && <T v="small" style={{ flex: 1, textAlign: 'center' }}>km</T>}
              {!narrow && <View style={{ width: 34 }} />}
            </Row>
            {r.sets.map((x, i) => {
              const edit = (patch: Partial<SetRow>) => change(r.key, (sets) => sets.map((y) => (y.key === x.key ? { ...y, ...patch } : y)));
              const number = <T v="number" style={{ minWidth: 16, color: colors.muted }}>{narrow ? `Set ${i + 1}` : i + 1}</T>;
              const remove = <RemoveButton label={`Remove set ${i + 1} of ${r.from.name}`} onPress={() => change(r.key, (sets) => sets.filter((y) => y.key !== x.key))} />;
              const amounts = (
                <>
                  {weighted && <Amount label={`${r.from.name} set ${i + 1} weight`} unit="kg" value={x.kg} step={2.5} max={1000} onChange={(kg) => edit({ kg })} style={{ flex: 1 }} />}
                  <Amount label={`${r.from.name} set ${i + 1}`} unit={UNIT[unit]} value={x.reps} step={unit === 'reps' ? 1 : 5} min={far ? 0 : 1} max={far ? 600 : unit === 'reps' && activity ? 10000 : 3600} onChange={(n) => edit({ reps: far ? n : Math.round(n) || 1 })} style={{ flex: 1 }} />
                  {far && <Amount label={`${r.from.name} set ${i + 1} distance`} unit="km" value={x.km ?? 0} step={0.5} max={400} onChange={(km) => edit({ km: km || undefined })} style={{ flex: 1 }} />}
                </>
              );
              return narrow ? (
                <View key={x.key}>
                  <Row style={{ justifyContent: 'space-between' }}>{number}{remove}</Row>
                  <Row gap={6}>{amounts}</Row>
                </View>
              ) : (
                <Row key={x.key} gap={6}>
                  {number}
                  {amounts}
                  {remove}
                </Row>
              );
            })}
            <Button title={far ? 'Add another time' : 'Add set'} kind="ghost" onPress={() => change(r.key, (sets) => [...sets, { ...sets[sets.length - 1], id: undefined, key: uid() }])} />
          </Card>
        );
      })}
      <Card>
        <AddExercise text={text} setText={setText} onAdd={add} />
      </Card>
    </Frame>
  );
}

export default function EditEntryScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const meal = useStore((s) => s.meals.find((m) => m.id === id));
  const workout = useStore((s) => s.workouts.find((w) => w.id === id));
  // Edits start from the entry as it was on opening, so a sync can't change it mid-edit.
  const [opened] = useState(meal ?? workout);

  if (!opened)
    return (
      <Screen>
        <T v="title">This entry isn’t in your log</T>
        <T style={{ color: colors.textSoft, lineHeight: 21 }}>It may have been deleted, or the link is old.</T>
        <Button title="Go back" onPress={goBack} style={{ alignSelf: Platform.OS === 'web' ? 'stretch' : undefined }} />
      </Screen>
    );
  const gone = !meal && !workout;
  return 'slot' in opened ? <EditMeal meal={opened} gone={gone} /> : <EditWorkout workout={opened} gone={gone} />;
}
