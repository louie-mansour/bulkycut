import type { BotFullInfo, Update } from "grammy/types";
import { createBot } from "../client/telegramBot.js";
import { createTelegramController } from "../controller/messageController.js";
import { createLogger } from "../logger/logger.js";
import type { IncomingMessageRecord, IncomingMessageRepository } from "../repository/incomingMessageRepository.js";
import type { UserRepository } from "../repository/userRepository.js";
import { createMessageService } from "../service/messageService.js";

export const OWNER_ID = 42;
export const STRANGER_ID = 666;

export function testBot({
  users = fakeUserRepository(),
  incomingMessages = fakeIncomingMessageRepository(),
}: { users?: UserRepository; incomingMessages?: IncomingMessageRepository } = {}) {
  const written: string[] = [];
  const logger = createLogger("info", { write: (line) => void written.push(line) });

  const findOrCreateCalls: number[] = [];
  const recordedUsers: UserRepository = {
    findOrCreate(telegramUserId) {
      findOrCreateCalls.push(telegramUserId);
      return users.findOrCreate(telegramUserId);
    },
  };

  const messageService = createMessageService({ logger, users: recordedUsers, incomingMessages });
  const bot = createBot(
    { telegramBotToken: "123456:fake-token", ownerTelegramId: OWNER_ID },
    { logger, controller: createTelegramController(messageService) },
    { botInfo },
  );

  const calls: { method: string; payload: unknown }[] = [];
  bot.api.config.use(async (_prev, method, payload) => {
    calls.push({ method, payload });
    return { ok: true, result: true } as never;
  });

  return { bot, calls, findOrCreateCalls, logLines: () => written.map((line) => JSON.parse(line)) };
}

export function textMessage(
  fromId: number,
  text: string,
  { updateId = 1, messageId = updateId }: { updateId?: number; messageId?: number } = {},
): Update {
  return {
    update_id: updateId,
    message: {
      message_id: messageId,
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

// Mirrors the unique (user_id, telegram_message_id) constraint, so dedupe works without Postgres.
function fakeIncomingMessageRepository(): IncomingMessageRepository {
  const records: IncomingMessageRecord[] = [];
  return {
    async create(values) {
      const isStored = records.some(
        (record) => record.userId === values.userId && record.telegramMessageId === values.telegramMessageId,
      );
      if (isStored) return undefined;
      const record = { id: records.length + 1, createdAt: new Date(), ...values };
      records.push(record);
      return record;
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
