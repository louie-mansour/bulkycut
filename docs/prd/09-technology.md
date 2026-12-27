# 9. Technology choices

## 9.1 Stack

| Layer | Choice | Why |
|---|---|---|
| Runtime | **Node.js 24 LTS + TypeScript** (strict mode) | As requested; the active LTS release |
| Telegram | **grammY** | Modern, TypeScript-first, supports both long polling and webhooks, good plugin ecosystem (e.g. conversations for onboarding) |
| HTTP server | grammY's `webhookCallback` on **Hono** (or Fastify) | Small; also serves the `/healthz` health-check endpoint |
| Database | **PostgreSQL** | Relational data with date-range queries; managed on Railway |
| ORM / migrations | **Drizzle ORM + drizzle-kit** | TypeScript-native, lightweight, plain SQL migrations |
| Validation | **Zod** | Validates tool inputs and environment variables |
| Scheduling | **node-cron** (in-process) | A single instance is enough; idempotency tables protect against duplicates |
| Logging | **pino** | Structured logs that work well with Railway |
| Testing | **Vitest** | Unit tests for the nutrition math, plus an evaluation set for the agent (§11) |
| Local dev | **Docker Compose** (Postgres) + `tsx watch` | One command to run |

## 9.2 AI model: Claude (Anthropic API)

You asked me to choose and to weigh cost. I recommend **Claude Haiku 5.5** (`claude-haiku-5-5`) as the default model for everything, with the model **and effort** configurable per task by environment variables. Logging and Q&A run at **`low` effort** (Haiku 5.5 defaults to `medium` with adaptive thinking; `low` cuts latency toward NFR-1). The evaluation set (§11) decides whether `low` gives accurate enough nutrition values:

| Task | Default model | Why |
|---|---|---|
| Food and weight parsing, nutrition estimates, tool calls, Q&A | **Haiku 5.5** | Built for high-volume extraction and routing; supports tool use; very cheap |
| Weekly check-in message | Haiku 5.5 (option: Sonnet 5.5) | Code calculates the numbers; the AI only writes them up |

**Pricing** ([Anthropic pricing](https://platform.claude.com/docs/en/about-claude/pricing)):

| Model | Input | Output | Cache hit |
|---|---|---|---|
| Haiku 5.5 (prompts up to 100k tokens) | $0.10 / MTok | $0.50 / MTok | $0.01 / MTok |
| Sonnet 5.5 | $2 / MTok | $10 / MTok | $0.10 / MTok |

(MTok = one million tokens.)

**Estimated cost per meal log:** about 3 agent turns × ~5k input tokens plus ~800 output tokens comes to **~$0.002 on Haiku**, or ~$0.04 on Sonnet. At ~15 messages a day:
- **Haiku: about $1/month**
- Sonnet: about $10–17/month (less with prompt caching)

**Why Claude over OpenAI:**
- Haiku 5.5 is priced well below comparable models.
- Claude handles multi-step tool calls reliably (log → reply, and later search → pick a match → log).
- Strict tool use keeps tool inputs to the JSON schema. Haiku still breaks it occasionally, so code validates each call and asks again once if it's malformed. It also asks again once if a single logged food doesn't account for the whole message, because Haiku rarely but sometimes leaves the others out.

**The trade-off:** two vendors (Anthropic for the AI, plus an STT provider) instead of one. That's acceptable, because STT sits behind an interface anyway.

**Fallback plan:** if the evaluation set (§11) shows Haiku misjudging nutrition values or portions, first raise the effort (`LLM_EFFORT=medium`), then switch model (`LLM_MODEL=claude-sonnet-5-5`). Both are environment-variable changes, not code. The cost is still well within budget. If neither passes, move the USDA lookup (M7) forward.

**Prompt caching:** mark the system prompt and tool definitions as cacheable. These are identical on every request, so cache hits make that part almost free. Haiku 5.5's minimum cacheable prompt is 512 tokens, which the system prompt plus tool definitions easily exceed. (Pricing verified against the Haiku 5.5 docs on 2026-12-19.)

## 9.3 Speech-to-text

The AI model receives text, so voice notes need a separate STT step.

| Provider | Approx. price | Notes |
|---|---|---|
| **Groq: Whisper large-v3-turbo** *(recommended)* | ~$0.04 per audio hour (~$0.0007/min) | Cheapest and very fast; OpenAI-compatible API; free tier with rate limits |
| OpenAI: gpt-4o-mini-transcribe | ~$0.003/min | Fallback; slightly better on noisy audio |
| Deepgram: Nova-3 | ~$0.004–0.008/min | Strong, but no advantage for short voice notes |

At ~10 voice notes a day of ~20 seconds each (~100 minutes a month), **every option costs under $0.50/month**. Groq wins on speed, which matters most here because it sits on the critical path to the reply.

- **Vocabulary hint:** pass a prompt or keyword list with food and unit terms (*"grams, oz, cottage cheese, Greek yogurt…"*) to improve accuracy.
- **Verify during the first spike:** that OGG/Opus files are accepted as-is, without converting to another format first.

Prices are from third-party comparisons and should be confirmed on each provider's pricing page: [convertaudiototext](https://convertaudiototext.com/blog/speech-to-text-api-pricing-2026), [spokenly](https://spokenly.app/blog/free-speech-to-text-apis), [lmmarketcap](https://lmmarketcap.com/openai-whisper-pricing).

## 9.4 Nutrition data
- **v1: the AI model's own knowledge.** The agent supplies per-100 g calories, protein, carbs, fat and alcohol for each food, from what the model learned in training. No external API, key or cache. This gets the app running with one less integration. The cost: no traceable source per entry, and values can drift for unusual foods or preparations. The evaluation set (§11) measures that drift.
- **M7: USDA FoodData Central** behind a `FoodDb` interface. Free API key, 1,000 requests per hour by default ([API guide](https://fdc.nal.usda.gov/api-guide)); search *Foundation* and *SR Legacy* before *Branded*. Once it's in:
  - A batched `search_food` tool lets the AI pick a match per item, and `log_food_entries` takes an `fdc_id` instead of AI-supplied values.
  - Code converts portions to grams using USDA portion data (`grams_source = usda_portion`).
  - Entries store `source = usda` with the FDC ID. The AI's own values become the fallback when no reasonable match exists, and those entries are marked `≈`.
  - A `food_cache` table caches lookups.
- **Later (§14):** Open Food Facts for packaged goods, as a second `FoodDb`.

## 9.5 Hosting: Railway
- **Hobby plan: $5/month, which includes $5 of usage** ([Railway docs](https://docs.railway.com/reference/pricing)). A small always-on Node service plus a small Postgres instance should come to about **$5–8/month**.
- **Keep the service always-on (don't enable sleeping):** in-process cron jobs don't fire while the service is asleep.
- **Alternatives considered:**
  - **Fly.io + Neon:** similar cost; more setup.
  - **Cloudflare Workers + D1:** cheapest, but cron and long-running agent calls fit Workers less well.
  - **Verdict:** Railway is the simplest fit.

## 9.6 Estimated monthly cost

| Item | $/month |
|---|---|
| Railway (service + Postgres) | 5–8 |
| Claude Haiku 5.5 | ~1 |
| Groq STT | < 0.25 |
| USDA FDC (from M7) | 0 |
| **Total** | **≈ $6–10** |

