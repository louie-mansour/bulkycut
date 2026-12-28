import { previousDate } from "../model/logDate.js";
import type { MealType } from "../model/mealType.js";
import { sumNutrition } from "../model/nutrition.js";
import type { FoodLog, LoggedEntry } from "../service/messageService.js";
import { dayLabel, formatDay, portionText } from "./entryText.js";
import { macrosLine } from "./macrosLine.js";
import { renderSetupReminder } from "./setupReply.js";
import { escapeHtml } from "./telegramHtml.js";

// Renders the food-log reply in Telegram HTML, in the PRD §12.1 format.
export function renderFoodLogReply(foodLog: FoodLog): string {
  const { logged, touchedDays, dayEntries, dayTargets, today, agentText, missingProfileFields } = foodLog;
  const sections = mealSections(logged, today);

  sections.push(
    touchedDays
      .map((day) => {
        const total = sumNutrition(dayEntries.filter((entry) => entry.logDate === day));
        const targets = dayTargets.find(({ logDate }) => logDate === day);
        return `<b>${dayLabel(day, today)}:</b> ${macrosLine(total, targets)}`;
      })
      .join("\n"),
  );

  const assumptions = logged.flatMap((entry) => (entry.assumptions ? [`<i>${escapeHtml(entry.assumptions)}</i>`] : []));
  if (assumptions.length > 0) sections.push(assumptions.join("\n"));

  if (agentText !== "") sections.push(escapeHtml(agentText));
  if (missingProfileFields) sections.push(renderSetupReminder(missingProfileFields));
  return sections.join("\n\n");
}

export function mealSections(entries: LoggedEntry[], today: string): string[] {
  return mealGroups(entries).map((group) =>
    [mealHeader(group.mealType, group.logDate, today), ...group.entries.flatMap(itemLines)].join("\n"),
  );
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
  return [`• ${escapeHtml(entry.foodName)} · ${portionText(entry)}`, `${ITEM_INDENT}${macrosLine(entry)}`];
}
