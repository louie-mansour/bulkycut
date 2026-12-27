import { AsyncLocalStorage } from "node:async_hooks";
import type { Logger } from "./logger.js";

export type Stage = "download" | "stt" | "agentTurn" | "reply";

export type TokenUsage = {
  inputTokens: number;
  outputTokens: number;
  cacheReadInputTokens: number;
  cacheCreationInputTokens: number;
};

export const HANDLED_MESSAGE = "Handled message";

// Logs one line for the whole message, so it can be analysed without joining lines. The line is flat because Railway
// doesn't document how nested fields are searched. `handle` returns the outcome to log.
export async function traceMessage(
  logger: Logger,
  fields: Record<string, unknown>,
  handle: () => Promise<string>,
): Promise<void> {
  const trace: MessageTrace = { stages: [], usage: [] };
  const startedAt = performance.now();
  let outcome = "error";
  try {
    outcome = await currentTrace.run(trace, handle);
  } finally {
    const totalMs = Math.round(performance.now() - startedAt);
    logger.info({ ...fields, outcome, totalMs, ...summaryOf(trace) }, HANDLED_MESSAGE);
  }
}

// Outside traceMessage (the evaluation), this only runs `work`.
export async function timeStage<T>(stage: Stage, work: () => Promise<T>): Promise<T> {
  const startedAt = performance.now();
  try {
    return await work();
  } finally {
    currentTrace.getStore()?.stages.push({ stage, ms: performance.now() - startedAt });
  }
}

export function recordTokenUsage(usage: TokenUsage) {
  currentTrace.getStore()?.usage.push(usage);
}

type MessageTrace = {
  stages: { stage: Stage; ms: number }[];
  usage: TokenUsage[];
};

const currentTrace = new AsyncLocalStorage<MessageTrace>();

// Fields of stages that didn't run are undefined, which pino leaves out of the line.
function summaryOf({ stages, usage }: MessageTrace) {
  const timesOf = (stage: Stage) => stages.filter((timed) => timed.stage === stage).map(({ ms }) => Math.round(ms));
  const agentTurnsMs = timesOf("agentTurn");
  return {
    downloadMs: sumOf(timesOf("download")),
    sttMs: sumOf(timesOf("stt")),
    agentMs: sumOf(agentTurnsMs),
    agentTurnsMs: agentTurnsMs.length > 0 ? agentTurnsMs : undefined,
    replyMs: sumOf(timesOf("reply")),
    inputTokens: sumOf(usage.map((call) => call.inputTokens)),
    outputTokens: sumOf(usage.map((call) => call.outputTokens)),
    cacheReadInputTokens: sumOf(usage.map((call) => call.cacheReadInputTokens)),
    cacheCreationInputTokens: sumOf(usage.map((call) => call.cacheCreationInputTokens)),
  };
}

function sumOf(values: number[]): number | undefined {
  return values.length > 0 ? values.reduce((total, value) => total + value, 0) : undefined;
}
