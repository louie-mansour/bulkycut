import { describe, expect, it } from "vitest";
import { editFoodEntry, type FoodEntry } from "./foodEntry.js";
import { scaleToPortion } from "./nutrition.js";

describe("editFoodEntry", () => {
  it("scales the grams with the quantity, and recalculates the macros", () => {
    expect(editFoodEntry(toast(), { quantity: 3 })).toMatchObject({
      quantity: 3,
      unit: "slices",
      grams: 96,
      gramsSource: "llm_estimate",
      calories: 240,
      proteinG: 12,
      assumptions: "Assumed whole-wheat bread.",
    });
  });

  it("scales the grams when only the unit's plural changes with the quantity", () => {
    expect(editFoodEntry(toast({ quantity: 1, unit: "slice", grams: 32 }), { quantity: 3, unit: "slices" })).toMatchObject({
      quantity: 3,
      unit: "slices",
      grams: 96,
    });
  });

  it("uses grams given with the quantity instead of scaling", () => {
    const edit = { quantity: 1, unit: "loaf", grams: { amount: 500, source: "llm_estimate" as const } };
    expect(editFoodEntry(toast(), edit)).toMatchObject({ quantity: 1, unit: "loaf", grams: 500, calories: 1250 });
  });

  it("keeps the portion when only its weight changes", () => {
    expect(editFoodEntry(toast(), { grams: { amount: 80, source: "stated" } })).toMatchObject({
      quantity: 2,
      unit: "slices",
      grams: 80,
      gramsSource: "stated",
      calories: 200,
    });
  });

  it("keeps the quantity and grams of an entry in grams the same", () => {
    const chicken = toast({ quantity: 200, unit: "g", grams: 200 });
    const expected = { quantity: 250, unit: "g", grams: 250, gramsSource: "stated" };
    expect(editFoodEntry(chicken, { quantity: 250 })).toMatchObject(expected);
    expect(editFoodEntry(chicken, { grams: { amount: 250, source: "stated" } })).toMatchObject(expected);
  });

  it("takes a quantity in grams as the weight of an entry in another unit", () => {
    expect(editFoodEntry(toast(), { quantity: 90, unit: "g" })).toMatchObject({
      quantity: 90,
      unit: "g",
      grams: 90,
      gramsSource: "stated",
    });
  });

  it("keeps the weight of an entry in grams that is given another unit", () => {
    expect(editFoodEntry(toast({ quantity: 200, unit: "g", grams: 200 }), { quantity: 2, unit: "slices" })).toMatchObject({
      quantity: 2,
      unit: "slices",
      grams: 200,
    });
  });

  it("recalculates the macros for another food, dropping the assumption about the old one", () => {
    const per100g = { calories: 300, proteinG: 10, carbsG: 50, fatG: 6, alcoholG: 0 };
    expect(editFoodEntry(toast(), { foodName: "Brioche", per100g })).toMatchObject({
      foodName: "Brioche",
      grams: 64,
      calories: 192,
      assumptions: undefined,
    });
  });

  it("replaces the assumption with a new one", () => {
    expect(editFoodEntry(toast(), { quantity: 3, assumptions: "Assumed thin slices." }).assumptions).toBe(
      "Assumed thin slices.",
    );
  });

  it("moves an entry to another meal or day, leaving the rest as it was", () => {
    expect(editFoodEntry(toast(), { mealType: "lunch", logDate: "2026-12-20" })).toEqual({
      ...toast(),
      mealType: "lunch",
      logDate: "2026-12-20",
    });
  });
});

function toast(overrides: Partial<FoodEntry> = {}) {
  const entry: FoodEntry = {
    logDate: "2026-12-21",
    mealType: "breakfast",
    foodName: "Toast",
    quantity: 2,
    unit: "slices",
    grams: 64,
    gramsSource: "llm_estimate",
    per100g: { calories: 250, proteinG: 12.5, carbsG: 43.75, fatG: 3.125, alcoholG: 0 },
    assumptions: "Assumed whole-wheat bread.",
    ...overrides,
  };
  return { ...entry, ...scaleToPortion(entry.per100g, entry.grams) };
}
