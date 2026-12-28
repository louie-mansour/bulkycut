import type { FoodEntry } from "../model/foodEntry.js";
import { previousDate } from "../model/logDate.js";
import { escapeHtml } from "./telegramHtml.js";

export function portionText({ quantity, unit, grams }: Pick<FoodEntry, "quantity" | "unit" | "grams">): string {
  const gramsText = unit === "g" ? "" : ` (${Math.round(grams)} g)`;
  return `${formatQuantity(quantity)} ${escapeHtml(unit)}${gramsText}`;
}

export function dayLabel(day: string, today: string): string {
  if (day === today) return "Today";
  if (day === previousDate(today)) return "Yesterday";
  return formatDay(day);
}

// The same label for the middle of a sentence.
export function dayInSentence(day: string, today: string): string {
  if (day === today) return "today";
  if (day === previousDate(today)) return "yesterday";
  return `on ${formatDay(day)}`;
}

export function formatDay(date: string): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "UTC",
    weekday: "short",
    day: "numeric",
    month: "short",
  }).formatToParts(new Date(`${date}T00:00:00Z`));
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)!.value;
  return `${part("weekday")} ${part("day")} ${part("month")}`;
}

// Rounds away float noise (0.1 + 0.2) and drops trailing zeros.
function formatQuantity(quantity: number): string {
  return String(Number(quantity.toFixed(2)));
}
