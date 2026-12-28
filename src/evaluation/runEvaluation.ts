import { createAnthropicLlmClient, LlmError, type LlmClient } from "../client/anthropic/anthropicLlmClient.js";
import { ConfigError, parseConfig, type Config } from "../config/config.js";
import { createLogger } from "../logger/logger.js";
import { logDateOf } from "../model/logDate.js";
import type { Nutrition } from "../model/nutrition.js";
import type { Profile } from "../model/profile.js";
import { AgentError, respondToMessage } from "../service/agent.js";
import { EVALUATION_CASES, type EvaluationCase } from "./evaluationCases.js";
import {
  CALORIE_TOLERANCE,
  ITEMS_FOUND_TARGET,
  scoreCase,
  summarize,
  type CaseResult,
  type CaseScore,
  type ScoredItem,
  type Summary,
} from "./scoring.js";

// Fixed, so every run sends the same prompts.
const SENT_AT = new Date("2026-12-21T12:30:00Z");
const TIME_ZONE = "UTC";
const TODAY = logDateOf(SENT_AT, TIME_ZONE);
const PROFILE: Profile = {
  sex: "female",
  birthDate: "1990-06-15",
  heightCm: 168,
  weightLb: 150,
  activityLevel: "moderate",
  goal: "maintain",
  targetRatePctPerWeek: 0,
  timeZone: TIME_ZONE,
  eodSummaryTime: "21:00",
  checkinWeekday: "sunday",
};
// Haiku's answers vary, so one answer per message says little about how often it misses.
const ANSWERS_PER_MESSAGE = 5;
const CONCURRENT_CALLS = 12;

const config = loadConfig();
const logger = createLogger("warn");
const llm = createAnthropicLlmClient(
  { apiKey: config.anthropicApiKey, model: config.llmModel, effort: config.llmEffort },
  logger,
);

console.log(
  `Evaluating ${config.llmModel} at ${config.llmEffort} effort on ${EVALUATION_CASES.length} messages, ${ANSWERS_PER_MESSAGE} times each\n`,
);
const attempts = EVALUATION_CASES.flatMap((evaluationCase) => Array.from({ length: ANSWERS_PER_MESSAGE }, () => evaluationCase));
const results = await mapConcurrently(attempts, CONCURRENT_CALLS, (evaluationCase) => evaluate(llm, evaluationCase));
for (const [index, { message }] of EVALUATION_CASES.entries()) {
  const answers = results.slice(index * ANSWERS_PER_MESSAGE, (index + 1) * ANSWERS_PER_MESSAGE);
  console.log(`${index + 1}. ${message}\n${describeAnswers(answers)}\n`);
}
const summary = summarize(results);
console.log(describeSummary(summary));
process.exitCode = summary.passed ? 0 : 1;

function loadConfig(): Config {
  try {
    return parseConfig(process.env);
  } catch (err) {
    if (!(err instanceof ConfigError)) throw err;
    console.error(err.message);
    process.exit(1);
  }
}

async function evaluate(llm: LlmClient, { message, expected }: EvaluationCase): Promise<CaseResult> {
  try {
    const request = {
      message,
      sentAt: SENT_AT,
      timeZone: TIME_ZONE,
      today: TODAY,
      profile: PROFILE,
      todayEntries: [],
      recentExchanges: [],
    };
    const { foodEntries } = await respondToMessage(llm, request, logger, {
      retryLeftOutFoods: config.retryLeftOutFoods,
    });
    return { type: "scored", score: scoreCase(expected, foodEntries, TODAY) };
  } catch (err) {
    if (err instanceof AgentError) return { type: "malformedToolCall", message: err.message };
    if (err instanceof LlmError) return { type: "callFailed", message: err.message };
    throw err;
  }
}

// Shows every answer with a miss, or else the one furthest from USDA.
function describeAnswers(answers: CaseResult[]): string {
  const scores = answers.flatMap((answer) => (answer.type === "scored" ? [answer.score] : []));
  const missed = answers.filter(hasMiss);
  const lines = [`   ${mark(missed.length === 0)} ${answers.length - missed.length}/${answers.length} answers without a miss`];
  if (scores.length > 0) {
    const byDifference = scores.toSorted((a, b) => calorieRatio(a) - calorieRatio(b));
    const [lowest, highest] = [byDifference[0]!, byDifference.at(-1)!];
    lines[0] += `, calories ${formatScoreDifference(lowest)} to ${formatScoreDifference(highest)}`;
    if (missed.length === 0) {
      const furthest = Math.abs(calorieRatio(lowest) - 1) > Math.abs(calorieRatio(highest) - 1) ? lowest : highest;
      lines.push("   Furthest from USDA:", describeScore(furthest));
    }
  }
  return [...lines, ...missed.map((answer) => `   Missed:\n${describeResult(answer)}`)].join("\n");
}

function hasMiss(result: CaseResult): boolean {
  if (result.type !== "scored") return true;
  const { allItemsFound, calorieError, logDatesCorrect } = result.score;
  return !allItemsFound || calorieError > CALORIE_TOLERANCE || !logDatesCorrect;
}

function describeResult(result: CaseResult): string {
  if (result.type === "malformedToolCall") return `   ✗ malformed tool call: ${result.message}`;
  if (result.type === "callFailed") return `   ✗ call failed: ${result.message}`;
  return describeScore(result.score);
}

function describeScore(score: CaseScore): string {
  const { items, unexpected, expected, actual, calorieError, logDatesCorrect } = score;
  return [
    ...items.map(describeItem),
    ...unexpected.map((entry) => `   + unexpected: ${entry.foodName}, ${Math.round(entry.grams)} g`),
    ...(logDatesCorrect ? [] : [`   ✗ log dates: ${describeLogDates(items)}`]),
    `   ${mark(calorieError <= CALORIE_TOLERANCE)} total: ${formatNutrition(actual)}`,
    `     USDA:  ${formatNutrition(expected)} (calories ${formatScoreDifference(score)})`,
  ].join("\n");
}

function describeLogDates(items: ScoredItem[]): string {
  return items.map(({ entry, logDate }) => `${entry?.logDate ?? "none"} vs ${logDate}`).join(", ");
}

function describeItem({ expected, food, entry }: ScoredItem): string {
  if (!entry) return `   ✗ not found: ${food.description}`;
  const grams = `${Math.round(entry.grams)} g vs ${Math.round(expected.grams)} g`;
  const { calories } = food.per100g;
  return `   ✓ ${entry.foodName}: ${grams}, ${Math.round(entry.per100g.calories)} vs ${Math.round(calories)} kcal/100 g (${formatDifference(entry.per100g.calories, calories)})`;
}

function describeSummary(summary: Summary): string {
  const { total, itemsFound, calories, logDatesCorrect, malformedToolCalls, failedCalls, drift } = summary;
  const lines = [
    `${mark(itemsFound / total >= ITEMS_FOUND_TARGET)} All items found: ${formatShare(itemsFound, total)} of answers (target ${formatTarget(ITEMS_FOUND_TARGET)})`,
    ...calories.map(
      ({ tolerance, share, count, met }) =>
        `${mark(met)} Calories within ±${tolerance * 100}%: ${formatShare(count, total)} of answers (target ${formatTarget(share)})`,
    ),
    `${mark(logDatesCorrect === total)} Log dates correct: ${formatShare(logDatesCorrect, total)} of answers (target 100%)`,
    `${mark(malformedToolCalls === 0)} Malformed tool calls: ${malformedToolCalls} (target 0)`,
  ];
  if (failedCalls > 0) lines.push(`✗ Failed Claude calls: ${failedCalls}`);
  if (drift) {
    lines.push(
      "",
      "Average distance from USDA, over the items found:",
      `  Per 100 g: calories ${drift.caloriesPercent.toFixed(1)}%, protein ${drift.proteinG.toFixed(1)} g, carbs ${drift.carbsG.toFixed(1)} g, fat ${drift.fatG.toFixed(1)} g`,
      `  Portion grams: ${drift.gramsPercent.toFixed(1)}%`,
    );
  }
  return lines.join("\n");
}

function formatNutrition({ calories, proteinG, carbsG, fatG }: Nutrition): string {
  return `${Math.round(calories)} kcal, P ${Math.round(proteinG)} g, C ${Math.round(carbsG)} g, F ${Math.round(fatG)} g`;
}

function calorieRatio({ actual, expected }: CaseScore): number {
  return actual.calories / expected.calories;
}

function formatScoreDifference({ actual, expected }: CaseScore): string {
  return formatDifference(actual.calories, expected.calories);
}

function formatDifference(actual: number, expected: number): string {
  const percent = Math.round((actual / expected - 1) * 100);
  return `${percent > 0 ? "+" : ""}${percent}%`;
}

function formatTarget(share: number): string {
  return share === 1 ? "100%" : `≥${share * 100}%`;
}

function formatShare(count: number, total: number): string {
  return `${count}/${total} (${Math.round((count / total) * 100)}%)`;
}

function mark(met: boolean): string {
  return met ? "✓" : "✗";
}

async function mapConcurrently<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = [];
  const queue = items.entries();
  const worker = async () => {
    for (const [index, item] of queue) results[index] = await fn(item);
  };
  await Promise.all(Array.from({ length: limit }, worker));
  return results;
}
