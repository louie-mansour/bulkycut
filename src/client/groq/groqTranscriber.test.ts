import { describe, expect, it } from "vitest";
import { createGroqTranscriber, TranscriptionError } from "./groqTranscriber.js";

const config = { apiKey: "gsk_test", model: "whisper-large-v3-turbo", language: "en" };
const audio = { data: new Blob(["OggS fake opus"], { type: "audio/ogg" }), fileName: "voice-note.ogg" };

describe("groqTranscriber", () => {
  it("posts the audio and settings to Groq's transcription endpoint", async () => {
    const groq = fakeGroq(Response.json({ text: "hi" }));

    await createGroqTranscriber(config, groq.fetch).transcribe(audio);

    const [request] = groq.requests;
    expect(request!.url).toBe("https://api.groq.com/openai/v1/audio/transcriptions");
    expect(request!.method).toBe("POST");
    expect(request!.headers.get("authorization")).toBe("Bearer gsk_test");
    const form = await request!.formData();
    expect(form.get("model")).toBe("whisper-large-v3-turbo");
    expect(form.get("language")).toBe("en");
    expect(form.get("response_format")).toBe("json");
    const file = form.get("file") as File;
    expect(file.name).toBe("voice-note.ogg");
    expect(await file.text()).toBe("OggS fake opus");
  });

  it("returns the transcript without surrounding whitespace", async () => {
    const groq = fakeGroq(Response.json({ text: " Two slices of toast. " }));
    expect(await createGroqTranscriber(config, groq.fetch).transcribe(audio)).toBe("Two slices of toast.");
  });

  it("throws Groq's status and message, without retrying, when Groq rejects the request", async () => {
    const groq = fakeGroq(new Response('{"error":{"message":"file must be one of …"}}', { status: 400 }));

    const result = createGroqTranscriber(config, groq.fetch, groq.wait).transcribe(audio);

    await expect(result).rejects.toThrow(TranscriptionError);
    await expect(result).rejects.toThrow(/400.*file must be one of/);
    expect(groq.requests).toHaveLength(1);
  });

  it.each([
    ["has no transcript", Response.json({ unexpected: true })],
    ["isn't JSON", new Response("<html>")],
  ])("throws a TranscriptionError when the response %s", async (_case, response) => {
    const groq = fakeGroq(response);
    const result = createGroqTranscriber(config, groq.fetch, groq.wait).transcribe(audio);
    await expect(result).rejects.toThrow(TranscriptionError);
  });

  it("retries twice, waiting longer each time, then throws", async () => {
    const groq = fakeGroq(new Response("overloaded", { status: 503 }));

    const result = createGroqTranscriber(config, groq.fetch, groq.wait).transcribe(audio);

    await expect(result).rejects.toThrow(TranscriptionError);
    await expect(result).rejects.toThrow(/503.*overloaded/);
    expect(groq.requests).toHaveLength(3);
    expect(groq.waits).toEqual([500, 1000]);
  });

  it.each([
    ["a rate limit", new Response("slow down", { status: 429 })],
    ["a server error", new Response("oops", { status: 500 })],
    ["a connection error", new TypeError("fetch failed")],
    ["a timeout", new DOMException("The operation was aborted due to timeout", "TimeoutError")],
  ])("sends the audio again after %s", async (_case, failure) => {
    const groq = fakeGroq(failure, Response.json({ text: "two eggs" }));

    expect(await createGroqTranscriber(config, groq.fetch, groq.wait).transcribe(audio)).toBe("two eggs");

    expect(groq.requests).toHaveLength(2);
    const resent = (await groq.requests[1]!.formData()).get("file") as File;
    expect(await resent.text()).toBe("OggS fake opus");
  });

  it("throws a TranscriptionError when Groq can never be reached", async () => {
    const groq = fakeGroq(new TypeError("fetch failed"));

    const result = createGroqTranscriber(config, groq.fetch, groq.wait).transcribe(audio);

    await expect(result).rejects.toThrow(TranscriptionError);
    expect(groq.requests).toHaveLength(3);
  });
});

// Answers each request with the next response in turn, repeating the last one. An Error is thrown instead.
function fakeGroq(...responses: (Response | Error)[]) {
  const requests: Request[] = [];
  const waits: number[] = [];
  const fetchFn: typeof fetch = async (input, init) => {
    requests.push(new Request(input, init));
    const response = responses[Math.min(requests.length, responses.length) - 1]!;
    if (response instanceof Error) throw response;
    return response.clone();
  };
  return { fetch: fetchFn, requests, wait: async (ms: number) => void waits.push(ms), waits };
}
