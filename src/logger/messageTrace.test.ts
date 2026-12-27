import { describe, expect, it } from "vitest";
import { createLogger } from "./logger.js";
import { recordTokenUsage, timeStage, traceMessage } from "./messageTrace.js";

describe("traceMessage", () => {
  it("logs one line with the outcome, the given fields and each stage's time", async () => {
    const { logger, lines } = capturingLogger();

    await traceMessage(logger, { inputType: "voice" }, async () => {
      await timeStage("stt", () => sleep(20));
      return "foodLogged";
    });

    expect(lines()).toHaveLength(1);
    expect(lines()[0]).toMatchObject({ msg: "Handled message", inputType: "voice", outcome: "foodLogged" });
    // Timers can fire a millisecond early.
    expect(lines()[0].sttMs).toBeGreaterThanOrEqual(18);
    expect(lines()[0].totalMs).toBeGreaterThanOrEqual(lines()[0].sttMs);
  });

  it("leaves out stages that didn't run", async () => {
    const { logger, lines } = capturingLogger();

    await traceMessage(logger, {}, async () => "redelivery");

    expect(lines()[0]).not.toHaveProperty("sttMs");
    expect(lines()[0]).not.toHaveProperty("agentTurnsMs");
    expect(lines()[0]).not.toHaveProperty("inputTokens");
  });

  it("lists every agent turn and adds up their times and tokens", async () => {
    const { logger, lines } = capturingLogger();

    await traceMessage(logger, {}, async () => {
      for (const outputTokens of [10, 15]) {
        await timeStage("agentTurn", () => sleep(5));
        recordTokenUsage({ inputTokens: 100, outputTokens, cacheReadInputTokens: 7, cacheCreationInputTokens: 0 });
      }
      return "foodLogged";
    });

    const [line] = lines();
    expect(line.agentTurnsMs).toHaveLength(2);
    expect(line.agentMs).toBe(line.agentTurnsMs[0] + line.agentTurnsMs[1]);
    expect(line).toMatchObject({
      inputTokens: 200,
      outputTokens: 25,
      cacheReadInputTokens: 14,
      cacheCreationInputTokens: 0,
    });
  });

  it("still logs the line, with the failed stage's time, when handling throws", async () => {
    const { logger, lines } = capturingLogger();

    const result = traceMessage(logger, {}, () =>
      timeStage("download", async () => {
        throw new Error("telegram is down");
      }),
    );

    await expect(result).rejects.toThrow("telegram is down");
    expect(lines()[0]).toMatchObject({ outcome: "error", downloadMs: expect.any(Number) });
  });

  it("keeps messages handled at the same time apart", async () => {
    const { logger, lines } = capturingLogger();

    await Promise.all([
      traceMessage(logger, { inputType: "voice" }, async () => {
        await timeStage("stt", () => sleep(5));
        return "foodLogged";
      }),
      traceMessage(logger, { inputType: "text" }, async () => {
        await sleep(2);
        return "foodLogged";
      }),
    ]);

    expect(lines().find((line) => line.inputType === "text")).not.toHaveProperty("sttMs");
  });
});

describe("timeStage", () => {
  it("only runs the work outside a trace", async () => {
    expect(await timeStage("agentTurn", async () => "done")).toBe("done");
  });
});

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function capturingLogger() {
  const written: string[] = [];
  const logger = createLogger("info", { write: (line) => void written.push(line) });
  return { logger, lines: () => written.map((line) => JSON.parse(line)) };
}
