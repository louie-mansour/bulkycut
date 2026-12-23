import type { MealType } from "./mealType.js";
import type { Nutrition } from "./nutrition.js";

export type FoodEntry = {
  logDate: string;
  mealType: MealType;
  foodName: string;
  quantity: number;
  unit: string;
  grams: number;
  gramsSource: GramsSource;
  per100g: Nutrition;
  assumptions: string | undefined;
};

// M7 adds usda_portion.
export const GRAMS_SOURCES = ["stated", "llm_estimate"] as const;

export type GramsSource = (typeof GRAMS_SOURCES)[number];
