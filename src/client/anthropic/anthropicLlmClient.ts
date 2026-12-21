import Anthropic from "@anthropic-ai/sdk";
import type { Config } from "../../config/config.js";
import type { Logger } from "../../logger/logger.js";

export type LlmClient = {
  complete(request: LlmRequest): Promise<string>;
};

export type LlmRequest = {
  userMessage: string;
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
    async complete({ userMessage }) {
      const startedAt = performance.now();
      const anthropicResponse = await anthropic.messages.create({
        model: config.model,
        max_tokens: REPLY_MAX_TOKENS,
        output_config: { effort: config.effort },
        system: REPLY_PROMPT,
        messages: [{ role: "user", content: userMessage }],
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

      const responseText = anthropicResponse.content
        .flatMap((block) => (block.type === "text" ? [block.text] : []))
        .join("")
        .trim();
      if (responseText === "") throw new LlmError(`Claude returned no text (stop reason: ${anthropicResponse.stop_reason})`);
      return responseText;
    },
  };
}

export class LlmError extends Error {
  override name = "LlmError";
}

const REQUEST_TIMEOUT_MS = 10_000;

const REPLY_PROMPT =
  "You are Bulky-Cut, a Telegram bot for logging food and body weight, still early in development. " +
  "Reply to the user's message in one short, friendly line of plain text.";

// Room for Haiku's adaptive thinking as well as the one-line reply, since both count against max_tokens.
const REPLY_MAX_TOKENS = 1024;
