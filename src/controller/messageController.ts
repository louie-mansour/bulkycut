import { Composer, type Context } from "grammy";
import type { MessageService } from "../service/messageService.js";

export function createTelegramController(messages: MessageService): Composer<Context> {
  const router = new Composer<Context>();

  router.on("message", async (ctx) => {
    const response = await messages.handleIncomingMessage({
      telegramUserId: ctx.from.id,
      telegramUpdateId: ctx.update.update_id,
      telegramMessageId: ctx.message.message_id,
      text: ctx.message.text,
    });
    // No response means Telegram resent a message that was already received, so it gets no second reply.
    if (response !== undefined) await ctx.reply(response);
  });

  return router;
}
