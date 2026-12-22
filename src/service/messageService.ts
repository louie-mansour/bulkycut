import type { LlmClient } from "../client/anthropic/anthropicLlmClient.js";
import type { Audio, Transcriber } from "../client/groq/groqTranscriber.js";
import type { Logger } from "../logger/logger.js";
import { logDateOf } from "../model/logDate.js";
import { scaleToPortion } from "../model/nutrition.js";
import type { FoodEntryRepository, NewFoodEntryRecord } from "../repository/foodEntryRepository.js";
import type { Transaction } from "../repository/transaction.js";
import { runAgent, type AgentFoodEntry } from "./agent.js";
import { renderFoodLogReply } from "./foodLogReply.js";
import { escapeHtml } from "./telegramHtml.js";

export type MessageService = {
  // Replies are Telegram HTML.
  handleIncomingMessage(message: IncomingMessage): Promise<string | undefined>;
};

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
  transaction: Transaction;
  transcriber: Transcriber;
  llm: LlmClient;
  maxVoiceNoteSeconds: number;
  defaultTimeZone: string;
};

export function createMessageService({
  logger,
  transaction,
  transcriber,
  llm,
  maxVoiceNoteSeconds,
  defaultTimeZone,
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

      // The incoming_messages row commits only with its entries. If handling fails, the row rolls back too,
      // so a resend is processed instead of skipped as already received.
      return await transaction(async ({ users, incomingMessages, foodEntries }) => {
        const user = await users.findOrCreate(message.telegramUserId);

        const stored = await incomingMessages.create({
          userId: user.id,
          telegramUpdateId: message.telegramUpdateId,
          telegramMessageId: message.telegramMessageId,
        });
        if (!stored) {
          logger.warn(
            { telegramUpdateId: message.telegramUpdateId, telegramMessageId: message.telegramMessageId },
            "Skipped a message that was already received",
          );
          return undefined;
        }

        const context: FoodMessageContext = {
          userId: user.id,
          incomingMessageId: stored.id,
          sentAt: message.sentAt,
          today: logDateOf(message.sentAt, defaultTimeZone),
        };

        if (input.type === "text") return await replyToFoodMessage(foodEntries, context, input.text);

        const { voiceNote } = input;
        if (voiceNote.durationSeconds > maxVoiceNoteSeconds) {
          const { durationSeconds } = voiceNote;
          logger.warn({ voiceNoteSeconds: durationSeconds, maxVoiceNoteSeconds }, "Skipped an over-long voice note");
          return `That voice note is ${durationSeconds} s long. Please keep voice notes under ${maxVoiceNoteSeconds} s.`;
        }

        const transcript = await transcribeVoiceNote(voiceNote);
        if (transcript === "") return "🎤 I couldn't hear anything in that voice note.";

        const reply = await replyToFoodMessage(foodEntries, context, transcript);
        return `🎤 "${escapeHtml(transcript)}"\n\n${reply}`;
      });
    },
  };

  async function replyToFoodMessage(
    foodEntries: FoodEntryRepository,
    context: FoodMessageContext,
    text: string,
  ): Promise<string> {
    const agentResponse = await runAgent(llm, {
      message: text,
      sentAt: context.sentAt,
      timeZone: defaultTimeZone,
      today: context.today,
    });
    if (agentResponse.foodEntries.length === 0) return escapeHtml(agentResponse.text);

    const logged = await foodEntries.create(
      agentResponse.foodEntries.map((entry) => newFoodEntryRecord(entry, context)),
    );
    logger.info({ entryCount: logged.length }, "Logged food entries");

    const touchedDays = [...new Set(logged.map((entry) => entry.logDate))];
    const dayEntries = await foodEntries.findByLogDates(context.userId, touchedDays);
    return renderFoodLogReply({ logged, dayEntries, today: context.today, agentText: agentResponse.text });
  }

  async function transcribeVoiceNote(voiceNote: VoiceNote): Promise<string> {
    const startedAt = performance.now();
    const transcript = await transcriber.transcribe(await voiceNote.download());
    logger.info(
      {
        voiceNoteSeconds: voiceNote.durationSeconds,
        latencyMs: Math.round(performance.now() - startedAt),
        transcriptLength: transcript.length,
      },
      "Transcribed a voice note",
    );
    return transcript;
  }
}

type FoodMessageContext = {
  userId: number;
  incomingMessageId: number;
  sentAt: Date;
  today: string;
};

function newFoodEntryRecord(entry: AgentFoodEntry, context: FoodMessageContext): NewFoodEntryRecord {
  return {
    userId: context.userId,
    incomingMessageId: context.incomingMessageId,
    logDate: entry.logDate ?? context.today,
    eatenAt: context.sentAt,
    mealType: entry.mealType,
    foodName: entry.foodName,
    quantity: entry.quantity,
    unit: entry.unit,
    grams: entry.grams,
    gramsSource: entry.gramsStated ? "stated" : "llm_estimate",
    caloriesPer100g: entry.per100g.calories,
    proteinPer100g: entry.per100g.proteinG,
    carbsPer100g: entry.per100g.carbsG,
    fatPer100g: entry.per100g.fatG,
    alcoholPer100g: entry.per100g.alcoholG,
    ...scaleToPortion(entry.per100g, entry.grams),
    assumptions: entry.assumption ?? null,
  };
}
