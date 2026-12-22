import { describe, expect } from "vitest";
import { users } from "../db/schema.js";
import { createTransaction } from "../repository/transaction.js";
import { dbTest } from "./dbTest.js";
import { OWNER_ID, STRANGER_ID, testBot, textMessage } from "./testBot.js";

describe("users row (Postgres)", () => {
  dbTest("is created on the owner's first message", async ({ db }) => {
    const { bot } = testBot({ transaction: createTransaction(db) });

    await bot.handleUpdate(textMessage(OWNER_ID, "hello"));

    expect(await db.select().from(users)).toEqual([expect.objectContaining({ telegramUserId: OWNER_ID })]);
  });

  dbTest("is not duplicated by the owner's later messages", async ({ db }) => {
    const { bot } = testBot({ transaction: createTransaction(db) });

    await bot.handleUpdate(textMessage(OWNER_ID, "hello"));
    await bot.handleUpdate(textMessage(OWNER_ID, "again", { updateId: 2 }));

    expect(await db.select().from(users)).toHaveLength(1);
  });

  dbTest("is not created for a non-owner", async ({ db }) => {
    const { bot } = testBot({ transaction: createTransaction(db) });

    await bot.handleUpdate(textMessage(STRANGER_ID, "hello"));

    expect(await db.select().from(users)).toEqual([]);
  });
});
