import { Bot, type BotConfig, type Context, type Middleware } from "grammy";
import type { Config } from "../../config/config.js";
import { createOwnerGuard } from "../../guard/ownerGuard.js";
import { withLogContext, type Logger } from "../../logger/logger.js";

export type BotDependencies = {
  logger: Logger;
  controller: Middleware<Context>;
};

export function createBot(
  config: Pick<Config, "telegramBotToken" | "ownerTelegramId">,
  { logger, controller }: BotDependencies,
  botConfig?: BotConfig<Context>,
): Bot {
  const bot = new Bot(config.telegramBotToken, botConfig);

  bot.use((ctx, next) =>
    withLogContext({ updateId: ctx.update.update_id, userId: ctx.from?.id }, next),
  );

  bot.use(createOwnerGuard(config.ownerTelegramId, logger));

  bot.use(controller);

  bot.catch(async (err) => {
    // Runs outside the withLogContext scope, so the context fields must be added by hand.
    const logContext = { updateId: err.ctx.update.update_id, userId: err.ctx.from?.id };
    logger.error({ ...logContext, err: err.error }, "Error while handling update");

    if (err.ctx.from?.id !== config.ownerTelegramId) return;
    // Long polling has already moved past this update, so Telegram won't resend it: the owner has to.
    try {
      await err.ctx.reply("Something went wrong handling that message. Please send it again.");
    } catch (replyErr) {
      // A throw from here escapes grammY's polling loop and stops the bot.
      logger.error({ ...logContext, err: replyErr }, "Could not send the error reply");
    }
  });

  return bot;
}
