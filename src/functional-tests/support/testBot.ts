import type { BotFullInfo, Update } from "grammy/types";
import { createBot } from "../../client/telegram/telegramBot.js";
import type { TelegramFileClient } from "../../client/telegram/telegramFiles.js";
import type { LlmClient, LlmRequest, LlmResponse } from "../../client/anthropic/anthropicLlmClient.js";
import type { Audio, Transcriber } from "../../client/groq/groqTranscriber.js";
import { createTelegramController } from "../../controller/messageController.js";
import { createLogger } from "../../logger/logger.js";
import type { Db } from "../../db/client.js";
import { createRepositories, createTransaction } from "../../repository/transaction.js";
import { createMessageService } from "../../service/messageService.js";
import type {
  DatedTargets,
  FoodEntryRepository,
  IncomingMessageRepository,
  NewMessage,
  RepliedMessage,
  Repositories,
  StoredFoodEntry,
  StoredMessage,
  TargetsRepository,
  UserProfile,
  UserRepository,
  WeighIn,
  WeighInRepository,
} from "../../service/repositories.js";

export const OWNER_ID = 42;
export const STRANGER_ID = 666;

export const VOICE_FILE_PATH = "voice/file_1.oga";
export const AUDIO_FILE_PATH = "music/file_2.m4a";

// Pass `db` to run against Postgres; otherwise in-memory repositories stand in, without rollback.
export function testBot({
  db,
  users = fakeUserRepository(),
  incomingMessages = fakeIncomingMessageRepository(),
  foodEntries = fakeFoodEntryRepository(),
  transcript = "two slices of toast",
  transcriptionError,
  llmResponse = { text: "Hi! Tell me what you ate.", toolCalls: [] },
  llm,
  audioFilePath = AUDIO_FILE_PATH,
}: {
  db?: Db;
  users?: UserRepository;
  incomingMessages?: IncomingMessageRepository;
  foodEntries?: FoodEntryRepository;
  transcript?: string;
  transcriptionError?: Error;
  llmResponse?: LlmResponse;
  llm?: LlmClient;
  audioFilePath?: string;
} = {}) {
  const written: string[] = [];
  const logger = createLogger("info", { write: (line) => void written.push(line) });

  const findOrCreateCalls: number[] = [];
  const recordedUsers: UserRepository = {
    findOrCreate(telegramUserId) {
      findOrCreateCalls.push(telegramUserId);
      return users.findOrCreate(telegramUserId);
    },
    updateProfile: (id, changes) => users.updateProfile(id, changes),
  };

  const transcribed: Audio[] = [];
  const transcriber: Transcriber = {
    async transcribe(audio) {
      transcribed.push(audio);
      if (transcriptionError) throw transcriptionError;
      return transcript;
    },
  };

  const completed: LlmRequest[] = [];
  const recordedLlm: LlmClient = {
    async complete(request) {
      completed.push(request);
      return llm ? llm.complete(request) : llmResponse;
    },
  };

  const downloadedPaths: string[] = [];
  const files: TelegramFileClient = {
    async download(filePath) {
      downloadedPaths.push(filePath);
      return new Blob(["OggS fake opus"]);
    },
  };

  const fakeRepositories: Repositories = {
    users: recordedUsers,
    incomingMessages,
    foodEntries,
    weighIns: fakeWeighInRepository(),
    targets: fakeTargetsRepository(),
  };
  const messageService = createMessageService({
    logger,
    repositories: db ? createRepositories(db) : fakeRepositories,
    transaction: db ? createTransaction(db) : (work) => work(fakeRepositories),
    transcriber,
    llm: recordedLlm,
      maxVoiceNoteSeconds: 120,
    defaultTimeZone: "UTC",
    retryLeftOutFoods: true,
  });
  const bot = createBot(
    { telegramBotToken: "123456:fake-token", ownerTelegramId: OWNER_ID },
    { logger, controller: createTelegramController(messageService, files, logger) },
    { botInfo },
  );

  // Chat actions are kept apart, so tests about replies don't depend on the typing indicator's timing.
  const calls: { method: string; payload: unknown }[] = [];
  const chatActions: unknown[] = [];
  bot.api.config.use(async (_prev, method, payload) => {
    if (method === "sendChatAction") {
      chatActions.push(payload);
      return { ok: true, result: true } as never;
    }
    calls.push({ method, payload });
    if (method === "getFile") {
      const { file_id } = payload as { file_id: string };
      const file_path = file_id === AUDIO_FILE_ID ? audioFilePath : VOICE_FILE_PATH;
      return { ok: true, result: { file_id, file_unique_id: file_id, file_path } } as never;
    }
    return { ok: true, result: true } as never;
  });

  return {
    bot,
    calls,
    chatActions,
    findOrCreateCalls,
    transcribed,
    completed,
    downloadedPaths,
    logLines: () => written.map((line) => JSON.parse(line)),
  };
}

export function textMessage(
  fromId: number,
  text: string,
  {
    updateId = 1,
    messageId = updateId,
    sentAt = new Date(0),
  }: { updateId?: number; messageId?: number; sentAt?: Date } = {},
): Update {
  return {
    update_id: updateId,
    message: {
      message_id: messageId,
      date: sentAt.getTime() / 1000,
      chat: { id: fromId, type: "private", first_name: "u" },
      from: { id: fromId, is_bot: false, first_name: "u" },
      text,
    },
  };
}

export function startCommand(fromId: number, { updateId = 1 }: { updateId?: number } = {}): Update {
  const update = textMessage(fromId, "/start", { updateId });
  // Telegram marks commands with an entity, which is what grammY matches on.
  update.message!.entities = [{ type: "bot_command", offset: 0, length: "/start".length }];
  return update;
}

export function stickerMessage(fromId: number, { updateId = 1 }: { updateId?: number } = {}): Update {
  return {
    update_id: updateId,
    message: {
      message_id: updateId,
      date: 0,
      chat: { id: fromId, type: "private", first_name: "u" },
      from: { id: fromId, is_bot: false, first_name: "u" },
      sticker: {
        file_id: "sticker-file-id",
        file_unique_id: "sticker-unique-id",
        type: "regular",
        width: 512,
        height: 512,
        is_animated: false,
        is_video: false,
      },
    },
  };
}

export function voiceMessage(
  fromId: number,
  {
    updateId = 1,
    messageId = updateId,
    durationSeconds = 5,
  }: { updateId?: number; messageId?: number; durationSeconds?: number } = {},
): Update {
  return {
    update_id: updateId,
    message: {
      message_id: messageId,
      date: 0,
      chat: { id: fromId, type: "private", first_name: "u" },
      from: { id: fromId, is_bot: false, first_name: "u" },
      voice: {
        file_id: "voice-file-id",
        file_unique_id: "voice-unique-id",
        duration: durationSeconds,
        mime_type: "audio/ogg",
      },
    },
  };
}

export function audioMessage(
  fromId: number,
  { updateId = 1, durationSeconds = 5 }: { updateId?: number; durationSeconds?: number } = {},
): Update {
  return {
    update_id: updateId,
    message: {
      message_id: updateId,
      date: 0,
      chat: { id: fromId, type: "private", first_name: "u" },
      from: { id: fromId, is_bot: false, first_name: "u" },
      audio: {
        file_id: AUDIO_FILE_ID,
        file_unique_id: "audio-unique-id",
        duration: durationSeconds,
        mime_type: "audio/mp4",
      },
    },
  };
}

const AUDIO_FILE_ID = "audio-file-id";

function fakeUserRepository(): UserRepository {
  let profile: UserProfile = {};
  return {
    async findOrCreate(telegramUserId) {
      return { id: 1, telegramUserId, profile };
    },
    async updateProfile(_id, changes) {
      profile = { ...profile, ...changes };
    },
  };
}

function fakeWeighInRepository(): WeighInRepository {
  let stored: WeighIn[] = [];
  return {
    async upsert(weighIn) {
      stored = [...stored.filter(({ logDate }) => logDate !== weighIn.logDate), weighIn];
    },
    async findLatest() {
      return stored.at(-1);
    },
    async findAll() {
      return stored;
    },
  };
}

function fakeTargetsRepository(): TargetsRepository {
  const stored: DatedTargets[] = [];
  return {
    async create(targets) {
      stored.unshift(targets);
    },
    async findAll() {
      return stored;
    },
  };
}

// Mirrors the unique (user_id, telegram_message_id) constraint, so dedupe works without Postgres.
function fakeIncomingMessageRepository(): IncomingMessageRepository {
  const messages: (StoredMessage & NewMessage)[] = [];
  function find(userId: number, telegramMessageId: number) {
    return messages.find((message) => message.userId === userId && message.telegramMessageId === telegramMessageId);
  }
  return {
    async find(userId, telegramMessageId) {
      return find(userId, telegramMessageId);
    },
    async findRecentReplied(userId, since, limit) {
      return messages
        .filter(
          (message): message is typeof message & RepliedMessage =>
            message.userId === userId && message.createdAt >= since && message.reply !== undefined,
        )
        .reverse()
        .slice(0, limit);
    },
    async create(message) {
      if (find(message.userId, message.telegramMessageId)) return undefined;
      const stored = { id: messages.length + 1, createdAt: new Date(), reply: undefined, ...message };
      messages.push(stored);
      return stored;
    },
    async updateReply(id, reply) {
      const message = messages.find((candidate) => candidate.id === id);
      if (message) message.reply = reply;
    },
  };
}

function fakeFoodEntryRepository(): FoodEntryRepository {
  const storedEntries = new Map<number, StoredFoodEntry>();
  let lastId = 0;
  return {
    async create(entries) {
      const created = entries.map((entry) => ({ ...entry, id: ++lastId }));
      for (const entry of created) storedEntries.set(entry.id, entry);
      return created;
    },
    async find(userId, id) {
      const entry = storedEntries.get(id);
      return entry?.userId === userId ? entry : undefined;
    },
    async findByLogDates(userId, logDates) {
      return [...storedEntries.values()].filter(
        (entry) => entry.userId === userId && logDates.includes(entry.logDate),
      );
    },
    async update(entry) {
      storedEntries.set(entry.id, entry);
    },
    async delete(id) {
      storedEntries.delete(id);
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
