import { describe, expect, it } from "vitest";
import { renderReply } from "./renderReply.js";

describe("renderReply", () => {
  it("HTML-escapes the agent's text", () => {
    expect(renderReply({ type: "agentText", text: "How much did you have? <½ cup?>" })).toBe(
      "How much did you have? &lt;½ cup?&gt;",
    );
  });

  it("puts the transcript, HTML-escaped, before the agent's text", () => {
    expect(renderReply({ type: "agentText", transcript: "two slices of <toast>", text: "Which bread?" })).toBe(
      '🎤 "two slices of &lt;toast&gt;"\n\nWhich bread?',
    );
  });

  it("shows a weigh-in in lb and kg, after the transcript", () => {
    expect(
      renderReply({
        type: "weighInLogged",
        transcript: "182.4 this morning",
        weightLb: 182.4,
        trend: undefined,
        targetRatePctPerWeek: undefined,
        agentText: "",
      }),
    ).toBe('🎤 "182.4 this morning"\n\n⚖️ 182.4 lb (82.7 kg)');
  });

  it("puts the agent's text, HTML-escaped, after a weigh-in", () => {
    expect(
      renderReply({
        type: "weighInLogged",
        weightLb: 180,
        trend: undefined,
        targetRatePctPerWeek: undefined,
        agentText: "<ok>",
      }),
    ).toBe("⚖️ 180 lb (81.6 kg)\n\n&lt;ok&gt;");
  });

  it("puts the transcript before the food log", () => {
    const reply = renderReply({
      type: "foodLogged",
      transcript: "a cup of rice",
      logged: [
        {
          logDate: "2026-12-21",
          mealType: "dinner",
          foodName: "Rice",
          quantity: 1,
          unit: "cup",
          grams: 158,
          assumptions: undefined,
          calories: 205,
          proteinG: 4,
          carbsG: 45,
          fatG: 0,
          alcoholG: 0,
        },
      ],
      touchedDays: ["2026-12-21"],
      dayEntries: [],
      dayTargets: [],
      today: "2026-12-21",
      agentText: "",
    });
    expect(reply.startsWith('🎤 "a cup of rice"\n\n<b>🍽️ Dinner</b>\n')).toBe(true);
  });

  it("says nothing was logged when the agent failed", () => {
    expect(renderReply({ type: "agentFailed" })).toBe(
      "⚠️ I couldn't process that, and nothing was logged. Please send it again.",
    );
  });

  it("puts the transcript before the agent-failure message", () => {
    expect(renderReply({ type: "agentFailed", transcript: "two eggs" })).toBe(
      renderReply({
        type: "agentText",
        transcript: "two eggs",
        text: "⚠️ I couldn't process that, and nothing was logged. Please send it again.",
      }),
    );
  });

  it("asks for a shorter voice note", () => {
    expect(renderReply({ type: "voiceNoteTooLong", durationSeconds: 61, maxVoiceNoteSeconds: 60 })).toBe(
      "That recording is 61 s long. Please keep recordings under 60 s.",
    );
  });

  it("says when a voice note had no speech", () => {
    expect(renderReply({ type: "emptyVoiceNote" })).toBe("🎤 I couldn't hear anything in that recording.");
  });

  it("suggests typing when transcription failed", () => {
    expect(renderReply({ type: "transcriptionFailed" })).toBe(
      "⚠️ I couldn't transcribe that recording, and nothing was logged. Please send it again, or type it instead.",
    );
  });
});
