import { describe, expect, it } from "vitest";
import { Bot } from "grammy";
import type { BotFullInfo, Update } from "grammy/types";
import { createTelegramController } from "../controller/telegramController.js";
import { createOwnerGuard } from "../controller/ownerGuard.js";
import { createMessageService } from "../service/messageService.js";
import { createLogger } from "../logger/logger.js";
import type { UserRepository } from "../repository/userRepository.js";

const OWNER_ID = 42;
const STRANGER_ID = 666;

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

  it("creates the owner's users row on their message", async () => {
    const { bot, findOrCreateCalls } = testBot();

    await bot.handleUpdate(textMessage(OWNER_ID, "hello"));

    expect(findOrCreateCalls).toEqual([OWNER_ID]);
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

function testBot() {
  const written: string[] = [];
  const logger = createLogger("info", { write: (line) => void written.push(line) });

  const findOrCreateCalls: number[] = [];
  const users: UserRepository = {
    async findOrCreate(telegramUserId) {
      findOrCreateCalls.push(telegramUserId);
      return { id: 1, telegramUserId, createdAt: new Date(), updatedAt: new Date() };
    },
  };

  const bot = new Bot("123456:fake-token", { botInfo });
  bot.use(createOwnerGuard(OWNER_ID, logger));
  bot.use(createTelegramController(createMessageService(logger, users)));

  const calls: { method: string; payload: unknown }[] = [];
  bot.api.config.use(async (_prev, method, payload) => {
    calls.push({ method, payload });
    return { ok: true, result: true } as never;
  });

  return { bot, calls, findOrCreateCalls, logLines: () => written.map((line) => JSON.parse(line)) };
}

function textMessage(fromId: number, text: string): Update {
  return {
    update_id: 1,
    message: {
      message_id: 1,
      date: 0,
      chat: { id: fromId, type: "private", first_name: "u" },
      from: { id: fromId, is_bot: false, first_name: "u" },
      text,
    },
  };
}

// Supplying botInfo up front stops grammY from calling getMe.
const botInfo: BotFullInfo = {
  id: 1,
  is_bot: true,
  first_name: "test",
  username: "test_bot",
  can_join_groups: true,
  can_read_all_group_messages: false,
  supports_guest_queries: false,
  supports_inline_queries: false,
  needs_inline_query_location: false,
  can_connect_to_business: false,
  has_main_web_app: false,
  has_topics_enabled: false,
  allows_users_to_create_topics: false,
  has_topic_sidebar: false,
  can_manage_bots: false,
  supports_join_request_queries: false,
};
