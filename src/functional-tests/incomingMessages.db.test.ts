import { describe, expect } from "vitest";
import type { Db } from "../db/client.js";
import { incomingMessages, users } from "../db/schema.js";
import { dbTest } from "./support/dbTest.js";
import {
  audioMessage,
  OWNER_ID,
  STRANGER_ID,
  stickerMessage,
  testBot,
  textMessage,
  voiceMessage,
} from "./support/testBot.js";

describe("incoming_messages (Postgres)", () => {
  dbTest("stores each message with its update ID against the owner's users row", async ({ db }) => {
    const { bot } = postgresBot(db);

    await bot.handleUpdate(textMessage(OWNER_ID, "hello", { updateId: 500 }));

    const [owner] = await db.select().from(users);
    expect(await db.select().from(incomingMessages)).toEqual([
      expect.objectContaining({ userId: owner!.id, telegramUpdateId: 500, telegramMessageId: 500 }),
    ]);
  });

  dbTest("stores whether each message was typed or spoken", async ({ db }) => {
    const { bot } = testBot({ db, transcript: "two slices of toast" });

    await bot.handleUpdate(textMessage(OWNER_ID, "hello", { updateId: 1 }));
    await bot.handleUpdate(voiceMessage(OWNER_ID, { updateId: 2 }));
    await bot.handleUpdate(audioMessage(OWNER_ID, { updateId: 3 }));

    expect(await db.select().from(incomingMessages).orderBy(incomingMessages.id)).toEqual([
      expect.objectContaining({ inputType: "text", text: "hello" }),
      expect.objectContaining({ inputType: "voice", text: "two slices of toast" }),
      expect.objectContaining({ inputType: "voice", text: "two slices of toast" }),
    ]);
  });

  dbTest("stores nothing for a message that is neither text nor audio", async ({ db }) => {
    const { bot } = postgresBot(db);

    await bot.handleUpdate(stickerMessage(OWNER_ID));

    expect(await db.select().from(incomingMessages)).toEqual([]);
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

  dbTest("stores the message's text and the reply sent for it", async ({ db }) => {
    const { bot } = postgresBot(db);

    await bot.handleUpdate(textMessage(OWNER_ID, "hello", { sentAt: new Date() }));

    expect(await db.select().from(incomingMessages)).toEqual([
      expect.objectContaining({ text: "hello", reply: { logged: [], text: expect.any(String) } }),
    ]);
  });

  dbTest("sends Claude the last 6 exchanges, oldest first", async ({ db }) => {
    const { bot, completed } = postgresBot(db);

    for (let messageId = 1; messageId <= 8; messageId += 1) {
      await bot.handleUpdate(textMessage(OWNER_ID, `message ${messageId}`, { messageId, sentAt: new Date() }));
    }

    const sent = [...completed[7]!.userMessage.matchAll(/<user>\n(.*)\n<\/user>/g)].map((match) => match[1]);
    expect(sent).toEqual(["message 2", "message 3", "message 4", "message 5", "message 6", "message 7"]);
  });

  dbTest("leaves exchanges from more than 2 hours ago out of Claude's context", async ({ db }) => {
    const { bot, completed } = postgresBot(db);

    await bot.handleUpdate(textMessage(OWNER_ID, "old", { messageId: 1, sentAt: new Date() }));
    await db.update(incomingMessages).set({ createdAt: new Date(Date.now() - 3 * 60 * 60 * 1000) });
    await bot.handleUpdate(textMessage(OWNER_ID, "recent", { messageId: 2, sentAt: new Date() }));
    await bot.handleUpdate(textMessage(OWNER_ID, "now", { messageId: 3, sentAt: new Date() }));

    expect(completed[2]!.userMessage).toContain("<user>\nrecent\n</user>");
    expect(completed[2]!.userMessage).not.toContain("<user>\nold\n</user>");
  });

  dbTest("stores nothing for a non-owner", async ({ db }) => {
    const { bot } = postgresBot(db);

    await bot.handleUpdate(textMessage(STRANGER_ID, "hello"));

    expect(await db.select().from(incomingMessages)).toEqual([]);
  });
});

function postgresBot(db: Db) {
  return testBot({ db });
}
