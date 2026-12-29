// Setup wizard after sign-up (and "Edit answers" from Profile): health source, body,
// goal, history, training style and equipment, then the personalised plan.
import { Redirect, router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { ReactNode, useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, View } from 'react-native';

import { Choice, Field, MultiChoice, NumberInput, opts, TextField } from '@/components/form';
import { Icon, IconName } from '@/components/icon';
import { PlanReview } from '@/components/plan-review';
import { Button, Card, Row, Screen, T } from '@/components/ui';
import { GOOGLE_ERRORS, GoogleHealthSetup, GoogleSource } from '@/health/google-setup';
import { finishCloudConnect } from '@/health/sync';
import { startDemo, useAccount } from '@/lib/account';
import {
  ACTIVITY_LABEL,
  DEFAULT_PROFILE,
  EQUIP_LABEL,
  Equip,
  GOAL_HINT,
  GOAL_LABEL,
  GYM_EQUIPMENT,
  HISTORY_OPTIONS,
  Profile,
  STYLE_LABEL,
  Style,
} from '@/lib/profile';
import { healthyKg } from '@/lib/science';
import { actions, getState, useStore } from '@/store';
import { readSaved, writeSaved } from '@/store/persist';
import { colors, fonts, radius } from '@/theme/tokens';

type Step = 'health' | 'about' | 'goal' | 'history' | 'training' | 'review';
const STEPS: Step[] = ['health', 'about', 'goal', 'history', 'training', 'review'];

const TITLES: Record<Step, string> = {
  health: 'Connect your health data',
  about: 'About you',
  goal: 'What do you want to achieve?',
  history: 'Your training so far',
  training: 'How you like to train',
  review: 'Your plan',
};

function SourceOption({ icon, title, detail, selected, onPress, badge }: { icon: IconName; title: string; detail: string; selected?: boolean; onPress: () => void; badge?: string }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress}>
      <Card style={{ flexDirection: 'row', alignItems: 'center', borderColor: selected ? colors.accent : colors.line }}>
        <View style={{ width: 44, height: 44, borderRadius: radius.inner, backgroundColor: colors.surface2, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name={icon} size={22} color={selected ? colors.accent : colors.text} />
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <T v="strong" style={{ fontSize: 15 }}>{title}</T>
          <T v="small">{detail}</T>
        </View>
        {badge ? <T style={{ color: colors.accent, fontFamily: fonts.semibold, fontSize: 12 }}>{badge}</T> : <Icon name="chevron" size={18} color={colors.muted} />}
      </Card>
    </Pressable>
  );
}

function Section({ children }: { children: ReactNode }) {
  return <Card style={{ gap: 18 }}>{children}</Card>;
}

// Each step is its own page, so the phone's back button goes back one step. The answers are
// kept on the device between steps, reloads and the trip to Google.
const DRAFT = 'pulse-setup';
type Draft = { accountId: string | null; editing: boolean; p: Profile; wantsApple: boolean };
function readDraft(editing: boolean): Draft | null {
  try {
    const d = JSON.parse(readSaved(DRAFT) ?? '') as Draft;
    return d.accountId === getState().accountId && d.editing === editing && d.p ? d : null;
  } catch {
    return null;
  }
}

export default function OnboardingScreen() {
  const params = useLocalSearchParams<{ step?: Step; edit?: string; google?: string; reason?: string }>();
  const editing = params.edit === '1';
  const account = useAccount();
  const link = useStore((s) => s.healthLink);
  const [firstStep] = useState<Step>(editing || params.google === 'connected' ? 'about' : 'health');
  const step = params.step && STEPS.includes(params.step) ? params.step : firstStep;
  // Editing starts from the saved profile; its draft only carries answers from step to step.
  const [draft] = useState(() => (editing && !params.step ? null : readDraft(editing)));
  const [wantsApple, setWantsApple] = useState(draft?.wantsApple ?? link?.provider === 'applehealth');
  const hasProfile = useStore((s) => !!s.profile);
  const [googleSetup, setGoogleSetup] = useState<GoogleSource | null>(null);
  const [connecting, setConnecting] = useState(params.google === 'connected');
  const [healthError, setHealthError] = useState<string | null>(params.google === 'error' ? (GOOGLE_ERRORS[params.reason ?? ''] ?? GOOGLE_ERRORS.server) : null);
  const [p, setP] = useState<Profile>(() => {
    if (draft) return draft.p;
    const s = getState();
    const latest = s.weights.at(-1)?.kg;
    return s.profile ? { ...s.profile, weightKg: latest ?? s.profile.weightKg } : { ...DEFAULT_PROFILE, name: s.profileName || account.user?.name || '', weightKg: latest ?? DEFAULT_PROFILE.weightKg };
  });
  const up = <K extends keyof Profile>(k: K, v: Profile[K]) => setP((x) => ({ ...x, [k]: v }));

  const [mounted, setMounted] = useState(false);
  useFocusEffect(
    useCallback(() => {
      // Coming back to this step: pick up answers changed on a later one.
      const saved = mounted ? readDraft(editing) : null;
      if (saved) setP(saved.p);
      setMounted(true);
    }, [mounted, editing])
  );
  useEffect(() => {
    writeSaved(DRAFT, JSON.stringify({ accountId: getState().accountId, editing, p, wantsApple } satisfies Draft));
  }, [editing, p, wantsApple]);
  function go(to: Step, apple = wantsApple) {
    // The next step reads this as it opens, before the effect above runs again.
    writeSaved(DRAFT, JSON.stringify({ accountId: getState().accountId, editing, p, wantsApple: apple } satisfies Draft));
    router.push({ pathname: '/onboarding', params: { step: to, ...(editing ? { edit: '1' } : null) } });
  }
  function back() {
    if (params.step && router.canGoBack()) router.back();
    else router.replace({ pathname: '/onboarding', params: { step: STEPS[i - 1], ...(editing ? { edit: '1' } : null) } });
  }

  // Back from Google consent: mark connected and pull the first data.
  useEffect(() => {
    if (params.google !== 'connected') return;
    router.setParams({ google: undefined });
    finishCloudConnect('googlehealth').then((err) => {
      setConnecting(false);
      if (err) setHealthError(err);
      const kg = getState().weights.at(-1)?.kg;
      if (kg) setP((x) => ({ ...x, weightKg: kg }));
    });
  }, [params.google]);

  const i = STEPS.indexOf(step);
  const visible = editing ? STEPS.slice(1) : STEPS;
  const lowGoal = !!p.targetKg && p.heightCm >= 120 && p.targetKg < healthyKg(p.heightCm);
  const aboutValid = p.age >= 13 && p.age <= 100 && p.heightCm >= 120 && p.heightCm <= 230 && p.weightKg >= 35 && p.weightKg <= 300 && !lowGoal && (p.targetKg ?? 0) <= 300;
  const canContinue = step === 'about' ? aboutValid : step === 'training' ? p.styles.length > 0 : true;
  const needsEquipment = p.styles.some((s) => s !== 'yoga');

  function next() {
    if (step === 'review') return finish();
    go(STEPS[i + 1]);
  }

  function finish() {
    writeSaved(DRAFT, '');
    actions.saveProfile(p);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    if (router.canDismiss()) router.dismissAll();
    router.replace(after);
  }

  const after = wantsApple && link?.provider !== 'applehealth' ? '/connect?setup=apple' : '/';
  // Set up already, here or on another device: these steps would only replace that plan.
  if (hasProfile && !editing) return <Redirect href={after} />;

  function setStyles(styles: Style[]) {
    const addedGym = styles.includes('gym') && !p.styles.includes('gym');
    setP((x) => ({ ...x, styles, equipment: addedGym ? [...new Set([...x.equipment, ...GYM_EQUIPMENT])] : x.equipment }));
  }

  return (
    // Keyed by step so each step opens scrolled to the top.
    <Screen key={step}>
      <View style={{ gap: 6 }}>
        <Row gap={6}>
          {visible.map((s) => (
            <View key={s} style={{ flex: 1, height: 4, borderRadius: 2, backgroundColor: visible.indexOf(s) <= visible.indexOf(step) ? colors.accent : colors.lineStrong }} />
          ))}
        </Row>
        <T v="small">Step {visible.indexOf(step) + 1} of {visible.length}</T>
        <T v="title">{step === 'health' && googleSetup ? `Connect ${googleSetup === 'samsung' ? 'Samsung Health' : 'Google Health'}` : TITLES[step]}</T>
      </View>

      {step === 'health' && googleSetup && <GoogleHealthSetup source={googleSetup} onCancel={() => setGoogleSetup(null)} />}

      {step === 'health' && !googleSetup && (
        <View style={{ gap: 12 }}>
          <T style={{ color: colors.textSoft, lineHeight: 21 }}>Pulse uses your steps, sleep, heart rate and weight to tailor targets and spot when to push or rest.</T>
          {connecting ? (
            <Row style={{ justifyContent: 'center', padding: 20 }}>
              <ActivityIndicator color={colors.accent} />
              <T v="small">Connecting Google Health…</T>
            </Row>
          ) : (
            <>
              {account.googleHealth && (
                <>
                  <SourceOption
                    icon="heart"
                    title="Google Health"
                    detail="Fitbit and Pixel Watch, with your Google account"
                    selected={link?.provider === 'googlehealth'}
                    badge={link?.provider === 'googlehealth' ? 'Connected' : undefined}
                    onPress={() => (link?.provider === 'googlehealth' ? go('about') : setGoogleSetup('google'))}
                  />
                  {link?.provider !== 'googlehealth' && (
                    <SourceOption icon="pulse" title="Samsung Health" detail="Galaxy Watch, through the Google Health app on Android" onPress={() => setGoogleSetup('samsung')} />
                  )}
                </>
              )}
              <SourceOption
                icon="progress"
                title="Apple Health"
                detail="iPhone and Apple Watch, via a 5-minute Shortcut setup at the end"
                selected={wantsApple}
                badge={link?.provider === 'applehealth' ? 'Connected' : wantsApple ? 'Selected' : undefined}
                onPress={() => {
                  setWantsApple(true);
                  go('about', true);
                }}
              />
              {healthError && <T style={{ color: colors.carbs }}>{healthError}</T>}
              <Button title="Skip for now" kind="ghost" onPress={() => go('about')} />
              {account.status === 'local' && (
                <Button
                  title="Try it with sample data"
                  kind="ghost"
                  onPress={() => {
                    startDemo();
                    router.replace('/');
                  }}
                />
              )}
            </>
          )}
        </View>
      )}

      {step === 'about' && (
        <Section>
          <Field label="Name">
            <TextField label="Name" value={p.name} onChangeText={(t) => up('name', t)} placeholder="What should Coach call you?" />
          </Field>
          <Field label="Sex" hint="Used in the calorie and body-fat formulas.">
            <Choice options={[{ value: 'male' as const, label: 'Male' }, { value: 'female' as const, label: 'Female' }]} value={p.sex} onChange={(v) => up('sex', v)} />
          </Field>
          <Row gap={10} style={{ alignItems: 'flex-start' }}>
            <View style={{ flex: 1 }}><Field label="Age"><NumberInput label="Age" value={p.age} unit="yrs" onChange={(n) => up('age', n ?? 0)} /></Field></View>
            <View style={{ flex: 1 }}><Field label="Height"><NumberInput label="Height" value={p.heightCm} unit="cm" onChange={(n) => up('heightCm', n ?? 0)} /></Field></View>
          </Row>
          <Row gap={10} style={{ alignItems: 'flex-start' }}>
            <View style={{ flex: 1 }}><Field label="Weight"><NumberInput label="Current weight" value={p.weightKg} unit="kg" onChange={(n) => up('weightKg', n ?? 0)} /></Field></View>
            <View style={{ flex: 1 }}><Field label="Goal weight"><NumberInput label="Goal weight" value={p.targetKg} unit="kg" placeholder="optional" onChange={(n) => up('targetKg', n)} /></Field></View>
          </Row>
          {lowGoal && <T accessibilityRole="alert" style={{ color: colors.carbs, lineHeight: 20 }}>For your height, a healthy goal weight is {healthyKg(p.heightCm)} kg or more.</T>}
          <Field label="Tape measurements (optional)" hint="Measure at the navel for waist, below the Adam’s apple for neck, widest point for hips. These give a much better body-fat estimate than BMI.">
            <Row gap={8}>
              <View style={{ flex: 1 }}><NumberInput label="Waist" value={p.waistCm} unit="waist" onChange={(n) => up('waistCm', n)} /></View>
              <View style={{ flex: 1 }}><NumberInput label="Neck" value={p.neckCm} unit="neck" onChange={(n) => up('neckCm', n)} /></View>
              {p.sex === 'female' && <View style={{ flex: 1 }}><NumberInput label="Hips" value={p.hipCm} unit="hips" onChange={(n) => up('hipCm', n)} /></View>}
            </Row>
          </Field>
          {!aboutValid && <T v="small" style={{ color: colors.carbs }}>Enter a valid age, height and weight to continue.</T>}
        </Section>
      )}

      {step === 'goal' && (
        <Section>
          <Choice options={opts(GOAL_LABEL, GOAL_HINT)} value={p.goal} onChange={(v) => up('goal', v)} />
        </Section>
      )}

      {step === 'history' && (
        <Section>
          <Field label="Strength training experience">
            <Choice
              options={[
                { value: 'beginner' as const, label: 'New or under a year', hint: 'Simple, high-return exercises' },
                { value: 'intermediate' as const, label: '1–3 years', hint: 'More volume and harder variations' },
                { value: 'advanced' as const, label: '3+ years', hint: 'Higher volume, slower progress expected' },
              ]}
              value={p.experience}
              onChange={(v) => up('experience', v)}
            />
          </Field>
          <Field label="Workouts per week right now">
            <Choice options={[0, 1, 2, 3, 4, 5, 6].map((n) => ({ value: n, label: n === 6 ? '6+' : String(n) }))} value={p.currentSessions} onChange={(v) => up('currentSessions', v)} />
          </Field>
          <Field label="Daily activity outside workouts">
            <Choice options={opts(ACTIVITY_LABEL)} value={p.activity} onChange={(v) => up('activity', v)} />
          </Field>
          <Field label="What have you done before?">
            <MultiChoice options={HISTORY_OPTIONS.map((h) => ({ value: h, label: h }))} value={p.history} onChange={(v) => up('history', v)} />
          </Field>
        </Section>
      )}

      {step === 'training' && (
        <Section>
          <Field label="Training style" hint="Pick all you enjoy. Yoga days are added alongside strength days.">
            <MultiChoice options={opts(STYLE_LABEL)} value={p.styles} onChange={setStyles} />
          </Field>
          <Field label="Days per week">
            <Choice options={[2, 3, 4, 5, 6].map((d) => ({ value: d, label: String(d) }))} value={p.daysPerWeek} onChange={(v) => up('daysPerWeek', v)} />
          </Field>
          <Field label="Time per session">
            <Choice options={[30, 45, 60, 75].map((m) => ({ value: m, label: `${m} min` }))} value={p.sessionMin} onChange={(v) => up('sessionMin', v as Profile['sessionMin'])} />
          </Field>
          {needsEquipment && (
            <Field label="Equipment you have" hint="Leave all unticked for bodyweight-only plans.">
              <MultiChoice options={opts(EQUIP_LABEL) as { value: Equip; label: string }[]} value={p.equipment} onChange={(v) => up('equipment', v)} />
            </Field>
          )}
        </Section>
      )}

      {step === 'review' && <PlanReview profile={p} />}

      <Row gap={10}>
        {visible.indexOf(step) > 0 && <Button title="Back" kind="ghost" onPress={back} style={{ flex: 1 }} />}
        {step !== 'health' && (
          <Button title={step === 'review' ? (editing ? 'Save my plan' : 'Start my plan') : 'Continue'} onPress={next} disabled={!canContinue} style={{ flex: 2 }} />
        )}
      </Row>
      {editing && (
        <Pressable accessibilityRole="button" onPress={() => router.dismissTo('/profile')} style={{ alignSelf: 'center', padding: 8 }}>
          <T style={{ color: colors.textSoft }}>Cancel</T>
        </Pressable>
      )}
    </Screen>
  );
}
