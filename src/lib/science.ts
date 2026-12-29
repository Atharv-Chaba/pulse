// Evidence-based numbers behind every target Pulse sets. Each recommendation names its
// source (see SOURCES) so the app can show "why" next to the number.
import type { Activity, GoalKind, Profile } from './profile';
import type { Goals } from '@/store/types';

export const SOURCES = {
  mifflin: { short: 'Mifflin et al., 1990', detail: 'Mifflin–St Jeor equation for resting energy expenditure (Am J Clin Nutr).' },
  katch: { short: 'Katch & McArdle', detail: 'Resting energy from lean mass, used when body fat is known.' },
  activity: { short: 'FAO/WHO/UNU, 2004', detail: 'Physical-activity multipliers for daily energy needs.' },
  navy: { short: 'Hodgdon & Beckett, 1984', detail: 'US Navy circumference method for estimating body fat.' },
  deurenberg: { short: 'Deurenberg et al., 1991', detail: 'Body-fat estimate from BMI, age and sex; a rough guide without measurements.' },
  whtr: { short: 'Ashwell et al., 2012', detail: 'Waist-to-height ratio above 0.5 signals higher cardiometabolic risk.' },
  ffmi: { short: 'Kouri et al., 1995', detail: 'Fat-free mass index for judging muscularity relative to height.' },
  lossRate: { short: 'Helms et al., 2014', detail: 'Losing 0.5–1% of body weight per week preserves lean mass better than faster loss.' },
  gainRate: { short: 'Iraki et al., 2019', detail: 'Lean gain is best with a small surplus: about 0.25–0.5% of body weight per week.' },
  protein: { short: 'Morton et al., 2018', detail: 'Meta-analysis: muscle gains plateau around 1.6 g/kg/day protein; up to 2.2 g/kg is reasonable.' },
  proteinCut: { short: 'ISSN position stand, 2017', detail: 'Higher protein (up to ~2.2 g/kg or more) helps keep muscle in a calorie deficit.' },
  volume: { short: 'Schoenfeld et al., 2017', detail: 'Dose–response: about 10–20 hard sets per muscle per week for growth.' },
  frequency: { short: 'Schoenfeld et al., 2016', detail: 'Training each muscle at least twice a week beats once a week.' },
  repRange: { short: 'Schoenfeld et al., 2021', detail: 'Muscle grows across ~6–30 reps when sets end close to failure (1–3 reps in reserve).' },
  recomp: { short: 'Barakat et al., 2020', detail: 'Body recomposition works best for beginners, returners and people with higher body fat.' },
  who: { short: 'WHO guidelines, 2020', detail: 'Adults: 150–300 min of moderate activity and 2+ strength days per week.' },
  steps: { short: 'Paluch et al., 2022', detail: 'Benefits rise up to about 8,000–10,000 steps a day for adults under 60.' },
  sleep: { short: 'Hirshkowitz et al., 2015', detail: 'Adults need 7–9 hours of sleep.' },
  somatotype: { short: 'Body types', detail: 'Ectomorph/mesomorph/endomorph categories do not predict how people respond to training; body composition does.' },
} as const;

export type SourceId = keyof typeof SOURCES;

const ACTIVITY_FACTOR: Record<Activity, number> = { sedentary: 1.2, light: 1.375, moderate: 1.55, very: 1.725 };
const round = (n: number, to: number) => Math.round(n / to) * to;

// ---- Body composition -------------------------------------------------------------

export type BodyAnalysis = {
  bmi: number;
  bmiLabel: string;
  bodyFat: number | null;
  bodyFatMethod: 'navy' | 'estimate';
  bodyFatLabel: string;
  leanKg: number;
  ffmi: number;
  whtr: number | null;
  whtrLabel: string | null;
  notes: { text: string; source: SourceId }[];
};

function bodyFatNavy(p: Profile): number | null {
  const { waistCm: w, neckCm: n, hipCm: h, heightCm: ht } = p;
  if (!w || !n || w <= n) return null;
  if (p.sex === 'male') return 495 / (1.0324 - 0.19077 * Math.log10(w - n) + 0.15456 * Math.log10(ht)) - 450;
  if (!h) return null;
  return 495 / (1.29579 - 0.35004 * Math.log10(w + h - n) + 0.221 * Math.log10(ht)) - 450;
}

function fatLabel(bf: number, sex: Profile['sex']) {
  const [lean, fit, avg] = sex === 'male' ? [10, 18, 25] : [18, 25, 32];
  return bf < lean ? 'Very lean' : bf < fit ? 'Athletic' : bf < avg ? 'Average' : 'Above average';
}

export function analyzeBody(p: Profile): BodyAnalysis {
  const h = p.heightCm / 100;
  const bmi = p.weightKg / (h * h);
  const bmiLabel = bmi < 18.5 ? 'Underweight' : bmi < 25 ? 'Healthy range' : bmi < 30 ? 'Overweight range' : 'Obesity range';
  const navy = bodyFatNavy(p);
  const estimate = 1.2 * bmi + 0.23 * p.age - 10.8 * (p.sex === 'male' ? 1 : 0) - 5.4;
  const bodyFat = Math.max(3, Math.min(60, navy ?? estimate));
  const leanKg = p.weightKg * (1 - bodyFat / 100);
  const ffmi = leanKg / (h * h) + 6.1 * (1.8 - h);
  const whtr = p.waistCm ? p.waistCm / p.heightCm : null;

  const notes: BodyAnalysis['notes'] = [];
  if (!navy) notes.push({ text: 'Add waist and neck measurements (and hips for women) for a more accurate body-fat estimate.', source: 'navy' });
  if (whtr !== null) {
    notes.push({
      text: whtr < 0.5 ? 'Your waist-to-height ratio is in the healthy range.' : 'Your waist is more than half your height; reducing waist size lowers health risk.',
      source: 'whtr',
    });
  }
  if (bmi >= 25 && bodyFat < (p.sex === 'male' ? 20 : 28)) {
    notes.push({ text: 'Your BMI is high but your body fat isn’t: BMI doesn’t separate muscle from fat.', source: 'deurenberg' });
  }
  notes.push({ text: 'Pulse uses body composition rather than “body types”, which don’t predict how you respond to training.', source: 'somatotype' });

  return {
    bmi,
    bmiLabel,
    bodyFat,
    bodyFatMethod: navy ? 'navy' : 'estimate',
    bodyFatLabel: fatLabel(bodyFat, p.sex),
    leanKg,
    ffmi,
    whtr,
    whtrLabel: whtr === null ? null : whtr < 0.5 ? 'Healthy' : whtr < 0.6 ? 'Raised' : 'High',
    notes,
  };
}

// ---- Energy and macro targets -------------------------------------------------------

/** Weekly change as a fraction of body weight, by goal and experience. */
function weeklyRate(goal: GoalKind, p: Profile, bf: number) {
  if (goal === 'lose_fat') return -(bf > (p.sex === 'male' ? 25 : 32) ? 0.0085 : 0.006);
  if (goal === 'build_muscle') return { beginner: 0.005, intermediate: 0.0035, advanced: 0.0025 }[p.experience];
  if (goal === 'gain_weight') return 0.006;
  return 0;
}

export type Targets = {
  bmr: number;
  tdee: number;
  goals: Goals;
  weeklyChangeKg: number;
  weeksToTarget: number | null;
  reasons: { text: string; source: SourceId }[];
};

export function computeTargets(p: Profile): Targets {
  const body = analyzeBody(p);
  const known = body.bodyFatMethod === 'navy';
  const bmr = known ? 370 + 21.6 * body.leanKg : 10 * p.weightKg + 6.25 * p.heightCm - 5 * p.age + (p.sex === 'male' ? 5 : -161);
  const tdee = bmr * ACTIVITY_FACTOR[p.activity];

  // Never plan weight loss for someone already under a healthy weight.
  const light = p.weightKg < healthyKg(p.heightCm);
  const rate = p.goal === 'lose_fat' && light ? 0 : weeklyRate(p.goal, p, body.bodyFat ?? 20);
  let kcal = tdee + (rate * p.weightKg * 7700) / 7;
  if (p.goal === 'recomp') kcal = tdee * 0.95;
  // Never more than a 25% deficit, and never below a safe floor.
  kcal = Math.max(kcal, tdee * 0.75, p.sex === 'male' ? 1500 : 1200);
  kcal = round(kcal, 50);

  const cutting = kcal < tdee - 100;
  const proteinPerKg = cutting || p.goal === 'recomp' ? 2.2 : p.goal === 'maintain' || p.goal === 'assess' ? 1.6 : 1.8;
  // With high body fat, base protein on a moderated weight so the number stays realistic.
  const proteinBase = (body.bodyFat ?? 0) > (p.sex === 'male' ? 30 : 38) ? body.leanKg * 1.25 : p.weightKg;
  const protein = round(proteinBase * proteinPerKg, 5);
  const fat = round(Math.max(p.weightKg * 0.7, (kcal * 0.25) / 9), 5);
  const carbs = round(Math.max(0, (kcal - protein * 4 - fat * 9) / 4), 5);

  const goals: Goals = {
    kcal,
    protein,
    carbs,
    fat,
    steps: p.goal === 'lose_fat' ? 10000 : 8000,
    waterMl: round(p.weightKg * 35, 250),
  };

  const weeklyChangeKg = ((kcal - tdee) * 7) / 7700;
  let weeksToTarget: number | null = null;
  if (p.targetKg && Math.abs(weeklyChangeKg) > 0.05) {
    const w = (p.targetKg - p.weightKg) / weeklyChangeKg;
    weeksToTarget = w > 0 ? Math.ceil(w) : null;
  }

  const reasons: Targets['reasons'] = [
    { text: `Resting burn ${Math.round(bmr)} kcal, about ${Math.round(tdee)} kcal a day with your activity.`, source: known ? 'katch' : 'mifflin' },
  ];
  if (p.goal === 'lose_fat' && light) reasons.push({ text: 'You’re already under the healthy weight range for your height, so this target holds your weight instead of cutting.', source: 'lossRate' });
  else if (p.goal === 'lose_fat' && weeklyChangeKg > -0.05) reasons.push({ text: `${kcal} kcal is the lowest target Pulse sets, and it’s about what you burn. Moving more is the safer way to lose weight from here.`, source: 'lossRate' });
  else if (p.goal === 'lose_fat') reasons.push({ text: `Aiming to lose about ${Math.abs(weeklyChangeKg).toFixed(2)} kg a week (under 1% of body weight) to keep muscle.`, source: 'lossRate' });
  if (p.goal === 'build_muscle') reasons.push({ text: `A small surplus for about ${weeklyChangeKg.toFixed(2)} kg a week: enough to grow, little extra fat.`, source: 'gainRate' });
  if (p.goal === 'gain_weight') reasons.push({ text: `A surplus for about ${weeklyChangeKg.toFixed(2)} kg a week of weight gain.`, source: 'gainRate' });
  if (p.goal === 'recomp') reasons.push({ text: 'Slightly below maintenance with high protein and hard training.', source: 'recomp' });
  reasons.push({ text: `Protein ${protein} g a day (${(protein / p.weightKg).toFixed(1)} g/kg).`, source: cutting ? 'proteinCut' : 'protein' });
  reasons.push({ text: `${goals.steps.toLocaleString('en-US')} steps a day for health and energy burn.`, source: 'steps' });
  reasons.push({ text: 'Sleep 7–9 hours: recovery and appetite control depend on it.', source: 'sleep' });

  return { bmr: Math.round(bmr), tdee: Math.round(tdee), goals, weeklyChangeKg, weeksToTarget, reasons };
}

/** The lowest healthy weight for a height (BMI 18.5), in whole kg. */
export const healthyKg = (heightCm: number) => Math.ceil(18.5 * (heightCm / 100) ** 2);

/** Weekly hard-set target per muscle for the user's goal. */
export function weeklySetTarget(goal: GoalKind): [number, number] {
  return goal === 'build_muscle' || goal === 'gain_weight' || goal === 'recomp' ? [10, 20] : [6, 12];
}
