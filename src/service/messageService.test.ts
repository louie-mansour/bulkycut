import { describe, expect, it } from "vitest";
import { createMessageService, type IncomingMessage, type VoiceNote } from "./messageService.js";
import type { Audio, Transcriber } from "../client/groq/transcriber.js";
import { createLogger } from "../logger/logger.js";
import type { IncomingMessageRepository, NewIncomingMessageRecord } from "../repository/incomingMessageRepository.js";
import type { UserRepository } from "../repository/userRepository.js";

describe("messageService", () => {
  it("replies with the stored message's number, without knowing about Telegram", async () => {
    const messages = messageService({ storedId: 5 });
    const reply = await messages.service.handleIncomingMessage(incoming());
    expect(reply).toBe("pong · message #5 stored");
  });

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

  describe("voice notes", () => {
    it("replies with the transcript", async () => {
      const messages = messageService({ transcript: "two slices of toast" });
      const reply = await messages.service.handleIncomingMessage(incoming({ text: undefined, voiceNote: voiceNote() }));
      expect(reply).toBe('🎤 "two slices of toast"');
    });

    it("sends the downloaded audio to the transcriber", async () => {
      const messages = messageService();
      const audio: Audio = { data: new Blob(["ogg bytes"]), fileName: "voice-note.ogg" };
      await messages.service.handleIncomingMessage(incoming({ voiceNote: voiceNote({ audio }) }));
      expect(messages.transcribeCalls).toEqual([audio]);
    });

    it("stores the message before transcribing, and stores no audio", async () => {
      const messages = messageService();
      await messages.service.handleIncomingMessage(incoming({ telegramMessageId: 3, voiceNote: voiceNote() }));
      expect(messages.createCalls).toEqual([{ userId: 1, telegramUpdateId: 1, telegramMessageId: 3 }]);
    });

    it("neither downloads nor transcribes a resent voice note", async () => {
      const messages = messageService({ alreadyStored: true });
      const note = voiceNote();
      expect(await messages.service.handleIncomingMessage(incoming({ voiceNote: note }))).toBeUndefined();
      expect(note.downloads).toBe(0);
      expect(messages.transcribeCalls).toEqual([]);
    });

    it("declines a voice note over the limit without downloading or transcribing it", async () => {
      const messages = messageService({ maxVoiceNoteSeconds: 60 });
      const note = voiceNote({ durationSeconds: 61 });
      const reply = await messages.service.handleIncomingMessage(incoming({ voiceNote: note }));
      expect(reply).toBe("That voice note is 61 s long. Please keep voice notes under 60 s.");
      expect(note.downloads).toBe(0);
      expect(messages.transcribeCalls).toEqual([]);
    });

    it("transcribes a voice note exactly at the limit", async () => {
      const messages = messageService({ maxVoiceNoteSeconds: 60, transcript: "ok" });
      const reply = await messages.service.handleIncomingMessage(
        incoming({ voiceNote: voiceNote({ durationSeconds: 60 }) }),
      );
      expect(reply).toBe('🎤 "ok"');
    });

    it("says so when the transcript is empty", async () => {
      const messages = messageService({ transcript: "" });
      const reply = await messages.service.handleIncomingMessage(incoming({ voiceNote: voiceNote() }));
      expect(reply).toBe("🎤 I couldn't hear anything in that voice note.");
    });
  });
});

function messageService({
  storedId = 1,
  alreadyStored = false,
  transcript = "hello",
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
      return alreadyStored ? undefined : { id: storedId, createdAt: new Date(), ...values };
    },
  };

  const transcribeCalls: Audio[] = [];
  const transcriber: Transcriber = {
    async transcribe(audio) {
      transcribeCalls.push(audio);
      return transcript;
    },
  };

  const service = createMessageService({
    logger: createLogger("silent"),
    users,
    incomingMessages,
    transcriber,
    maxVoiceNoteSeconds,
  });
  return { service, findOrCreateCalls, createCalls, transcribeCalls };
}

function incoming(overrides: Partial<IncomingMessage> = {}): IncomingMessage {
  return {
    telegramUserId: 1,
    telegramUpdateId: 1,
    telegramMessageId: 1,
    text: "hello",
    voiceNote: undefined,
    ...overrides,
  };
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
