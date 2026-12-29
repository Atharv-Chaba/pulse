import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { router } from 'expo-router';
import { goBack } from '@/lib/nav';
import * as Haptics from 'expo-haptics';
import { useState } from 'react';
import { ActivityIndicator, Platform, Pressable, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Icon } from '@/components/icon';
import { MacroLine } from '@/components/log-cards';
import { Button, Chip, IconButton, Row, T, ScreenBase } from '@/components/ui';
import { analyzeMealPhoto, makeMeal, slotFor } from '@/lib/coach';
import { FoodItem, findFood, itemFor, totals } from '@/lib/foods';
import { actions } from '@/store';
import { colors, fonts, radius } from '@/theme/tokens';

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

export default function SnapScreen() {
  const [photo, setPhoto] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [items, setItems] = useState<FoodItem[]>([]);
  const [base, setBase] = useState<FoodItem[]>([]);
  const [demo, setDemo] = useState(false);
  const [oil, setOil] = useState(false);

  async function pick(source: 'camera' | 'library') {
    setError(null);
    const opts: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 0.6, base64: true };
    let result: ImagePicker.ImagePickerResult;
    if (source === 'camera' && Platform.OS !== 'web') {
      const perm = await ImagePicker.requestCameraPermissionsAsync();
      if (!perm.granted) {
        setError('Camera access is off. Allow it in Settings, or pick a photo from your library.');
        return;
      }
      result = await ImagePicker.launchCameraAsync(opts);
    } else {
      result = await ImagePicker.launchImageLibraryAsync(opts);
    }
    if (result.canceled || !result.assets[0]) return;
    const asset = result.assets[0];
    setPhoto(asset.uri);
    setBusy(true);
    try {
      const r = await analyzeMealPhoto(asset.base64);
      setTitle(r.title);
      setItems(r.items);
      setBase(r.items);
      setDemo(r.demo);
    } catch (e) {
      setError(`Couldn't analyse the photo (${(e as Error).message}).`);
    } finally {
      setBusy(false);
    }
  }

  const all = oil ? [...items, itemFor(findFood('Cooking oil')!, 14)] : items;
  const t = totals(all);

  function save() {
    actions.addMeal(makeMeal(all, 'photo', title));
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    goBack();
  }

  return (
    <ScreenBase>
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }} edges={['top', 'bottom']}>
      <Row style={{ paddingHorizontal: 16, paddingBottom: 8, justifyContent: 'space-between' }}>
        <IconButton label="Close" onPress={() => goBack()}>
          <Icon name="close" size={20} />
        </IconButton>
        <T style={{ fontFamily: fonts.display, fontSize: 18 }}>Snap a meal</T>
        <View style={{ width: 44 }} />
      </Row>

      <ScrollView contentContainerStyle={{ padding: 16, gap: 14 }}>
        {photo ? (
          <Image source={{ uri: photo }} style={{ width: '100%', aspectRatio: 4 / 3, borderRadius: radius.card }} contentFit="cover" accessibilityLabel="Your meal photo" />
        ) : (
          <View style={{ aspectRatio: 4 / 3, borderRadius: radius.card, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.line, alignItems: 'center', justifyContent: 'center', gap: 10, padding: 24 }}>
            <Icon name="camera" size={40} color={colors.muted} />
            <T style={{ textAlign: 'center', color: colors.textSoft }}>Take a photo of your plate from above, in good light. Coach will estimate what&apos;s on it.</T>
          </View>
        )}

        <Row gap={10}>
          <Button title={photo ? 'Retake' : 'Take photo'} onPress={() => pick('camera')} style={{ flex: 1 }} kind={photo ? 'ghost' : 'primary'} icon={<Icon name="camera" size={18} color={photo ? colors.text : colors.onAccent} />} />
          <Button title="Upload" kind="ghost" onPress={() => pick('library')} style={{ flex: 1 }} icon={<Icon name="image" size={18} />} />
        </Row>

        {error && <T style={{ color: colors.calories }}>{error}</T>}
        {busy && (
          <Row style={{ justifyContent: 'center', paddingVertical: 20 }}>
            <ActivityIndicator color={colors.accent} />
            <T v="small">Identifying foods and portions…</T>
          </Row>
        )}

        {!busy && items.length > 0 && (
          <View style={{ gap: 12 }}>
            <Row style={{ justifyContent: 'space-between', alignItems: 'flex-end' }}>
              <View style={{ flex: 1 }}>
                <T v="label" style={{ color: colors.calories }}>{slotFor().toUpperCase()}</T>
                <T v="h2">{title}</T>
              </View>
              <View style={{ alignItems: 'flex-end' }}>
                <T style={{ fontFamily: fonts.display, fontSize: 30 }}>{t.kcal}</T>
                <T v="small">kcal, estimated</T>
              </View>
            </Row>
            {demo && (
              <T v="small" style={{ color: colors.carbs }}>
                Demo estimate: photo recognition turns on once the AI backend is connected. Adjust the portions to match your plate.
              </T>
            )}
            {items.map((it, i) => {
              const step = it.grams >= 100 ? 25 : 10;
              const setG = (g: number) => setItems((xs) => xs.map((x, j) => (j === i ? rescale(base[i], Math.max(0, g)) : x)));
              return (
                <Row key={i} style={{ backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.line, borderRadius: 14, paddingLeft: 12, paddingRight: 8, paddingVertical: 8 }}>
                  <View style={{ flex: 1 }}>
                    <T v="strong">{it.name}</T>
                    <T v="small">{it.kcal} kcal · {it.protein} g protein</T>
                  </View>
                  <Pressable accessibilityLabel={`Less ${it.name}`} onPress={() => setG(it.grams - step)} style={{ width: 36, height: 36, borderRadius: 6, borderWidth: 1, borderColor: colors.lineStrong, alignItems: 'center', justifyContent: 'center' }}>
                    <Icon name="minus" size={16} />
                  </Pressable>
                  <T v="number" style={{ width: 58, textAlign: 'center', fontSize: 14 }}>{it.grams} g</T>
                  <Pressable accessibilityLabel={`More ${it.name}`} onPress={() => setG(it.grams + step)} style={{ width: 36, height: 36, borderRadius: 6, borderWidth: 1, borderColor: colors.lineStrong, alignItems: 'center', justifyContent: 'center' }}>
                    <Icon name="plus" size={16} />
                  </Pressable>
                </Row>
              );
            })}
            <T v="small" style={{ color: colors.carbs, fontSize: 13 }}>Oil and sauces are hard to see in photos. Anything added?</T>
            <Row style={{ flexWrap: 'wrap' }}>
              <Chip label="+ 1 tbsp oil" active={oil} onPress={() => setOil((o) => !o)} />
              <Chip label="Describe instead" onPress={() => router.replace('/coach')} />
            </Row>
            <MacroLine {...t} />
            <Button title={`Save to ${slotFor()}`} onPress={save} />
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
    </ScreenBase>
  );
}
