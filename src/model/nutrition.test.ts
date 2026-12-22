import { describe, expect, it } from "vitest";
import { type Nutrition, scaleToPortion, sumNutrition } from "./nutrition.js";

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

function expectCloseTo(actual: Nutrition, expected: Nutrition) {
  for (const key of Object.keys(expected) as (keyof Nutrition)[]) {
    expect(actual[key], key).toBeCloseTo(expected[key]);
  }
}
