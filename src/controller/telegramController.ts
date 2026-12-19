import { Bot, type Context } from "grammy";
import type { MessageService } from "../service/messageService.js";

export async function receiveTelegramMessage(
  ctx: Context,
  messages: MessageService,
): Promise<void> {
  const reply = await messages.handleIncomingMessage({
    userId: ctx.from?.id,
    text: ctx.message?.text,
  });
  await ctx.reply(reply);
}


export function createBot(token: string, messages: MessageService): Bot {
  const bot = new Bot(token);

  bot.on("message", (ctx) => receiveTelegramMessage(ctx, messages));

  bot.catch((err) => {
    console.error(`Error while handling update ${err.ctx.update.update_id}:`, err.error);
  });

  return bot;
}