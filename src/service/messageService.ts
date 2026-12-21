import type { LlmClient } from "../client/anthropic/anthropicLlmClient.js";
import type { Audio, Transcriber } from "../client/groq/groqTranscriber.js";
import type { Logger } from "../logger/logger.js";
import type { IncomingMessageRepository } from "../repository/incomingMessageRepository.js";
import type { UserRepository } from "../repository/userRepository.js";

export type MessageService = {
  handleIncomingMessage(message: IncomingMessage): Promise<string | undefined>;
};

export type IncomingMessage = {
  telegramUserId: number;
  telegramUpdateId: number;
  telegramMessageId: number;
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
  users: UserRepository;
  incomingMessages: IncomingMessageRepository;
  transcriber: Transcriber;
  llm: LlmClient;
  maxVoiceNoteSeconds: number;
};

export function createMessageService({
  logger,
  users,
  incomingMessages,
  transcriber,
  llm,
  maxVoiceNoteSeconds,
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

      if (input.type === "text") return await llm.complete({ userMessage: input.text });

      const { voiceNote } = input;
      if (voiceNote.durationSeconds > maxVoiceNoteSeconds) {
        const { durationSeconds } = voiceNote;
        logger.warn({ voiceNoteSeconds: durationSeconds, maxVoiceNoteSeconds }, "Skipped an over-long voice note");
        return `That voice note is ${durationSeconds} s long. Please keep voice notes under ${maxVoiceNoteSeconds} s.`;
      }

      const transcript = await transcribeVoiceNote(voiceNote);
      if (transcript === "") return "🎤 I couldn't hear anything in that voice note.";

      const reply = await llm.complete({ userMessage: transcript });
      return `🎤 "${transcript}"\n\n${reply}`;
    },
  };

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
