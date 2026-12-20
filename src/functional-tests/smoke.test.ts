import { describe, expect, it } from "vitest";
import { OWNER_ID, STRANGER_ID, testBot, textMessage } from "./testBot.js";

describe("telegram bot", () => {
  it("replies to the owner without contacting Telegram", async () => {
    const { bot, calls } = testBot();

    await bot.handleUpdate(textMessage(OWNER_ID, "hello"));

    expect(calls).toEqual([
      {
        method: "sendMessage",
        payload: { chat_id: OWNER_ID, text: "pong · message #1 stored" },
      },
    ]);
  });

  it("acknowledges a repeated update without replying again", async () => {
    const { bot, calls, logLines } = testBot();

    await bot.handleUpdate(textMessage(OWNER_ID, "hello", { updateId: 7 }));
    await bot.handleUpdate(textMessage(OWNER_ID, "hello", { updateId: 7 }));

    expect(calls).toHaveLength(1);
    expect(logLines()).toContainEqual(
      expect.objectContaining({ msg: "Skipped an update that was already processed", updateId: 7 }),
    );
  });

  it("gives a non-owner no reply and stores nothing", async () => {
    const { bot, calls, findOrCreateCalls } = testBot();

    await bot.handleUpdate(textMessage(STRANGER_ID, "hello"));

    expect(calls).toEqual([]);
    expect(findOrCreateCalls).toEqual([]);
  });

  it("logs each ignored attempt with the sender's ID", async () => {
    const { bot, logLines } = testBot();

    await bot.handleUpdate(textMessage(STRANGER_ID, "hello"));
    await bot.handleUpdate(textMessage(STRANGER_ID, "again"));

    const ignored = logLines().filter((line) => line.msg === "Ignored update from a non-owner");
    expect(ignored).toHaveLength(2);
    expect(ignored[0]).toMatchObject({ level: 40, updateId: 1, userId: STRANGER_ID });
  });

  it("tags every log line with the update and user IDs", async () => {
    const { bot, logLines } = testBot();

    await bot.handleUpdate(textMessage(OWNER_ID, "hello"));

    expect(logLines()).toContainEqual(
      expect.objectContaining({ msg: "Incoming message", updateId: 1, userId: OWNER_ID }),
    );
  });

  it("logs a failed update with its IDs and sends no reply", async () => {
    const { bot, calls, logLines } = testBot({
      users: {
        async findOrCreate() {
          throw new Error("database is down");
        },
      },
    });

    // grammY only calls bot.catch's handler from its polling loop; handleUpdate alone rethrows.
    await bot.handleUpdate(textMessage(OWNER_ID, "hello")).catch((err) => bot.errorHandler(err));

    expect(calls).toEqual([]);
    expect(logLines()).toContainEqual(
      expect.objectContaining({
        level: 50,
        msg: "Error while handling update",
        updateId: 1,
        userId: OWNER_ID,
        err: expect.objectContaining({ message: "database is down" }),
      }),
    );
  });

  it("ignores an update that has no sender", async () => {
    const { bot, calls, logLines } = testBot();

    await bot.handleUpdate({
      update_id: 1,
      channel_post: { message_id: 1, date: 0, chat: { id: -100, type: "channel", title: "c" }, text: "hi" },
    });

    expect(calls).toEqual([]);
    expect(logLines()).toContainEqual(expect.objectContaining({ msg: "Ignored update from a non-owner" }));
  });
});
