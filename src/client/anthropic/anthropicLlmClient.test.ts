import { describe, expect, it } from "vitest";
import { createAnthropicLlmClient, LlmError } from "./anthropicLlmClient.js";
import { createLogger } from "../../logger/logger.js";

const config = { apiKey: "sk-ant-test", model: "claude-haiku-5-5", effort: "low" } as const;
const tool = {
  name: "log_food_entries",
  description: "Log foods.",
  inputSchema: { type: "object" as const, properties: { entries: { type: "array" } } },
};
const request = { system: "You log food.", userMessage: "hello", tools: [tool] };

describe("anthropicLlmClient", () => {
  it("posts the model, effort, prompt, message and tools, allowing one tool call, to the Messages API", async () => {
    const anthropic = fakeAnthropic(messageResponse());

    await createAnthropicLlmClient(config, silentLogger(), anthropic.fetch).complete(request);

    const [sent] = anthropic.requests;
    expect(sent!.url).toBe("https://api.anthropic.com/v1/messages");
    expect(sent!.method).toBe("POST");
    expect(sent!.headers.get("authorization")).toBe("Bearer sk-ant-test");
    expect(await sent!.json()).toEqual({
      model: "claude-haiku-5-5",
      max_tokens: 4096,
      output_config: { effort: "low" },
      system: "You log food.",
      messages: [{ role: "user", content: "hello" }],
      tools: [
        {
          name: "log_food_entries",
          description: "Log foods.",
          input_schema: { type: "object", properties: { entries: { type: "array" } } },
        },
      ],
      tool_choice: { type: "auto", disable_parallel_tool_use: true },
    });
  });

  it("sends no tool_choice when there are no tools", async () => {
    const anthropic = fakeAnthropic(messageResponse());

    await createAnthropicLlmClient(config, silentLogger(), anthropic.fetch).complete({ ...request, tools: [] });

    expect(await anthropic.requests[0]!.json()).not.toHaveProperty("tool_choice");
  });

  it("returns the reply's text without surrounding whitespace, skipping thinking blocks", async () => {
    const anthropic = fakeAnthropic(
      messageResponse({
        content: [
          { type: "thinking", thinking: "", signature: "sig" },
          { type: "text", text: " Hi there! \n" },
        ],
      }),
    );

    const reply = await createAnthropicLlmClient(config, silentLogger(), anthropic.fetch).complete(request);

    expect(reply).toEqual({ text: "Hi there!", toolCalls: [] });
  });

  it("returns the reply's tool calls alongside its text", async () => {
    const anthropic = fakeAnthropic(
      messageResponse({
        content: [
          { type: "text", text: "Nice breakfast." },
          { type: "tool_use", id: "toolu_1", name: "log_food_entries", input: { entries: [] } },
        ],
        stop_reason: "tool_use",
      }),
    );

    const reply = await createAnthropicLlmClient(config, silentLogger(), anthropic.fetch).complete(request);

    expect(reply).toEqual({ text: "Nice breakfast.", toolCalls: [{ name: "log_food_entries", input: { entries: [] } }] });
  });

  it("throws when the reply was cut off by max_tokens, so a partial tool call is never used", async () => {
    const anthropic = fakeAnthropic(
      messageResponse({
        content: [{ type: "tool_use", id: "toolu_1", name: "log_food_entries", input: { entries: [] } }],
        stop_reason: "max_tokens",
      }),
    );

    const result = createAnthropicLlmClient(config, silentLogger(), anthropic.fetch).complete(request);

    await expect(result).rejects.toThrow(LlmError);
  });

  it("logs tokens and latency for the call, without the message text", async () => {
    const anthropic = fakeAnthropic(
      messageResponse({ usage: { input_tokens: 31, output_tokens: 12, cache_read_input_tokens: 4 } }),
    );
    const written: string[] = [];
    const logger = createLogger("info", { write: (line) => void written.push(line) });

    await createAnthropicLlmClient(config, logger, anthropic.fetch).complete(request);

    const lines = written.map((line) => JSON.parse(line));
    expect(lines).toContainEqual(
      expect.objectContaining({
        msg: "Called Claude",
        model: "claude-haiku-5-5",
        effort: "low",
        inputTokens: 31,
        outputTokens: 12,
        cacheReadInputTokens: 4,
        cacheCreationInputTokens: 0,
        latencyMs: expect.any(Number),
        stopReason: "end_turn",
      }),
    );
    expect(written.join("")).not.toContain("hello");
  });

  it("throws when the reply has neither text nor a tool call", async () => {
    const anthropic = fakeAnthropic(messageResponse({ content: [], stop_reason: "refusal" }));

    const result = createAnthropicLlmClient(config, silentLogger(), anthropic.fetch).complete(request);

    await expect(result).rejects.toThrow(LlmError);
    await expect(result).rejects.toThrow(/refusal/);
  });

  it("throws with Anthropic's status when the request fails", async () => {
    const anthropic = fakeAnthropic(
      Response.json(
        { type: "error", error: { type: "invalid_request_error", message: "model not found" } },
        { status: 400 },
      ),
    );

    const result = createAnthropicLlmClient(config, silentLogger(), anthropic.fetch).complete(request);

    await expect(result).rejects.toThrow(/400.*model not found/);
  });
});

function messageResponse(overrides: Record<string, unknown> = {}): Response {
  return Response.json({
    id: "msg_1",
    type: "message",
    role: "assistant",
    model: "claude-haiku-5-5",
    content: [{ type: "text", text: "Hi!" }],
    stop_reason: "end_turn",
    stop_sequence: null,
    usage: { input_tokens: 10, output_tokens: 5 },
    ...overrides,
  });
}

function fakeAnthropic(response: Response) {
  const requests: Request[] = [];
  const fetchFn: typeof fetch = async (input, init) => {
    requests.push(new Request(input, init));
    return response.clone();
  };
  return { fetch: fetchFn, requests };
}

function silentLogger() {
  return createLogger("silent");
}
