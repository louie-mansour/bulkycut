import type { FoodEntry } from "../model/foodEntry.js";
import { scaleToPortion, sumNutrition, type Nutrition } from "../model/nutrition.js";
import type { ExpectedItem } from "./evaluationCases.js";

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
  caloriesWithinTolerance: boolean;
};

export type ScoredItem = {
  expected: ExpectedItem;
  entry: FoodEntry | undefined;
};

export type Summary = {
  total: number;
  itemsFound: number;
  caloriesWithinTolerance: number;
  malformedToolCalls: number;
  failedCalls: number;
  drift: Drift | undefined;
  passed: boolean;
};

// Mean absolute differences from USDA over the items found. Macros are in grams per 100 g, because a percentage of a
// near-zero macro is meaningless.
export type Drift = {
  caloriesPercent: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  gramsPercent: number;
};

export const ITEMS_FOUND_TARGET = 0.95;
export const CALORIE_TOLERANCE = 0.15;

export function scoreCase(expectedItems: ExpectedItem[], entries: FoodEntry[]): CaseScore {
  const items = matchItems(expectedItems, entries);
  const matched = new Set(items.map((item) => item.entry));
  const expected = sumNutrition(expectedItems.map((item) => scaleToPortion(item.food.per100g, item.grams)));
  const actual = sumNutrition(entries.map((entry) => scaleToPortion(entry.per100g, entry.grams)));
  return {
    items,
    unexpected: entries.filter((entry) => !matched.has(entry)),
    expected,
    actual,
    allItemsFound: items.every((item) => item.entry !== undefined),
    caloriesWithinTolerance:
      Math.abs(actual.calories - expected.calories) <= expected.calories * CALORIE_TOLERANCE,
  };
}

export function summarize(results: CaseResult[]): Summary {
  const scores = results.flatMap((result) => (result.type === "scored" ? [result.score] : []));
  const total = results.length;
  const itemsFound = scores.filter((score) => score.allItemsFound).length;
  const caloriesWithinTolerance = scores.filter((score) => score.caloriesWithinTolerance).length;
  const malformedToolCalls = results.filter((result) => result.type === "malformedToolCall").length;
  const failedCalls = results.filter((result) => result.type === "callFailed").length;
  return {
    total,
    itemsFound,
    caloriesWithinTolerance,
    malformedToolCalls,
    failedCalls,
    drift: driftOf(scores.flatMap((score) => score.items)),
    passed:
      itemsFound / total >= ITEMS_FOUND_TARGET &&
      caloriesWithinTolerance === total &&
      malformedToolCalls === 0 &&
      failedCalls === 0,
  };
}

// Tries every pairing, since the first entry that matches one item may be the only one that matches another.
function matchItems(expectedItems: ExpectedItem[], entries: FoodEntry[]): ScoredItem[] {
  const [expected, ...rest] = expectedItems;
  if (expected === undefined) return [];
  const candidates = [...entries.filter((entry) => expected.name.test(entry.foodName)), undefined];
  return candidates
    .map((candidate) => [
      { expected, entry: candidate },
      ...matchItems(rest, entries.filter((entry) => entry !== candidate)),
    ])
    .reduce((best, pairing) => (foundCount(pairing) > foundCount(best) ? pairing : best));
}

function driftOf(items: ScoredItem[]): Drift | undefined {
  const found = items.flatMap(({ expected, entry }) => (entry ? [{ expected, entry }] : []));
  if (found.length === 0) return undefined;
  const meanPer100gDifference = (macro: "proteinG" | "carbsG" | "fatG") =>
    mean(found.map(({ expected, entry }) => Math.abs(entry.per100g[macro] - expected.food.per100g[macro])));
  return {
    caloriesPercent: mean(
      found.map(({ expected, entry }) => percentOff(entry.per100g.calories, expected.food.per100g.calories)),
    ),
    proteinG: meanPer100gDifference("proteinG"),
    carbsG: meanPer100gDifference("carbsG"),
    fatG: meanPer100gDifference("fatG"),
    gramsPercent: mean(found.map(({ expected, entry }) => percentOff(entry.grams, expected.grams))),
  };
}

function foundCount(items: ScoredItem[]): number {
  return items.filter((item) => item.entry !== undefined).length;
}

function percentOff(actual: number, expected: number): number {
  return (Math.abs(actual - expected) / expected) * 100;
}

function mean(values: number[]): number {
  return values.reduce((total, value) => total + value, 0) / values.length;
}
