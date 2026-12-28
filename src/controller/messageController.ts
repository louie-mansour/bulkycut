import { extname } from "node:path";
import { Composer, type Context, type Filter } from "grammy";
import type { TelegramFileClient } from "../client/telegram/telegramFiles.js";
import type { Audio } from "../client/groq/groqTranscriber.js";
import type { Logger } from "../logger/logger.js";
import { timeStage, traceMessage } from "../logger/messageTrace.js";
import type { MessageService, UserInput } from "../service/messageService.js";
import { renderReply } from "./renderReply.js";

export function createTelegramController(
  messages: MessageService,
  files: TelegramFileClient,
  logger: Logger,
): Composer<Context> {
  const router = new Composer<Context>();

  router.on("message:text").command("start", (ctx) => tracedHandle(ctx, { type: "start" }));

  router.on("message:text", (ctx) => tracedHandle(ctx, { type: "text", text: ctx.message.text }));

  router.on("message:voice", (ctx) => tracedHandle(ctx, voiceInput(ctx, files, ctx.message.voice.duration)));

  router.on("message:audio", (ctx) => tracedHandle(ctx, voiceInput(ctx, files, ctx.message.audio.duration)));

  router.on("message", (ctx) => ctx.reply(UNSUPPORTED_MESSAGE_REPLY));

  return router;

  function tracedHandle(ctx: Filter<Context, "message">, input: UserInput) {
    const fields = {
      inputType: input.type,
      voiceNoteSeconds: input.type === "voice" ? input.voiceNote.durationSeconds : undefined,
      // Not part of totalMs. Updates are handled one at a time, so this is where a queue shows up. Telegram gives
      // whole seconds, so it can be up to a second too high.
      waitMs: Math.max(0, Date.now() - ctx.message.date * 1000),
    };
    return traceMessage(logger, fields, () => handleMessage(ctx, messages, input));
  }
}

async function handleMessage(
  ctx: Filter<Context, "message">,
  messages: MessageService,
  input: UserInput,
): Promise<string> {
  const stopTyping = showTyping(ctx);
  let response;
  try {
    response = await messages.handleIncomingMessage({
      telegramUserId: ctx.from.id,
      telegramUpdateId: ctx.update.update_id,
      telegramMessageId: ctx.message.message_id,
      sentAt: new Date(ctx.message.date * 1000),
      input,
    });
  } finally {
    stopTyping();
  }
  // No response means Telegram resent a message that was already received, so it gets no second reply.
  if (response === undefined) return "redelivery";
  const html = renderReply(response);
  await timeStage("reply", () => ctx.reply(html, { parse_mode: "HTML" }));
  return response.type;
}

// Telegram shows a chat action for at most 5 s, so it's resent until the reply is ready (PRD NFR-1).
function showTyping(ctx: Context): () => void {
  // The indicator is cosmetic, so failing to send it must not fail the message.
  const sendTyping = () => void ctx.replyWithChatAction("typing").catch(() => {});
  sendTyping();
  const interval = setInterval(sendTyping, TYPING_RESEND_MS);
  return () => clearInterval(interval);
}

function voiceInput(ctx: Context, files: TelegramFileClient, durationSeconds: number): UserInput {
  return { type: "voice", voiceNote: { durationSeconds, download: () => downloadVoiceNote(ctx, files) } };
}

async function downloadVoiceNote(ctx: Context, files: TelegramFileClient): Promise<Audio> {
  const file = await ctx.getFile();
  if (file.file_path === undefined) throw new Error(`Telegram returned no file_path for voice note ${file.file_id}`);
  return { data: await files.download(file.file_path), fileName: `voice-note${groqExtensionOf(file.file_path)}` };
}

// Groq tells the format from the extension, and its list of accepted ones omits `.oga` (Telegram's voice notes)
// and `.opus` (WhatsApp's). Both are already Ogg/Opus, so renaming is all the conversion needed.
function groqExtensionOf(filePath: string): string {
  const extension = extname(filePath).toLowerCase();
  return extension === ".oga" || extension === ".opus" ? ".ogg" : extension;
}

const TYPING_RESEND_MS = 4_500;

const UNSUPPORTED_MESSAGE_REPLY = "I can only read text messages, voice notes and audio files.";
