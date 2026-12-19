import { describe, expect, it } from "vitest";
import { createLogger, withLogContext } from "./logger.js";

describe("withLogContext", () => {
  it("adds its fields to log lines written after an await", async () => {
    const { logger, lines } = capturingLogger();

    await withLogContext({ userId: 42 }, async () => {
      await new Promise((resolve) => setTimeout(resolve, 1));
      logger.info("inside");
    });

    expect(lines()[0]).toMatchObject({ userId: 42, msg: "inside" });
  });

  it("merges nested context into the outer context", () => {
    const { logger, lines } = capturingLogger();

    withLogContext({ userId: 42 }, () => {
      withLogContext({ mealId: "m1" }, () => logger.info("nested"));
    });

    expect(lines()[0]).toMatchObject({ userId: 42, mealId: "m1" });
  });

  it("does not leak one log call's fields into later lines", () => {
    const { logger, lines } = capturingLogger();

    withLogContext({ userId: 42 }, () => {
      logger.info({ textLength: 5 }, "first");
      logger.info("second");
    });

    expect(lines()[1]).not.toHaveProperty("textLength");
  });

  it("adds nothing outside a context", () => {
    const { logger, lines } = capturingLogger();

    withLogContext({ userId: 42 }, () => {});
    logger.info("outside");

    expect(lines()[0]).not.toHaveProperty("userId");
  });
});

function capturingLogger() {
  const written: string[] = [];
  const logger = createLogger("info", { write: (line) => void written.push(line) });
  return { logger, lines: () => written.map((line) => JSON.parse(line)) };
}
