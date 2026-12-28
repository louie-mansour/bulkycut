import { describe, expect, it } from "vitest";
import type { FoodEntry } from "./foodEntry.js";
import { areInterchangeable, matchFoodEntries } from "./foodEntryMatch.js";

const DAY = "2026-12-20";

describe("matchFoodEntries", () => {
  it("matches part of a food's name, whatever its case", () => {
    const shrimp = entry({ foodName: "Grilled shrimp" });
    expect(matchFoodEntries([shrimp, entry({ foodName: "Rice" })], { logDate: DAY, foodName: "Shrimp" })).toEqual([shrimp]);
  });

  it.each([
    ["egg", "Boiled eggs"],
    ["cookies", "Chocolate chip cookie"],
    ["blueberry", "Blueberries"],
    ["tomatoes", "Cherry tomato"],
    ["sandwiches", "Chicken sandwich"],
    ["pie", "Mince pies"],
  ])("matches singular and plural: %s and %s", (foodName, logged) => {
    expect(matchFoodEntries([entry({ foodName: logged })], { logDate: DAY, foodName })).toHaveLength(1);
  });

  it("only matches whole words", () => {
    expect(matchFoodEntries([entry({ foodName: "Eggplant" })], { logDate: DAY, foodName: "egg" })).toEqual([]);
  });

  it("doesn't match a name that is more specific than the entry's", () => {
    expect(matchFoodEntries([entry({ foodName: "Toast" })], { logDate: DAY, foodName: "French toast" })).toEqual([]);
  });

  it("prefers an exact name over one that only contains it", () => {
    const toast = entry({ foodName: "Toast" });
    expect(matchFoodEntries([entry({ foodName: "French toast" }), toast], { logDate: DAY, foodName: "toast" })).toEqual([toast]);
  });

  it("returns every entry that fits equally well", () => {
    const entries = [entry({ foodName: "Fried shrimp" }), entry({ foodName: "Grilled shrimp" })];
    expect(matchFoodEntries(entries, { logDate: DAY, foodName: "shrimp" })).toEqual(entries);
  });

  it("only matches the day and the meal it's given", () => {
    const lunch = entry({ mealType: "lunch" });
    const entries = [lunch, entry({ mealType: "dinner" }), entry({ mealType: "lunch", logDate: "2026-12-19" })];
    expect(matchFoodEntries(entries, { logDate: DAY, mealType: "lunch", foodName: "shrimp" })).toEqual([lunch]);
  });

  it("matches the whole meal when no food is named", () => {
    const lunch = [entry({ foodName: "Rice" }), entry({ foodName: "Shrimp" })];
    expect(matchFoodEntries([...lunch, entry({ mealType: "dinner" })], { logDate: DAY, mealType: "lunch" })).toEqual(lunch);
  });
});

describe("areInterchangeable", () => {
  it("is true for the same food and portion logged twice", () => {
    expect(areInterchangeable([entry(), entry()])).toBe(true);
  });

  it("is false when the portion or the meal differs", () => {
    expect(areInterchangeable([entry(), entry({ grams: 200 })])).toBe(false);
    expect(areInterchangeable([entry(), entry({ mealType: "dinner" })])).toBe(false);
  });
});

function entry(overrides: Partial<FoodEntry> = {}): FoodEntry {
  return {
    logDate: DAY,
    mealType: "lunch",
    foodName: "Shrimp",
    quantity: 1,
    unit: "portion",
    grams: 100,
    gramsSource: "llm_estimate",
    per100g: { calories: 99, proteinG: 24, carbsG: 0.2, fatG: 0.3, alcoholG: 0 },
    assumptions: undefined,
    ...overrides,
  };
}
