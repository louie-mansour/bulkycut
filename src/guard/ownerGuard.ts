import type { Context, MiddlewareFn } from "grammy";
import type { Logger } from "../logger/logger.js";

// Mounted before every controller: an update from anyone but the owner stops here,
// gets no reply, and is logged with the sender's ID (FR-4).
export function createOwnerGuard(ownerTelegramId: number, logger: Logger): MiddlewareFn<Context> {
  return async (ctx, next) => {
    if (ctx.from?.id === ownerTelegramId) return next();
    logger.warn(
      { userId: ctx.from?.id, username: ctx.from?.username, chatId: ctx.chat?.id },
      "Ignored update from a non-owner",
    );
  };
}
