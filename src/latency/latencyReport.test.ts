import { describe, expect, it } from "vitest";
import { describeLatency, parseTracedMessages, percentile } from "./latencyReport.js";

describe("percentile", () => {
  it.each([
    [50, 5],
    [95, 10],
    [100, 10],
  ])("takes the nearest rank for p%i", (percent, expected) => {
    expect(percentile([10, 1, 9, 2, 8, 3, 7, 4, 6, 5], percent)).toBe(expected);
  });

  it("returns the only value", () => {
    expect(percentile([7], 95)).toBe(7);
  });
});

describe("parseTracedMessages", () => {
  it("skips other log lines, blank lines and lines that aren't JSON", () => {
    const lines = ["", "tsx: restarting", JSON.stringify({ msg: "Called Claude", latencyMs: 9 }), handled({ updateId: 3 })];

    expect(parseTracedMessages(lines.join("\n")).map(({ updateId }) => updateId)).toEqual([3]);
  });
});

describe("describeLatency", () => {
  it("says the targets are met when they are", () => {
    const report = describeLatency([handled({ totalMs: 3000 }), handled({ totalMs: 5000 })].join("\n"));

    expect(report).toContain("Voice notes: 2");
    expect(report).toContain("Target median under 6.00 s: met");
    expect(report).toContain("Target p95 under 12.00 s: met");
  });

  it("says a target is missed when it is", () => {
    const report = describeLatency([handled({ totalMs: 3000 }), handled({ totalMs: 13_000 })].join("\n"));

    expect(report).toContain("Target median under 6.00 s: met");
    expect(report).toContain("Target p95 under 12.00 s: MISSED");
  });

  it("leaves messages that never reached Claude out of the latencies", () => {
    const declined = handled({ outcome: "voiceNoteTooLong", totalMs: 1, agentMs: undefined, agentTurnsMs: undefined });

    expect(describeLatency([handled({}), declined].join("\n"))).toContain("Voice notes: 1");
  });

  it.each(["error", "transcriptionFailed"])("counts %s as a failure, though Claude was never called", (outcome) => {
    const failed = handled({ outcome, agentMs: undefined, agentTurnsMs: undefined });

    expect(describeLatency([handled({}), failed].join("\n"))).toContain("Failures: 1 of 2 messages");
  });

  it("breaks down the slowest messages by stage, with every agent turn", () => {
    const report = describeLatency(handled({ updateId: 8, totalMs: 4100, agentMs: 3000, agentTurnsMs: [1000, 2000] }));

    expect(report).toContain("update 8: 4.10 s (download 0.30 s, stt 0.40 s, agent 1.00 s + 2.00 s, reply 0.20 s)");
    expect(report).toContain("Asked Claude more than once: 1");
  });

  it("says so when there are no messages", () => {
    expect(describeLatency("")).toContain("Voice notes: none");
  });
});

function handled(fields: Record<string, unknown>): string {
  return JSON.stringify({
    msg: "Handled message",
    updateId: 1,
    inputType: "voice",
    outcome: "foodLogged",
    waitMs: 200,
    totalMs: 2500,
    downloadMs: 300,
    sttMs: 400,
    agentMs: 1500,
    agentTurnsMs: [1500],
    replyMs: 200,
    ...fields,
  });
}
