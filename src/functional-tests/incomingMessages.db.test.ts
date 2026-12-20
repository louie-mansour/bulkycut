import { describe, expect } from "vitest";
import type { Db } from "../db/client.js";
import { incomingMessages, users } from "../db/schema.js";
import { createIncomingMessageRepository } from "../repository/incomingMessageRepository.js";
import { createUserRepository } from "../repository/userRepository.js";
import { dbTest } from "./dbTest.js";
import { OWNER_ID, STRANGER_ID, testBot, textMessage } from "./testBot.js";

describe("incoming_messages (Postgres)", () => {
  dbTest("stores each message with its update ID against the owner's users row", async ({ db }) => {
    const { bot } = postgresBot(db);

    await bot.handleUpdate(textMessage(OWNER_ID, "hello", { updateId: 500 }));

    const [owner] = await db.select().from(users);
    expect(await db.select().from(incomingMessages)).toEqual([
      expect.objectContaining({ userId: owner!.id, telegramUpdateId: 500, telegramMessageId: 500 }),
    ]);
  });

  dbTest("numbers each reply with the stored message's ID", async ({ db }) => {
    const { bot, calls } = postgresBot(db);

    await bot.handleUpdate(textMessage(OWNER_ID, "one", { updateId: 1 }));
    await bot.handleUpdate(textMessage(OWNER_ID, "two", { updateId: 2 }));

    expect(calls.map((call) => (call.payload as { text: string }).text)).toEqual([
      "pong · message #1 stored",
      "pong · message #2 stored",
    ]);
  });

  dbTest("stores a resent message once and replies to it once", async ({ db }) => {
    const { bot, calls } = postgresBot(db);

    await bot.handleUpdate(textMessage(OWNER_ID, "hello", { updateId: 9 }));
    await bot.handleUpdate(textMessage(OWNER_ID, "hello", { updateId: 9 }));

    expect(await db.select().from(incomingMessages)).toHaveLength(1);
    expect(calls).toHaveLength(1);
  });

  dbTest("stores a resent message once even when both copies arrive at the same time", async ({ db }) => {
    const { bot, calls } = postgresBot(db);

    await Promise.all([
      bot.handleUpdate(textMessage(OWNER_ID, "hello", { updateId: 9 })),
      bot.handleUpdate(textMessage(OWNER_ID, "hello", { updateId: 9 })),
    ]);

    expect(await db.select().from(incomingMessages)).toHaveLength(1);
    expect(calls).toHaveLength(1);
  });

  dbTest("stores a new message whose update ID repeats an old one", async ({ db }) => {
    const { bot, calls } = postgresBot(db);

    // After a week with no updates, Telegram picks the next update_id at random.
    await bot.handleUpdate(textMessage(OWNER_ID, "old", { updateId: 9, messageId: 1 }));
    await bot.handleUpdate(textMessage(OWNER_ID, "new", { updateId: 9, messageId: 2 }));

    expect(await db.select().from(incomingMessages)).toHaveLength(2);
    expect(calls).toHaveLength(2);
  });

  dbTest("stores nothing for a non-owner", async ({ db }) => {
    const { bot } = postgresBot(db);

    await bot.handleUpdate(textMessage(STRANGER_ID, "hello"));

    expect(await db.select().from(incomingMessages)).toEqual([]);
  });
});

function postgresBot(db: Db) {
  return testBot({ users: createUserRepository(db), incomingMessages: createIncomingMessageRepository(db) });
}
