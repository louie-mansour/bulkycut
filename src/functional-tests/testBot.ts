import { Bot } from "grammy";
import type { BotFullInfo, Update } from "grammy/types";
import { createTelegramController } from "../controller/telegramController.js";
import { createOwnerGuard } from "../controller/ownerGuard.js";
import { createMessageService } from "../service/messageService.js";
import { createLogger } from "../logger/logger.js";
import type { UserRepository } from "../repository/userRepository.js";

export const OWNER_ID = 42;
export const STRANGER_ID = 666;

export function testBot({ users = fakeUserRepository() }: { users?: UserRepository } = {}) {
  const written: string[] = [];
  const logger = createLogger("info", { write: (line) => void written.push(line) });

  const findOrCreateCalls: number[] = [];
  const recordedUsers: UserRepository = {
    findOrCreate(telegramUserId) {
      findOrCreateCalls.push(telegramUserId);
      return users.findOrCreate(telegramUserId);
    },
  };

  const bot = new Bot("123456:fake-token", { botInfo });
  bot.use(createOwnerGuard(OWNER_ID, logger));
  bot.use(createTelegramController(createMessageService(logger, recordedUsers)));

  const calls: { method: string; payload: unknown }[] = [];
  bot.api.config.use(async (_prev, method, payload) => {
    calls.push({ method, payload });
    return { ok: true, result: true } as never;
  });

  return { bot, calls, findOrCreateCalls, logLines: () => written.map((line) => JSON.parse(line)) };
}

export function textMessage(fromId: number, text: string): Update {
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

function fakeUserRepository(): UserRepository {
  return {
    async findOrCreate(telegramUserId) {
      return { id: 1, telegramUserId, createdAt: new Date(), updatedAt: new Date() };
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
