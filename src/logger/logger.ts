import { AsyncLocalStorage } from "node:async_hooks";
import { pino, type DestinationStream, type Logger } from "pino";
import type { Config } from "../config/config.js";

export type { Logger };

export function createLogger(level: Config["logLevel"], destination?: DestinationStream): Logger {
  const options = {
    level,
    // Railway documents level names only, not pino's default numbers.
    formatters: { level: (label: string) => ({ level: label }) },
    redact: [
      "telegramBotToken",
      "databaseUrl",
      "groqApiKey",
      "anthropicApiKey",
      "*.telegramBotToken",
      "*.databaseUrl",
      "*.groqApiKey",
      "*.anthropicApiKey",
    ],
    // Must return a fresh object: pino merges each call's fields into whatever mixin returns,
    // so returning the store itself would leak them into every later log line.
    mixin: () => ({ ...logContext.getStore() }),
  };
  return destination ? pino(options, destination) : pino(options);
}

export function withLogContext<T>(fields: Record<string, unknown>, fn: () => T): T {
  return logContext.run({ ...logContext.getStore(), ...fields }, fn);
}

const logContext = new AsyncLocalStorage<Record<string, unknown>>();
