import { Composer, type Context } from "grammy";
import type { MessageService } from "../service/messageService.js";

// Like an Express router: the controller owns its routes and handlers,
// and index.ts mounts it on the bot with `bot.use(...)`.
export function createTelegramController(messages: MessageService): Composer<Context> {
  const router = new Composer<Context>();

  router.on("message", async (ctx) => {
    const response = await messages.handleIncomingMessage({
      telegramUserId: ctx.from.id,
      telegramUpdateId: ctx.update.update_id,
      telegramMessageId: ctx.message.message_id,
      text: ctx.message.text,
    });
    // Returning without replying still acknowledges a repeated update, so Telegram stops resending it.
    if (response !== undefined) await ctx.reply(response);
  });

  return router;
}
