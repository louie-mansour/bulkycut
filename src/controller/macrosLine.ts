import type { Nutrition } from "../model/nutrition.js";
import type { Targets } from "../model/targets.js";

// With targets, each number except alcohol is shown as `eaten / target`.
export function macrosLine(
  { calories, proteinG, carbsG, fatG, alcoholG = 0 }: Omit<Nutrition, "alcoholG"> & Partial<Nutrition>,
  targets?: Targets,
): string {
  const parts = [
    caloriesText(calories, targets?.calories),
    `P ${formatAmount(proteinG, targets?.proteinG)}`,
    `C ${formatAmount(carbsG, targets?.carbsG)}`,
    `F ${formatAmount(fatG, targets?.fatG)}`,
  ];
  const alcohol = Math.round(alcoholG);
  if (alcohol > 0) parts.push(`A ${alcohol}`);
  return parts.join(" · ");
}

export function caloriesText(eaten: number, target?: number): string {
  return `${formatAmount(eaten, target)} kcal`;
}

export function formatAmount(eaten: number, target: number | undefined): string {
  return target === undefined ? formatWhole(eaten) : `${formatWhole(eaten)} / ${formatWhole(target)}`;
}

export function formatWhole(value: number): string {
  return Math.round(value).toLocaleString("en-US");
}
