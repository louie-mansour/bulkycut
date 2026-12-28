import { MEAL_TYPES } from "../model/mealType.js";
import { sumNutrition, type Nutrition } from "../model/nutrition.js";
import type { SummaryNutrient } from "../model/summary.js";
import { remainingTargets, type Targets } from "../model/targets.js";
import type { Answer, DaySummary, WeekSummary, WeightSummary } from "../service/messageService.js";
import { dayInSentence, dayLabel } from "./entryText.js";
import { mealSections } from "./foodLogReply.js";
import { caloriesText, formatAmount, formatWhole, macrosLine } from "./macrosLine.js";
import { renderSetupReminder } from "./setupReply.js";
import { escapeHtml } from "./telegramHtml.js";
import { weightText } from "./weighInReply.js";

// Renders the answer to a question about the user's data in Telegram HTML, in the PRD §12.3 format.
export function renderAnswerReply({ summary, today, agentText }: Answer): string {
  const sections = summarySections(summary, today);
  if (agentText !== "") sections.push(escapeHtml(agentText));
  return sections.join("\n\n");
}

function summarySections(summary: Answer["summary"], today: string): string[] {
  switch (summary.topic) {
    case "day_totals":
      return dayTotalsSections(summary, today);
    case "day_foods":
      return dayFoodsSections(summary, today);
    case "last_7_days":
      return weekSections(summary, today);
    case "weight_trend":
      return [weightSection(summary, today)];
  }
}

function dayTotalsSections(summary: DaySummary, today: string): string[] {
  const { logDate, nutrient, entries, targets, missingProfileFields } = summary;
  const isToday = logDate === today;
  if (entries.length === 0 && !isToday) return [nothingLogged(logDate, today)];

  const total = sumNutrition(entries);
  const lines: string[] = [];
  if (nutrient !== "all") lines.push(nutrientLine(nutrient, total, targets, logDate, today));
  lines.push(entries.length === 0 ? nothingLogged(logDate, today) : totalsLine(summary, today));
  if (nutrient === "all" && isToday && targets) lines.push(leftLine(targets, total));

  const sections = [lines.join("\n")];
  if (isToday && !targets && missingProfileFields.length > 0) sections.push(renderSetupReminder(missingProfileFields));
  return sections;
}

function dayFoodsSections(summary: DaySummary, today: string): string[] {
  const { logDate, entries } = summary;
  if (entries.length === 0) return [nothingLogged(logDate, today)];
  const byMeal = entries.toSorted((a, b) => MEAL_TYPES.indexOf(a.mealType) - MEAL_TYPES.indexOf(b.mealType));
  return [...mealSections(byMeal, today), totalsLine(summary, today)];
}

function weekSections({ nutrient, days, average }: WeekSummary, today: string): string[] {
  if (days.every(({ total }) => total === undefined)) return ["Nothing logged in the last 7 days."];

  const title = nutrient === "all" ? "Last 7 days" : `${NUTRIENT_NAMES[nutrient]}, last 7 days`;
  const dayLines = days.map(({ logDate, total, targets }) => {
    const amounts = total ? weekDayText(nutrient, total, targets) : "nothing logged";
    return `${dayLabel(logDate, today)}: ${amounts}`;
  });
  const sections = [[`<b>${title}</b>`, ...dayLines].join("\n")];
  if (average) {
    const { dayCount, nutrition } = average;
    const amounts = nutrient === "all" ? macrosLine(nutrition) : nutrientText(nutrient, nutrition);
    const basis = `${dayCount} logged ${dayCount === 1 ? "day" : "days"}, not counting today`;
    sections.push(`<b>Daily average:</b> ${amounts}\n<i>Over ${basis}.</i>`);
  }
  return sections;
}

function weightSection({ latestWeighIn, trend, targetRatePctPerWeek }: WeightSummary, today: string): string {
  if (!latestWeighIn) return "No weigh-ins yet. Send me your weight in the morning, and I'll track the trend.";
  const { logDate, weightLb } = latestWeighIn;
  return `⚖️ Last weigh-in ${dayInSentence(logDate, today)}: ${weightText({ weightLb, trend, targetRatePctPerWeek })}`;
}

type SingleNutrient = Exclude<SummaryNutrient, "all">;

const NUTRIENT_NAMES: Record<SingleNutrient, string> = {
  calories: "Calories",
  protein: "Protein",
  carbs: "Carbs",
  fat: "Fat",
};

const NUTRIENT_FIELDS = {
  calories: "calories",
  protein: "proteinG",
  carbs: "carbsG",
  fat: "fatG",
} as const satisfies Record<SingleNutrient, keyof Targets>;

function nothingLogged(logDate: string, today: string): string {
  return logDate === today ? "Nothing logged yet today." : `Nothing logged ${dayInSentence(logDate, today)}.`;
}

function totalsLine({ logDate, entries, targets }: DaySummary, today: string): string {
  return `<b>${dayLabel(logDate, today)}:</b> ${macrosLine(sumNutrition(entries), targets)}`;
}

function nutrientLine(
  nutrient: SingleNutrient,
  total: Nutrition,
  targets: Targets | undefined,
  logDate: string,
  today: string,
): string {
  const name = NUTRIENT_NAMES[nutrient];
  const day = dayInSentence(logDate, today);
  if (logDate !== today || !targets) return `<b>${name} ${day}:</b> ${nutrientText(nutrient, total, targets)}`;
  const left = remainingTargets(targets, total)[NUTRIENT_FIELDS[nutrient]];
  const amount = `${formatWhole(Math.abs(left))} ${unitOf(nutrient)}`;
  return left < 0 ? `<b>${name} ${day}:</b> ${amount} over target` : `<b>${name} left ${day}:</b> ${amount}`;
}

function leftLine(targets: Targets, total: Nutrition): string {
  const { calories, proteinG, carbsG, fatG } = remainingTargets(targets, total);
  const parts = [
    leftText(calories, " kcal"),
    `P ${leftText(proteinG)}`,
    `C ${leftText(carbsG)}`,
    `F ${leftText(fatG)}`,
  ];
  return `<b>Left:</b> ${parts.join(" · ")}`;
}

function leftText(left: number, unit = ""): string {
  return `${formatWhole(Math.abs(left))}${unit}${left < 0 ? " over" : ""}`;
}

function weekDayText(nutrient: SummaryNutrient, total: Nutrition, targets: Targets | undefined): string {
  if (nutrient !== "all") return nutrientText(nutrient, total, targets);
  return `${caloriesText(total.calories, targets?.calories)} · P ${formatAmount(total.proteinG, targets?.proteinG)}`;
}

function nutrientText(nutrient: SingleNutrient, total: Nutrition, targets?: Targets): string {
  const field = NUTRIENT_FIELDS[nutrient];
  return `${formatAmount(total[field], targets?.[field])} ${unitOf(nutrient)}`;
}

function unitOf(nutrient: SingleNutrient): string {
  return nutrient === "calories" ? "kcal" : "g";
}
