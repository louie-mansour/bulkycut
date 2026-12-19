import { describe, expect, it } from "vitest";
import { Bot } from "grammy";
import type { BotFullInfo } from "grammy/types";
import { createTelegramController } from "../controller/telegramController.js";
import { createMessageService } from "../service/messageService.js";
import { createLogger } from "../logger/logger.js";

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

describe("telegram controller", () => {
  it("replies to a message without contacting Telegram", async () => {
    const bot = new Bot("123456:fake-token", { botInfo });
    bot.use(createTelegramController(createMessageService(createLogger("silent"))));

    const calls: { method: string; payload: unknown }[] = [];
    bot.api.config.use(async (_prev, method, payload) => {
      calls.push({ method, payload });
      return { ok: true, result: true } as never;
    });

    await bot.handleUpdate({
      update_id: 1,
      message: {
        message_id: 1,
        date: 0,
        chat: { id: 42, type: "private", first_name: "u" },
        from: { id: 42, is_bot: false, first_name: "u" },
        text: "hello",
      },
    });

    expect(calls).toEqual([
      {
        method: "sendMessage",
        payload: { chat_id: 42, text: "👋 bulky-cut dev bot is running" },
      },
    ]);
  });
});
