import { describe, expect, it } from "vitest";
import { createMessageService, type IncomingMessage } from "./messageService.js";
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
});

function messageService({ storedId = 1, alreadyStored = false } = {}) {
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

  const service = createMessageService({ logger: createLogger("silent"), users, incomingMessages });
  return { service, findOrCreateCalls, createCalls };
}

function incoming(overrides: Partial<IncomingMessage> = {}): IncomingMessage {
  return { telegramUserId: 1, telegramUpdateId: 1, telegramMessageId: 1, text: "hello", ...overrides };
}
