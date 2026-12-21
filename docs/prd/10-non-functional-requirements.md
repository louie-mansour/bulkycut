# 10. Non-functional requirements
- **NFR-1, latency:** a voice note gets its reply in under 6 s at the median and under 12 s at the 95th percentile. The bot shows a "typing…" indicator straight away.
- **NFR-2, reliability:** no lost entries across restarts or deploys. Webhook updates are deduplicated. Retry STT and AI calls with exponential backoff, up to 2 retries, and send a clear error message if they still fail.
- **NFR-3, security:**
  - restrict use to the owner's Telegram ID
  - verify the webhook `secret_token`
  - keep all secrets in environment variables, never in the repo
  - Postgres is not publicly exposed in production
- **NFR-4, privacy:** don't store audio files once transcribed; keep only the transcript.
- **NFR-5, observability:**
  - structured logs per message (update ID, latency per stage, tokens used)
  - a `/healthz` health-check endpoint (from M5, when the HTTP server arrives)
  - an `llm_usage` table for checking costs
- **NFR-6, data ownership (P1):** ask *"export my data"* and the bot sends a CSV of all entries and weigh-ins.

