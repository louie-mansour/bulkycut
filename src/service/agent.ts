import { z } from "zod";
import type { LlmClient, LlmTool } from "../client/anthropic/anthropicLlmClient.js";
import type { FoodEntry } from "../model/foodEntry.js";
import { MEAL_TYPES, mealTypeAt } from "../model/mealType.js";

export type AgentRequest = {
  message: string;
  sentAt: Date;
  timeZone: string;
  today: string;
};

export type AgentResponse = {
  text: string;
  foodEntries: FoodEntry[];
};

// Runs the agent for one message, in one Claude call. Tool results are never sent back for a second turn
// (PRD §12.1): code renders the reply from what it saved.
export async function respondToMessage(llm: LlmClient, request: AgentRequest): Promise<AgentResponse> {
  const llmResponse = await llm.complete({
    system: SYSTEM_PROMPT,
    userMessage: userMessageFor(request),
    tools: [LOG_FOOD_ENTRIES_TOOL],
  });

  const foodEntries: FoodEntry[] = [];
  for (const toolCall of llmResponse.toolCalls) {
    if (toolCall.name !== LOG_FOOD_ENTRIES_TOOL.name) throw new AgentError(`Claude called an unknown tool: ${toolCall.name}`);
    foodEntries.push(...parseLogFoodEntries(toolCall.input, request.today));
  }
  return { text: llmResponse.text, foodEntries };
}

export class AgentError extends Error {
  override name = "AgentError";
}

const SYSTEM_PROMPT = `You are Bulky-Cut, a Telegram bot that logs what the user eats.

When the user tells you what they ate, call log_food_entries once, with every food item in that one call.
- One message can describe a whole meal or several meals ("breakfast was eggs and toast, and for a snack I had an apple"). Log each food or drink as its own entry, with its own quantity, unit, meal_type and log_date.
- Nutrition values are per 100 g, from your own knowledge. Never give per-portion values: code scales them by grams.
- Per-100 g calories include alcohol at 7 kcal/g.
- If the user states the weight in grams, use it and set grams_stated to true. Otherwise estimate grams from the portion (1 slice of bread ≈ 32 g) and set grams_stated to false.
- food_name is natural, short and in sentence case: "Whole-wheat toast", "Cottage cheese 2%".
- unit reads right with its quantity: "slices", not "slice". For a weight in grams, use unit "g".
- meal_type comes from what the user says about that item ("for lunch", "this morning", "last night"). If they don't say, use the meal for the local time.
- log_date is today's log_date unless the user names another day ("yesterday").
- When you had to guess something that changes the numbers, say so in assumption as one short sentence: "Assumed whole-wheat bread."

Code replies with each item, its macros and today's totals, so don't repeat them. Add text only when it helps, in one short line.
If you can't make a reasonable estimate (for example "I had some of that"), don't call the tool: ask one short follow-up question instead.`;

const logFoodEntriesInput = z.object({
  entries: z
    .array(
      z.object({
        food_name: z.string().min(1),
        quantity: z.number().positive(),
        unit: z.string().min(1),
        grams: z.number().positive(),
        grams_stated: z.boolean().describe("true only when the user stated the weight in grams"),
        meal_type: z.enum(MEAL_TYPES),
        log_date: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/)
          .optional()
          .describe("YYYY-MM-DD; today's log_date unless the user names another day"),
        assumption: z.string().min(1).optional(),
        calories_per_100g: z.number().nonnegative(),
        protein_per_100g: z.number().nonnegative(),
        carbs_per_100g: z.number().nonnegative(),
        fat_per_100g: z.number().nonnegative(),
        alcohol_per_100g: z.number().nonnegative(),
      }),
    )
    .min(1),
});

const LOG_FOOD_ENTRIES_TOOL: LlmTool = {
  name: "log_food_entries",
  description: "Log every food item the user ate, with per-100 g nutrition values. Call once per message.",
  inputSchema: toolInputSchema(logFoodEntriesInput),
};

function userMessageFor({ message, sentAt, timeZone, today }: AgentRequest): string {
  return [
    `Local time: ${formatLocalTime(sentAt, timeZone)} (${timeZone})`,
    `Meal for the local time: ${mealTypeAt(sentAt, timeZone)}`,
    `Today's log_date: ${today}`,
    "",
    `Message:\n${message}`,
  ].join("\n");
}

function parseLogFoodEntries(input: unknown, today: string): FoodEntry[] {
  const parsed = logFoodEntriesInput.safeParse(input);
  if (!parsed.success) throw new AgentError(`Claude sent invalid log_food_entries input: ${z.prettifyError(parsed.error)}`);
  return parsed.data.entries.map((entry) => ({
    logDate: entry.log_date ?? today,
    mealType: entry.meal_type,
    foodName: entry.food_name,
    quantity: entry.quantity,
    unit: entry.unit,
    grams: entry.grams,
    gramsSource: entry.grams_stated ? "stated" : "llm_estimate",
    assumptions: entry.assumption,
    per100g: {
      calories: entry.calories_per_100g,
      proteinG: entry.protein_per_100g,
      carbsG: entry.carbs_per_100g,
      fatG: entry.fat_per_100g,
      alcoholG: entry.alcohol_per_100g,
    },
  }));
}

function toolInputSchema(schema: z.ZodObject): LlmTool["inputSchema"] {
  const { $schema: _, ...jsonSchema } = z.toJSONSchema(schema);
  return { ...jsonSchema, type: "object" };
}

function formatLocalTime(instant: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone,
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(instant);
}
