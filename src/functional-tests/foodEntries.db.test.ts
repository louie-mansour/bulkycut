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

function logCottageCheese(): LlmResponse {
  return {
    text: "",
    toolCalls: [
      {
        name: "log_food_entries",
        input: {
          has_profile_details: false,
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
