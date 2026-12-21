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

export function createGroqTranscriber(config: GroqTranscriberConfig, fetchFn: typeof fetch = fetch): Transcriber {
  return {
    async transcribe(audio) {
      const form = new FormData();
      form.append("file", audio.data, audio.fileName);
      form.append("model", config.model);
      // Naming the language skips Whisper's language detection, which is faster and avoids mis-detecting short notes.
      form.append("language", config.language);
      form.append("response_format", "json");
      form.append("temperature", "0");

      const response = await fetchFn(TRANSCRIPTIONS_URL, {
        method: "POST",
        headers: { Authorization: `Bearer ${config.apiKey}` },
        body: form,
        // grammY handles updates one at a time, so a hung request would stall every later message.
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      if (!response.ok) {
        throw new TranscriptionError(`Groq transcription failed with ${response.status}: ${await response.text()}`);
      }
      return transcriptionResponse.parse(await response.json()).text.trim();
    },
  };
}

export class TranscriptionError extends Error {
  override name = "TranscriptionError";
}

const TRANSCRIPTIONS_URL = "https://api.groq.com/openai/v1/audio/transcriptions";

const REQUEST_TIMEOUT_MS = 30_000;

const transcriptionResponse = z.object({ text: z.string() });
