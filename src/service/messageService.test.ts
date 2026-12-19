import { describe, expect, it } from "vitest";
import { createMessageService } from "./messageService.js";
import { createLogger } from "../logger/logger.js";
import type { UserRepository } from "../repository/userRepository.js";

describe("messageService", () => {
  it("returns a reply without knowing about Telegram", async () => {
    const messages = createMessageService(createLogger("silent"), fakeUsers().repository);
    const reply = await messages.handleIncomingMessage({ telegramUserId: 1, text: "hello" });
    expect(reply).toBe("👋 bulky-cut dev bot is running");
  });

  it("finds or creates the sender's users row", async () => {
    const users = fakeUsers();
    const messages = createMessageService(createLogger("silent"), users.repository);
    await messages.handleIncomingMessage({ telegramUserId: 42, text: "hello" });
    expect(users.findOrCreateCalls).toEqual([42]);
  });
});

function fakeUsers() {
  const findOrCreateCalls: number[] = [];
  const repository: UserRepository = {
    async findOrCreate(telegramUserId) {
      findOrCreateCalls.push(telegramUserId);
      return { id: 1, telegramUserId, createdAt: new Date(), updatedAt: new Date() };
    },
  };
  return { repository, findOrCreateCalls };
}
