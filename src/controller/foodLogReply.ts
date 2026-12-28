import { previousDate } from "../model/logDate.js";
import type { MealType } from "../model/mealType.js";
import { sumNutrition, type Nutrition } from "../model/nutrition.js";
import type { Targets } from "../model/targets.js";
import type { FoodLog, LoggedEntry } from "../service/messageService.js";
import { renderSetupReminder } from "./setupReply.js";
import { escapeHtml } from "./telegramHtml.js";

// Renders the food-log reply in Telegram HTML, in the PRD §12.1 format.
export function renderFoodLogReply(foodLog: FoodLog): string {
  const { logged, dayEntries, dayTargets, today, agentText, missingProfileFields } = foodLog;
  const sections = mealGroups(logged).map((group) =>
    [mealHeader(group.mealType, group.logDate, today), ...group.entries.flatMap(itemLines)].join("\n"),
  );

  const touchedDays = [...new Set(logged.map((entry) => entry.logDate))].sort();
  sections.push(
    touchedDays
      .map((day) => {
        const total = sumNutrition(dayEntries.filter((entry) => entry.logDate === day));
        const targets = dayTargets.find(({ logDate }) => logDate === day);
        return `<b>${totalsLabel(day, today)}:</b> ${macrosLine(total, targets)}`;
      })
      .join("\n"),
  );

  const assumptions = logged.flatMap((entry) => (entry.assumptions ? [`<i>${escapeHtml(entry.assumptions)}</i>`] : []));
  if (assumptions.length > 0) sections.push(assumptions.join("\n"));

  if (agentText !== "") sections.push(escapeHtml(agentText));
  if (missingProfileFields) sections.push(renderSetupReminder(missingProfileFields));
  return sections.join("\n\n");
}

const MEAL_HEADERS: Record<MealType, string> = {
  breakfast: "🍳 Breakfast",
  lunch: "🥪 Lunch",
  dinner: "🍽️ Dinner",
  snack: "🍎 Snack",
};

// Telegram may strip plain leading spaces, so the second line of an item is indented with non-breaking ones.
const ITEM_INDENT = "\u00a0\u00a0\u00a0";

type MealGroup = { mealType: MealType; logDate: string; entries: LoggedEntry[] };

function mealGroups(entries: LoggedEntry[]): MealGroup[] {
  const groups: MealGroup[] = [];
  for (const entry of entries) {
    const group = groups.find((g) => g.mealType === entry.mealType && g.logDate === entry.logDate);
    if (group) group.entries.push(entry);
    else groups.push({ mealType: entry.mealType, logDate: entry.logDate, entries: [entry] });
  }
  return groups;
}

function mealHeader(mealType: MealType, logDate: string, today: string): string {
  const header = `<b>${MEAL_HEADERS[mealType]}</b>`;
  if (logDate === today) return header;
  return `${header} · ${logDate === previousDate(today) ? "yesterday" : formatDay(logDate)}`;
}

function itemLines(entry: LoggedEntry): string[] {
  const grams = entry.unit === "g" ? "" : ` (${Math.round(entry.grams)} g)`;
  return [
    `• ${escapeHtml(entry.foodName)} · ${formatQuantity(entry.quantity)} ${escapeHtml(entry.unit)}${grams}`,
    `${ITEM_INDENT}${macrosLine(entry)}`,
  ];
}

function totalsLabel(day: string, today: string): string {
  if (day === today) return "Today";
  if (day === previousDate(today)) return "Yesterday";
  return formatDay(day);
}

// With targets, each number except alcohol is shown as `eaten / target`.
function macrosLine({ calories, proteinG, carbsG, fatG, alcoholG }: Nutrition, targets?: Targets): string {
  const parts = [
    `${formatAmount(calories, targets?.calories)} kcal`,
    `P ${formatAmount(proteinG, targets?.proteinG)}`,
    `C ${formatAmount(carbsG, targets?.carbsG)}`,
    `F ${formatAmount(fatG, targets?.fatG)}`,
  ];
  const alcohol = Math.round(alcoholG);
  if (alcohol > 0) parts.push(`A ${alcohol}`);
  return parts.join(" · ");
}

function formatAmount(eaten: number, target: number | undefined): string {
  return target === undefined ? formatWhole(eaten) : `${formatWhole(eaten)} / ${formatWhole(target)}`;
}

function formatWhole(value: number): string {
  return Math.round(value).toLocaleString("en-US");
}

// Rounds away float noise (0.1 + 0.2) and drops trailing zeros.
function formatQuantity(quantity: number): string {
  return String(Number(quantity.toFixed(2)));
}

function formatDay(date: string): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "UTC",
    weekday: "short",
    day: "numeric",
    month: "short",
  }).formatToParts(new Date(`${date}T00:00:00Z`));
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)!.value;
  return `${part("weekday")} ${part("day")} ${part("month")}`;
}
