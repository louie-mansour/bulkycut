# Bulky-Cut

A single-user Telegram bot for logging food and weight by voice or text. See [docs/prd/](docs/prd/README.md) and [docs/milestones.md](docs/milestones.md).

## Run locally

Requires Node 24+ and Docker.

```sh
cp .env.example .env      # then set TELEGRAM_BOT_TOKEN (your *dev* bot), OWNER_TELEGRAM_ID, GROQ_API_KEY and ANTHROPIC_API_KEY
npm install
docker compose up -d      # Postgres 17 on localhost:5433
npm run db:migrate        # apply migrations
npm run dev               # bot over long polling, reloads on change
```

Every environment variable is listed in [.env.example](.env.example) and validated at startup by `src/config/config.ts`. A missing or invalid value stops the app with a message naming each bad variable. Secrets live only in `.env`, which is git-ignored.

Logs are JSON lines from pino (what Railway expects); `npm run dev` pipes them through `pino-pretty` for reading, and also appends the JSON to `logs/dev.jsonl` (git-ignored). Set `LOG_LEVEL=debug` for more detail.

The bot answers only `OWNER_TELEGRAM_ID`; anyone else gets no reply, and each attempt is logged as a warning with their user ID. Message @userinfobot on Telegram to find your ID.

Use a separate dev bot from @BotFather. Telegram allows only one way of receiving updates per token, so the dev bot (long polling) and the production bot (webhook) must differ.

## Voice notes

Voice notes are transcribed by Groq's `whisper-large-v3-turbo` (`STT_MODEL`) behind the `Transcriber` interface (`src/client/transcriber.ts`). Get a key at console.groq.com/keys.

**Format: no conversion.** Telegram voice notes are Opus audio in an Ogg container. Groq accepts `ogg` (its list: flac, mp3, mp4, mpeg, mpga, m4a, ogg, wav, webm), so the bytes are sent unchanged and no ffmpeg is needed. One catch: Telegram serves them with a `.oga` path, and `oga` is not on Groq's list, so the file is renamed to `voice-note.ogg` before upload.

**Audio files** that Telegram shows in its audio player, such as an `.m4a` recording, are handled like voice notes, with the same length limit, and are stored with `input_type` `voice`. They keep their own extension, except `.opus`, which is also renamed to `.ogg`. A recording that Telegram delivers as a plain document is turned away, because a document has no duration to check against the limit.

**Privacy.** Audio is downloaded into memory, sent to Groq, and dropped. It is never written to disk or the database (NFR-4).

**Failures.** A failed transcription is retried up to 2 times with exponential backoff (connection errors, 10 s timeouts, 408s, 429s, 5xx responses). If it still fails, or Groq rejects the file, the bot replies "⚠️ I couldn't transcribe that recording, and nothing was logged. Please send it again, or type it instead." (PRD NFR-2).

**Cost.**
- Groq charges $0.04 per audio hour for `whisper-large-v3-turbo`. `whisper-large-v3` is $0.111 per hour and not worth the extra for short notes.
- Every request is billed as at least 10 s, so a 3 s note costs the same as a 10 s one. That's about $0.0001 per note.
- The free plan should cover single-user use. Its limits (per Groq's docs) are 10 requests/min, 100 requests/day and 7,200 audio seconds/day.
- A resent voice note is skipped before it is downloaded, so it is never transcribed twice.
- A note longer than `MAX_VOICE_NOTE_SECONDS` (default 120) is declined without being downloaded.
- `STT_LANGUAGE` (default `en`) skips language detection, which makes transcription faster and keeps short notes from being detected as the wrong language.

## Claude

Messages and voice transcripts go to one agent (`src/service/agent.ts`) behind the `LlmClient` interface (`src/client/anthropic/anthropicLlmClient.ts`), using the official `@anthropic-ai/sdk`. Create an API key in the Claude Console at platform.claude.com and set `ANTHROPIC_API_KEY`.

- A food log takes one Claude call: the agent calls `log_food_entries` with per-100 g values, code scales them by grams, saves the entries and renders the reply (PRD §12.1).
- `DEFAULT_TIMEZONE` (IANA name, default `UTC`) sets `log_date`, with a 3:00 am rollover, until onboarding stores your own timezone (M3).
- `LLM_MODEL` (default `claude-haiku-5-5`) and `LLM_EFFORT` (default `low`; one of `low`, `medium`, `high`, `xhigh`, `max`) choose the model and effort. Raising effort, then changing model, is the fallback if quality falls short (PRD §9.2).
- The system prompt and tool definitions are cached for an hour (messages are usually more than the default 5 minutes apart), and tools use strict tool use, so their input nearly always matches the schema. Zod checks it anyway, along with the limits strict mode can't express, such as positive grams. If the input is malformed, the agent asks Claude once more and logs a warning. It does the same when Claude logs a single food but the message has words that food doesn't account for, since Haiku occasionally leaves the other foods out; the second answer is used only if it logs more. `RETRY_LEFT_OUT_FOODS=false` (default `true`) turns this second check off, since chatty messages about one food trigger it needlessly and take a couple of seconds longer. The agent also asks once more when a food's calories are far from what its protein, carbs, fat and alcohol add up to, and uses the second answer only if fewer foods are off.
- The SDK retries a failed call up to 2 times with exponential backoff (connection errors, timeouts, 429s, 5xx responses). If the call still fails, or Claude's reply can't be used, the bot replies "⚠️ I couldn't process that, and nothing was logged. Please send it again." (PRD NFR-2).
- A "typing…" indicator is sent as soon as a text or voice message arrives, and refreshed until the reply is sent (PRD NFR-1).

## Latency

Every text or voice message ends with one `Handled message` log line:

| Field | Meaning |
|---|---|
| `updateId`, `inputType`, `voiceNoteSeconds` | Which message it was |
| `outcome` | The kind of reply (`foodLogged`, `agentText`, `agentFailed`, …), `redelivery` for a skipped resend, or `error` |
| `totalMs` | From the bot picking the message up to Telegram accepting the reply |
| `downloadMs`, `sttMs`, `agentMs`, `replyMs` | Time per stage; a stage that didn't run is left out. The rest of `totalMs` is mostly the database |
| `agentTurnsMs` | One time per Claude call, so more than one means it was asked again |
| `inputTokens`, `outputTokens`, `cacheReadInputTokens`, `cacheCreationInputTokens` | Added up over the Claude calls that returned |
| `waitMs` | From sending to pickup, not part of `totalMs`; up to a second too high, since Telegram gives whole seconds |

`npm run latency` summarises `logs/dev.jsonl`: median, 95th percentile and slowest messages by stage, against the voice note targets (median under 6 s, 95th percentile under 12 s, PRD NFR-1).

## Scripts

| Script | What it does |
|---|---|
| `npm run dev` | Run the bot with `tsx watch` |
| `npm test` | Run all tests once. Needs `docker compose up`: `*.db.test.ts` files run against a separate `bulky_cut_test` database, created and migrated automatically (override with `TEST_DATABASE_URL`) |
| `npm run eval` or `make eval` | Score the agent on known messages against USDA values, with real Claude calls (5 per message). Exits with 1 if a target is missed. Try another model with `LLM_MODEL=… npm run eval` (or `LLM_EFFORT=…`) |
| `npm run latency` | Summarise latency from `logs/dev.jsonl`, or from another file of JSON logs: `npm run latency -- <file>` |
| `npm run typecheck` | Type-check with `tsc` |
| `npm run db:generate` | Generate a migration from `src/db/schema.ts` |
| `npm run db:migrate` | Apply pending migrations |
