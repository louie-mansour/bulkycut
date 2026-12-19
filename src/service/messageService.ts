import type { Logger } from "../logger.js";

export type MessageService = {
  handleIncomingMessage(message: IncomingMessage): Promise<string>;
};

export type IncomingMessage = {
  userId: number | undefined;
  text: string | undefined;
};

export function createMessageService(logger: Logger): MessageService {
  return {
    async handleIncomingMessage(message) {
      logger.info(
        { userId: message.userId, textLength: message.text?.length },
        "Incoming message",
      );
      // Placeholder until M0.4 replaces it with `pong · message #N stored`.
      return "👋 bulky-cut dev bot is running";
    },
  };
}
