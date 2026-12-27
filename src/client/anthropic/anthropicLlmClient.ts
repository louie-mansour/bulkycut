import Anthropic from "@anthropic-ai/sdk";
import { transformJSONSchema, type JSONSchema } from "@anthropic-ai/sdk/lib/transform-json-schema";
import type { LlmEffort } from "../../config/config.js";
import type { Logger } from "../../logger/logger.js";
import { recordTokenUsage, type TokenUsage } from "../../logger/messageTrace.js";

export type LlmClient = {
  complete(request: LlmRequest): Promise<LlmResponse>;
};

export type LlmRequest = {
  system: string;
  userMessage: string;
  tools: LlmTool[];
};

export type LlmTool = {
  name: string;
  description: string;
  inputSchema: { type: "object"; [key: string]: unknown };
};

export type LlmResponse = {
  text: string;
  toolCalls: LlmToolCall[];
};

export type LlmToolCall = {
  name: string;
  input: unknown;
};

export type AnthropicLlmClientConfig = {
  apiKey: string;
  model: string;
  effort: LlmEffort;
};

export function createAnthropicLlmClient(
  config: AnthropicLlmClientConfig,
  logger: Logger,
  fetchFn: typeof fetch = fetch,
): LlmClient {
  const anthropic = new Anthropic({
    apiKey: config.apiKey,
    timeout: REQUEST_TIMEOUT_MS,
    maxRetries: MAX_RETRIES,
    fetch: fetchFn,
  });

  return {
    async complete({ system, userMessage, tools }) {
      const startedAt = performance.now();
      const anthropicResponse = await createMessage(anthropic, {
        model: config.model,
        max_tokens: REPLY_MAX_TOKENS,
        output_config: { effort: config.effort },
        system: [{ type: "text", text: system, cache_control: { type: "ephemeral", ttl: "1h" } }],
        messages: [{ role: "user", content: userMessage }],
        tools: tools.map(strictTool),
        ...(tools.length > 0 && { tool_choice: { type: "auto", disable_parallel_tool_use: true } }),
      });
      const usage: TokenUsage = {
        inputTokens: anthropicResponse.usage.input_tokens,
        outputTokens: anthropicResponse.usage.output_tokens,
        cacheReadInputTokens: anthropicResponse.usage.cache_read_input_tokens ?? 0,
        cacheCreationInputTokens: anthropicResponse.usage.cache_creation_input_tokens ?? 0,
      };
      recordTokenUsage(usage);
      logger.info(
        {
          model: anthropicResponse.model,
          effort: config.effort,
          ...usage,
          latencyMs: Math.round(performance.now() - startedAt),
          stopReason: anthropicResponse.stop_reason,
        },
        "Called Claude",
      );

      const { stop_reason: stopReason } = anthropicResponse;
      if (stopReason === "max_tokens") throw new LlmError("Claude hit max_tokens before finishing");

      const text = anthropicResponse.content
        .flatMap((block) => (block.type === "text" ? [block.text] : []))
        .join("")
        .trim();
      const toolCalls = anthropicResponse.content.flatMap((block) =>
        block.type === "tool_use" ? [{ name: block.name, input: block.input }] : [],
      );
      if (toolCalls.length > 0 && stopReason !== "tool_use") {
        throw new LlmError(`Claude stopped before finishing its tool call (stop reason: ${stopReason})`);
      }
      if (text === "" && toolCalls.length === 0) {
        throw new LlmError(`Claude returned no text or tool call (stop reason: ${stopReason})`);
      }
      return { text, toolCalls };
    },
  };
}

export class LlmError extends Error {
  override name = "LlmError";
}

const REQUEST_TIMEOUT_MS = 10_000;
const MAX_RETRIES = 2;

// Room for Haiku's adaptive thinking as well as a tool call listing several foods, since both count against max_tokens.
const REPLY_MAX_TOKENS = 4096;

async function createMessage(
  anthropic: Anthropic,
  params: Anthropic.MessageCreateParamsNonStreaming,
): Promise<Anthropic.Message> {
  try {
    return await anthropic.messages.create(params);
  } catch (err) {
    if (err instanceof Anthropic.APIError) throw new LlmError(`Claude request failed: ${err.message}`, { cause: err });
    throw err;
  }
}

function strictTool(tool: LlmTool): Anthropic.Tool {
  const inputSchema = transformJSONSchema(tool.inputSchema);
  restorePatterns(inputSchema, tool.inputSchema);
  return {
    name: tool.name,
    description: tool.description,
    input_schema: { ...inputSchema, type: "object" },
    strict: true,
  };
}

// transformJSONSchema moves `pattern` into the description, where it's only a hint, though strict tool use enforces it.
function restorePatterns(strictSchema: JSONSchema, schema: JSONSchema) {
  if (schema.pattern !== undefined) strictSchema.pattern = schema.pattern;
  for (const [name, property] of Object.entries<JSONSchema>(schema.properties ?? {})) {
    restorePatterns(strictSchema.properties[name], property);
  }
  if (schema.items !== undefined) restorePatterns(strictSchema.items, schema.items);
}
