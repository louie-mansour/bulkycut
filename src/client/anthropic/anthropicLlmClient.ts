import Anthropic from "@anthropic-ai/sdk";
import type { Config } from "../../config/config.js";
import type { Logger } from "../../logger/logger.js";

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
  effort: Config["llmEffort"];
};

export function createAnthropicLlmClient(
  config: AnthropicLlmClientConfig,
  logger: Logger,
  fetchFn: typeof fetch = fetch,
): LlmClient {
  const anthropic = new Anthropic({
    apiKey: config.apiKey,
    // grammY handles updates one at a time, so a hung request would stall every later message.
    timeout: REQUEST_TIMEOUT_MS,
    fetch: fetchFn,
  });

  return {
    async complete({ system, userMessage, tools }) {
      const startedAt = performance.now();
      const anthropicResponse = await anthropic.messages.create({
        model: config.model,
        max_tokens: REPLY_MAX_TOKENS,
        output_config: { effort: config.effort },
        system,
        messages: [{ role: "user", content: userMessage }],
        tools: tools.map((tool) => ({
          name: tool.name,
          description: tool.description,
          input_schema: tool.inputSchema,
        })),
        // One tool call per response, so every food in a message arrives in a single log_food_entries call (PRD FR-7).
        // The API rejects tool_choice when no tools are sent.
        ...(tools.length > 0 && { tool_choice: { type: "auto", disable_parallel_tool_use: true } }),
      });
      logger.info(
        {
          model: anthropicResponse.model,
          effort: config.effort,
          inputTokens: anthropicResponse.usage.input_tokens,
          outputTokens: anthropicResponse.usage.output_tokens,
          cacheReadInputTokens: anthropicResponse.usage.cache_read_input_tokens ?? 0,
          cacheCreationInputTokens: anthropicResponse.usage.cache_creation_input_tokens ?? 0,
          latencyMs: Math.round(performance.now() - startedAt),
          stopReason: anthropicResponse.stop_reason,
        },
        "Called Claude",
      );

      // A tool call cut off by max_tokens arrives with partial input, which must not be saved.
      if (anthropicResponse.stop_reason === "max_tokens") throw new LlmError("Claude hit max_tokens before finishing");

      const text = anthropicResponse.content
        .flatMap((block) => (block.type === "text" ? [block.text] : []))
        .join("")
        .trim();
      const toolCalls = anthropicResponse.content.flatMap((block) =>
        block.type === "tool_use" ? [{ name: block.name, input: block.input }] : [],
      );
      if (text === "" && toolCalls.length === 0) {
        throw new LlmError(`Claude returned no text or tool call (stop reason: ${anthropicResponse.stop_reason})`);
      }
      return { text, toolCalls };
    },
  };
}

export class LlmError extends Error {
  override name = "LlmError";
}

const REQUEST_TIMEOUT_MS = 10_000;

// Room for Haiku's adaptive thinking as well as a tool call listing several foods, since both count against max_tokens.
const REPLY_MAX_TOKENS = 4096;
