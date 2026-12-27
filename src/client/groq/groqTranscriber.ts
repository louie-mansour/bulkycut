import { setTimeout } from "node:timers/promises";
import { z } from "zod";

export type Transcriber = {
  transcribe(audio: Audio): Promise<string>;
};

export type Audio = {
  data: Blob;
  fileName: string;
};

export type GroqTranscriberConfig = {
  apiKey: string;
  model: string;
  language: string;
};

export function createGroqTranscriber(
  config: GroqTranscriberConfig,
  fetchFn: typeof fetch = fetch,
  wait: (ms: number) => Promise<unknown> = setTimeout,
): Transcriber {
  return {
    async transcribe(audio) {
      const form = new FormData();
      form.append("file", audio.data, audio.fileName);
      form.append("model", config.model);
      // Naming the language skips Whisper's language detection, which is faster and avoids mis-detecting short notes.
      form.append("language", config.language);
      form.append("response_format", "json");
      form.append("temperature", "0");

      return withRetries(() => requestTranscription(form, config.apiKey, fetchFn), wait);
    },
  };
}

export class TranscriptionError extends Error {
  override name = "TranscriptionError";
}

class TransientTranscriptionError extends TranscriptionError {}

const TRANSCRIPTIONS_URL = "https://api.groq.com/openai/v1/audio/transcriptions";

// Per attempt. grammY handles updates one at a time, so a hung request would stall every later message.
const REQUEST_TIMEOUT_MS = 10_000;
const MAX_RETRIES = 2;
const FIRST_RETRY_DELAY_MS = 500;

const transcriptionResponse = z.object({ text: z.string() });

async function withRetries<T>(attempt: () => Promise<T>, wait: (ms: number) => Promise<unknown>): Promise<T> {
  for (let retries = 0; ; retries += 1) {
    try {
      return await attempt();
    } catch (err) {
      if (!(err instanceof TransientTranscriptionError) || retries === MAX_RETRIES) throw err;
    }
    await wait(FIRST_RETRY_DELAY_MS * 2 ** retries);
  }
}

async function requestTranscription(form: FormData, apiKey: string, fetchFn: typeof fetch): Promise<string> {
  let response: Response;
  let body: string;
  try {
    response = await fetchFn(TRANSCRIPTIONS_URL, {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}` },
      body: form,
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    body = await response.text();
  } catch (err) {
    throw new TransientTranscriptionError("Groq couldn't be reached or didn't answer in time", { cause: err });
  }
  if (!response.ok) {
    const message = `Groq transcription failed with ${response.status}: ${body}`;
    throw isTransient(response.status) ? new TransientTranscriptionError(message) : new TranscriptionError(message);
  }
  return parseTranscript(body);
}

function parseTranscript(body: string): string {
  try {
    return transcriptionResponse.parse(JSON.parse(body)).text.trim();
  } catch (err) {
    throw new TranscriptionError("Groq's response had no transcript", { cause: err });
  }
}

function isTransient(status: number): boolean {
  return status === 408 || status === 429 || status >= 500;
}
