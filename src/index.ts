import { createDb } from "./db/client.js";
import { createMessageService } from "./service/messageService.js";
import { createBot } from "./controller/telegramController.js";
import { Bot, type Context } from "grammy";


// Minimal env reads; M0.2 replaces these with a Zod-validated config.
function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    console.error(`Missing environment variable ${name} (see .env.example)`);
    process.exit(1);
  }
  return value;
}

const databaseUrl = requireEnv("DATABASE_URL");
const botToken = requireEnv("TELEGRAM_BOT_TOKEN");

const { sql } = createDb(databaseUrl);
await sql`select 1`;
console.log("Connected to Postgres");

const bot = createBot(botToken, createMessageService());

async function shutdown(signal: string) {
  console.log(`${signal} received, shutting down`);
  await bot.stop();
  await sql.end();
  process.exit(0);
}
process.once("SIGINT", () => void shutdown("SIGINT"));
process.once("SIGTERM", () => void shutdown("SIGTERM"));

// Long polling (PRD §6.1). Webhook mode arrives in M5.1.
await bot.start({
  drop_pending_updates: false,
  onStart: (me) => console.log(`Bot @${me.username} connected over long polling`),
});