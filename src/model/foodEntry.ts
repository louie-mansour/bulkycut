import type { MealType } from "./mealType.js";
import { scaleToPortion, type Nutrition } from "./nutrition.js";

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

// Values left out stay as they are, except the grams, which follow the quantity.
export type FoodEntryEdit = {
  logDate?: string | undefined;
  mealType?: MealType | undefined;
  foodName?: string | undefined;
  quantity?: number | undefined;
  unit?: string | undefined;
  grams?: { amount: number; source: GramsSource } | undefined;
  per100g?: Nutrition | undefined;
  assumptions?: string | undefined;
};

export function editFoodEntry<Entry extends FoodEntry & Nutrition>(entry: Entry, edit: FoodEntryEdit): Entry {
  const per100g = edit.per100g ?? entry.per100g;
  const portion = editPortion(entry, edit);
  // An assumption about the old food or weight no longer holds.
  const keepsAssumptions = edit.per100g === undefined && edit.grams === undefined;
  return {
    ...entry,
    ...portion,
    ...scaleToPortion(per100g, portion.grams),
    per100g,
    logDate: edit.logDate ?? entry.logDate,
    mealType: edit.mealType ?? entry.mealType,
    foodName: edit.foodName ?? entry.foodName,
    assumptions: edit.assumptions ?? (keepsAssumptions ? entry.assumptions : undefined),
  };
}

type Portion = Pick<FoodEntry, "quantity" | "unit" | "grams" | "gramsSource">;

function editPortion(entry: Portion, edit: FoodEntryEdit): Portion {
  const unit = edit.unit ?? entry.unit;
  if (unit === "g") {
    const grams = edit.grams?.amount ?? edit.quantity ?? entry.grams;
    const gramsSource = edit.grams?.source ?? (edit.quantity === undefined ? entry.gramsSource : "stated");
    return { quantity: grams, unit, grams, gramsSource };
  }
  const quantity = edit.quantity ?? entry.quantity;
  if (edit.grams) return { quantity, unit, grams: edit.grams.amount, gramsSource: edit.grams.source };
  // 200 g relabelled as "2 slices" still weighs 200 g.
  const grams = entry.unit === "g" ? entry.grams : entry.grams * (quantity / entry.quantity);
  return { quantity, unit, grams, gramsSource: entry.gramsSource };
}
