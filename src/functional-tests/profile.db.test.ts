import { describe, expect } from "vitest";
import type { Db } from "../db/client.js";
import { incomingMessages, targets, weighIns } from "../db/schema.js";
import { createRepositories } from "../repository/transaction.js";
import type { UserProfile } from "../service/repositories.js";
import { dbTest } from "./support/dbTest.js";
import { OWNER_ID, STRANGER_ID, startCommand, testBot, textMessage } from "./support/testBot.js";

describe("profile (Postgres)", () => {
  dbTest("is empty for a new user", async ({ db }) => {
    const user = await createRepositories(db).users.findOrCreate(OWNER_ID);
    expect(user.profile).toEqual({});
  });

  dbTest("reads back every detail as it was saved", async ({ db }) => {
    const { users } = createRepositories(db);
    const { id } = await users.findOrCreate(OWNER_ID);
    await users.updateProfile(id, PROFILE);
    expect((await users.findOrCreate(OWNER_ID)).profile).toEqual(PROFILE);
  });

  dbTest("keeps the details an update leaves out", async ({ db }) => {
    const { users } = createRepositories(db);
    const { id } = await users.findOrCreate(OWNER_ID);
    await users.updateProfile(id, PROFILE);
    await users.updateProfile(id, { heightCm: 181 });
    expect((await users.findOrCreate(OWNER_ID)).profile).toEqual({ ...PROFILE, heightCm: 181 });
  });

  dbTest("is saved through the bot, along with the reply", async ({ db }) => {
    const details = [
      { field: "sex", value: "male" },
      { field: "weight_kg", value: "80" },
    ];
    const { bot, calls } = testBot({
      db,
      llmResponse: { text: "", toolCalls: [{ name: "update_profile", input: { details, question: "" } }] },
    });

    await bot.handleUpdate(startCommand(OWNER_ID));
    await bot.handleUpdate(textMessage(OWNER_ID, "male, 80 kg", { updateId: 2 }));

    expect(calls.map(({ payload }) => (payload as { text: string }).text)).toEqual([
      expect.stringContaining("👋 I'm Bulky-Cut."),
      expect.stringContaining("✅ Saved: male · 176.4 lb (80 kg)"),
    ]);
    const { users } = createRepositories(db);
    expect((await users.findOrCreate(OWNER_ID)).profile).toEqual({ sex: "male" });
    expect(await db.select({ text: incomingMessages.text, reply: incomingMessages.reply }).from(incomingMessages)).toEqual([
      {
        text: "/start",
        reply: { logged: [], setup: { saved: [], asked: ["sex", "birthDate", "heightCm", "weightLb"] }, text: "" },
      },
      {
        text: "male, 80 kg",
        reply: { logged: [], setup: { saved: ["sex", "weightLb"], asked: ["birthDate", "heightCm"] }, text: "" },
      },
    ]);
  });
});

describe("weigh-ins (Postgres)", () => {
  dbTest("keeps one per day, the last one given", async ({ db }) => {
    const { userId, repository } = await weighInRepository(db);
    await repository.upsert({ userId, logDate: "2026-12-28", weightLb: 182, measuredAt: new Date("2026-12-28T08:00Z") });
    await repository.upsert({ userId, logDate: "2026-12-28", weightLb: 181, measuredAt: new Date("2026-12-28T09:00Z") });

    expect(await db.select().from(weighIns)).toHaveLength(1);
    expect(await repository.findLatest(userId)).toMatchObject({ weightLb: 181 });
  });

  dbTest("are corrected through the bot by sending the right one", async ({ db }) => {
    const { users } = createRepositories(db);
    const { id: userId } = await users.findOrCreate(OWNER_ID);
    await users.updateProfile(userId, PROFILE);
    await createRepositories(db).weighIns.upsert({ userId, logDate: "2026-12-01", weightLb: 185, measuredAt: new Date("2026-12-01T13:00Z") });

    const values = ["184.2", "182.4"];
    const { bot, calls } = testBot({
      db,
      llm: {
        async complete() {
          const input = { has_unanswered_question: false, weight: [{ unit: "lb", value: values.shift()! }] };
          return { text: "", toolCalls: [{ name: "log_weight", input }] };
        },
      },
    });
    const sentAt = new Date("2026-12-28T13:00Z");
    await bot.handleUpdate(textMessage(OWNER_ID, "184.2 this morning", { updateId: 1, sentAt }));
    await bot.handleUpdate(textMessage(OWNER_ID, "no, 182.4", { updateId: 2, sentAt }));

    expect(calls.map(({ payload }) => (payload as { text: string }).text)).toEqual([
      "⚖️ 184.2 lb (83.6 kg) · trend 184.9 (−0.1 vs. last week) · target −1.4/wk ⏳ too early to tell your pace",
      "⚖️ 182.4 lb (82.7 kg) · trend 184.7 (−0.3 vs. last week) · target −1.4/wk ⏳ too early to tell your pace",
    ]);
    expect(
      await db.select({ logDate: weighIns.logDate, weightLb: weighIns.weightLb }).from(weighIns).orderBy(weighIns.logDate),
    ).toEqual([
      { logDate: "2026-12-01", weightLb: 185 },
      { logDate: "2026-12-28", weightLb: 182.4 },
    ]);
    expect(await db.select({ reply: incomingMessages.reply }).from(incomingMessages).orderBy(incomingMessages.id)).toEqual([
      { reply: { logged: [], weighIn: { weightLb: 184.2 }, text: "" } },
      { reply: { logged: [], weighIn: { weightLb: 182.4 }, text: "" } },
    ]);
  });

  dbTest("finds the last one measured, even if another has a later log_date", async ({ db }) => {
    const { userId, repository } = await weighInRepository(db);
    await repository.upsert({ userId, logDate: "2026-12-29", weightLb: 182, measuredAt: new Date("2026-12-28T20:00Z") });
    await repository.upsert({ userId, logDate: "2026-12-28", weightLb: 181, measuredAt: new Date("2026-12-28T21:00Z") });
    expect(await repository.findLatest(userId)).toMatchObject({ weightLb: 181 });
  });

  dbTest("finds all of the user's own, earliest log_date first", async ({ db }) => {
    const { userId, repository } = await weighInRepository(db);
    const { id: otherUserId } = await createRepositories(db).users.findOrCreate(STRANGER_ID);
    const later = { userId, logDate: "2026-12-28", weightLb: 181, measuredAt: new Date("2026-12-28T08:00Z") };
    const earlier = { userId, logDate: "2026-12-27", weightLb: 182, measuredAt: new Date("2026-12-27T08:00Z") };
    for (const weighIn of [later, earlier, { ...later, userId: otherUserId }]) await repository.upsert(weighIn);
    expect(await repository.findAll(userId)).toStrictEqual([earlier, later]);
  });

  dbTest("finds none for a user without any", async ({ db }) => {
    const { userId, repository } = await weighInRepository(db);
    expect(await repository.findLatest(userId)).toBeUndefined();
    expect(await repository.findAll(userId)).toEqual([]);
  });
});

describe("targets (Postgres)", () => {
  const TARGETS = { calories: 2995.1, proteinG: 145.6, carbsG: 453.4, fatG: 66.6 };

  dbTest("keeps every row, latest effective_from first, then last created first", async ({ db }) => {
    const { users, targets } = createRepositories(db);
    const { id: userId } = await users.findOrCreate(OWNER_ID);
    const initial = { ...TARGETS, userId, effectiveFrom: "2026-12-01", source: "initial" } as const;
    const changed = { ...initial, effectiveFrom: "2026-12-28", source: "manual", calories: 2000 } as const;
    const changedAgain = { ...changed, calories: 2100 };
    const backdated = { ...changed, effectiveFrom: "2026-12-10", calories: 2200 };
    for (const row of [initial, changed, changedAgain, backdated]) await targets.create(row);

    expect(await targets.findAll(userId)).toStrictEqual([changedAgain, changed, backdated, initial]);
  });

  dbTest("finds only the user's own", async ({ db }) => {
    const { users, targets } = createRepositories(db);
    const { id: userId } = await users.findOrCreate(OWNER_ID);
    const { id: otherUserId } = await users.findOrCreate(STRANGER_ID);
    await targets.create({ ...TARGETS, userId: otherUserId, effectiveFrom: "2026-12-01", source: "initial" });
    expect(await targets.findAll(userId)).toEqual([]);
  });

  dbTest("are set when setup is finished through the bot, and shown in the next food log", async ({ db }) => {
    const { users, weighIns: weighInRepository } = createRepositories(db);
    const { id: userId } = await users.findOrCreate(OWNER_ID);
    const { timeZone: _, ...withoutCity } = PROFILE;
    await users.updateProfile(userId, withoutCity);
    const sentAt = new Date("2026-12-28T17:00:00Z");
    await weighInRepository.upsert({ userId, logDate: "2026-12-28", weightLb: 182, measuredAt: sentAt });
    const toast = {
      user_words: "toast",
      food_name: "Toast",
      quantity: 1,
      unit: "slice",
      grams: 100,
      grams_stated: false,
      meal_type: "lunch",
      log_date: "2026-12-28",
      calories_per_100g: "250",
      protein_per_100g: "12.5",
      carbs_per_100g: "43",
      fat_per_100g: "3",
      alcohol_per_100g: "0",
    };
    const responses = [
      { name: "update_profile", input: { details: [{ field: "timezone", value: "America/Toronto" }], question: "" } },
      { name: "log_food_entries", input: { has_profile_details: false, has_unanswered_question: false, entries: [toast] } },
    ];
    const { bot, calls } = testBot({
      db,
      llm: { complete: async () => ({ text: "", toolCalls: [responses.shift()!] }) },
    });

    await bot.handleUpdate(textMessage(OWNER_ID, "Toronto", { updateId: 1, sentAt }));
    await bot.handleUpdate(textMessage(OWNER_ID, "toast", { updateId: 2, sentAt }));

    expect(await db.select().from(targets)).toEqual([
      expect.objectContaining({ userId, effectiveFrom: "2026-12-28", source: "initial", proteinG: 182 }),
    ]);
    expect((calls[1]!.payload as { text: string }).text).toContain(
      "<b>Today:</b> 250 / 2,401 kcal · P 13 / 182 · C 43 / 275 · F 3 / 64",
    );
  });

  dbTest("are replaced through the bot by a new goal, keeping the old row", async ({ db }) => {
    const { users, weighIns: weighInRepository, targets: targetsRepository } = createRepositories(db);
    const { id: userId } = await users.findOrCreate(OWNER_ID);
    await users.updateProfile(userId, PROFILE);
    const sentAt = new Date("2026-12-28T17:00:00Z");
    await weighInRepository.upsert({ userId, logDate: "2026-12-01", weightLb: 182, measuredAt: sentAt });
    const initial = { ...TARGETS, userId, effectiveFrom: "2026-12-01", source: "initial" } as const;
    await targetsRepository.create(initial);
    const details = [{ field: "goal", value: "maintain" }];
    const { bot, calls } = testBot({
      db,
      llmResponse: { text: "", toolCalls: [{ name: "update_profile", input: { details, question: "" } }] },
    });

    await bot.handleUpdate(textMessage(OWNER_ID, "switch me to maintenance", { sentAt }));

    expect(await targetsRepository.findAll(userId)).toEqual([
      expect.objectContaining({ effectiveFrom: "2026-12-28", source: "manual", proteinG: expect.closeTo(145.6) }),
      initial,
    ]);
    const { text } = calls[0]!.payload as { text: string };
    expect(text).toContain("✅ Saved: maintain\n\n🎯 <b>New targets:</b> ");
    expect(text).toContain("<b>Old targets:</b> 2,995 kcal · P 146 · C 453 · F 67");
  });
});

const PROFILE: UserProfile = {
  sex: "male",
  birthDate: "1992-03-14",
  heightCm: 180.34,
  activityLevel: "very_active",
  goal: "cut",
  targetRatePctPerWeek: -0.75,
  timeZone: "America/Toronto",
  eodSummaryTime: "21:00",
  checkinWeekday: "sunday",
};

async function weighInRepository(db: Db) {
  const { users, weighIns: repository } = createRepositories(db);
  const { id: userId } = await users.findOrCreate(OWNER_ID);
  return { userId, repository };
}
