import { describe, expect, it } from "vitest";
import { createMessageService } from "./messageService.js";

describe("messageService", () => {
  it("returns a reply without knowing about Telegram", async () => {
    const messages = createMessageService();
    const reply = await messages.handleIncomingMessage({
      userId: 1,
      text: "hello",
    });
    expect(reply).toBe("👋 bulky-cut dev bot is running");
  });
});
