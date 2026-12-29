// Photograph a meal and leave it for the user's own Claude to read (lib/claude.ts).
// The demo has no account, so it shows a fixed example instead and uploads nothing.
import { Image } from 'expo-image';
import * as Haptics from 'expo-haptics';
import * as ImagePicker from 'expo-image-picker';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Note, ProcessPhotosButton } from '@/components/claude';
import { Choice, Field, TextField } from '@/components/form';
import { Icon } from '@/components/icon';
import { MacroLine } from '@/components/log-cards';
import { Button, IconButton, Row, ScreenBase, T } from '@/components/ui';
import { ApiError, sessionEnded, useAccount } from '@/lib/account';
import { claudeError, MAX_NOTE, preparePhoto, savePhoto, useClaude } from '@/lib/claude';
import { exampleMeal, makeMeal, slotFor } from '@/lib/coach';
import { clock, longDate } from '@/lib/dates';
import { FoodItem, totals } from '@/lib/foods';
import { goBack } from '@/lib/nav';
import { useToday } from '@/lib/today';
import { actions, isDemo, useStore } from '@/store';
import type { MealSlot } from '@/store/types';
import { colors, fonts, radius } from '@/theme/tokens';

const SLOTS: MealSlot[] = ['Breakfast', 'Lunch', 'Snack', 'Dinner'];
/** Photos added to an earlier day have no known time, so the meal's usual one is used. */
const USUAL_TIME: Record<MealSlot, string> = { Breakfast: '08:00', Lunch: '13:00', Snack: '16:30', Dinner: '19:30' };

/** Rescale an item to new grams, keeping its per-gram ratios. */
function rescale(item: FoodItem, grams: number): FoodItem {
  const r = item.grams ? grams / item.grams : 0;
  return {
    ...item,
    grams,
    kcal: Math.round(item.kcal * r),
    protein: Math.round(item.protein * r),
    carbs: Math.round(item.carbs * r),
    fat: Math.round(item.fat * r),
  };
}

function ExampleEstimate() {
  const [example] = useState(exampleMeal);
  const [items, setItems] = useState(example.items);
  const t = totals(items);
  return (
    <View style={{ gap: 12 }}>
      <View style={{ gap: 4 }}>
        <T v="h2">Example: {example.title}</T>
        <T style={{ color: colors.textSoft, lineHeight: 20 }}>
          The demo doesn’t read your photo or upload it. With an account, your own Claude works out what’s on the plate.
        </T>
      </View>
      {items.map((it, i) => {
        const step = it.grams >= 100 ? 25 : 10;
        const setG = (g: number) => setItems((xs) => xs.map((x, j) => (j === i ? rescale(example.items[i], Math.max(0, g)) : x)));
        return (
          <Row key={it.name} style={{ backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.line, borderRadius: radius.inner + 8, paddingLeft: 12, paddingRight: 8, paddingVertical: 8 }}>
            <View style={{ flex: 1 }}>
              <T v="strong">{it.name}</T>
              <T v="small">{it.kcal} kcal · {it.protein} g protein</T>
            </View>
            <IconButton label={`Less ${it.name}`} onPress={() => setG(it.grams - step)}>
              <Icon name="minus" size={16} />
            </IconButton>
            <T v="number" style={{ width: 58, textAlign: 'center', fontSize: 14 }}>{it.grams} g</T>
            <IconButton label={`More ${it.name}`} onPress={() => setG(it.grams + step)}>
              <Icon name="plus" size={16} />
            </IconButton>
          </Row>
        );
      })}
      <MacroLine {...t} />
      <Button
        title={`Save example to ${slotFor()}`}
        onPress={() => {
          actions.addMeal(makeMeal(items, 'photo', example.title));
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
          goBack();
        }}
      />
    </View>
  );
}

export default function SnapScreen() {
  const params = useLocalSearchParams<{ date?: string }>();
  const demo = useStore(isDemo);
  const { user } = useAccount();
  const { status } = useClaude();
  const today = useToday();
  const date = /^\d{4}-\d{2}-\d{2}$/.test(params.date ?? '') && params.date! < today ? params.date! : today;
  const [asset, setAsset] = useState<ImagePicker.ImagePickerAsset | null>(null);
  const [slot, setSlot] = useState<MealSlot>(() => slotFor());
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ended, setEnded] = useState(false);

  async function pick(source: 'camera' | 'library') {
    setError(null);
    const web = Platform.OS === 'web';
    const opts: ImagePicker.ImagePickerOptions = {
      mediaTypes: ['images'],
      quality: web ? 1 : 0.2,
      base64: !web && !demo,
      cameraType: ImagePicker.CameraType.back,
    };
    try {
      if (source === 'camera' && !web) {
        const perm = await ImagePicker.requestCameraPermissionsAsync();
        if (!perm.granted) {
          setError('Camera access is off. Allow it in Settings, or pick a photo from your library.');
          return;
        }
      }
      const result = await (source === 'camera' ? ImagePicker.launchCameraAsync(opts) : ImagePicker.launchImageLibraryAsync(opts));
      if (!result.canceled && result.assets[0]) setAsset(result.assets[0]);
    } catch {
      setError('That file couldn’t be opened. Try a JPEG or PNG photo.');
    }
  }

  async function save() {
    if (!asset) return;
    setBusy(true);
    setError(null);
    try {
      const image = await preparePhoto(asset);
      await savePhoto({ image, date, time: date === today ? clock() : USUAL_TIME[slot], slot, note: note.trim() });
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setSaved(true);
    } catch (e) {
      setEnded(e instanceof ApiError && e.status === 401);
      setError(claudeError(e));
    } finally {
      setBusy(false);
    }
  }

  function another() {
    setAsset(null);
    setNote('');
    setSaved(false);
  }

  return (
    <ScreenBase>
      <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }} edges={['top', 'bottom']}>
        <Row style={{ paddingHorizontal: 16, paddingBottom: 8, paddingTop: 8, justifyContent: 'space-between' }}>
          <IconButton label="Close" onPress={goBack}>
            <Icon name="close" size={20} />
          </IconButton>
          <T style={{ fontFamily: fonts.display, fontSize: 18 }}>{date === today ? 'Snap a meal' : longDate(date)}</T>
          <View style={{ width: 44 }} />
        </Row>

        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <ScrollView contentContainerStyle={{ padding: 16, gap: 16 }} keyboardShouldPersistTaps="handled">
            {asset ? (
              <Image source={{ uri: asset.uri }} style={{ width: '100%', aspectRatio: 4 / 3, borderRadius: radius.card }} contentFit="cover" accessibilityLabel="Your meal photo" />
            ) : (
              <View style={{ aspectRatio: 4 / 3, borderRadius: radius.card, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.line, alignItems: 'center', justifyContent: 'center', gap: 10, padding: 24 }}>
                <Icon name="camera" size={40} color={colors.muted} />
                <T style={{ textAlign: 'center', color: colors.textSoft, lineHeight: 20 }}>
                  Take a photo of your plate from above, in good light.
                  {demo ? ' The demo then shows an example estimate.' : ' Your Claude works out the foods and portions.'}
                </T>
              </View>
            )}

            {saved ? (
              <View style={{ gap: 16 }}>
                <View style={{ gap: 4 }}>
                  <T v="h2">Photo saved for Claude</T>
                  <T style={{ color: colors.textSoft, lineHeight: 20 }}>
                    {status?.connected ? `Ask Claude to process it and the meal appears under ${slot}.` : 'It stays in Fuel until Claude has read it.'}
                  </T>
                </View>
                <ProcessPhotosButton />
                <Row gap={10}>
                  <Button title="Add another" kind="ghost" onPress={another} style={{ flex: 1 }} />
                  <Button title="Done" kind="secondary" onPress={goBack} style={{ flex: 1 }} />
                </Row>
              </View>
            ) : (
              <>
                <Row gap={10}>
                  <Button title={asset ? 'Retake' : 'Take photo'} onPress={() => pick('camera')} disabled={busy} style={{ flex: 1 }} kind={asset ? 'ghost' : 'primary'} icon={<Icon name="camera" size={18} color={asset ? colors.text : colors.onAccent} />} />
                  <Button title="Upload" kind="ghost" onPress={() => pick('library')} disabled={busy} style={{ flex: 1 }} icon={<Icon name="image" size={18} />} />
                </Row>
                {asset && demo && <ExampleEstimate key={asset.uri} />}
                {asset && !demo && (
                  <>
                    <Field label="Meal">
                      <Choice options={SLOTS.map((s) => ({ value: s, label: s }))} value={slot} onChange={setSlot} />
                    </Field>
                    <Field label="Note (optional)">
                      <TextField label="Note" value={note} onChangeText={setNote} maxLength={MAX_NOTE} placeholder="What’s in it? Oil, portions…" />
                    </Field>
                    {user ? (
                      <Button title={busy ? 'Saving…' : 'Save for Claude'} onPress={save} disabled={busy} icon={busy ? <ActivityIndicator size="small" color={colors.onAccent} /> : undefined} />
                    ) : (
                      <Note error>Photos need a signed-in account and a connection. You can still log this meal in words with Coach.</Note>
                    )}
                  </>
                )}
                {error && <Note error>{error}</Note>}
                {ended && <Button title="Sign in again" kind="secondary" onPress={sessionEnded} />}
                {!demo && user && status && !status.connected && (
                  <Row style={{ justifyContent: 'space-between' }}>
                    <T v="small" style={{ flex: 1 }}>Claude isn’t connected yet. You can save photos now and set it up after.</T>
                    <Button title="Set up" kind="ghost" onPress={() => router.push('/claude')} />
                  </Row>
                )}
              </>
            )}
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </ScreenBase>
  );
}
