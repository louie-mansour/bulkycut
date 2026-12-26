import type { Reply } from "../service/messageService.js";
import { renderFoodLogReply } from "./foodLogReply.js";
import { escapeHtml } from "./telegramHtml.js";

// Renders a reply in Telegram HTML, to be sent with `parse_mode: "HTML"`.
export function renderReply(reply: Reply): string {
  switch (reply.type) {
    case "foodLogged":
      return withTranscript(reply.transcript, renderFoodLogReply(reply));
    case "agentText":
      return withTranscript(reply.transcript, escapeHtml(reply.text));
    case "agentFailed":
      return withTranscript(reply.transcript, "⚠️ I couldn't process that, and nothing was logged. Please send it again.");
    case "voiceNoteTooLong":
      return `That voice note is ${reply.durationSeconds} s long. Please keep voice notes under ${reply.maxVoiceNoteSeconds} s.`;
    case "emptyVoiceNote":
      return "🎤 I couldn't hear anything in that voice note.";
  }
}

function withTranscript(transcript: string | undefined, body: string): string {
  if (transcript === undefined) return body;
  return `🎤 "${escapeHtml(transcript)}"\n\n${body}`;
}
