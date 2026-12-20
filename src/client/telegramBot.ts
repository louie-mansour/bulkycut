import { Bot, type BotConfig, type Context } from "grammy";
import type { Config } from "../config/config.js";
import { createOwnerGuard } from "../guard/ownerGuard.js";
import { createTelegramController } from "../controller/messageController.js";
import { withLogContext, type Logger } from "../logger/logger.js";
import type { IncomingMessageRepository } from "../repository/incomingMessageRepository.js";
import type { UserRepository } from "../repository/userRepository.js";
import { createMessageService } from "../service/messageService.js";

export type BotDependencies = {
  logger: Logger;
  users: UserRepository;
  incomingMessages: IncomingMessageRepository;
};

export function createBot(
  config: Pick<Config, "telegramBotToken" | "ownerTelegramId">,
  { logger, users, incomingMessages }: BotDependencies,
  botConfig?: BotConfig<Context>,
): Bot {
  const messageService = createMessageService({ logger, users, incomingMessages });

  const bot = new Bot(config.telegramBotToken, botConfig);

  bot.use((ctx, next) =>
    withLogContext({ updateId: ctx.update.update_id, userId: ctx.from?.id }, next),
  );

  // Inside the log context, so ignored attempts carry the update ID.
  bot.use(createOwnerGuard(config.ownerTelegramId, logger));

  bot.use(createTelegramController(messageService));

  bot.catch((err) => {
    // Runs outside the withLogContext scope, so the context fields must be added by hand.
    logger.error(
      { err: err.error, updateId: err.ctx.update.update_id, userId: err.ctx.from?.id },
      "Error while handling update",
    );
  });

  return bot;
}
