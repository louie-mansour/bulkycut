import { describe, expect, it } from "vitest";
import { createMessageService, type IncomingMessage, type UserInput, type VoiceNote } from "./messageService.js";
import type { LlmClient, LlmRequest } from "../client/anthropic/anthropicLlmClient.js";
import type { Audio, Transcriber } from "../client/groq/groqTranscriber.js";
import { createLogger } from "../logger/logger.js";
import type { IncomingMessageRepository, NewIncomingMessageRecord } from "../repository/incomingMessageRepository.js";
import type { UserRepository } from "../repository/userRepository.js";

describe("messageService", () => {
  it("finds or creates the sender's users row", async () => {
    const messages = messageService();
    await messages.service.handleIncomingMessage(incoming({ telegramUserId: 42 }));
    expect(messages.findOrCreateCalls).toEqual([42]);
  });

  it("stores the message against the sender's users row", async () => {
    const messages = messageService();
    await messages.service.handleIncomingMessage(incoming({ telegramUpdateId: 100, telegramMessageId: 9 }));
    expect(messages.createCalls).toEqual([{ userId: 1, telegramUpdateId: 100, telegramMessageId: 9 }]);
  });

  it("returns no reply for a message that was already stored", async () => {
    const messages = messageService({ alreadyStored: true });
    expect(await messages.service.handleIncomingMessage(incoming())).toBeUndefined();
  });

  describe("text messages", () => {
    it("replies with Claude's answer", async () => {
      const messages = messageService({ llmReply: "Hey! Ready when you are." });
      const reply = await messages.service.handleIncomingMessage(incoming({ input: text("hi") }));
      expect(reply).toBe("Hey! Ready when you are.");
    });

    it("sends the text to Claude with a one-line reply prompt", async () => {
      const messages = messageService();
      await messages.service.handleIncomingMessage(incoming({ input: text("two eggs") }));
      expect(messages.completeCalls).toEqual([
        { userMessage: "two eggs" },
      ]);
    });

    it("doesn't call Claude for a resent message", async () => {
      const messages = messageService({ alreadyStored: true });
      await messages.service.handleIncomingMessage(incoming({ input: text("hi") }));
      expect(messages.completeCalls).toEqual([]);
    });
  });

  describe("voice notes", () => {
    it("replies with the transcript, then Claude's answer", async () => {
      const messages = messageService({ transcript: "two slices of toast", llmReply: "Logged!" });
      const reply = await messages.service.handleIncomingMessage(incoming({ input: voice(voiceNote()) }));
      expect(reply).toBe('🎤 "two slices of toast"\n\nLogged!');
    });

    it("sends the transcript to Claude as the user's message", async () => {
      const messages = messageService({ transcript: "two slices of toast" });
      await messages.service.handleIncomingMessage(incoming({ input: voice(voiceNote()) }));
      expect(messages.completeCalls.map((request) => request.userMessage)).toEqual(["two slices of toast"]);
    });

    it("sends the downloaded audio to the transcriber", async () => {
      const messages = messageService();
      const audio: Audio = { data: new Blob(["ogg bytes"]), fileName: "voice-note.ogg" };
      await messages.service.handleIncomingMessage(incoming({ input: voice(voiceNote({ audio })) }));
      expect(messages.transcribeCalls).toEqual([audio]);
    });

    it("stores the message before transcribing, and stores no audio", async () => {
      const messages = messageService();
      await messages.service.handleIncomingMessage(incoming({ telegramMessageId: 3, input: voice(voiceNote()) }));
      expect(messages.createCalls).toEqual([{ userId: 1, telegramUpdateId: 1, telegramMessageId: 3 }]);
    });

    it("neither downloads nor transcribes a resent voice note", async () => {
      const messages = messageService({ alreadyStored: true });
      const note = voiceNote();
      expect(await messages.service.handleIncomingMessage(incoming({ input: voice(note) }))).toBeUndefined();
      expect(note.downloads).toBe(0);
      expect(messages.transcribeCalls).toEqual([]);
    });

    it("declines a voice note over the limit without downloading or transcribing it", async () => {
      const messages = messageService({ maxVoiceNoteSeconds: 60 });
      const note = voiceNote({ durationSeconds: 61 });
      const reply = await messages.service.handleIncomingMessage(incoming({ input: voice(note) }));
      expect(reply).toBe("That voice note is 61 s long. Please keep voice notes under 60 s.");
      expect(note.downloads).toBe(0);
      expect(messages.transcribeCalls).toEqual([]);
      expect(messages.completeCalls).toEqual([]);
    });

    it("transcribes a voice note exactly at the limit", async () => {
      const messages = messageService({ maxVoiceNoteSeconds: 60, transcript: "ok" });
      await messages.service.handleIncomingMessage(incoming({ input: voice(voiceNote({ durationSeconds: 60 })) }));
      expect(messages.transcribeCalls).toHaveLength(1);
    });

    it("says so, without calling Claude, when the transcript is empty", async () => {
      const messages = messageService({ transcript: "" });
      const reply = await messages.service.handleIncomingMessage(incoming({ input: voice(voiceNote()) }));
      expect(reply).toBe("🎤 I couldn't hear anything in that voice note.");
      expect(messages.completeCalls).toEqual([]);
    });
  });
});

function messageService({
  alreadyStored = false,
  transcript = "hello",
  llmReply = "Hi!",
  maxVoiceNoteSeconds = 120,
} = {}) {
  const findOrCreateCalls: number[] = [];
  const users: UserRepository = {
    async findOrCreate(telegramUserId) {
      findOrCreateCalls.push(telegramUserId);
      return { id: 1, telegramUserId, createdAt: new Date(), updatedAt: new Date() };
    },
  };

  const createCalls: NewIncomingMessageRecord[] = [];
  const incomingMessages: IncomingMessageRepository = {
    async create(values) {
      createCalls.push(values);
      return alreadyStored ? undefined : { id: 1, createdAt: new Date(), ...values };
    },
  };

  const transcribeCalls: Audio[] = [];
  const transcriber: Transcriber = {
    async transcribe(audio) {
      transcribeCalls.push(audio);
      return transcript;
    },
  };

  const completeCalls: LlmRequest[] = [];
  const llm: LlmClient = {
    async complete(request) {
      completeCalls.push(request);
      return llmReply;
    },
  };

  const service = createMessageService({
    logger: createLogger("silent"),
    users,
    incomingMessages,
    transcriber,
    llm,
    maxVoiceNoteSeconds,
  });
  return { service, findOrCreateCalls, createCalls, transcribeCalls, completeCalls };
}

function incoming(overrides: Partial<IncomingMessage> = {}): IncomingMessage {
  return {
    telegramUserId: 1,
    telegramUpdateId: 1,
    telegramMessageId: 1,
    input: text("hello"),
    ...overrides,
  };
}

function text(text: string): UserInput {
  return { type: "text", text };
}

function voice(voiceNote: VoiceNote): UserInput {
  return { type: "voice", voiceNote };
}

function voiceNote({
  durationSeconds = 5,
  audio = { data: new Blob(["ogg"]), fileName: "voice-note.ogg" },
}: { durationSeconds?: number; audio?: Audio } = {}): VoiceNote & { downloads: number } {
  const note = {
    durationSeconds,
    downloads: 0,
    async download() {
      note.downloads += 1;
      return audio;
    },
  };
  return note;
}
