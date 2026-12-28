import { z } from "zod";
import { LlmError, type LlmClient, type LlmTool } from "../client/anthropic/anthropicLlmClient.js";
import type { Logger } from "../logger/logger.js";
import { timeStage } from "../logger/messageTrace.js";
import type { FoodEntry, FoodEntryEdit } from "../model/foodEntry.js";
import type { FoodEntryDescription } from "../model/foodEntryMatch.js";
import { previousDate } from "../model/logDate.js";
import { MEAL_TYPES, mealTypeAt } from "../model/mealType.js";
import { caloriesMatchMacros } from "../model/nutrition.js";
import {
  ACTIVITY_LEVELS,
  GOALS,
  nextSetupQuestion,
  PROFILE_FIELDS,
  PROFILE_FIELD_NAMES,
  SEXES,
  TARGET_RATE_UNITS,
  WEEKDAYS,
  type Profile,
  type ProfileField,
  type ProfileUpdate,
  type TargetRate,
} from "../model/profile.js";
import { SUMMARY_NUTRIENTS, SUMMARY_TOPICS, type SummaryRequest } from "../model/summary.js";
import { heightCmFrom, weightLbFrom } from "../model/units.js";

export type AgentRequest = {
  message: string;
  sentAt: Date;
  timeZone: string;
  today: string;
  profile: Profile;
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

// Code replied with everything but the text, which is the agent's.
export type ExchangeReply = {
  logged: ExchangeEntry[];
  weighIn?: { weightLb: number };
  setup?: { saved: ProfileField[]; asked: ProfileField[] };
  correction?: {
    // As they are after the edit.
    edited: ExchangeEntry[];
    deleted: ExchangeEntry[];
    // Only when an entry to correct wasn't clear: the ones the user was asked to choose from, if there were any.
    candidates?: (ExchangeEntry & { id: number })[];
  };
  summary?: SummaryRequest;
  text: string;
};

export type ExchangeEntry = Pick<
  FoodEntry,
  "logDate" | "mealType" | "foodName" | "quantity" | "unit" | "grams" | "assumptions"
> & { calories: number };

export type AgentResponse = {
  text: string;
  foodEntries: FoodEntry[];
  weighIn?: { weightLb: number };
  profileUpdate?: ProfileUpdate;
  corrections?: Correction[];
  summaryRequest?: SummaryRequest;
};

export type Correction = { type: "edit"; target: EntryTarget; edit: FoodEntryEdit } | { type: "delete"; target: EntryTarget };

export type EntryTarget = { type: "id"; id: number } | { type: "description"; description: FoodEntryDescription };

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
      tools: [
        LOG_FOOD_ENTRIES_TOOL,
        EDIT_ENTRY_TOOL,
        DELETE_ENTRY_TOOL,
        LOG_WEIGHT_TOOL,
        UPDATE_PROFILE_TOOL,
        GET_SUMMARY_TOOL,
      ],
    }),
  );
  // Parallel tool calls are turned off, and a reply can only cover one kind of tool until M3.10.
  const calledTools = new Set(llmResponse.toolCalls.map(({ name }) => name));
  if (calledTools.size > 1) throw new AgentError(`Claude called several tools in one response: ${[...calledTools].join(", ")}`);

  const { message } = request;
  const entries: LogFoodEntry[] = [];
  let { text } = llmResponse;
  let weighIn: AgentResponse["weighIn"];
  let profileUpdate: ProfileUpdate | undefined;
  let corrections: Correction[] | undefined;
  let summaryRequest: SummaryRequest | undefined;
  for (const toolCall of llmResponse.toolCalls) {
    switch (toolCall.name) {
      case LOG_FOOD_ENTRIES_TOOL.name: {
        const input = parseLogFoodEntries(toolCall.input);
        entries.push(...withoutRepeats(input.entries, message));
        if (input.has_profile_details) text = withLine(text, PROFILE_DETAILS_NOT_SAVED);
        if (input.has_unanswered_question) text = withLine(text, QUESTION_NOT_ANSWERED);
        break;
      }
      case EDIT_ENTRY_TOOL.name:
      case DELETE_ENTRY_TOOL.name: {
        const parsed = toolCall.name === EDIT_ENTRY_TOOL.name ? parseEditEntry(toolCall.input) : parseDeleteEntry(toolCall.input);
        ({ corrections } = parsed);
        checkShownIds(corrections, request);
        if (parsed.hasOtherRequests) text = withLine(text, OTHER_REQUESTS_NOT_HANDLED);
        break;
      }
      case LOG_WEIGHT_TOOL.name: {
        const { weightLb, hasUnansweredQuestion } = parseLogWeight(toolCall.input);
        weighIn = { weightLb };
        if (hasUnansweredQuestion) text = withLine(text, QUESTION_NOT_ANSWERED);
        break;
      }
      case UPDATE_PROFILE_TOOL.name:
        ({ profileUpdate, question: text } = parseProfileUpdate(toolCall.input));
        break;
      case GET_SUMMARY_TOOL.name: {
        const parsed = parseGetSummary(toolCall.input);
        ({ summaryRequest } = parsed);
        // Claude's own text is dropped, because it could give numbers that code didn't work out.
        text = parsed.hasOtherRequests ? OTHER_REQUESTS_NOT_HANDLED : "";
        break;
      }
      default:
        throw new AgentError(`Claude called an unknown tool: ${toolCall.name}`);
    }
  }
  return {
    response: {
      text,
      foodEntries: entries.map(foodEntryFrom),
      ...(weighIn && { weighIn }),
      ...(profileUpdate && { profileUpdate }),
      ...(corrections && { corrections }),
      ...(summaryRequest && { summaryRequest }),
    },
    unloggedWords: findUnloggedWords(entries, message),
  };
}

// Claude can make only one tool call per message, so until mixed messages are handled (M3.10), a correction wins over
// everything else, and food over profile details.
const PROFILE_DETAILS_NOT_SAVED =
  "I only logged the food. Please send your weight or profile details again in a separate message.";
const QUESTION_NOT_ANSWERED = "I didn't get to your question. Please send it again in a separate message.";
const OTHER_REQUESTS_NOT_HANDLED = "I only handled part of that message. Please send the rest again in a separate message.";

const SYSTEM_PROMPT = `You are Bulky-Cut, a Telegram bot that logs what the user eats and weighs, and keeps their profile.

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
Ask a follow-up question only when no reasonable estimate is possible because you can't tell what the food is or roughly how much ("I had some of that", "I ate"). Then don't call the tool: ask one short question instead. Never ask about details you can assume.

When the user corrects food that is already logged ("make that 3 slices", "actually it was turkey", "that was lunch"), call edit_entry once. When they want logged food removed ("remove the shrimp", "I didn't have the toast", "remove all of that"), call delete_entry once. Never call log_food_entries for a correction. Having more of something ("another slice", "same again") is new food, not a correction.
- One call covers every entry the message corrects: "remove all of that" after three foods were logged is all three. "That" is what the last exchange logged or changed.
- Name an entry by its ID when you're shown one, in today's entries or in a list of entries the user was asked to choose from. Never make up an ID.
- Describe any other entry, such as one from another day, with log_date, meal_type and food_name. Copy them from the exchange that logged it if there is one. Otherwise use the day and food the user names, with meal_type "any" unless they name the meal. If they name a meal but no food, food_name is "".
- Never guess which entry they mean, and never ask yourself: code finds the entry you describe, and asks the user if none or several fit. So if several of today's entries fit equally well ("remove the coffee" after two different coffees), or none does, describe it the same way, with today's log_date.
- When the last exchange asked which entry they meant, the current message answers it: call the tool the user's earlier message needed, for the entries they choose now.
- changes has only the values that change. Code keeps the others and works out the macros.
  - For a new amount, give quantity, and unit only if its wording changes: "make that 3 slices" for "1 slice" is quantity 3 and unit "slices". Code scales the grams with the quantity, so leave them out.
  - For a different kind of unit, such as slices to a loaf, also give estimated_grams for the whole new quantity.
  - If they state the weight in grams, give only stated_grams. If they only say it was bigger or smaller, give only estimated_grams.
  - For a different food or variety, give food_name and all five per-100 g values of the new food, and assumption if you guessed something about it.
- An entry can't be restored once removed or changed. If they ask to undo a correction, don't call a tool: say so in one short line, and ask them to send the food again or correct it.
- Code replies with what changed, so don't add text.

When the user gives their body weight and no profile details ("182.4 this morning", "weighed in at 180", or just "182.4"), call log_weight once. If setup is asking for their current weight, call update_profile instead.
- weight is in the units the user used, with one item per unit: "12 stone 4" is 12 stone and 4 lb. If they don't name the unit, use the one that puts it near their current weight in the profile: for someone at 180 lb, "81.5" is kg and "179" is lb.
- A correction is a new weigh-in that replaces today's: after a weigh-in, "no, 181.4" or "I meant 181.4" is log_weight with 181.4.
- Only today's weight can be logged, and a weigh-in can't be deleted. If they give a weight for another day, or ask to undo or remove a weigh-in, don't call a tool: say so in one short line, and that sending today's weight again replaces it.
- Code replies with the weight, so don't add text.

When the user gives or corrects details about themselves, their goal or when they want messages, call update_profile once, with every detail the current message gives, including their current weight.
- Never guess a detail, and never repeat one from the profile that the user didn't mention. A short message such as "moderate, bulk" or "180" answers what setup is asking for.
- Height and weight values are plain numbers in the units the user used. "5 foot 11" is height_ft 5 and height_in 11, and "12 stone 4" is weight_stone 12 and weight_lb 4. If they don't name the unit, use the likely one: a weight of 80 is kg and 180 is lb; a height of 180 is cm and "5 11" is 5 ft 11 in.
- Only their current weight counts, not a past or goal weight.
- sex is ${SEXES.join(" or ")}.
- birth_date is YYYY-MM-DD, and needs a day, month and year. If they give only an age, leave it out and ask for their date of birth in question. If the day and month could be either way round ("04/05/1990"), leave it out and ask which is the month.
- activity_level is by days of exercise a week: sedentary is little or none, light is 1-3, moderate is 3-5, very_active is 6-7.
- goal is ${GOALS.join(", ")}. "Lose weight" or "lean out" is a cut, and "gain weight" or "build muscle" is a bulk.
- target_rate is the weight to gain or lose per week, only if they state a number, and never negative. target_rate_percent is a percentage of body weight: "half a percent" is 0.5.
- timezone is the IANA timezone of the city they name: "London" is Europe/London. Use the best-known city of that name, unless two are about equally known ("Portland"): then leave it out and ask which one.
- daily_summary_time is HH:MM on the 24-hour clock. An evening hour is after noon: a summary "at 9" is 21:00.
- weekly_checkin_day is a lowercase weekday, such as "monday".
- question is only for what these rules say to ask, and "" otherwise. Code replies with what was saved and asks the next setup question, so don't write either, and don't add text.

When the user asks about their own logged food, targets or weight ("how much protein do I have left?", "what did I eat yesterday?", "how was my week?", "how's my weight going?"), call get_summary once. Code replies with the answer, so don't add text.
- Never answer such a question yourself, even when today's entries or the recent exchanges seem to hold the answer: every number must come from code.
- topic is what they want to see:
  - day_totals is how much they had on one day, their targets, or what's left today: "how am I doing?", "can I still have 500 calories?".
  - day_foods is which foods they had on one day: "what did I have for lunch?".
  - last_7_days is the past week, or their average.
  - weight_trend is their weight, their trend or whether they're on pace.
- log_date is the day they ask about, worked out as for food, and today's log_date if they don't name one.
- nutrient is the one they ask about, and "all" if they name none or several.
- A short follow-up asks the last question again with one thing changed: after "how much protein did I have yesterday?", "and today?" is protein for today.
- get_summary can't show anything else, such as last month or a weigh-in from another day. If they ask for that, don't call a tool: say in one short line what you can show instead, without any numbers.

If the message says what they ate and also asks what's left or how they're doing today, call only log_food_entries, with has_unanswered_question false: its reply shows today's totals.
If the message gives their weight and also asks about their weight or trend, call only log_weight, with has_unanswered_question false: its reply shows the trend.
If the message logs food or weight and asks any other question about their data, such as what they ate yesterday, log it, with has_unanswered_question true.
If the message gives food as well as their body weight or profile details, call only log_food_entries, with has_profile_details true.
If the message corrects or removes logged food and also asks for something else, such as logging another food, call only edit_entry or delete_entry, with has_other_requests true. If it both changes and removes entries, call only edit_entry, with has_other_requests true.`;

const logFoodEntriesInput = z.object({
  has_profile_details: z
    .boolean()
    .describe(
      "true only when the current message also gives their body weight or details for update_profile, such as their height or goal",
    ),
  has_unanswered_question: hasUnansweredQuestion("today's totals or how much of a nutrient is left today"),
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

const PER_100G_FIELDS = [
  "calories_per_100g",
  "protein_per_100g",
  "carbs_per_100g",
  "fat_per_100g",
  "alcohol_per_100g",
] as const;

const entryChanges = z
  .object({
    food_name: z.string().min(1),
    quantity: z.coerce.number().positive(),
    unit: z.string().min(1),
    stated_grams: z.coerce.number().positive(),
    estimated_grams: z.coerce.number().positive(),
    meal_type: z.enum(MEAL_TYPES),
    log_date: z.iso.date(),
    assumption: z.string().min(1),
    calories_per_100g: boundedDecimal(),
    protein_per_100g: boundedDecimal(),
    carbs_per_100g: boundedDecimal(),
    fat_per_100g: boundedDecimal(),
    alcohol_per_100g: boundedDecimal(),
  })
  .partial();

type EntryChanges = z.infer<typeof entryChanges>;

const describedEntry = z.object({
  log_date: z.iso.date().describe("YYYY-MM-DD"),
  meal_type: z.enum([...MEAL_TYPES, "any"]),
  food_name: z.string().describe('The food as it was logged or as the user calls it, or "" if they name only a meal'),
});

function hasOtherRequests(example: string) {
  return z
    .boolean()
    .describe(`true only when the current message also asks for something this call can't do, such as ${example}`);
}

function hasUnansweredQuestion(answered: string) {
  return z
    .boolean()
    .describe(
      `false when the current message asks nothing, or asks only about ${answered}, which the reply to this call already shows. true only when it also asks about something else in their data, such as what they ate on another day`,
    );
}

// A list of changes for the same reason as updateProfileInput's details.
const changeList = z.array(z.object({ field: entryChanges.keyof(), value: z.string().min(1) })).min(1);

const editEntryInput = z.object({
  has_other_requests: hasOtherRequests("removing an entry (\"and remove the eggs\") or logging another food"),
  entries_by_id: z.array(z.object({ id: z.number(), changes: changeList })),
  entries_by_description: z
    .array(describedEntry.extend({ changes: changeList }))
    .describe("Only entries that aren't in entries_by_id"),
});

const EDIT_ENTRY_TOOL: LlmTool = {
  name: "edit_entry",
  description: "Change food entries that are already logged. List only the values that change. Call once per message.",
  inputSchema: toolInputSchema(editEntryInput),
};

const deleteEntryInput = z.object({
  has_other_requests: hasOtherRequests("logging another food"),
  ids: z.array(z.number()),
  entries_by_description: z.array(describedEntry).describe("Only entries that aren't in ids"),
});

const DELETE_ENTRY_TOOL: LlmTool = {
  name: "delete_entry",
  description: "Remove food entries that are already logged. Call once per message.",
  inputSchema: toolInputSchema(deleteEntryInput),
};

const logWeightInput = z.object({
  has_unanswered_question: hasUnansweredQuestion("their weight, trend or pace"),
  weight: z.array(z.object({ unit: z.enum(["lb", "kg", "stone"]), value: boundedDecimal() })).min(1),
});

const LOG_WEIGHT_TOOL: LlmTool = {
  name: "log_weight",
  description: "Log the user's body weight today, replacing any earlier weigh-in today.",
  inputSchema: toolInputSchema(logWeightInput),
};

const profileDetails = z
  .object({
    sex: z.enum(SEXES),
    birth_date: z.iso.date(),
    height_cm: boundedDecimal(),
    height_ft: boundedDecimal(),
    height_in: boundedDecimal(),
    weight_kg: boundedDecimal(),
    weight_stone: boundedDecimal(),
    weight_lb: boundedDecimal(),
    activity_level: z.enum(ACTIVITY_LEVELS),
    goal: z.enum(GOALS),
    target_rate_percent: boundedDecimal(),
    target_rate_lb: boundedDecimal(),
    target_rate_kg: boundedDecimal(),
    timezone: z.string().min(1),
    daily_summary_time: z.string().regex(/^([01][0-9]|2[0-3]):[0-5][0-9]$/),
    weekly_checkin_day: z.enum(WEEKDAYS),
  })
  .partial();

// A list, because Haiku fills in one field per detail badly: it lost optional ones it had skipped past ("twelve stone
// four" became 12 stone), and made up values for required ones.
const updateProfileInput = z.object({
  details: z.array(z.object({ field: profileDetails.keyof(), value: z.string().min(1) })),
  question: z.string().describe('One short question to the user about an unclear detail, or "" if nothing is unclear'),
});

const UPDATE_PROFILE_TOOL: LlmTool = {
  name: "update_profile",
  description: "Save the profile details the current message gives. List only those details.",
  inputSchema: toolInputSchema(updateProfileInput),
};

const getSummaryInput = z.object({
  has_other_requests: hasOtherRequests("a second question about another day or topic"),
  topic: z.enum(SUMMARY_TOPICS),
  log_date: z.iso.date().describe("YYYY-MM-DD; today's log_date unless the user names another day"),
  nutrient: z.enum(SUMMARY_NUTRIENTS),
});

const GET_SUMMARY_TOOL: LlmTool = {
  name: "get_summary",
  description: "Show the user their own logged food, what's left of today's targets, their last 7 days or their weight trend.",
  inputSchema: toolInputSchema(getSummaryInput),
};

// Yesterday is given rather than left to Claude, because just after midnight the clock date is a day ahead of today's
// log_date, and "yesterday" means the day before the log_date.
function userMessageFor(request: AgentRequest): string {
  const { message, sentAt, timeZone, today, profile, todayEntries, recentExchanges } = request;
  const yesterday = previousDate(today);
  return [
    `Local time: ${formatLocalTime(sentAt, timeZone)} (${timeZone})`,
    `Meal for the local time: ${mealTypeAt(sentAt, timeZone)}`,
    `Today's log_date: ${today} (${formatWeekday(today)})`,
    `Yesterday's log_date: ${yesterday} (${formatWeekday(yesterday)})`,
    "",
    profileSection(profile),
    "",
    todayEntriesSection(todayEntries),
    "",
    recentExchangesSection(recentExchanges, timeZone),
    "",
    `Message:\n${message}`,
  ].join("\n");
}

function profileSection(profile: Profile): string {
  const { heightCm, weightLb, targetRatePctPerWeek } = profile;
  const values: Partial<Record<ProfileField, string | undefined>> = {
    ...profile,
    heightCm: heightCm === undefined ? undefined : `${roundToTenth(heightCm)} cm`,
    weightLb: weightLb === undefined ? undefined : `${roundToTenth(weightLb)} lb`,
    targetRatePctPerWeek:
      targetRatePctPerWeek === undefined ? undefined : `${Number(targetRatePctPerWeek.toFixed(2))}% of body weight a week`,
  };
  const known = PROFILE_FIELDS.flatMap((field) =>
    values[field] === undefined ? [] : [`- ${PROFILE_FIELD_NAMES[field]}: ${values[field]}`],
  );
  const question = nextSetupQuestion(profile);
  return [
    known.length === 0 ? "Profile: empty" : ["Profile:", ...known].join("\n"),
    question ? `Setup is asking for: ${fieldNames(question.missing)}` : "Setup is finished",
  ].join("\n");
}

function todayEntriesSection(entries: TodayEntry[]): string {
  if (entries.length === 0) return "Today's entries: none";
  const lines = entries.map((entry) => `- #${entry.id} ${entry.mealType}: ${foodAndPortion(entry)}`);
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

function botReply({ logged, weighIn, setup, correction, summary, text }: ExchangeReply): string {
  const lines = logged.map(
    (entry) => `Logged ${mealAndFood(entry)}${entry.assumptions ? `. ${entry.assumptions}` : ""}`,
  );
  if (correction) lines.push(...correctionLines(correction));
  if (weighIn) lines.push(`Logged weigh-in: ${roundToTenth(weighIn.weightLb)} lb`);
  if (summary) lines.push(summaryLine(summary));
  if (setup && setup.saved.length > 0) lines.push(`Saved to the profile: ${fieldNames(setup.saved)}`);
  if (text !== "") lines.push(text);
  if (setup && setup.asked.length > 0) lines.push(`Asked for: ${fieldNames(setup.asked)}`);
  return lines.join("\n");
}

function correctionLines({ edited, deleted, candidates }: NonNullable<ExchangeReply["correction"]>): string[] {
  const lines = [
    ...edited.map((entry) => `Changed to ${mealAndFood(entry)}`),
    ...deleted.map((entry) => `Removed ${mealAndFood(entry)}`),
  ];
  if (candidates?.length === 0) lines.push("Found no such entry, and changed nothing for it");
  if (candidates && candidates.length > 0) {
    lines.push("Asked which of these entries they meant:", ...candidates.map((entry) => `- #${entry.id} ${mealAndFood(entry)}`));
  }
  return lines;
}

function summaryLine({ topic, logDate, nutrient }: SummaryRequest): string {
  switch (topic) {
    case "day_totals":
      return `Showed the totals of ${logDate} (nutrient: ${nutrient})`;
    case "day_foods":
      return `Showed the foods logged on ${logDate}`;
    case "last_7_days":
      return `Showed the last 7 days (nutrient: ${nutrient})`;
    case "weight_trend":
      return "Showed the weight trend";
  }
}

function mealAndFood(entry: ExchangeEntry): string {
  return `${entry.mealType} on ${entry.logDate}: ${foodAndPortion(entry)}`;
}

function foodAndPortion(entry: Pick<ExchangeEntry, "foodName" | "quantity" | "unit" | "grams" | "calories">): string {
  return `${entry.foodName}, ${entry.quantity} ${entry.unit} (${Math.round(entry.grams)} g), ${Math.round(entry.calories)} kcal`;
}

function fieldNames(fields: ProfileField[]): string {
  return fields.map((field) => PROFILE_FIELD_NAMES[field]).join(", ");
}

function withLine(text: string, line: string): string {
  return text === "" ? line : `${text}\n${line}`;
}

function parseLogFoodEntries(input: unknown): z.infer<typeof logFoodEntriesInput> {
  const parsed = logFoodEntriesInput.safeParse(input);
  if (!parsed.success) throw new AgentError(`Claude sent invalid log_food_entries input: ${z.prettifyError(parsed.error)}`);
  return parsed.data;
}

type ParsedCorrections = { corrections: Correction[]; hasOtherRequests: boolean };

function parseEditEntry(input: unknown): ParsedCorrections {
  const parsed = editEntryInput.safeParse(input);
  if (!parsed.success) throw new AgentError(`Claude sent invalid edit_entry input: ${z.prettifyError(parsed.error)}`);
  const { has_other_requests, entries_by_id, entries_by_description } = parsed.data;
  // The second would be lost, since a message corrects an entry only once.
  if (new Set(entries_by_id.map(({ id }) => id)).size < entries_by_id.length) {
    throw new AgentError("Claude listed the same entry twice in edit_entry");
  }
  const corrections: Correction[] = [
    ...entries_by_id.map(({ id, changes }) => ({
      type: "edit" as const,
      target: { type: "id" as const, id },
      edit: parseChanges(changes),
    })),
    ...entries_by_description.map(({ changes, ...entry }) => ({
      type: "edit" as const,
      target: descriptionTarget(entry),
      edit: parseChanges(changes),
    })),
  ];
  if (corrections.length === 0) throw new AgentError("Claude sent an edit_entry input without entries");
  return { corrections, hasOtherRequests: has_other_requests };
}

function parseDeleteEntry(input: unknown): ParsedCorrections {
  const parsed = deleteEntryInput.safeParse(input);
  if (!parsed.success) throw new AgentError(`Claude sent invalid delete_entry input: ${z.prettifyError(parsed.error)}`);
  const { has_other_requests, ids, entries_by_description } = parsed.data;
  const targets: EntryTarget[] = [
    ...ids.map((id) => ({ type: "id" as const, id })),
    ...entries_by_description.map(descriptionTarget),
  ];
  if (targets.length === 0) throw new AgentError("Claude sent a delete_entry input without entries");
  return { corrections: targets.map((target) => ({ type: "delete", target })), hasOtherRequests: has_other_requests };
}

function descriptionTarget({ log_date, meal_type, food_name }: z.infer<typeof describedEntry>): EntryTarget {
  const foodName = food_name.trim();
  return {
    type: "description",
    description: {
      logDate: log_date,
      ...(meal_type !== "any" && { mealType: meal_type }),
      ...(foodName !== "" && { foodName }),
    },
  };
}

function parseChanges(changes: z.infer<typeof changeList>): FoodEntryEdit {
  const parsed = entryChanges.safeParse(Object.fromEntries(changes.map(({ field, value }) => [field, value])));
  if (!parsed.success) throw new AgentError(`Claude sent invalid edit_entry changes: ${z.prettifyError(parsed.error)}`);
  const values = parsed.data;
  return {
    logDate: values.log_date,
    mealType: values.meal_type,
    foodName: values.food_name,
    quantity: values.quantity,
    unit: values.unit,
    grams: gramsFrom(values),
    per100g: per100gFrom(values),
    assumptions: values.assumption,
  };
}

function gramsFrom({ stated_grams, estimated_grams }: EntryChanges): FoodEntryEdit["grams"] {
  if (stated_grams !== undefined) return { amount: stated_grams, source: "stated" };
  if (estimated_grams !== undefined) return { amount: estimated_grams, source: "llm_estimate" };
  return undefined;
}

// Another food with the old one's macros, or a mix of both foods' macros, would be wrong without looking wrong.
function per100gFrom(values: EntryChanges): FoodEntryEdit["per100g"] {
  if (values.food_name === undefined && PER_100G_FIELDS.every((field) => values[field] === undefined)) return undefined;
  const [calories, proteinG, carbsG, fatG, alcoholG] = PER_100G_FIELDS.map((field) => {
    const value = values[field];
    if (value === undefined) throw new AgentError(`Claude changed an entry's food without ${field}`);
    return value;
  }) as [number, number, number, number, number];
  return { calories, proteinG, carbsG, fatG, alcoholG };
}

function checkShownIds(corrections: Correction[], { todayEntries, recentExchanges }: AgentRequest) {
  const shownIds = new Set([
    ...todayEntries.map(({ id }) => id),
    ...recentExchanges.flatMap(({ reply }) => reply.correction?.candidates?.map(({ id }) => id) ?? []),
  ]);
  for (const { target } of corrections) {
    if (target.type === "id" && !shownIds.has(target.id)) {
      throw new AgentError(`Claude corrected an entry it wasn't shown: #${target.id}`);
    }
  }
}

function parseLogWeight(input: unknown): { weightLb: number; hasUnansweredQuestion: boolean } {
  const parsed = logWeightInput
    .transform(({ weight, has_unanswered_question }) => ({
      weightLb: weightLbFrom(Object.fromEntries(weight.map(({ unit, value }) => [unit, value]))),
      hasUnansweredQuestion: has_unanswered_question,
    }))
    .pipe(z.object({ weightLb: z.number(), hasUnansweredQuestion: z.boolean() }))
    .safeParse(input);
  if (!parsed.success) throw new AgentError(`Claude sent invalid log_weight input: ${z.prettifyError(parsed.error)}`);
  return parsed.data;
}

// No update when Claude only had a question.
function parseProfileUpdate(input: unknown): { profileUpdate: ProfileUpdate | undefined; question: string } {
  const parsed = updateProfileInput
    .transform(({ details, question }) => ({
      details: Object.fromEntries(details.map(({ field, value }) => [field, value])) as unknown,
      question: question.trim(),
    }))
    .pipe(z.object({ details: z.unknown().pipe(profileDetails), question: z.string() }))
    .safeParse(input);
  // The error names the fields but never their values, so it's safe to log.
  if (!parsed.success) throw new AgentError(`Claude sent invalid update_profile input: ${z.prettifyError(parsed.error)}`);
  const { details, question } = parsed.data;
  const targetRate = TARGET_RATE_UNITS.map((unit) => ({ amount: details[`target_rate_${unit}`], unit })).find(
    (rate): rate is TargetRate => rate.amount !== undefined,
  );
  const profileUpdate: ProfileUpdate = {
    sex: details.sex,
    birthDate: details.birth_date,
    heightCm: heightCmFrom({ cm: details.height_cm, feet: details.height_ft, inches: details.height_in }),
    weightLb: weightLbFrom({ kg: details.weight_kg, lb: details.weight_lb, stone: details.weight_stone }),
    activityLevel: details.activity_level,
    goal: details.goal,
    targetRate,
    timeZone: details.timezone,
    eodSummaryTime: details.daily_summary_time,
    checkinWeekday: details.weekly_checkin_day,
  };
  const isEmpty = Object.values(profileUpdate).every((value) => value === undefined);
  if (isEmpty && question === "") throw new AgentError("Claude sent an empty update_profile input");
  return { profileUpdate: isEmpty ? undefined : profileUpdate, question };
}

function parseGetSummary(input: unknown): { summaryRequest: SummaryRequest; hasOtherRequests: boolean } {
  const parsed = getSummaryInput.safeParse(input);
  if (!parsed.success) throw new AgentError(`Claude sent invalid get_summary input: ${z.prettifyError(parsed.error)}`);
  const { topic, log_date, nutrient, has_other_requests } = parsed.data;
  return { summaryRequest: { topic, logDate: log_date, nutrient }, hasOtherRequests: has_other_requests };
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

function roundToTenth(value: number): number {
  return Math.round(value * 10) / 10;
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
