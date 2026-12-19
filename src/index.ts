import { Bot } from "grammy";
import { createDb } from "./db/client.js";
import { createUserRepository } from "./repository/userRepository.js";
import { createMessageService } from "./service/messageService.js";
import { createTelegramController } from "./controller/telegramController.js";
import { createOwnerGuard } from "./controller/ownerGuard.js";
import { ConfigError, parseConfig, type Config } from "./config/config.js";
import { createLogger, withLogContext } from "./logger/logger.js";

// --- Config ---
// Fail fast (M0.2): a bad env stops the app here, before anything connects.
let config: Config;
try {
  config = parseConfig(process.env);
} catch (err) {
  if (!(err instanceof ConfigError)) throw err;
  // Plain text, not JSON: the logger isn't configured yet, and this is meant to be read by a person.
  console.error(err.message);
  process.exit(1);
}

const logger = createLogger(config.logLevel);

// --- Infrastructure ---
const { db, sql } = createDb(config.databaseUrl);
try {
  await sql`select 1`;
} catch (err) {
  logger.fatal({ err }, "Could not connect to Postgres (is `docker compose up` running? is DATABASE_URL right?)");
  process.exit(1);
}
logger.info("Connected to Postgres");

// --- Services ---
const messageService = createMessageService(logger, createUserRepository(db));

// --- App ---
const bot = new Bot(config.telegramBotToken);

bot.use((ctx, next) =>
  withLogContext({ updateId: ctx.update.update_id, userId: ctx.from?.id }, next),
);

// Inside the log context, so ignored attempts carry the update ID.
bot.use(createOwnerGuard(config.ownerTelegramId, logger));

// Controllers (routes)
bot.use(createTelegramController(messageService));

// Error handler
bot.catch((err) => {
  // Runs outside the withLogContext scope, so the context fields must be added by hand.
  logger.error(
    { err: err.error, updateId: err.ctx.update.update_id, userId: err.ctx.from?.id },
    "Error while handling update",
  );
});

// --- Lifecycle ---
async function shutdown(signal: string) {
  logger.info({ signal }, "Shutting down");
  await bot.stop();
  await sql.end();
  process.exit(0);
}
process.once("SIGINT", () => void shutdown("SIGINT"));
process.once("SIGTERM", () => void shutdown("SIGTERM"));

// Long polling (PRD §6.1). Webhook mode arrives in M5.1.
await bot.start({
  drop_pending_updates: false,
  onStart: (me) => logger.info({ bot: me.username }, "Bot connected over long polling"),
});
