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

  it("throws with Groq's status and message when the request fails", async () => {
    const groq = fakeGroq(new Response('{"error":{"message":"file must be one of …"}}', { status: 400 }));

    const result = createGroqTranscriber(config, groq.fetch).transcribe(audio);

    await expect(result).rejects.toThrow(TranscriptionError);
    await expect(result).rejects.toThrow(/400.*file must be one of/);
  });

  it("throws when the response has no transcript", async () => {
    const groq = fakeGroq(Response.json({ unexpected: true }));
    await expect(createGroqTranscriber(config, groq.fetch).transcribe(audio)).rejects.toThrow();
  });
});

function fakeGroq(response: Response) {
  const requests: Request[] = [];
  const fetchFn: typeof fetch = async (input, init) => {
    requests.push(new Request(input, init));
    return response;
  };
  return { fetch: fetchFn, requests };
}
