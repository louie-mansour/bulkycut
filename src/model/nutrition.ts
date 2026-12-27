// Calories include alcohol at 7 kcal/g, in both per-100 g and per-portion values (FR-8).
export type Nutrition = {
  calories: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  alcoholG: number;
};

export function scaleToPortion(per100g: Nutrition, grams: number): Nutrition {
  const factor = grams / 100;
  return {
    calories: per100g.calories * factor,
    proteinG: per100g.proteinG * factor,
    carbsG: per100g.carbsG * factor,
    fatG: per100g.fatG * factor,
    alcoholG: per100g.alcoholG * factor,
  };
}

export function sumNutrition(portions: Nutrition[]): Nutrition {
  return portions.reduce(
    (total, portion) => ({
      calories: total.calories + portion.calories,
      proteinG: total.proteinG + portion.proteinG,
      carbsG: total.carbsG + portion.carbsG,
      fatG: total.fatG + portion.fatG,
      alcoholG: total.alcoholG + portion.alcoholG,
    }),
    { calories: 0, proteinG: 0, carbsG: 0, fatG: 0, alcoholG: 0 },
  );
}

// Loose, because 4 kcal per gram of carbs overstates foods high in fibre, and low-calorie foods are mostly rounding.
export function caloriesMatchMacros({ calories, proteinG, carbsG, fatG, alcoholG }: Nutrition): boolean {
  const fromMacros = 4 * proteinG + 4 * carbsG + 9 * fatG + 7 * alcoholG;
  return Math.abs(calories - fromMacros) <= Math.max(20, 0.25 * Math.max(calories, fromMacros));
}
