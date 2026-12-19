export type IncomingMessage = {
  userId: number | undefined;
  text: string | undefined;
};

export type MessageService = {
  handleIncomingMessage(message: IncomingMessage): Promise<string>;
};

export function createMessageService(): MessageService {
  return {
    async handleIncomingMessage(_message) {
      // Placeholder until M0.4 replaces it with `pong · message #N stored`.
      return "👋 bulky-cut dev bot is running";
    },
  };
}
