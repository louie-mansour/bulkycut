import type { Reply } from "../service/messageService.js";
import { renderAnswerReply } from "./answerReply.js";
import { renderCorrectionReply } from "./correctionReply.js";
import { renderFoodLogReply } from "./foodLogReply.js";
import { renderProfileReply, renderSetupStartedReply } from "./setupReply.js";
import { escapeHtml } from "./telegramHtml.js";
import { renderWeighInReply } from "./weighInReply.js";

// Renders a reply in Telegram HTML, to be sent with `parse_mode: "HTML"`.
export function renderReply(reply: Reply): string {
  switch (reply.type) {
    case "foodLogged":
      return withTranscript(reply.transcript, renderFoodLogReply(reply));
    case "entriesCorrected":
      return withTranscript(reply.transcript, renderCorrectionReply(reply));
    case "weighInLogged":
      return withTranscript(reply.transcript, renderWeighInReply(reply));
    case "questionAnswered":
      return withTranscript(reply.transcript, renderAnswerReply(reply));
    case "setupStarted":
      return renderSetupStartedReply(reply.profile, reply.question);
    case "profileUpdated":
      return withTranscript(reply.transcript, renderProfileReply(reply));
    case "agentText":
      return withTranscript(reply.transcript, escapeHtml(reply.text));
    case "agentFailed":
      return withTranscript(reply.transcript, "⚠️ I couldn't process that, and nothing was logged. Please send it again.");
    case "voiceNoteTooLong":
      return `That recording is ${reply.durationSeconds} s long. Please keep recordings under ${reply.maxVoiceNoteSeconds} s.`;
    case "emptyVoiceNote":
      return "🎤 I couldn't hear anything in that recording.";
    case "transcriptionFailed":
      return "⚠️ I couldn't transcribe that recording, and nothing was logged. Please send it again, or type it instead.";
  }
}

function withTranscript(transcript: string | undefined, body: string): string {
  if (transcript === undefined) return body;
  return `🎤 "${escapeHtml(transcript)}"\n\n${body}`;
}
