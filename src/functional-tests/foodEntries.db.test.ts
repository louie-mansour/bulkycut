import { describe, expect } from "vitest";
import type { LlmClient, LlmResponse } from "../client/anthropic/anthropicLlmClient.js";
import type { Db } from "../db/client.js";
import { foodEntries, incomingMessages } from "../db/schema.js";
import { createRepositories } from "../repository/transaction.js";
import type { NewFoodEntry } from "../service/repositories.js";
import { dbTest } from "./support/dbTest.js";
import { OWNER_ID, testBot, textMessage } from "./support/testBot.js";

const SENT_AT = new Date("2026-12-21T08:14:00Z");

describe("food_entries (Postgres)", () => {
  dbTest("saves a logged food against its message, with per-100 g values and scaled macros", async ({ db }) => {
    const { bot, calls } = postgresBot(db, { llmResponse: logCottageCheese() });

    await bot.handleUpdate(textMessage(OWNER_ID, "200 g cottage cheese", { sentAt: SENT_AT }));

    const [message] = await db.select().from(incomingMessages);
    expect(await db.select().from(foodEntries)).toEqual([
      expect.objectContaining({
        incomingMessageId: message!.id,
        logDate: "2026-12-21",
        eatenAt: SENT_AT,
        mealType: "breakfast",
        foodName: "Cottage cheese 2%",
        grams: 200,
        gramsSource: "stated",
        caloriesPer100g: 81,
        calories: 162,
        proteinG: 24,
      }),
    ]);
    expect(calls).toHaveLength(1);
  });

  dbTest("stores each nutrition value in its own column and reads the entry back unchanged", async ({ db }) => {
    const repositories = createRepositories(db);
    const user = await repositories.users.findOrCreate(OWNER_ID);
    const message = await repositories.incomingMessages.create({
      userId: user.id,
      telegramUpdateId: 1,
      telegramMessageId: 1,
      inputType: "text",
      text: "beer",
    });
    const entry: NewFoodEntry = {
      userId: user.id,
      incomingMessageId: message!.id,
      logDate: "2026-12-21",
      eatenAt: SENT_AT,
      mealType: "snack",
      foodName: "Beer",
      quantity: 1,
      unit: "can",
      grams: 200,
      gramsSource: "llm_estimate",
      per100g: { calories: 43, proteinG: 0.5, carbsG: 3.5, fatG: 0.1, alcoholG: 4 },
      calories: 86,
      proteinG: 1,
      carbsG: 7,
      fatG: 0.2,
      alcoholG: 8,
      assumptions: undefined,
    };

    const created = await repositories.foodEntries.create([entry]);

    expect(await db.select().from(foodEntries)).toEqual([
      expect.objectContaining({
        caloriesPer100g: 43,
        proteinPer100g: 0.5,
        carbsPer100g: 3.5,
        fatPer100g: 0.1,
        alcoholPer100g: 4,
        calories: 86,
        proteinG: 1,
        carbsG: 7,
        fatG: 0.2,
        alcoholG: 8,
        assumptions: null,
      }),
    ]);
    expect(created).toStrictEqual([{ ...entry, id: 1 }]);
    expect(await repositories.foodEntries.findByLogDates(user.id, ["2026-12-21"])).toStrictEqual(created);
  });

  dbTest("stores the reply's entries as data, with only the fields Claude is shown", async ({ db }) => {
    const { bot, completed } = postgresBot(db, { llmResponse: logCottageCheese() });

    await bot.handleUpdate(textMessage(OWNER_ID, "200 g cottage cheese", { updateId: 1, sentAt: new Date() }));
    await bot.handleUpdate(textMessage(OWNER_ID, "200 g cottage cheese", { updateId: 2, sentAt: new Date() }));

    const [message] = await db.select().from(incomingMessages).orderBy(incomingMessages.id);
    expect(message!.reply).toStrictEqual({
      logged: [
        {
          logDate: "2026-12-21",
          mealType: "breakfast",
          foodName: "Cottage cheese 2%",
          quantity: 200,
          unit: "g",
          grams: 200,
          calories: 162,
          assumptions: null,
        },
      ],
      text: "",
    });
    expect(completed.at(-1)!.userMessage).toContain(
      "Logged breakfast on 2026-12-21: Cottage cheese 2%, 200 g (200 g), 162 kcal\n",
    );
  });

  dbTest("totals today across messages", async ({ db }) => {
    const { bot, calls } = postgresBot(db, { llmResponse: logCottageCheese() });

    await bot.handleUpdate(textMessage(OWNER_ID, "200 g cottage cheese", { updateId: 1, sentAt: SENT_AT }));
    await bot.handleUpdate(textMessage(OWNER_ID, "200 g cottage cheese", { updateId: 2, sentAt: SENT_AT }));

    expect((calls[1]!.payload as { text: string }).text).toContain("<b>Today:</b> 324 kcal · P 48 · C 18 · F 8");
  });

  dbTest("updates a corrected entry in place, and keeps a removed one's row", async ({ db }) => {
    const { bot, calls } = postgresBot(db, {
      llm: llmReplying(
        logCottageCheese(),
        logCottageCheese(),
        toolCall("edit_entry", {
          entries_by_id: [{ id: 1, changes: [{ field: "quantity", value: "300" }] }],
          entries_by_description: [],
        }),
        toolCall("delete_entry", { ids: [2], entries_by_description: [] }),
      ),
    });

    const messages = ["cottage cheese 2%", "cottage cheese 2%", "the first was 300 g", "remove the second"];
    for (const [index, message] of messages.entries()) {
      await bot.handleUpdate(textMessage(OWNER_ID, message, { updateId: index + 1, sentAt: SENT_AT }));
    }

    expect(await db.select().from(foodEntries).orderBy(foodEntries.id)).toEqual([
      expect.objectContaining({ id: 1, quantity: 300, grams: 300, calories: 243, deletedAt: null }),
      expect.objectContaining({ id: 2, quantity: 200, calories: 162, deletedAt: expect.any(Date) }),
    ]);
    expect(calls.slice(2).map(({ payload }) => (payload as { text: string }).text)).toEqual([
      "✏️ Cottage cheese 2% updated to 300 g: 243 kcal. Today: 405 kcal",
      "🗑️ Cottage cheese 2% removed (162 kcal). Today: 243 kcal",
    ]);
  });

  dbTest("doesn't find a deleted entry, or another user's", async ({ db }) => {
    const { bot } = postgresBot(db, { llmResponse: logCottageCheese() });
    await bot.handleUpdate(textMessage(OWNER_ID, "200 g cottage cheese", { sentAt: SENT_AT }));
    const repositories = createRepositories(db);
    const { id: userId } = await repositories.users.findOrCreate(OWNER_ID);

    expect(await repositories.foodEntries.find(userId, 1)).toMatchObject({ id: 1 });
    expect(await repositories.foodEntries.find(userId + 1, 1)).toBeUndefined();
    await repositories.foodEntries.delete(1);
    expect(await repositories.foodEntries.find(userId, 1)).toBeUndefined();
    expect(await repositories.foodEntries.findByLogDates(userId, ["2026-12-21"])).toEqual([]);
  });

  dbTest("keeps the IDs of the entries it asked the user to choose from", async ({ db }) => {
    const { bot, completed } = postgresBot(db, {
      llm: llmReplying(
        logCottageCheese(),
        toolCall("delete_entry", {
          ids: [],
          entries_by_description: [{ log_date: "2026-12-21", meal_type: "any", food_name: "shrimp" }],
        }),
        { text: "OK", toolCalls: [] },
      ),
    });

    for (const [index, message] of ["cottage cheese 2%", "remove the shrimp", "never mind"].entries()) {
      await bot.handleUpdate(textMessage(OWNER_ID, message, { updateId: index + 1, sentAt: new Date() }));
    }

    const [, question] = await db.select().from(incomingMessages).orderBy(incomingMessages.id);
    expect(question!.reply).toMatchObject({
      logged: [],
      correction: { edited: [], deleted: [], candidates: [{ id: 1, foodName: "Cottage cheese 2%", calories: 162 }] },
    });
    expect(completed.at(-1)!.userMessage).toContain(
      "Asked which of these entries they meant:\n- #1 breakfast on 2026-12-21: Cottage cheese 2%, 200 g (200 g), 162 kcal",
    );
  });

  dbTest("answers a question from the saved entries, and stores what it showed", async ({ db }) => {
    const question = { topic: "day_foods", log_date: "2026-12-21", nutrient: "all" };
    const llm = llmReplying(logCottageCheese(), toolCall("get_summary", question), { text: "Sure.", toolCalls: [] });
    const { bot, calls, completed } = testBot({ db, llm });

    for (const [index, message] of ["cottage cheese 2%", "what did I eat on Monday?", "thanks"].entries()) {
      await bot.handleUpdate(textMessage(OWNER_ID, message, { updateId: index + 1, sentAt: new Date() }));
    }

    expect(calls[1]!.payload).toMatchObject({
      text: expect.stringContaining("• Cottage cheese 2% · 200 g\n\u00a0\u00a0\u00a0162 kcal · P 24 · C 9 · F 4"),
    });
    const [, stored] = await db.select().from(incomingMessages).orderBy(incomingMessages.id);
    expect(stored!.reply).toEqual({
      logged: [],
      summary: { topic: "day_foods", logDate: "2026-12-21", nutrient: "all" },
      text: "",
    });
    expect(completed.at(-1)!.userMessage).toContain("Showed the foods logged on 2026-12-21");
  });

  dbTest("stores nothing when handling fails, so its resend is processed", async ({ db }) => {
    let attempts = 0;
    const flakyLlm: LlmClient = {
      async complete() {
        attempts += 1;
        if (attempts === 1) throw new Error("Claude is down");
        return logCottageCheese();
      },
    };
    const { bot, calls } = postgresBot(db, { llm: flakyLlm });

    await expect(bot.handleUpdate(textMessage(OWNER_ID, "200 g cottage cheese", { updateId: 5 }))).rejects.toThrow();
    expect(await db.select().from(incomingMessages)).toEqual([]);

    await bot.handleUpdate(textMessage(OWNER_ID, "200 g cottage cheese", { updateId: 5 }));
    expect(await db.select().from(incomingMessages)).toHaveLength(1);
    expect(await db.select().from(foodEntries)).toHaveLength(1);
    expect(calls).toHaveLength(1);
  });
});

function postgresBot(db: Db, options: { llmResponse?: LlmResponse; llm?: LlmClient }) {
  return testBot({ db, ...options });
}

function llmReplying(...responses: LlmResponse[]): LlmClient {
  const remaining = [...responses];
  return {
    async complete() {
      return remaining.shift()!;
    },
  };
}

function toolCall(name: string, input: Record<string, unknown>): LlmResponse {
  return { text: "", toolCalls: [{ name, input: { has_other_requests: false, ...input } }] };
}

function logCottageCheese(): LlmResponse {
  return {
    text: "",
    toolCalls: [
      {
        name: "log_food_entries",
        input: {
          has_profile_details: false,
          has_unanswered_question: false,
          entries: [
            {
              user_words: "Cottage cheese 2%",
              food_name: "Cottage cheese 2%",
              quantity: 200,
              unit: "g",
              grams: 200,
              grams_stated: true,
              meal_type: "breakfast",
              log_date: "2026-12-21",
              calories_per_100g: "81",
              protein_per_100g: "12",
              carbs_per_100g: "4.5",
              fat_per_100g: "2",
              alcohol_per_100g: "0",
            },
          ],
        },
      },
    ],
  };
}
