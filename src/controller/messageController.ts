import { Composer, type Context, type Filter } from "grammy";
import type { TelegramFileClient } from "../client/telegram/telegramFiles.js";
import type { Audio } from "../client/groq/groqTranscriber.js";
import type { MessageService, UserInput } from "../service/messageService.js";
import { renderReply } from "./renderReply.js";

export function createTelegramController(messages: MessageService, files: TelegramFileClient): Composer<Context> {
  const router = new Composer<Context>();

  router.on("message:text", (ctx) => handleMessage(ctx, messages, { type: "text", text: ctx.message.text }));

  router.on("message:voice", (ctx) =>
    handleMessage(ctx, messages, {
      type: "voice",
      voiceNote: { durationSeconds: ctx.message.voice.duration, download: () => downloadVoiceNote(ctx, files) },
    }),
  );

  router.on("message", (ctx) => ctx.reply(UNSUPPORTED_MESSAGE_REPLY));

  return router;
}

async function handleMessage(ctx: Filter<Context, "message">, messages: MessageService, input: UserInput) {
  const response = await messages.handleIncomingMessage({
    telegramUserId: ctx.from.id,
    telegramUpdateId: ctx.update.update_id,
    telegramMessageId: ctx.message.message_id,
    sentAt: new Date(ctx.message.date * 1000),
    input,
  });
  // No response means Telegram resent a message that was already received, so it gets no second reply.
  if (response !== undefined) await ctx.reply(renderReply(response), { parse_mode: "HTML" });
}

async function downloadVoiceNote(ctx: Context, files: TelegramFileClient): Promise<Audio> {
  const file = await ctx.getFile();
  if (file.file_path === undefined) throw new Error(`Telegram returned no file_path for voice note ${file.file_id}`);
  // Telegram stores voice notes as `.oga`, which Groq's list of accepted extensions omits. The bytes are
  // already Ogg/Opus, so renaming is all the conversion needed.
  return { data: await files.download(file.file_path), fileName: "voice-note.ogg" };
}

const UNSUPPORTED_MESSAGE_REPLY = "I can only read text messages and voice notes.";
