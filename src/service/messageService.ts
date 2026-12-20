import type { Audio, Transcriber } from "../client/groq/transcriber.js";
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
  text: string | undefined;
  voiceNote: VoiceNote | undefined;
};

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
  maxVoiceNoteSeconds: number;
};

export function createMessageService({
  logger,
  users,
  incomingMessages,
  transcriber,
  maxVoiceNoteSeconds,
}: MessageServiceDependencies): MessageService {
  return {
    async handleIncomingMessage(message) {
      logger.info(
        { textLength: message.text?.length, voiceNoteSeconds: message.voiceNote?.durationSeconds },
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

      if (message.voiceNote) return transcribeVoiceNote(message.voiceNote);
      return `pong · message #${stored.id} stored`;
    },
  };

  async function transcribeVoiceNote(voiceNote: VoiceNote): Promise<string> {
    if (voiceNote.durationSeconds > maxVoiceNoteSeconds) {
      const { durationSeconds } = voiceNote;
      logger.warn({ voiceNoteSeconds: durationSeconds, maxVoiceNoteSeconds }, "Skipped an over-long voice note");
      return `That voice note is ${durationSeconds} s long. Please keep voice notes under ${maxVoiceNoteSeconds} s.`;
    }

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

    if (transcript === "") return "🎤 I couldn't hear anything in that voice note.";
    return `🎤 "${transcript}"`;
  }
}
