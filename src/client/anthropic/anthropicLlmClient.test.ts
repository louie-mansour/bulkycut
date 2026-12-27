import { describe, expect, it } from "vitest";
import { createAnthropicLlmClient, LlmError } from "./anthropicLlmClient.js";
import { createLogger } from "../../logger/logger.js";

const config = { apiKey: "sk-ant-test", model: "claude-haiku-5-5", effort: "low" } as const;
const tool = {
  name: "log_food_entries",
  description: "Log foods.",
  inputSchema: {
    type: "object" as const,
    properties: { entries: { type: "array", items: { type: "integer", minimum: 1 } } },
    required: ["entries"],
  },
};
const request = { system: "You log food.", userMessage: "hello", tools: [tool] };

describe("anthropicLlmClient", () => {
  it("posts the model, effort, cached prompt, message and strict tools, allowing one tool call, to the Messages API", async () => {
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
      system: [{ type: "text", text: "You log food.", cache_control: { type: "ephemeral", ttl: "1h" } }],
      messages: [{ role: "user", content: "hello" }],
      tools: [
        {
          name: "log_food_entries",
          description: "Log foods.",
          input_schema: {
            type: "object",
            properties: { entries: { type: "array", items: { type: "integer", description: "{minimum: 1}" } } },
            required: ["entries"],
            additionalProperties: false,
          },
          strict: true,
        },
      ],
      tool_choice: { type: "auto", disable_parallel_tool_use: true },
    });
  });

  it("keeps string patterns in the strict schema, so Claude can't write anything else", async () => {
    const anthropic = fakeAnthropic(messageResponse());
    const calories = { type: "string", pattern: "^[0-9]{1,3}$" };
    const inputSchema = {
      type: "object" as const,
      properties: { entries: { type: "array", items: { type: "object", properties: { calories } } } },
    };

    await createAnthropicLlmClient(config, silentLogger(), anthropic.fetch).complete({
      ...request,
      tools: [{ ...tool, inputSchema }],
    });

    const sent = (await anthropic.requests[0]!.json()) as { tools: { input_schema: typeof inputSchema }[] };
    expect(sent.tools[0]!.input_schema.properties.entries.items.properties.calories).toMatchObject(calories);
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

    await expect(result).rejects.toThrow(LlmError);
    await expect(result).rejects.toThrow(/400.*model not found/);
    expect(anthropic.requests).toHaveLength(1);
  });

  it("retries an overloaded request twice, then throws", async () => {
    const anthropic = fakeAnthropic(overloaded(), overloaded(), overloaded());

    const result = createAnthropicLlmClient(config, silentLogger(), anthropic.fetch).complete(request);

    await expect(result).rejects.toThrow(LlmError);
    expect(anthropic.requests).toHaveLength(3);
  });

  it("succeeds when a retry gets through", async () => {
    const anthropic = fakeAnthropic(overloaded(), messageResponse());

    const reply = await createAnthropicLlmClient(config, silentLogger(), anthropic.fetch).complete(request);

    expect(reply).toEqual({ text: "Hi!", toolCalls: [] });
    expect(anthropic.requests).toHaveLength(2);
  });

  it("retries when Anthropic can't be reached", async () => {
    const anthropic = fakeAnthropic(new TypeError("fetch failed"), messageResponse());

    const reply = await createAnthropicLlmClient(config, silentLogger(), anthropic.fetch).complete(request);

    expect(reply).toEqual({ text: "Hi!", toolCalls: [] });
  });

  it.each(["end_turn", "refusal"])("ignores a tool call when Claude stopped with %s", async (stopReason) => {
    const anthropic = fakeAnthropic(
      messageResponse({
        content: [{ type: "tool_use", id: "toolu_1", name: "log_food_entries", input: { entries: [] } }],
        stop_reason: stopReason,
      }),
    );

    const result = createAnthropicLlmClient(config, silentLogger(), anthropic.fetch).complete(request);

    await expect(result).rejects.toThrow(LlmError);
  });
});

// retry-after-ms keeps the SDK's backoff out of the test's run time.
function overloaded(): Response {
  return Response.json(
    { type: "error", error: { type: "overloaded_error", message: "Overloaded" } },
    { status: 529, headers: { "retry-after-ms": "1" } },
  );
}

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

// Answers each request with the next response in turn, repeating the last one. An Error is thrown instead.
function fakeAnthropic(...responses: (Response | Error)[]) {
  const requests: Request[] = [];
  const fetchFn: typeof fetch = async (input, init) => {
    requests.push(new Request(input, init));
    const response = responses[Math.min(requests.length, responses.length) - 1]!;
    if (response instanceof Error) throw response;
    // Not response.clone(): the SDK cancels a failed response's body before retrying, and cancelling one branch of a
    // cloned body waits for the other branch, which is never read.
    return new Response(await response.clone().text(), response);
  };
  return { fetch: fetchFn, requests };
}

function silentLogger() {
  return createLogger("silent");
}
