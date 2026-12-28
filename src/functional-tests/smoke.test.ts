import { describe, expect, it } from "vitest";
import { LlmError } from "../client/anthropic/anthropicLlmClient.js";
import { TranscriptionError } from "../client/groq/groqTranscriber.js";
import type { UserRepository } from "../service/repositories.js";
import {
  AUDIO_FILE_PATH,
  audioMessage,
  OWNER_ID,
  STRANGER_ID,
  stickerMessage,
  testBot,
  textMessage,
  VOICE_FILE_PATH,
  voiceMessage,
} from "./support/testBot.js";

describe("telegram bot", () => {
  it("replies to a text message with Claude's answer", async () => {
    const { bot, calls, completed } = testBot({ llmResponse: { text: "Hi! Tell me what you ate.", toolCalls: [] } });

    await bot.handleUpdate(textMessage(OWNER_ID, "hello"));

    expect(completed).toHaveLength(1);
    expect(completed[0]!.userMessage).toContain("hello");
    expect(calls).toEqual([
      {
        method: "sendMessage",
        payload: { chat_id: OWNER_ID, text: "Hi! Tell me what you ate.", parse_mode: "HTML" },
      },
    ]);
  });

  it("shows the typing indicator as soon as a message arrives, before Claude is called", async () => {
    let chatActionsWhenCalled: unknown[] = [];
    const bot = testBot({
      llm: {
        async complete() {
          chatActionsWhenCalled = [...bot.chatActions];
          return { text: "Hi!", toolCalls: [] };
        },
      },
    });

    await bot.bot.handleUpdate(textMessage(OWNER_ID, "hello"));

    expect(chatActionsWhenCalled).toEqual([{ chat_id: OWNER_ID, action: "typing" }]);
  });

  it("still replies when the typing indicator can't be sent", async () => {
    const { bot, calls } = testBot({ llmResponse: { text: "Hi!", toolCalls: [] } });
    bot.api.config.use(async (prev, method, payload, signal) => {
      if (method === "sendChatAction") throw new Error("telegram is slow");
      return prev(method, payload, signal);
    });

    await bot.handleUpdate(textMessage(OWNER_ID, "hello"));

    expect(calls).toEqual([
      { method: "sendMessage", payload: { chat_id: OWNER_ID, text: "Hi!", parse_mode: "HTML" } },
    ]);
  });

  it("tells the owner nothing was logged when Claude still fails after retries", async () => {
    const { bot, calls, logLines } = testBot({
      llm: {
        async complete() {
          throw new LlmError("Claude request failed: 529 overloaded");
        },
      },
    });

    await bot.handleUpdate(textMessage(OWNER_ID, "two slices of toast"));

    expect(calls).toEqual([
      {
        method: "sendMessage",
        payload: {
          chat_id: OWNER_ID,
          text: "⚠️ I couldn't process that, and nothing was logged. Please send it again.",
          parse_mode: "HTML",
        },
      },
    ]);
    expect(logLines()).toContainEqual(
      expect.objectContaining({ level: "error", msg: "The agent failed, so nothing was logged", updateId: 1 }),
    );
    expect(logLines()).toContainEqual(expect.objectContaining({ msg: "Handled message", outcome: "agentFailed" }));
  });

  it("turns away a message that is neither text nor audio", async () => {
    const { bot, calls, completed, findOrCreateCalls } = testBot();

    await bot.handleUpdate(stickerMessage(OWNER_ID));

    expect(findOrCreateCalls).toEqual([]);
    expect(completed).toEqual([]);
    expect(calls).toEqual([
      {
        method: "sendMessage",
        payload: { chat_id: OWNER_ID, text: "I can only read text messages, voice notes and audio files." },
      },
    ]);
  });

  it("replies to a voice note with its transcript, then Claude's answer to it", async () => {
    const { bot, calls, completed } = testBot({
      transcript: "two slices of toast",
      llmResponse: { text: "Which bread?", toolCalls: [] },
    });

    await bot.handleUpdate(voiceMessage(OWNER_ID));

    expect(completed[0]!.userMessage).toContain("two slices of toast");
    expect(calls).toEqual([
      { method: "getFile", payload: { file_id: "voice-file-id" } },
      {
        method: "sendMessage",
        payload: { chat_id: OWNER_ID, text: '🎤 "two slices of toast"\n\nWhich bread?', parse_mode: "HTML" },
      },
    ]);
  });

  it("suggests typing when a voice note still can't be transcribed after retries", async () => {
    const { bot, calls, completed, logLines } = testBot({
      transcriptionError: new TranscriptionError("Groq transcription failed with 503"),
    });

    await bot.handleUpdate(voiceMessage(OWNER_ID));

    expect(completed).toEqual([]);
    expect(calls.filter(({ method }) => method === "sendMessage")).toEqual([
      {
        method: "sendMessage",
        payload: {
          chat_id: OWNER_ID,
          text: "⚠️ I couldn't transcribe that recording, and nothing was logged. Please send it again, or type it instead.",
          parse_mode: "HTML",
        },
      },
    ]);
    expect(logLines()).toContainEqual(
      expect.objectContaining({ level: "error", msg: "Transcription failed, so nothing was logged", updateId: 1 }),
    );
    expect(logLines()).toContainEqual(
      expect.objectContaining({ msg: "Handled message", outcome: "transcriptionFailed" }),
    );
  });

  it("sends the downloaded voice note to the transcriber as .ogg", async () => {
    const { bot, downloadedPaths, transcribed } = testBot();

    await bot.handleUpdate(voiceMessage(OWNER_ID));

    expect(downloadedPaths).toEqual([VOICE_FILE_PATH]);
    expect(transcribed).toHaveLength(1);
    expect(transcribed[0]!.fileName).toBe("voice-note.ogg");
    expect(await transcribed[0]!.data.text()).toBe("OggS fake opus");
  });

  it("replies to an audio file as it does to a voice note", async () => {
    const { bot, calls, completed } = testBot({
      transcript: "two slices of toast",
      llmResponse: { text: "Which bread?", toolCalls: [] },
    });

    await bot.handleUpdate(audioMessage(OWNER_ID));

    expect(completed[0]!.userMessage).toContain("two slices of toast");
    expect(calls).toEqual([
      { method: "getFile", payload: { file_id: "audio-file-id" } },
      {
        method: "sendMessage",
        payload: { chat_id: OWNER_ID, text: '🎤 "two slices of toast"\n\nWhich bread?', parse_mode: "HTML" },
      },
    ]);
  });

  it.each([
    { audioFilePath: AUDIO_FILE_PATH, fileName: "voice-note.m4a" },
    { audioFilePath: "music/file_3.MP3", fileName: "voice-note.mp3" },
    { audioFilePath: "music/file_4.opus", fileName: "voice-note.ogg" },
  ])("sends the audio file $audioFilePath to the transcriber as $fileName", async ({ audioFilePath, fileName }) => {
    const { bot, downloadedPaths, transcribed } = testBot({ audioFilePath });

    await bot.handleUpdate(audioMessage(OWNER_ID));

    expect(downloadedPaths).toEqual([audioFilePath]);
    expect(transcribed.map((audio) => audio.fileName)).toEqual([fileName]);
  });

  it("declines an over-long audio file without fetching it", async () => {
    const { bot, calls, transcribed } = testBot();

    await bot.handleUpdate(audioMessage(OWNER_ID, { durationSeconds: 121 }));

    expect(calls.map((call) => call.method)).toEqual(["sendMessage"]);
    expect(transcribed).toEqual([]);
  });

  it("neither downloads nor transcribes a resent voice note", async () => {
    const { bot, calls, transcribed } = testBot();

    await bot.handleUpdate(voiceMessage(OWNER_ID, { updateId: 7 }));
    await bot.handleUpdate(voiceMessage(OWNER_ID, { updateId: 7 }));

    expect(calls.filter((call) => call.method === "getFile")).toHaveLength(1);
    expect(transcribed).toHaveLength(1);
  });

  it("declines an over-long voice note without fetching it", async () => {
    const { bot, calls, transcribed } = testBot();

    await bot.handleUpdate(voiceMessage(OWNER_ID, { durationSeconds: 121 }));

    expect(calls).toEqual([
      {
        method: "sendMessage",
        payload: {
          chat_id: OWNER_ID,
          text: "That recording is 121 s long. Please keep recordings under 120 s.",
          parse_mode: "HTML",
        },
      },
    ]);
    expect(transcribed).toEqual([]);
  });

  it("logs a food and replies with its breakdown and today's totals", async () => {
    const { bot, calls } = testBot({
      llmResponse: {
        text: "",
        toolCalls: [
          {
            name: "log_food_entries",
            input: {
              has_profile_details: false,
              has_unanswered_question: false,
              entries: [
                {
                  user_words: "Cottage cheese 2%",
                  food_name: "Cottage cheese 2%",
                  quantity: 200,
                  unit: "g",
                  grams: 200,
                  grams_stated: true,
                  meal_type: "breakfast",
                  log_date: "2026-12-21",
                  calories_per_100g: "81",
                  protein_per_100g: "12",
                  carbs_per_100g: "4.5",
                  fat_per_100g: "2",
                  alcohol_per_100g: "0",
                },
              ],
            },
          },
        ],
      },
    });

    const sentAt = new Date("2026-12-21T08:14:00Z");
    await bot.handleUpdate(textMessage(OWNER_ID, "200 g cottage cheese", { sentAt }));

    expect(calls).toEqual([
      {
        method: "sendMessage",
        payload: {
          chat_id: OWNER_ID,
          text:
            "<b>🍳 Breakfast</b>\n• Cottage cheese 2% · 200 g\n\u00a0\u00a0\u00a0162 kcal · P 24 · C 9 · F 4\n\n" +
            "<b>Today:</b> 162 kcal · P 24 · C 9 · F 4\n\n" +
            "Setup isn't finished: I still need your sex, date of birth, height, current weight, activity level, goal and city. Send /start to continue.",
          parse_mode: "HTML",
        },
      },
    ]);
  });

  it("skips a resent message without replying again", async () => {
    const { bot, calls, logLines } = testBot();

    await bot.handleUpdate(textMessage(OWNER_ID, "hello", { updateId: 7 }));
    await bot.handleUpdate(textMessage(OWNER_ID, "hello", { updateId: 7 }));

    expect(calls).toHaveLength(1);
    expect(logLines()).toContainEqual(
      expect.objectContaining({ msg: "Skipped a message that was already received", updateId: 7 }),
    );
  });

  it("gives a non-owner no reply and stores nothing", async () => {
    const { bot, calls, findOrCreateCalls } = testBot();

    await bot.handleUpdate(textMessage(STRANGER_ID, "hello"));

    expect(calls).toEqual([]);
    expect(findOrCreateCalls).toEqual([]);
  });

  it("logs each ignored attempt with the sender's ID", async () => {
    const { bot, logLines } = testBot();

    await bot.handleUpdate(textMessage(STRANGER_ID, "hello"));
    await bot.handleUpdate(textMessage(STRANGER_ID, "again"));

    const ignored = logLines().filter((line) => line.msg === "Ignored update from a non-owner");
    expect(ignored).toHaveLength(2);
    expect(ignored[0]).toMatchObject({ level: "warn", updateId: 1, userId: STRANGER_ID });
  });

  it("tags every log line with the update and user IDs", async () => {
    const { bot, logLines } = testBot();

    await bot.handleUpdate(textMessage(OWNER_ID, "hello"));

    expect(logLines()).toContainEqual(
      expect.objectContaining({ msg: "Incoming message", updateId: 1, userId: OWNER_ID }),
    );
  });

  it("logs where the time went on a voice note, without what was said", async () => {
    const { bot, logLines } = testBot({ transcript: "two slices of toast" });

    await bot.handleUpdate(voiceMessage(OWNER_ID, { updateId: 9, durationSeconds: 5 }));

    const handled = logLines().filter((line) => line.msg === "Handled message");
    expect(handled).toEqual([
      expect.objectContaining({
        updateId: 9,
        inputType: "voice",
        voiceNoteSeconds: 5,
        outcome: "agentText",
        waitMs: expect.any(Number),
        totalMs: expect.any(Number),
        downloadMs: expect.any(Number),
        sttMs: expect.any(Number),
        agentTurnsMs: [expect.any(Number)],
        replyMs: expect.any(Number),
      }),
    ]);
    expect(JSON.stringify(handled)).not.toContain("toast");
  });

  it("logs a failed update with its IDs and asks the owner to send it again", async () => {
    const { bot, calls, logLines } = testBot({ users: failingUserRepository() });

    // grammY only calls bot.catch's handler from its polling loop; handleUpdate alone rethrows.
    await bot.handleUpdate(textMessage(OWNER_ID, "hello")).catch((err) => bot.errorHandler(err));

    expect(calls).toEqual([
      {
        method: "sendMessage",
        payload: { chat_id: OWNER_ID, text: "Something went wrong handling that message. Please send it again." },
      },
    ]);
    expect(logLines()).toContainEqual(
      expect.objectContaining({
        level: "error",
        msg: "Error while handling update",
        updateId: 1,
        userId: OWNER_ID,
        err: expect.objectContaining({ message: "database is down" }),
      }),
    );
  });

  it("logs a failed error reply instead of throwing, so polling keeps running", async () => {
    const { bot, logLines } = testBot({ users: failingUserRepository() });
    bot.api.config.use(async () => {
      throw new Error("telegram is down");
    });

    await bot.handleUpdate(textMessage(OWNER_ID, "hello")).catch((err) => bot.errorHandler(err));

    expect(logLines()).toContainEqual(
      expect.objectContaining({
        msg: "Could not send the error reply",
        updateId: 1,
        userId: OWNER_ID,
        err: expect.objectContaining({ message: "telegram is down" }),
      }),
    );
  });

  it("ignores an update that has no sender", async () => {
    const { bot, calls, logLines } = testBot();

    await bot.handleUpdate({
      update_id: 1,
      channel_post: { message_id: 1, date: 0, chat: { id: -100, type: "channel", title: "c" }, text: "hi" },
    });

    expect(calls).toEqual([]);
    expect(logLines()).toContainEqual(expect.objectContaining({ msg: "Ignored update from a non-owner" }));
  });
});

function failingUserRepository(): UserRepository {
  return {
    async findOrCreate() {
      throw new Error("database is down");
    },
    async updateProfile() {
      throw new Error("database is down");
    },
  };
}
