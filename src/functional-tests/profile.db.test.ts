import { describe, expect } from "vitest";
import type { Db } from "../db/client.js";
import { incomingMessages, weighIns } from "../db/schema.js";
import { createRepositories } from "../repository/transaction.js";
import type { UserProfile } from "../service/repositories.js";
import { dbTest } from "./support/dbTest.js";
import { OWNER_ID, startCommand, testBot, textMessage } from "./support/testBot.js";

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

  dbTest("finds the last one measured, even if another has a later log_date", async ({ db }) => {
    const { userId, repository } = await weighInRepository(db);
    await repository.upsert({ userId, logDate: "2026-12-29", weightLb: 182, measuredAt: new Date("2026-12-28T20:00Z") });
    await repository.upsert({ userId, logDate: "2026-12-28", weightLb: 181, measuredAt: new Date("2026-12-28T21:00Z") });
    expect(await repository.findLatest(userId)).toMatchObject({ weightLb: 181 });
  });

  dbTest("finds none for a user without any", async ({ db }) => {
    const { userId, repository } = await weighInRepository(db);
    expect(await repository.findLatest(userId)).toBeUndefined();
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
