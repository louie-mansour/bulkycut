import { sumNutrition } from "../model/nutrition.js";
import type { CorrectionLog, LoggedEntry, UnresolvedTarget } from "../service/messageService.js";
import { dayInSentence, dayLabel, portionText } from "./entryText.js";
import { caloriesText } from "./macrosLine.js";
import { escapeHtml } from "./telegramHtml.js";

// Renders the reply to a correction in Telegram HTML, in the PRD §12.3 format.
export function renderCorrectionReply(correctionLog: CorrectionLog): string {
  const { edited, deleted, unresolved, touchedDays, today, agentText } = correctionLog;
  const sections: string[] = [];

  const corrections = [
    ...edited.map(({ before, after }) => editedLine(before, after, today)),
    ...deleted.map((entry) => `🗑️ ${escapeHtml(entry.foodName)} removed (${caloriesText(entry.calories)})`),
  ];
  const totals = touchedDays.map((day) => dayTotal(correctionLog, day));
  if (corrections.length === 1 && totals.length === 1) {
    sections.push(`${corrections[0]}. ${totals[0]}`);
  } else if (corrections.length > 0) {
    sections.push(corrections.join("\n"), totals.join("\n"));
  }

  const assumptions = edited.flatMap(({ before, after }) =>
    after.assumptions && after.assumptions !== before.assumptions ? [`<i>${escapeHtml(after.assumptions)}</i>`] : [],
  );
  if (assumptions.length > 0) sections.push(assumptions.join("\n"));

  sections.push(...unresolved.map((target) => renderQuestion(target, today)));
  if (agentText !== "") sections.push(escapeHtml(agentText));
  return sections.join("\n\n");
}

function editedLine(before: LoggedEntry, after: LoggedEntry, today: string): string {
  const portion = portionText(after);
  const isRenamed = after.foodName !== before.foodName;
  const isMoved = after.mealType !== before.mealType || after.logDate !== before.logDate;
  const isUpdated = isRenamed || portion !== portionText(before) || after.calories !== before.calories;

  const changes: string[] = [];
  if (isUpdated || !isMoved) changes.push(`updated to ${isRenamed ? `${escapeHtml(after.foodName)}, ` : ""}${portion}`);
  if (isMoved) {
    const day = after.logDate === before.logDate ? "" : ` ${dayInSentence(after.logDate, today)}`;
    changes.push(`moved to ${after.mealType}${day}`);
  }
  return `✏️ ${escapeHtml(before.foodName)} ${changes.join(" and ")}: ${caloriesText(after.calories)}`;
}

function dayTotal({ dayEntries, dayTargets, today }: CorrectionLog, day: string): string {
  const { calories } = sumNutrition(dayEntries.filter((entry) => entry.logDate === day));
  const targets = dayTargets.find(({ logDate }) => logDate === day);
  return `${dayLabel(day, today)}: ${caloriesText(calories, targets?.calories)}`;
}

function renderQuestion({ reason, description, candidates }: UnresolvedTarget, today: string): string {
  if (!description) return "I couldn't find that entry. It may already be removed.";
  const day = dayInSentence(description.logDate, today);
  if (candidates.length === 0) return `There's nothing logged ${day}, so I didn't change anything there.`;

  const described = describedText(description);
  const question =
    reason === "ambiguous"
      ? `More than one entry fits ${described} ${day}. Which one did you mean?`
      : `I couldn't find ${described} ${day}. Which one did you mean?`;
  return [question, ...candidates.map(candidateLine)].join("\n");
}

function describedText({ foodName, mealType }: NonNullable<UnresolvedTarget["description"]>): string {
  const food = foodName && `"${escapeHtml(foodName)}"`;
  if (food && mealType) return `${food} at ${mealType}`;
  return food ?? mealType ?? "that";
}

function candidateLine(entry: LoggedEntry): string {
  return `• ${escapeHtml(entry.foodName)} · ${portionText(entry)} · ${entry.mealType}`;
}
