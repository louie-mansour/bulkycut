import { pino, type Logger } from "pino";
import type { Config } from "./config.js";

export type { Logger };

export function createLogger(level: Config["logLevel"]): Logger {
  return pino({
    level,
    redact: ["telegramBotToken", "databaseUrl", "*.telegramBotToken", "*.databaseUrl"],
  });
}
