import type { FoodEntry } from "../model/foodEntry.js";
import { previousDate } from "../model/logDate.js";
import { scaleToPortion, sumNutrition, type Nutrition } from "../model/nutrition.js";
import type { ExpectedItem } from "./evaluationCases.js";
import type { UsdaFood } from "./usdaFoods.js";

export type CaseResult =
  | { type: "scored"; score: CaseScore }
  | { type: "malformedToolCall"; message: string }
  | { type: "callFailed"; message: string };

export type CaseScore = {
  items: ScoredItem[];
  unexpected: FoodEntry[];
  expected: Nutrition;
  actual: Nutrition;
  allItemsFound: boolean;
  // How far off the calories are, as a fraction of USDA's; 0 when the difference is negligible.
  calorieError: number;
  logDatesCorrect: boolean;
};

export type ScoredItem = {
  expected: ExpectedItem;
  // The expected food, or whichever of its alternatives is closest to the entry.
  food: UsdaFood;
  logDate: string;
  entry: FoodEntry | undefined;
};

export type Summary = {
  total: number;
  itemsFound: number;
  calories: CalorieTargetResult[];
  logDatesCorrect: number;
  malformedToolCalls: number;
  failedCalls: number;
  drift: Drift | undefined;
  passed: boolean;
};

export type CalorieTargetResult = CalorieTarget & { count: number; met: boolean };

type CalorieTarget = { tolerance: number; share: number };

// Mean absolute differences from USDA over the items found. Macros are in grams per 100 g, because a percentage of a
// near-zero macro is meaningless. Foods with almost no calories, such as black coffee, are left out for the same reason.
export type Drift = {
  caloriesPercent: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  gramsPercent: number;
};

export const ITEMS_FOUND_TARGET = 0.95;
export const CALORIE_TOLERANCE = 0.15;
// Portions and varieties are estimates, so about 1 answer in 100 lands just outside 15%. 99% only allows a miss with at
// least 100 answers.
const CALORIE_TARGETS: CalorieTarget[] = [
  { tolerance: CALORIE_TOLERANCE, share: 0.95 },
  { tolerance: 0.2, share: 0.99 },
];
// A black coffee is about 2 kcal, so being 1 kcal out would miss every percentage.
const NEGLIGIBLE_CALORIES = 10;
const MIN_DRIFT_CALORIES_PER_100G = 10;

export function scoreCase(expectedItems: ExpectedItem[], entries: FoodEntry[], today: string): CaseScore {
  const items = matchItems(expectedItems, entries, today);
  const matched = new Set(items.map((item) => item.entry));
  const expected = sumNutrition(items.map((item) => scaleToPortion(item.food.per100g, item.expected.grams)));
  const actual = sumNutrition(entries.map((entry) => scaleToPortion(entry.per100g, entry.grams)));
  return {
    items,
    unexpected: entries.filter((entry) => !matched.has(entry)),
    expected,
    actual,
    allItemsFound: items.every((item) => item.entry !== undefined),
    calorieError: calorieErrorOf(actual.calories, expected.calories),
    logDatesCorrect: items.every(
      ({ logDate, entry }) =>
        (entry === undefined || entry.logDate === logDate) && entries.some((other) => other.logDate === logDate),
    ),
  };
}

export function summarize(results: CaseResult[]): Summary {
  const scores = results.flatMap((result) => (result.type === "scored" ? [result.score] : []));
  const total = results.length;
  const itemsFound = scores.filter((score) => score.allItemsFound).length;
  const calories = CALORIE_TARGETS.map((target) => {
    const count = scores.filter((score) => score.calorieError <= target.tolerance).length;
    return { ...target, count, met: count / total >= target.share };
  });
  const logDatesCorrect = scores.filter((score) => score.logDatesCorrect).length;
  const malformedToolCalls = results.filter((result) => result.type === "malformedToolCall").length;
  const failedCalls = results.filter((result) => result.type === "callFailed").length;
  return {
    total,
    itemsFound,
    calories,
    logDatesCorrect,
    malformedToolCalls,
    failedCalls,
    drift: driftOf(scores.flatMap((score) => score.items)),
    passed:
      itemsFound / total >= ITEMS_FOUND_TARGET &&
      calories.every((target) => target.met) &&
      logDatesCorrect === total &&
      malformedToolCalls === 0 &&
      failedCalls === 0,
  };
}

// Tries every pairing, since the first entry that matches one item may be the only one that matches another.
function matchItems(expectedItems: ExpectedItem[], entries: FoodEntry[], today: string): ScoredItem[] {
  const [expected, ...rest] = expectedItems;
  if (expected === undefined) return [];
  const logDate = expected.day === "yesterday" ? previousDate(today) : today;
  const candidates = [...entries.filter((entry) => expected.name.test(entry.foodName)), undefined];
  return candidates
    .map((candidate) => [
      { expected, food: closestFood(expected, candidate), logDate, entry: candidate },
      ...matchItems(rest, entries.filter((entry) => entry !== candidate), today),
    ])
    .reduce((best, pairing) => (isBetterPairing(pairing, best) ? pairing : best));
}

function closestFood({ food, alternatives = [] }: ExpectedItem, entry: FoodEntry | undefined): UsdaFood {
  if (entry === undefined) return food;
  const distance = ({ per100g }: UsdaFood) => Math.abs(per100g.calories - entry.per100g.calories);
  return alternatives.reduce((closest, other) => (distance(other) < distance(closest) ? other : closest), food);
}

// Finding more items comes first; dates only decide between pairings that find as many, such as two coffees on two days.
function isBetterPairing(pairing: ScoredItem[], best: ScoredItem[]): boolean {
  const moreFound = foundCount(pairing) - foundCount(best);
  return moreFound > 0 || (moreFound === 0 && onLogDateCount(pairing) > onLogDateCount(best));
}

function calorieErrorOf(actual: number, expected: number): number {
  const difference = Math.abs(actual - expected);
  return difference <= NEGLIGIBLE_CALORIES ? 0 : difference / expected;
}

function driftOf(items: ScoredItem[]): Drift | undefined {
  const found = items.flatMap(({ expected, food, entry }) =>
    entry && food.per100g.calories >= MIN_DRIFT_CALORIES_PER_100G ? [{ expected, food, entry }] : [],
  );
  if (found.length === 0) return undefined;
  const meanPer100gDifference = (macro: "proteinG" | "carbsG" | "fatG") =>
    mean(found.map(({ food, entry }) => Math.abs(entry.per100g[macro] - food.per100g[macro])));
  return {
    caloriesPercent: mean(found.map(({ food, entry }) => percentOff(entry.per100g.calories, food.per100g.calories))),
    proteinG: meanPer100gDifference("proteinG"),
    carbsG: meanPer100gDifference("carbsG"),
    fatG: meanPer100gDifference("fatG"),
    gramsPercent: mean(found.map(({ expected, entry }) => percentOff(entry.grams, expected.grams))),
  };
}

function foundCount(items: ScoredItem[]): number {
  return items.filter((item) => item.entry !== undefined).length;
}

function onLogDateCount(items: ScoredItem[]): number {
  return items.filter((item) => item.entry?.logDate === item.logDate).length;
}

function percentOff(actual: number, expected: number): number {
  return (Math.abs(actual - expected) / expected) * 100;
}

function mean(values: number[]): number {
  return values.reduce((total, value) => total + value, 0) / values.length;
}
