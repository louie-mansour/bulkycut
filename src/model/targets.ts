import { ageOn, type ActivityLevel, type Goal, type Profile, type ProfileField, type Sex } from "./profile.js";
import { kgFrom } from "./units.js";

// Per day.
export type Targets = {
  calories: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
};

export const TARGET_SOURCES = ["initial", "adaptive", "manual"] as const;
export type TargetSource = (typeof TARGET_SOURCES)[number];

export type BodyStats = { sex: Sex; birthDate: string; heightCm: number; weightLb: number };

// Undefined while the profile lacks a detail the formulas need.
export function calculateTargets(profile: Profile, today: string): Targets | undefined {
  const { sex, birthDate, heightCm, weightLb, activityLevel, goal, targetRatePctPerWeek } = profile;
  if (
    sex === undefined ||
    birthDate === undefined ||
    heightCm === undefined ||
    weightLb === undefined ||
    activityLevel === undefined ||
    goal === undefined ||
    targetRatePctPerWeek === undefined
  ) {
    return undefined;
  }
  const weeklyChangeLb = (targetRatePctPerWeek / 100) * weightLb;
  const calories =
    tdee({ sex, birthDate, heightCm, weightLb, activityLevel }, today) + (weeklyChangeLb * KCAL_PER_LB) / DAYS_PER_WEEK;
  return { calories, ...macroTargets(calories, weightLb, goal) };
}

// A new weight alone doesn't: targets would follow the day-to-day swings that the trend is there to smooth out.
export function affectsTargets(changes: Profile): boolean {
  return TARGET_FIELDS.some((field) => changes[field] !== undefined);
}

export function areSameTargets(a: Targets, b: Targets): boolean {
  return a.calories === b.calories && a.proteinG === b.proteinG && a.carbsG === b.carbsG && a.fatG === b.fatG;
}

// Negative for what's over target. Rounded before subtracting, so it agrees with the whole numbers replies show.
export function remainingTargets(targets: Targets, eaten: Targets): Targets {
  const remaining = (field: keyof Targets) => Math.round(targets[field]) - Math.round(eaten[field]);
  return {
    calories: remaining("calories"),
    proteinG: remaining("proteinG"),
    carbsG: remaining("carbsG"),
    fatG: remaining("fatG"),
  };
}

// Calories burned in a day, activity included.
export function tdee({ activityLevel, ...stats }: BodyStats & { activityLevel: ActivityLevel }, today: string): number {
  return bmr(stats, today) * ACTIVITY_FACTORS[activityLevel];
}

// Calories burned in a day at rest, by the Mifflin–St Jeor formula.
export function bmr({ sex, birthDate, heightCm, weightLb }: BodyStats, today: string): number {
  return 10 * kgFrom(weightLb) + 6.25 * heightCm - 5 * ageOn(today, birthDate) + (sex === "male" ? 5 : -161);
}

const TARGET_FIELDS = [
  "sex",
  "birthDate",
  "heightCm",
  "activityLevel",
  "goal",
  "targetRatePctPerWeek",
] as const satisfies ProfileField[];

const KCAL_PER_LB = 3500;
const DAYS_PER_WEEK = 7;

const ACTIVITY_FACTORS: Record<ActivityLevel, number> = {
  sedentary: 1.2,
  light: 1.375,
  moderate: 1.55,
  very_active: 1.725,
};

const PROTEIN_G_PER_LB: Record<Goal, number> = { bulk: 0.8, cut: 1, maintain: 0.8 };
const FAT_G_PER_LB = 0.35;
const MIN_FAT_SHARE_OF_CALORIES = 0.2;

function macroTargets(calories: number, weightLb: number, goal: Goal): Omit<Targets, "calories"> {
  const proteinG = PROTEIN_G_PER_LB[goal] * weightLb;
  const fatG = Math.max(FAT_G_PER_LB * weightLb, (MIN_FAT_SHARE_OF_CALORIES * calories) / 9);
  // At a high body weight on a cut, protein and fat alone can exceed the calorie target.
  const carbsG = Math.max(0, (calories - 4 * proteinG - 9 * fatG) / 4);
  return { proteinG, carbsG, fatG };
}
