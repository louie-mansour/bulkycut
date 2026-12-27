import { z } from "zod";
import { HANDLED_MESSAGE } from "../logger/messageTrace.js";

export type TracedMessage = z.infer<typeof tracedMessage>;

export function describeLatency(logLines: string): string {
  const messages = parseTracedMessages(logLines);
  // Declined and resent messages are answered in milliseconds, so counting them would flatter the numbers.
  const answered = messages.filter((message) => message.agentMs !== undefined);
  const failures = messages.filter(({ outcome }) => FAILED_OUTCOMES.includes(outcome)).length;
  return [
    describeGroup("Voice notes", answered.filter(({ inputType }) => inputType === "voice")),
    describeGroup("Text messages", answered.filter(({ inputType }) => inputType === "text")),
    `Failures: ${failures} of ${messages.length} messages`,
  ].join("\n\n");
}

export function parseTracedMessages(logLines: string): TracedMessage[] {
  return logLines.split("\n").flatMap((line) => {
    const parsed = tracedMessage.safeParse(parseJson(line));
    return parsed.success ? [parsed.data] : [];
  });
}

// Nearest rank, so the result is always a latency that really happened.
export function percentile(values: number[], percent: number): number {
  const sorted = values.toSorted((a, b) => a - b);
  const value = sorted[Math.max(0, Math.ceil((percent / 100) * sorted.length) - 1)];
  if (value === undefined) throw new RangeError("No values to take a percentile of");
  return value;
}

// PRD NFR-1, which covers voice notes.
const MEDIAN_TARGET_MS = 6_000;
const P95_TARGET_MS = 12_000;

const FAILED_OUTCOMES = ["error", "agentFailed", "transcriptionFailed"];

const SLOWEST_SHOWN = 5;

const tracedMessage = z.object({
  msg: z.literal(HANDLED_MESSAGE),
  updateId: z.number(),
  inputType: z.enum(["text", "voice"]),
  outcome: z.string(),
  waitMs: z.number(),
  totalMs: z.number(),
  downloadMs: z.number().optional(),
  sttMs: z.number().optional(),
  agentMs: z.number().optional(),
  agentTurnsMs: z.array(z.number()).optional(),
  replyMs: z.number().optional(),
});

function describeGroup(title: string, messages: TracedMessage[]): string {
  if (messages.length === 0) return `${title}: none`;

  const totals = messages.map(({ totalMs }) => totalMs);
  const isVoice = messages[0]!.inputType === "voice";
  return [
    `${title}: ${messages.length}`,
    row("", "median", "p95", "max"),
    latencyRow("total", totals),
    latencyRow("download", valuesOf(messages, "downloadMs")),
    latencyRow("stt", valuesOf(messages, "sttMs")),
    latencyRow("agent", valuesOf(messages, "agentMs")),
    latencyRow("reply", valuesOf(messages, "replyMs")),
    latencyRow("other", messages.map(unattributedMs)),
    latencyRow("wait before", messages.map(({ waitMs }) => waitMs)),
    ...(isVoice ? [describeTarget("median", 50, MEDIAN_TARGET_MS), describeTarget("p95", 95, P95_TARGET_MS)] : []),
    `Asked Claude more than once: ${messages.filter(({ agentTurnsMs = [] }) => agentTurnsMs.length > 1).length}`,
    "Slowest:",
    ...messages
      .toSorted((a, b) => b.totalMs - a.totalMs)
      .slice(0, SLOWEST_SHOWN)
      .map(describeMessage),
  ]
    .filter((line) => line !== undefined)
    .join("\n");

  function describeTarget(name: string, percent: number, targetMs: number): string {
    const isMet = percentile(totals, percent) < targetMs;
    return `Target ${name} under ${seconds(targetMs)}: ${isMet ? "met" : "MISSED"}`;
  }
}

function describeMessage({ updateId, totalMs, downloadMs, sttMs, agentTurnsMs = [], replyMs }: TracedMessage): string {
  const stages = [
    downloadMs !== undefined && `download ${seconds(downloadMs)}`,
    sttMs !== undefined && `stt ${seconds(sttMs)}`,
    `agent ${agentTurnsMs.map(seconds).join(" + ")}`,
    replyMs !== undefined && `reply ${seconds(replyMs)}`,
  ].filter((stage) => stage !== false);
  return `  update ${updateId}: ${seconds(totalMs)} (${stages.join(", ")})`;
}

// Mostly database time. Stages are rounded one by one, so their sum can pass the total by a millisecond or two.
function unattributedMs({ totalMs, downloadMs = 0, sttMs = 0, agentMs = 0, replyMs = 0 }: TracedMessage): number {
  return Math.max(0, totalMs - downloadMs - sttMs - agentMs - replyMs);
}

function valuesOf(messages: TracedMessage[], field: "downloadMs" | "sttMs" | "agentMs" | "replyMs"): number[] {
  return messages.flatMap((message) => message[field] ?? []);
}

function latencyRow(name: string, values: number[]): string | undefined {
  if (values.length === 0) return undefined;
  return row(name, seconds(percentile(values, 50)), seconds(percentile(values, 95)), seconds(Math.max(...values)));
}

function row(name: string, ...cells: string[]): string {
  return `  ${name.padEnd(12)}${cells.map((cell) => cell.padStart(9)).join("")}`;
}

function seconds(ms: number): string {
  return `${(ms / 1000).toFixed(2)} s`;
}

function parseJson(line: string): unknown {
  try {
    return JSON.parse(line);
  } catch {
    return undefined;
  }
}
