# 13. Milestones

| # | Milestone | Done when |
|---|---|---|
| M0 | **Scaffold: "hello world" of every connection** | TypeScript project; `docker compose up` + `npm run dev` is all it takes to run; Drizzle migrations for `users` and `incoming_messages`; Zod-checked env config (fails fast); pino logs; owner guard (others ignored, attempt logged); `message_id` dedupe; owner `users` row created on first message; Vitest wired with one passing test. Over long polling: **any message** → `pong · message #N stored` (Telegram + Postgres); **voice note** → `🎤 "<transcript>"` (Groq); **text** → one-line Haiku 5.5 reply, tokens and latency logged (Claude). Each provider sits behind its final interface (`Transcriber`, `LlmClient`). No HTTP server yet. |
| M1 | **Text food logging** | Agent + `log_food_entries` (AI-supplied grams and per-100 g values, scaled in code) + reply with totals + voice/text undo (`undo_message`); `food_entries` migration; unit tests for the math; first 20 evaluation cases |
| M2 | **Voice** | The M0 Groq `Transcriber` feeds the agent; vocabulary hint; transcript shown in replies; latency per stage logged |
| M3 | **Profile, targets, weight** | `/start` onboarding, initial targets, weigh-ins with trend, Q&A tools, corrections; `targets` and `weigh_ins` migrations |
| M4 | **Proactive coaching** | End-of-day summary + weekly check-in with adaptive TDEE and voice/text apply (`apply_recommendation`); idempotent scheduler; `check_ins` and `scheduled_runs` migrations |
| M5 | **Deploy to Railway** | Hono HTTP server, webhook mode, migrations run on deploy, `/healthz`, production bot token, a week of real use |
| M6 | **P1 polish** | Personal foods, voice/text data export, `llm_usage` cost tracking |
| M7 | **USDA nutrition data** | `FoodDb` over USDA FoodData Central; batched `search_food`; `log_food_entries` takes an `fdc_id`; portion → grams from USDA portion data; AI values as the `≈` fallback; `food_cache` migration; evaluation set re-run to compare against v1 (§9.4) |

Before each milestone after M0, a short design review settles what this PRD deliberately leaves open for it (see §15, Deferred).

