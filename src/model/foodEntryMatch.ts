import type { FoodEntry } from "./foodEntry.js";
import type { MealType } from "./mealType.js";

export type FoodEntryDescription = {
  logDate: string;
  mealType?: MealType;
  foodName?: string;
};

// Every entry the description could mean. An exact name rules out names that only contain it, so "toast" isn't
// "French toast" when both were logged.
export function matchFoodEntries<Entry extends FoodEntry>(entries: Entry[], description: FoodEntryDescription): Entry[] {
  const { logDate, mealType, foodName } = description;
  const candidates = entries.filter(
    (entry) => entry.logDate === logDate && (mealType === undefined || entry.mealType === mealType),
  );
  if (foodName === undefined) return candidates;
  const words = nameWords(foodName);
  if (words.size === 0) return [];
  const named = candidates.filter((entry) => {
    const entryWords = nameWords(entry.foodName);
    return [...words].every((word) => entryWords.has(word));
  });
  const exact = named.filter((entry) => nameWords(entry.foodName).size === words.size);
  return exact.length > 0 ? exact : named;
}

// Whether it makes no difference which of the entries is corrected.
export function areInterchangeable(entries: FoodEntry[]): boolean {
  const [first, ...rest] = entries.map((entry) =>
    JSON.stringify([
      entry.logDate,
      entry.mealType,
      nameKey(entry.foodName),
      entry.quantity,
      entry.unit,
      entry.grams,
      entry.per100g.calories,
    ]),
  );
  return rest.every((other) => other === first);
}

function nameKey(foodName: string): string {
  return [...nameWords(foodName)].sort().join(" ");
}

function nameWords(foodName: string): Set<string> {
  return new Set((foodName.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).map(wordStem));
}

// The same for singular and plural, though not itself a word: "berry" and "berries" are both "berri", and "cookie" and
// "cookies" both "cooki".
function wordStem(word: string): string {
  return word.replace(/(ies|ie|y)$/, "i").replace(/(es|e|s)$/, "");
}
