import { createAnthropicLlmClient } from "./client/anthropic/anthropicLlmClient.js";
import { createGroqTranscriber } from "./client/groq/groqTranscriber.js";
import { createBot } from "./client/telegram/telegramBot.js";
import { createTelegramFileClient } from "./client/telegram/telegramFiles.js";
import { createTelegramController } from "./controller/messageController.js";
import { createDb } from "./db/client.js";
import { createRepositories, createTransaction } from "./repository/transaction.js";
import { ConfigError, parseConfig, type Config } from "./config/config.js";
import { createLogger } from "./logger/logger.js";
import { createMessageService } from "./service/messageService.js";

// --- Config ---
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

// --- App ---
const messageService = createMessageService({
  logger,
  repositories: createRepositories(db),
  transaction: createTransaction(db),
  transcriber: createGroqTranscriber({
    apiKey: config.groqApiKey,
    model: config.sttModel,
    language: config.sttLanguage,
  }),
  llm: createAnthropicLlmClient(
    { apiKey: config.anthropicApiKey, model: config.llmModel, effort: config.llmEffort },
    logger,
  ),
  maxVoiceNoteSeconds: config.maxVoiceNoteSeconds,
  defaultTimeZone: config.defaultTimeZone,
  retryLeftOutFoods: config.retryLeftOutFoods,
});
const controller = createTelegramController(messageService, createTelegramFileClient(config.telegramBotToken), logger);
const bot = createBot(config, { logger, controller });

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
