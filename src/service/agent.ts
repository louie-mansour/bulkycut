import { z } from "zod";
import { LlmError, type LlmClient, type LlmTool } from "../client/anthropic/anthropicLlmClient.js";
import type { Logger } from "../logger/logger.js";
import { timeStage } from "../logger/messageTrace.js";
import type { FoodEntry } from "../model/foodEntry.js";
import { previousDate } from "../model/logDate.js";
import { MEAL_TYPES, mealTypeAt } from "../model/mealType.js";
import { caloriesMatchMacros } from "../model/nutrition.js";

export type AgentRequest = {
  message: string;
  sentAt: Date;
  timeZone: string;
  today: string;
  todayEntries: TodayEntry[];
  // Oldest first.
  recentExchanges: Exchange[];
};

export type TodayEntry = Pick<FoodEntry, "mealType" | "foodName" | "quantity" | "unit" | "grams"> & {
  id: number;
  calories: number;
};

export type Exchange = {
  at: Date;
  message: string;
  reply: ExchangeReply;
};

// Code replied with the logged entries, and the agent with the text.
export type ExchangeReply = {
  logged: ExchangeEntry[];
  text: string;
};

export type ExchangeEntry = Pick<
  FoodEntry,
  "logDate" | "mealType" | "foodName" | "quantity" | "unit" | "grams" | "assumptions"
> & { calories: number };

export type AgentResponse = {
  text: string;
  foodEntries: FoodEntry[];
};

export type AgentOptions = {
  retryLeftOutFoods: boolean;
};

// About once in a few hundred messages, Haiku logs one of several foods and stops, whatever the prompt says, and claims
// it left nothing out if asked. It also occasionally gives calories far from what its own macros add up to (a Big Mac at
// 120 kcal per 100 g). Both checks can be wrong, so the first answer stands unless the second is better.
export async function respondToMessage(
  llm: LlmClient,
  request: AgentRequest,
  logger: Logger,
  { retryLeftOutFoods }: AgentOptions,
): Promise<AgentResponse> {
  const { response, unloggedWords } = await askForValidAnswer(llm, request, logger);
  const mayHaveLeftOutFood = retryLeftOutFoods && unloggedWords.length > 0;
  const mismatched = entriesWithMismatchedCalories(response);
  if (!mayHaveLeftOutFood && mismatched.length === 0) return response;

  if (mayHaveLeftOutFood) logger.warn({ unloggedWords }, "Claude may have left out a food, so asking again");
  if (mismatched.length > 0) {
    const foods = mismatched.map(({ foodName, per100g }) => ({ foodName, per100g }));
    logger.warn({ foods }, "Claude's calories don't match its macros, so asking again");
  }
  try {
    const { response: secondResponse } = await askAgent(llm, request);
    const addedFoods = secondResponse.foodEntries.length - response.foodEntries.length;
    const logsLeftOutFood = mayHaveLeftOutFood && addedFoods > 0;
    const correctsCalories =
      addedFoods === 0 && entriesWithMismatchedCalories(secondResponse).length < mismatched.length;
    return logsLeftOutFood || correctsCalories ? secondResponse : response;
  } catch (err) {
    if (!(err instanceof AgentError || err instanceof LlmError)) throw err;
    logger.warn({ err }, "Asking again failed, so keeping the first answer");
    return response;
  }
}

export class AgentError extends Error {
  override name = "AgentError";
}

type Answer = {
  response: AgentResponse;
  unloggedWords: string[];
};

// Haiku occasionally breaks the tool's schema despite strict tool use (`entries` as a string, or an extra entry with
// quantity 0). It's random rather than tied to the message, so asking again works.
async function askForValidAnswer(llm: LlmClient, request: AgentRequest, logger: Logger): Promise<Answer> {
  try {
    return await askAgent(llm, request);
  } catch (err) {
    if (!(err instanceof AgentError)) throw err;
    logger.warn({ err }, "Claude's tool call was malformed, so asking again");
    return await askAgent(llm, request);
  }
}

// One Claude call. Tool results are never sent back for a second turn (PRD §12.1): code renders the reply from what
// it saved.
async function askAgent(llm: LlmClient, request: AgentRequest): Promise<Answer> {
  const llmResponse = await timeStage("agentTurn", () =>
    llm.complete({
      system: SYSTEM_PROMPT,
      userMessage: userMessageFor(request),
      tools: [LOG_FOOD_ENTRIES_TOOL],
    }),
  );

  const { message } = request;
  const entries: LogFoodEntry[] = [];
  for (const toolCall of llmResponse.toolCalls) {
    if (toolCall.name !== LOG_FOOD_ENTRIES_TOOL.name) throw new AgentError(`Claude called an unknown tool: ${toolCall.name}`);
    entries.push(...withoutRepeats(parseLogFoodEntries(toolCall.input), message));
  }
  return {
    response: { text: llmResponse.text, foodEntries: entries.map(foodEntryFrom) },
    unloggedWords: findUnloggedWords(entries, message),
  };
}

const SYSTEM_PROMPT = `You are Bulky-Cut, a Telegram bot that logs what the user eats.

When the user tells you what they ate, call log_food_entries once, with every food item in that one call.
- One message can describe a whole meal or several meals ("breakfast was eggs and toast, and for a snack I had an apple"). Log each food or drink as its own entry, with its own quantity, unit, meal_type and log_date.
- Foods eaten together are still separate entries: "peanut butter on a rice cake" is peanut butter and a rice cake.
- Nutrition values are per 100 g, from your own knowledge. Never give per-portion values: code scales them by grams.
- Per-100 g calories include alcohol at 7 kcal/g.
- If the user states the weight in grams, use it as-is and set grams_stated to true. Otherwise estimate grams from the portion and set grams_stated to false.
  - Weigh the food as it's usually served, using any size the user gives. A slice of bread is about 32 g, but a slice of pizza is about 110 g (80 g from a 12-inch pizza, 145 g from a 16-inch one) and a piece of lasagna about 220 g.
  - grams is the total for the whole quantity: 2 slices weigh twice as much as 1.
- A weight the user gives for meat, fish, poultry, rice, pasta or other grains is the cooked weight unless they say raw, dry or uncooked: use cooked per-100 g values, and say so in assumption ("Assumed cooked weight.").
- Log vague but estimable descriptions straight away ("a bowl of pasta", "some chicken and rice", "a handful of almonds"): pick a typical portion and variety instead of asking. quantity and unit describe the portion as the user put it ("1 bowl", "1 portion", "1 handful"), not your gram estimate.
- food_name is natural, short and in sentence case: "Whole-wheat toast", "Cottage cheese 2%".
- unit reads right with its quantity: "slices", not "slice". For a weight in grams, use unit "g".
- meal_type comes from what the user says about that item ("for lunch", "this morning", "last night"). If they don't say, use the meal for the local time.
- log_date is today's log_date unless the user names another day for that item. A named day always wins over the local time.
  - "yesterday" and "last night" are yesterday's log_date, even just after midnight; "last night" is dinner unless they say otherwise.
  - Count other days back from today's log_date and its weekday: "on Saturday" is the most recent Saturday before today's log_date.
- Whenever you guessed something that changes the numbers (the variety, the portion, cooked or raw), say so in assumption, all in one short sentence: "Assumed whole-wheat bread.", "Assumed a medium bowl of pasta with tomato sauce.", "Assumed cooked weight and lean beef." Don't repeat the grams: the reply shows them. Leave it out when nothing was guessed.

You're given today's entries with their IDs, and the last few exchanges with the user from the past 2 hours. Use them to resolve what the current message refers to ("the toast", "same again", "another one of those"). Log only what the current message says the user ate: never log an item again because it appears in an earlier exchange or in today's entries.

Code replies with each item, its macros, today's totals and the assumptions, so don't repeat them. Add text only when it helps, in one short line.
Ask a follow-up question only when no reasonable estimate is possible because you can't tell what the food is or roughly how much ("I had some of that", "I ate"). Then don't call the tool: ask one short question instead. Never ask about details you can assume.`;

const logFoodEntriesInput = z.object({
  entries: z
    .array(
      z.object({
        user_words: z
          .string()
          .describe('The exact words of the current message this entry comes from, such as "two bananas"'),
        food_name: z.string().min(1),
        quantity: z.number().positive(),
        unit: z.string().min(1),
        grams: z.number().positive(),
        grams_stated: z.boolean().describe("true only when the user stated the weight in grams"),
        meal_type: z.enum(MEAL_TYPES),
        // Required, because Haiku left an optional log_date out even for "last night", which then counted as today.
        log_date: z.iso.date().describe("YYYY-MM-DD; today's log_date unless the user names another day"),
        assumption: z.string().min(1).optional(),
        calories_per_100g: boundedDecimal(),
        protein_per_100g: boundedDecimal(),
        carbs_per_100g: boundedDecimal(),
        fat_per_100g: boundedDecimal(),
        alcohol_per_100g: boundedDecimal(),
      }),
    )
    .min(1),
});

type LogFoodEntry = z.infer<typeof logFoodEntriesInput>["entries"][number];

const LOG_FOOD_ENTRIES_TOOL: LlmTool = {
  name: "log_food_entries",
  description: "Log every food item the user ate, with per-100 g nutrition values. Call once per message.",
  inputSchema: toolInputSchema(logFoodEntriesInput),
};

// Yesterday is given rather than left to Claude, because just after midnight the clock date is a day ahead of today's
// log_date, and "yesterday" means the day before the log_date.
function userMessageFor({ message, sentAt, timeZone, today, todayEntries, recentExchanges }: AgentRequest): string {
  const yesterday = previousDate(today);
  return [
    `Local time: ${formatLocalTime(sentAt, timeZone)} (${timeZone})`,
    `Meal for the local time: ${mealTypeAt(sentAt, timeZone)}`,
    `Today's log_date: ${today} (${formatWeekday(today)})`,
    `Yesterday's log_date: ${yesterday} (${formatWeekday(yesterday)})`,
    "",
    todayEntriesSection(todayEntries),
    "",
    recentExchangesSection(recentExchanges, timeZone),
    "",
    `Message:\n${message}`,
  ].join("\n");
}

function todayEntriesSection(entries: TodayEntry[]): string {
  if (entries.length === 0) return "Today's entries: none";
  const lines = entries.map(
    (entry) =>
      `- #${entry.id} ${entry.mealType}: ${entry.foodName}, ${entry.quantity} ${entry.unit} (${Math.round(entry.grams)} g), ${Math.round(entry.calories)} kcal`,
  );
  return ["Today's entries:", ...lines].join("\n");
}

function recentExchangesSection(exchanges: Exchange[], timeZone: string): string {
  if (exchanges.length === 0) return "Recent exchanges: none";
  const blocks = exchanges.map((exchange) =>
    [
      `<exchange time="${formatClockTime(exchange.at, timeZone)}">`,
      `<user>\n${exchange.message}\n</user>`,
      `<bot>\n${botReply(exchange.reply)}\n</bot>`,
      "</exchange>",
    ].join("\n"),
  );
  return ["Recent exchanges, oldest first:", ...blocks].join("\n");
}

function botReply({ logged, text }: ExchangeReply): string {
  const lines = logged.map(
    (entry) =>
      `Logged ${entry.mealType} on ${entry.logDate}: ${entry.foodName}, ${entry.quantity} ${entry.unit} (${Math.round(entry.grams)} g), ${Math.round(entry.calories)} kcal${entry.assumptions ? `. ${entry.assumptions}` : ""}`,
  );
  if (text !== "") lines.push(text);
  return lines.join("\n");
}

function parseLogFoodEntries(input: unknown): LogFoodEntry[] {
  const parsed = logFoodEntriesInput.safeParse(input);
  if (!parsed.success) throw new AgentError(`Claude sent invalid log_food_entries input: ${z.prettifyError(parsed.error)}`);
  return parsed.data.entries;
}

function foodEntryFrom(entry: LogFoodEntry): FoodEntry {
  return {
    logDate: entry.log_date,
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
  };
}

// Haiku sometimes lists one food twice ("a banana" as two bananas), whatever the prompt says. Entries that match are
// only a mistake when they come from the same words: "a coffee, then a coffee" is two coffees.
function withoutRepeats(entries: LogFoodEntry[], message: string): LogFoodEntry[] {
  const timesKept = new Map<string, number>();
  return entries.filter((entry) => {
    const words = entry.user_words.trim().toLowerCase();
    const key = JSON.stringify([words, entry.food_name.toLowerCase(), entry.meal_type, entry.log_date]);
    const kept = timesKept.get(key) ?? 0;
    if (kept >= Math.max(1, countOccurrences(message.toLowerCase(), words))) return false;
    timesKept.set(key, kept + 1);
    return true;
  });
}

function entriesWithMismatchedCalories({ foodEntries }: AgentResponse): FoodEntry[] {
  return foodEntries.filter((entry) => !caloriesMatchMacros(entry.per100g));
}

// Only checked for a single entry: whenever Haiku left foods out, it had stopped after the first one it logged.
function findUnloggedWords(entries: LogFoodEntry[], message: string): string[] {
  if (entries.length !== 1) return [];
  const loggedWords = new Set(wordsIn(entries[0]!.user_words));
  return wordsIn(message).filter((word) => !loggedWords.has(word) && !FILLER_WORDS.has(word));
}

// Words that often surround a food without naming one. A missing word only costs an unneeded second call.
const FILLER_WORDS = new Set(
  wordsIn(`
    a an the some my i ve and with then of on in at for from to around about it was is so just also only ok please
    had have having ate eaten eat eating drank drink drinking got
    breakfast lunch dinner supper snack meal
    morning afternoon evening night noon midnight am pm today tonight yesterday last this earlier now later ago
    monday tuesday wednesday thursday friday saturday sunday
  `),
);

function wordsIn(text: string): string[] {
  return text.toLowerCase().match(/\p{L}+/gu) ?? [];
}

function countOccurrences(text: string, words: string): number {
  return words === "" ? 0 : text.split(words).length - 1;
}

// A string, because strict tool use can't limit a number's digits: Haiku often wrote alcohol_per_100g as
// 0.0000001000… until it ran out of tokens. It does enforce a string's pattern.
function boundedDecimal() {
  return z
    .string()
    .regex(/^[0-9]{1,3}(\.[0-9]{1,3})?$/)
    .transform(Number);
}

function toolInputSchema(schema: z.ZodObject): LlmTool["inputSchema"] {
  const { $schema: _, ...jsonSchema } = z.toJSONSchema(schema, {
    io: "input",
    // Zod adds a long leap-year regex to z.iso.date(), which strict tool use would put in the prompt; the "date"
    // format says the same, and Zod still checks the pattern.
    override: ({ jsonSchema }) => {
      if (jsonSchema.format === "date") delete jsonSchema.pattern;
    },
  });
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

function formatClockTime(instant: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(
    instant,
  );
}

function formatWeekday(date: string): string {
  return new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", weekday: "short" }).format(new Date(`${date}T00:00:00Z`));
}
