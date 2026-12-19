import { describe, expect, it } from "vitest";
import { OWNER_ID, STRANGER_ID, testBot, textMessage } from "./testBot.js";

describe("telegram bot", () => {
  it("replies to the owner without contacting Telegram", async () => {
    const { bot, calls } = testBot();

    await bot.handleUpdate(textMessage(OWNER_ID, "hello"));

    expect(calls).toEqual([
      {
        method: "sendMessage",
        payload: { chat_id: OWNER_ID, text: "👋 bulky-cut dev bot is running" },
      },
    ]);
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
    expect(ignored[0]).toMatchObject({ level: 40, userId: STRANGER_ID });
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
