import { localDateAndHour } from "./logDate.js";

export const MEAL_TYPES = ["breakfast", "lunch", "dinner", "snack"] as const;

export type MealType = (typeof MEAL_TYPES)[number];

// The meal an item belongs to when the user doesn't say (PRD FR-6).
export function mealTypeAt(instant: Date, timeZone: string): MealType {
  const { hour } = localDateAndHour(instant, timeZone);
  if (hour >= 3 && hour < 11) return "breakfast";
  if (hour >= 11 && hour < 15) return "lunch";
  if (hour >= 17 && hour < 22) return "dinner";
  return "snack";
}
