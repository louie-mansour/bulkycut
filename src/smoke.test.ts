import { describe, expect, it } from "vitest";
import { createBot } from "./controller/telegramController.js";
import { createMessageService } from "./service/messageService.js";

describe("scaffold", () => {
  it("creates a bot without contacting Telegram", () => {
    const bot = createBot("123456:fake-token", createMessageService());
    expect(bot.token).toBe("123456:fake-token");
  });
});
