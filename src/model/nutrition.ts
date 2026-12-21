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
