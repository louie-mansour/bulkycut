import { describe, expect, it } from "vitest";
import { averageNutrition, caloriesMatchMacros, type Nutrition, scaleToPortion, sumNutrition } from "./nutrition.js";

describe("scaleToPortion", () => {
  it("scales every per-100 g value by grams ÷ 100", () => {
    const cottageCheesePer100g = { calories: 81, proteinG: 12, carbsG: 4.5, fatG: 2, alcoholG: 0 };

    expect(scaleToPortion(cottageCheesePer100g, 200)).toEqual({
      calories: 162,
      proteinG: 24,
      carbsG: 9,
      fatG: 4,
      alcoholG: 0,
    });
  });

  it("scales a portion smaller than 100 g", () => {
    const toastPer100g = { calories: 259, proteinG: 12.5, carbsG: 43, fatG: 3.5, alcoholG: 0 };

    expectCloseTo(scaleToPortion(toastPer100g, 64), {
      calories: 165.76,
      proteinG: 8,
      carbsG: 27.52,
      fatG: 2.24,
      alcoholG: 0,
    });
  });

  it("scales alcohol like the other macros", () => {
    const beerPer100g = { calories: 43, proteinG: 0.5, carbsG: 3.6, fatG: 0, alcoholG: 3.9 };

    expect(scaleToPortion(beerPer100g, 356).alcoholG).toBeCloseTo(13.884);
  });

  // The per-100 g calories already include alcohol at 7 kcal/g (FR-8), so adding
  // 7 × alcohol again would count a beer's alcohol calories twice.
  it("counts alcohol calories once, through the per-100 g calories", () => {
    const beerPer100g = { calories: 43, proteinG: 0.5, carbsG: 3.6, fatG: 0, alcoholG: 3.9 };

    expect(scaleToPortion(beerPer100g, 356).calories).toBeCloseTo(153.08);
  });

  it("returns zero for zero grams", () => {
    const per100g = { calories: 259, proteinG: 12.5, carbsG: 43, fatG: 3.5, alcoholG: 1 };

    expect(scaleToPortion(per100g, 0)).toEqual({ calories: 0, proteinG: 0, carbsG: 0, fatG: 0, alcoholG: 0 });
  });

  it("returns the per-100 g values unchanged for 100 g", () => {
    const per100g = { calories: 259, proteinG: 12.5, carbsG: 43, fatG: 3.5, alcoholG: 1 };

    expect(scaleToPortion(per100g, 100)).toEqual(per100g);
  });
});

describe("sumNutrition", () => {
  it("adds every value across portions", () => {
    const toast = { calories: 166, proteinG: 8, carbsG: 28, fatG: 2, alcoholG: 0 };
    const beer = { calories: 154, proteinG: 2, carbsG: 13, fatG: 0, alcoholG: 14 };

    expect(sumNutrition([toast, beer])).toEqual({ calories: 320, proteinG: 10, carbsG: 41, fatG: 2, alcoholG: 14 });
  });

  it("is zero for no portions", () => {
    expect(sumNutrition([])).toEqual({ calories: 0, proteinG: 0, carbsG: 0, fatG: 0, alcoholG: 0 });
  });
});

describe("caloriesMatchMacros", () => {
  it.each([
    ["a Big Mac", { calories: 257, proteinG: 11.8, carbsG: 20.1, fatG: 15, alcoholG: 0 }],
    ["red wine, mostly alcohol", { calories: 85, proteinG: 0.07, carbsG: 2.61, fatG: 0, alcoholG: 10.6 }],
    ["almonds, high in fibre", { calories: 579, proteinG: 21.2, carbsG: 21.6, fatG: 49.9, alcoholG: 0 }],
    ["broccoli, low in calories", { calories: 35, proteinG: 2.38, carbsG: 7.18, fatG: 0.41, alcoholG: 0 }],
    ["black coffee", { calories: 1, proteinG: 0.12, carbsG: 0, fatG: 0.02, alcoholG: 0 }],
  ])("accepts %s", (_, per100g) => {
    expect(caloriesMatchMacros(per100g)).toBe(true);
  });

  it.each([
    ["half", 120],
    ["double", 520],
  ])("rejects a Big Mac with %s its calories", (_, calories) => {
    expect(caloriesMatchMacros({ calories, proteinG: 11.8, carbsG: 20.1, fatG: 15, alcoholG: 0 })).toBe(false);
  });
});

describe("averageNutrition", () => {
  it("averages every value over the days", () => {
    expectCloseTo(
      averageNutrition([
        { calories: 2000, proteinG: 100, carbsG: 200, fatG: 60, alcoholG: 0 },
        { calories: 2600, proteinG: 150, carbsG: 300, fatG: 80, alcoholG: 14 },
        { calories: 2300, proteinG: 110, carbsG: 250, fatG: 70, alcoholG: 7 },
      ])!,
      { calories: 2300, proteinG: 120, carbsG: 250, fatG: 70, alcoholG: 7 },
    );
  });

  it("gives none for no days", () => {
    expect(averageNutrition([])).toBeUndefined();
  });
});

function expectCloseTo(actual: Nutrition, expected: Nutrition) {
  for (const key of Object.keys(expected) as (keyof Nutrition)[]) {
    expect(actual[key], key).toBeCloseTo(expected[key]);
  }
}
