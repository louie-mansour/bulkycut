import { createAnthropicLlmClient, LlmError, type LlmClient } from "../client/anthropic/anthropicLlmClient.js";
import { ConfigError, parseConfig, type Config } from "../config/config.js";
import { createLogger } from "../logger/logger.js";
import { logDateOf } from "../model/logDate.js";
import type { Nutrition } from "../model/nutrition.js";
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
const CONCURRENT_CALLS = 4;

const config = loadConfig();
const logger = createLogger("warn");
const llm = createAnthropicLlmClient(
  { apiKey: config.anthropicApiKey, model: config.llmModel, effort: config.llmEffort },
  logger,
);

console.log(`Evaluating ${config.llmModel} at ${config.llmEffort} effort on ${EVALUATION_CASES.length} messages\n`);
const results = await mapConcurrently(EVALUATION_CASES, CONCURRENT_CALLS, (evaluationCase) => evaluate(llm, evaluationCase));
for (const [index, result] of results.entries()) {
  console.log(`${index + 1}. ${EVALUATION_CASES[index]!.message}\n${describeResult(result)}\n`);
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

function describeResult(result: CaseResult): string {
  if (result.type === "malformedToolCall") return `   ✗ malformed tool call: ${result.message}`;
  if (result.type === "callFailed") return `   ✗ call failed: ${result.message}`;
  return describeScore(result.score);
}

function describeScore(score: CaseScore): string {
  const { items, unexpected, expected, actual, caloriesWithinTolerance, logDatesCorrect } = score;
  return [
    ...items.map(describeItem),
    ...unexpected.map((entry) => `   + unexpected: ${entry.foodName}, ${Math.round(entry.grams)} g`),
    ...(logDatesCorrect ? [] : [`   ✗ log dates: ${describeLogDates(items)}`]),
    `   ${mark(caloriesWithinTolerance)} total: ${formatNutrition(actual)}`,
    `     USDA:  ${formatNutrition(expected)} (calories ${formatDifference(actual.calories, expected.calories)})`,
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
  const { total, itemsFound, caloriesWithinTolerance, logDatesCorrect, malformedToolCalls, failedCalls, drift } = summary;
  const tolerance = `±${CALORIE_TOLERANCE * 100}%`;
  const lines = [
    `${mark(itemsFound / total >= ITEMS_FOUND_TARGET)} All items found: ${formatShare(itemsFound, total)} of messages (target ≥${ITEMS_FOUND_TARGET * 100}%)`,
    `${mark(caloriesWithinTolerance === total)} Calories within ${tolerance}: ${formatShare(caloriesWithinTolerance, total)} of messages (target 100%)`,
    `${mark(logDatesCorrect === total)} Log dates correct: ${formatShare(logDatesCorrect, total)} of messages (target 100%)`,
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

function formatDifference(actual: number, expected: number): string {
  const percent = Math.round((actual / expected - 1) * 100);
  return `${percent > 0 ? "+" : ""}${percent}%`;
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
