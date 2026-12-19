import type { Logger } from "../logger/logger.js";
import type { UserRepository } from "../repository/userRepository.js";

export type MessageService = {
  handleIncomingMessage(message: IncomingMessage): Promise<string>;
};

export type IncomingMessage = {
  telegramUserId: number;
  text: string | undefined;
};

export function createMessageService(logger: Logger, users: UserRepository): MessageService {
  return {
    async handleIncomingMessage(message) {
      logger.info({ textLength: message.text?.length }, "Incoming message");
      await users.findOrCreate(message.telegramUserId);
      // Placeholder until M0.4 replaces it with `pong · message #N stored`.
      return "👋 bulky-cut dev bot is running";
    },
  };
}
