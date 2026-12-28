import {
  DEFAULT_CHECKIN_WEEKDAY,
  DEFAULT_EOD_SUMMARY_TIME,
  DEFAULT_TARGET_RATES,
  MAX_TARGET_RATES,
  PROFILE_FIELD_NAMES,
  PROFILE_FIELDS,
  PROFILE_LIMITS,
  type ActivityLevel,
  type Profile,
  type ProfileField,
  type ProfileRejection,
  type SetupQuestion,
  type Weekday,
} from "../model/profile.js";
import { feetAndInchesFrom, kgFrom } from "../model/units.js";
import type { ProfileSave, TargetChange } from "../service/messageService.js";
import { macrosLine } from "./macrosLine.js";
import { escapeHtml } from "./telegramHtml.js";

// These render the setup replies in Telegram HTML, in the PRD §12.2 wording.
export function renderSetupStartedReply(profile: Profile, question: SetupQuestion | undefined): string {
  if (question === undefined) return `👋 You're already set up.\n\n${recap(profile)}`;
  const isNewUser = PROFILE_FIELDS.every((field) => profile[field] === undefined);
  if (isNewUser) return `${INTRODUCTION}\n\nTo work out your targets, I need a few details. ${STATS_QUESTION}`;
  return `👋 Welcome back. Let's finish your setup.\n\n${questionText(question, profile)}`;
}

export function renderProfileReply(save: ProfileSave): string {
  const { changes, rejections, profile, question, completedSetup, targetChange, agentText } = save;
  const sections: string[] = [];

  const saved = savedDetails(changes, profile);
  // The recap at the end of setup already shows them.
  if (saved.length > 0 && !completedSetup) sections.push(`✅ Saved: ${saved.join(" · ")}`);
  if (targetChange) sections.push(targetChangeLines(targetChange));
  if (rejections.length > 0) sections.push(rejections.map((rejection) => rejectionLine(rejection, profile)).join("\n"));
  if (agentText !== "") sections.push(escapeHtml(agentText));

  if (completedSetup) sections.push(`🎉 You're all set.\n\n${recap(profile)}`);
  else if (question) sections.push(questionText(question, profile));
  return sections.join("\n\n");
}

export function renderSetupReminder(missing: ProfileField[]): string {
  return `Setup isn't finished: I still need your ${listNames(missing)}. Send /start to continue.`;
}

const INTRODUCTION = "👋 I'm Bulky-Cut. Tell me what you eat, by voice or text, and I'll log it.";

const STATS_QUESTION = `What are your:
• sex (male or female, for the calorie formula)
• date of birth
• height
• current weight`;

const ACTIVITY_QUESTION =
  "• How active are you: sedentary (little exercise), light (1–3 days a week), moderate (3–5) or very active (6–7)?";

const GOAL_QUESTION = "• What's your goal: bulk, cut or maintain?";

function questionText({ group, missing, wholeGroup }: SetupQuestion, profile: Profile): string {
  switch (group) {
    case "stats":
      return wholeGroup ? STATS_QUESTION : `I still need your ${listNames(missing)}.`;
    case "goal": {
      const lines = [wholeGroup ? "Next:" : "I still need to know:"];
      if (missing.includes("activityLevel")) lines.push(ACTIVITY_QUESTION);
      if (missing.includes("goal")) {
        const { bulk, cut } = DEFAULT_TARGET_RATES;
        lines.push(
          GOAL_QUESTION,
          `I'll aim for ${formatRate(bulk)} of your weight a week on a bulk or ${formatRate(cut)} on a cut, unless you give me another rate.`,
        );
      }
      return lines.join("\n");
    }
    case "city": {
      const summaryTime = profile.eodSummaryTime ?? DEFAULT_EOD_SUMMARY_TIME;
      const checkinDay = capitalize(profile.checkinWeekday ?? DEFAULT_CHECKIN_WEEKDAY);
      return [
        "Last one: which city are you in? I need it for your timezone.",
        `I'll send a daily summary at ${summaryTime} and a weekly check-in on ${checkinDay}s, unless you'd like other times.`,
      ].join("\n");
    }
  }
}

function savedDetails(changes: Profile, profile: Profile): string[] {
  const details: string[] = [];
  if (changes.sex !== undefined) details.push(changes.sex);
  if (changes.birthDate !== undefined) details.push(`born ${formatDate(changes.birthDate)}`);
  if (changes.heightCm !== undefined) details.push(formatHeight(changes.heightCm));
  if (changes.weightLb !== undefined) details.push(formatWeight(changes.weightLb));
  if (changes.activityLevel !== undefined) details.push(ACTIVITY_LABELS[changes.activityLevel]);
  if (changes.goal !== undefined || changes.targetRatePctPerWeek !== undefined) details.push(formatGoal(profile));
  if (changes.timeZone !== undefined) details.push(changes.timeZone);
  if (changes.eodSummaryTime !== undefined) details.push(`daily summary at ${changes.eodSummaryTime}`);
  if (changes.checkinWeekday !== undefined) details.push(`weekly check-in on ${capitalize(changes.checkinWeekday)}`);
  return details;
}

function targetChangeLines({ oldTargets, newTargets }: TargetChange): string {
  return `🎯 <b>New targets:</b> ${macrosLine(newTargets)}\n<b>Old targets:</b> ${macrosLine(oldTargets)}`;
}

function recap(profile: Profile): string {
  const { sex, birthDate, heightCm, weightLb, activityLevel, goal, timeZone, eodSummaryTime, checkinWeekday } = profile;
  const lines: string[] = [];
  if (sex !== undefined) lines.push(`• Sex: ${sex}`);
  if (birthDate !== undefined) lines.push(`• Date of birth: ${formatDate(birthDate)}`);
  if (heightCm !== undefined) lines.push(`• Height: ${formatHeight(heightCm)}`);
  if (weightLb !== undefined) lines.push(`• Weight: ${formatWeight(weightLb)}`);
  if (activityLevel !== undefined) lines.push(`• Activity: ${ACTIVITY_LABELS[activityLevel]}`);
  if (goal !== undefined) lines.push(`• Goal: ${formatGoal(profile)}`);
  if (timeZone !== undefined) lines.push(`• Timezone: ${timeZone}`);
  if (eodSummaryTime !== undefined) lines.push(`• Daily summary: ${eodSummaryTime}`);
  if (checkinWeekday !== undefined) lines.push(`• Weekly check-in: ${capitalize(checkinWeekday)}`);
  return `${lines.join("\n")}\n\nTo change anything, just tell me.`;
}

function rejectionLine({ field, reason }: ProfileRejection, profile: Profile): string {
  return `⚠️ I didn't save your ${PROFILE_FIELD_NAMES[field]}: ${rejectionReason(field, reason, profile)}`;
}

function rejectionReason(field: ProfileField, reason: ProfileRejection["reason"], { goal }: Profile): string {
  switch (reason) {
    case "needsGoal":
      return "I need to know your goal first.";
    case "needsWeight":
      return "I need your current weight to work it out. You can also give it as a percentage.";
    case "unknown":
      return "I couldn't find its timezone. Try the nearest big city.";
    case "outOfRange":
      return `${allowedRange(field, goal)}.`;
  }
}

function allowedRange(field: ProfileField, goal: Profile["goal"]): string {
  const { age, heightCm, weightLb } = PROFILE_LIMITS;
  switch (field) {
    case "birthDate":
      return `you should be between ${age.min} and ${age.max} years old`;
    case "heightCm":
      return `it should be between ${heightCm.min} and ${heightCm.max} cm`;
    case "weightLb":
      return `it should be between ${weightLb.min} and ${weightLb.max} lb (${Math.round(kgFrom(weightLb.min))} and ${Math.round(kgFrom(weightLb.max))} kg)`;
    case "targetRatePctPerWeek":
      return goal === "bulk" || goal === "cut"
        ? `on a ${goal} it should be above 0 and at most ${MAX_TARGET_RATES[goal]}% of your weight a week`
        : "it's outside the range I support";
    default:
      return "it's outside the range I support";
  }
}

const ACTIVITY_LABELS: Record<ActivityLevel, string> = {
  sedentary: "sedentary",
  light: "lightly active",
  moderate: "moderately active",
  very_active: "very active",
};

function formatGoal({ goal, targetRatePctPerWeek: rate, weightLb }: Profile): string {
  if (goal === undefined) return "";
  if (goal === "maintain" || rate === undefined) return goal;
  const pounds = weightLb === undefined ? "" : ` (about ${formatDecimal((Math.abs(rate) / 100) * weightLb, 1)} lb)`;
  return `${goal} at ${formatRate(rate)} a week${pounds}`;
}

function formatRate(pct: number): string {
  return `${pct < 0 ? "−" : "+"}${formatDecimal(Math.abs(pct), 2)}%`;
}

function formatHeight(cm: number): string {
  const { feet, inches } = feetAndInchesFrom(cm);
  return `${formatDecimal(cm, 1)} cm (${feet}'${inches}")`;
}

export function formatWeight(lb: number): string {
  return `${formatDecimal(lb, 1)} lb (${formatDecimal(kgFrom(lb), 1)} kg)`;
}

function formatDate(date: string): string {
  return new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", day: "numeric", month: "short", year: "numeric" }).format(
    new Date(`${date}T00:00:00Z`),
  );
}

// Drops trailing zeros.
export function formatDecimal(value: number, digits: number): string {
  return String(Number(value.toFixed(digits)));
}

function listNames(fields: ProfileField[]): string {
  return new Intl.ListFormat("en-GB", { type: "conjunction" }).format(fields.map((field) => PROFILE_FIELD_NAMES[field]));
}

function capitalize(weekday: Weekday): string {
  return weekday.charAt(0).toUpperCase() + weekday.slice(1);
}
