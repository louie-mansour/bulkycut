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
};

export type MessageServiceDependencies = {
  logger: Logger;
  users: UserRepository;
  incomingMessages: IncomingMessageRepository;
};

export function createMessageService({ logger, users, incomingMessages }: MessageServiceDependencies): MessageService {
  return {
    async handleIncomingMessage(message) {
      logger.info({ textLength: message.text?.length }, "Incoming message");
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

      return `pong · message #${stored.id} stored`;
    },
  };
}
