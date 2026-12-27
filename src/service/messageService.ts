import { LlmError, type LlmClient } from "../client/anthropic/anthropicLlmClient.js";
import { TranscriptionError, type Audio, type Transcriber } from "../client/groq/groqTranscriber.js";
import type { Logger } from "../logger/logger.js";
import { timeStage } from "../logger/messageTrace.js";
import type { FoodEntry } from "../model/foodEntry.js";
import { logDateOf } from "../model/logDate.js";
import { scaleToPortion, type Nutrition } from "../model/nutrition.js";
import type { FoodEntryRecord, FoodEntryRepository, NewFoodEntryRecord } from "../repository/foodEntryRepository.js";
import type { ReplyRecord } from "../repository/incomingMessageRepository.js";
import type { Repositories, Transaction } from "../repository/transaction.js";
import {
  AgentError,
  respondToMessage,
  type AgentRequest,
  type AgentResponse,
  type Exchange,
  type ExchangeReply,
} from "./agent.js";

export type MessageService = {
  handleIncomingMessage(message: IncomingMessage): Promise<Reply | undefined>;
};

export type Reply =
  | ({ type: "foodLogged"; transcript?: string } & FoodLog)
  | { type: "agentText"; transcript?: string; text: string }
  | { type: "agentFailed"; transcript?: string }
  | { type: "voiceNoteTooLong"; durationSeconds: number; maxVoiceNoteSeconds: number }
  | { type: "emptyVoiceNote" }
  | { type: "transcriptionFailed" };

export type FoodLog = {
  // The entries this message logged, in the order the agent listed them.
  logged: LoggedEntry[];
  // Every entry on the days `logged` touches, including ones from earlier messages.
  dayEntries: (Nutrition & Pick<LoggedEntry, "logDate">)[];
  today: string;
  agentText: string;
};

export type LoggedEntry = Pick<
  FoodEntryRecord,
  | "logDate"
  | "mealType"
  | "foodName"
  | "quantity"
  | "unit"
  | "grams"
  | "assumptions"
  | "calories"
  | "proteinG"
  | "carbsG"
  | "fatG"
  | "alcoholG"
>;

export type IncomingMessage = {
  telegramUserId: number;
  telegramUpdateId: number;
  telegramMessageId: number;
  // When Telegram received the message, not when it's handled, so a backlog after downtime still lands on the right day.
  sentAt: Date;
  input: UserInput;
};

export type UserInput =
  | { type: "text"; text: string }
  | { type: "voice"; voiceNote: VoiceNote };

export type VoiceNote = {
  durationSeconds: number;
  // Lazy, so a resent or over-long voice note is never downloaded.
  download(): Promise<Audio>;
};

export type MessageServiceDependencies = {
  logger: Logger;
  repositories: Repositories;
  transaction: Transaction;
  transcriber: Transcriber;
  llm: LlmClient;
  maxVoiceNoteSeconds: number;
  defaultTimeZone: string;
  retryLeftOutFoods: boolean;
};

export function createMessageService({
  logger,
  repositories,
  transaction,
  transcriber,
  llm,
  maxVoiceNoteSeconds,
  defaultTimeZone,
  retryLeftOutFoods,
}: MessageServiceDependencies): MessageService {
  return {
    async handleIncomingMessage(message) {
      const { input } = message;
      logger.info(
        input.type === "text"
          ? { inputType: input.type, textLength: input.text.length }
          : { inputType: input.type, voiceNoteSeconds: input.voiceNote.durationSeconds },
        "Incoming message",
      );

      if (input.type === "voice" && input.voiceNote.durationSeconds > maxVoiceNoteSeconds) {
        const { durationSeconds } = input.voiceNote;
        logger.warn({ voiceNoteSeconds: durationSeconds, maxVoiceNoteSeconds }, "Skipped an over-long voice note");
        return { type: "voiceNoteTooLong", durationSeconds, maxVoiceNoteSeconds };
      }

      const user = await repositories.users.findOrCreate(message.telegramUserId);
      // Fast path for handling committed redeliveries of the user's message; the unique insert below handles concurrent duplicates.
      if (await repositories.incomingMessages.find(user.id, message.telegramMessageId)) {
        logSkippedRedelivery(message);
        return undefined;
      }

      const today = logDateOf(message.sentAt, defaultTimeZone);
      // Outside the transaction, so no connection or row lock is held while external services respond.
      // Nothing is written before this succeeds, so a failed attempt leaves no trace and its redelivery is processed.
      const text = input.type === "text" ? input.text : await tryTranscribe(input.voiceNote);
      if (text === undefined) return { type: "transcriptionFailed" };
      // Not stored, so a redelivery is transcribed again.
      if (input.type === "voice" && text === "") return { type: "emptyVoiceNote" };
      const agentResponse = await tryRespond({
        message: text,
        sentAt: message.sentAt,
        timeZone: defaultTimeZone,
        today,
        todayEntries: await repositories.foodEntries.findByLogDates(user.id, [today]),
        recentExchanges: await findRecentExchanges(user.id, message.sentAt),
      });
      if (agentResponse === undefined) {
        return input.type === "voice" ? { type: "agentFailed", transcript: text } : { type: "agentFailed" };
      }

      return await transaction(async ({ incomingMessages, foodEntries }) => {
        const stored = await incomingMessages.create({
          userId: user.id,
          telegramUpdateId: message.telegramUpdateId,
          telegramMessageId: message.telegramMessageId,
          inputType: input.type,
          text,
        });
        // A copy that arrived alongside this one got here first.
        if (!stored) {
          logSkippedRedelivery(message);
          return undefined;
        }

        const context: FoodMessageContext = {
          userId: user.id,
          incomingMessageId: stored.id,
          sentAt: message.sentAt,
          today,
        };
        const saved = await saveFoodEntries(foodEntries, context, agentResponse);
        await incomingMessages.updateReply(stored.id, replyRecordOf(saved));
        return input.type === "voice" ? { ...saved, transcript: text } : saved;
      });
    },
  };

  async function tryTranscribe(voiceNote: VoiceNote): Promise<string | undefined> {
    try {
      return await transcribeVoiceNote(voiceNote);
    } catch (err) {
      if (!(err instanceof TranscriptionError)) throw err;
      logger.error({ err }, "Transcription failed, so nothing was logged");
      return undefined;
    }
  }

  async function tryRespond(request: AgentRequest): Promise<AgentResponse | undefined> {
    try {
      return await respondToMessage(llm, request, logger, { retryLeftOutFoods });
    } catch (err) {
      if (!(err instanceof LlmError || err instanceof AgentError)) throw err;
      logger.error({ err }, "The agent failed, so nothing was logged");
      return undefined;
    }
  }

  async function findRecentExchanges(userId: number, sentAt: Date): Promise<Exchange[]> {
    const since = new Date(sentAt.getTime() - RECENT_EXCHANGES_WINDOW_MS);
    const records = await repositories.incomingMessages.findRecentReplied(userId, since, RECENT_EXCHANGES_LIMIT);
    return records.reverse().map((record) => ({ at: record.createdAt, message: record.text, reply: exchangeReplyOf(record.reply) }));
  }

  async function saveFoodEntries(
    foodEntries: FoodEntryRepository,
    context: FoodMessageContext,
    agentResponse: AgentResponse,
  ): Promise<SavedReply> {
    if (agentResponse.foodEntries.length === 0) return { type: "agentText", text: agentResponse.text };

    const logged = await foodEntries.create(
      agentResponse.foodEntries.map((entry) => newFoodEntryRecord(entry, context)),
    );
    logger.info({ entryCount: logged.length }, "Logged food entries");

    const touchedDays = [...new Set(logged.map((entry) => entry.logDate))];
    const dayEntries = await foodEntries.findByLogDates(context.userId, touchedDays);
    return { type: "foodLogged", logged, dayEntries, today: context.today, agentText: agentResponse.text };
  }

  function logSkippedRedelivery(message: IncomingMessage) {
    logger.warn(
      { telegramUpdateId: message.telegramUpdateId, telegramMessageId: message.telegramMessageId },
      "Skipped a message that was already received",
    );
  }

  async function transcribeVoiceNote(voiceNote: VoiceNote): Promise<string> {
    const audio = await timeStage("download", () => voiceNote.download());
    const transcript = await timeStage("stt", () => transcriber.transcribe(audio));
    logger.info(
      { voiceNoteSeconds: voiceNote.durationSeconds, transcriptLength: transcript.length },
      "Transcribed a voice note",
    );
    return transcript;
  }
}

// Kept short on purpose: more history lets vague references ("same again") resolve to older meals,
// and makes every request bigger (PRD §6 principle 3).
const RECENT_EXCHANGES_LIMIT = 6;
const RECENT_EXCHANGES_WINDOW_MS = 2 * 60 * 60 * 1000;

type FoodMessageContext = {
  userId: number;
  incomingMessageId: number;
  sentAt: Date;
  today: string;
};

type SavedReply = Extract<Reply, { type: "foodLogged" | "agentText" }>;

function replyRecordOf(reply: SavedReply): ReplyRecord {
  if (reply.type === "agentText") return { logged: [], text: reply.text };
  // The entries are whole rows at runtime, so the fields are picked rather than spread into the JSON.
  const logged = reply.logged.map(({ logDate, mealType, foodName, quantity, unit, grams, calories, assumptions }) => ({
    logDate,
    mealType,
    foodName,
    quantity,
    unit,
    grams,
    calories,
    assumptions,
  }));
  return { logged, text: reply.agentText };
}

function exchangeReplyOf(record: ReplyRecord): ExchangeReply {
  return {
    logged: record.logged.map((entry) => ({ ...entry, assumptions: entry.assumptions ?? undefined })),
    text: record.text,
  };
}

function newFoodEntryRecord(entry: FoodEntry, context: FoodMessageContext): NewFoodEntryRecord {
  return {
    userId: context.userId,
    incomingMessageId: context.incomingMessageId,
    logDate: entry.logDate,
    eatenAt: context.sentAt,
    mealType: entry.mealType,
    foodName: entry.foodName,
    quantity: entry.quantity,
    unit: entry.unit,
    grams: entry.grams,
    gramsSource: entry.gramsSource,
    caloriesPer100g: entry.per100g.calories,
    proteinPer100g: entry.per100g.proteinG,
    carbsPer100g: entry.per100g.carbsG,
    fatPer100g: entry.per100g.fatG,
    alcoholPer100g: entry.per100g.alcoholG,
    ...scaleToPortion(entry.per100g, entry.grams),
    assumptions: entry.assumptions ?? null,
  };
}
