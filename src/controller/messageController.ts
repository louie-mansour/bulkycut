import { Composer, type Context } from "grammy";
import type { TelegramFileClient } from "../client/telegram/telegramFiles.js";
import type { Audio } from "../client/groq/transcriber.js";
import type { MessageService } from "../service/messageService.js";

export function createTelegramController(messages: MessageService, files: TelegramFileClient): Composer<Context> {
  const router = new Composer<Context>();

  router.on("message", async (ctx) => {
    const { voice } = ctx.message;
    const response = await messages.handleIncomingMessage({
      telegramUserId: ctx.from.id,
      telegramUpdateId: ctx.update.update_id,
      telegramMessageId: ctx.message.message_id,
      text: ctx.message.text,
      voiceNote: voice && { durationSeconds: voice.duration, download: () => downloadVoiceNote(ctx, files) },
    });
    // No response means Telegram resent a message that was already received, so it gets no second reply.
    if (response !== undefined) await ctx.reply(response);
  });

  return router;
}

async function downloadVoiceNote(ctx: Context, files: TelegramFileClient): Promise<Audio> {
  const file = await ctx.getFile();
  if (file.file_path === undefined) throw new Error(`Telegram returned no file_path for voice note ${file.file_id}`);
  // Telegram stores voice notes as `.oga`, which Groq's list of accepted extensions omits. The bytes are
  // already Ogg/Opus, so renaming is all the conversion needed.
  return { data: await files.download(file.file_path), fileName: "voice-note.ogg" };
}
