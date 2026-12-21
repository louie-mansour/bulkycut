# Bulky-Cut — Product Requirements Document

| | |
|---|---|
| **Status** | Draft v3 (v1 uses the AI model's own nutrition knowledge; USDA moved to M7, 2026-12-21) |
| **Date** | 2026-12-21 |
| **Owner** | Louie M |
| **Scope** | Personal, single-user Telegram bot |

---

## 1. Summary

Bulky-Cut is a Telegram bot for logging food and body weight by voice. You send a voice note (or text) such as *"This morning I had 2 slices of toast and 200 grams of cottage cheese."* The backend transcribes it. An AI agent then splits the meal into foods and quantities, estimates each one's nutrition values from its own knowledge, and saves the calories and macros. (USDA nutrition database lookup arrives in M7; see §13.) You can also send your morning weight. The app compares your weight trend with what you eat against your goal (bulk, cut or maintain), tells you whether you're on track, and recommends calorie changes.

## 2. Goals and non-goals

### Goals
1. **Low-friction logging.** Logging a meal should take one voice note and no forms.
2. **Good-enough macros, from tested code.** In v1, the AI model supplies nutrition values per 100 g from its own knowledge, and code does all the arithmetic. The evaluation set (§11) checks those values against USDA reference data. If they drift too far, the USDA lookup (M7) moves forward.
3. **Running totals.** You can see at any time what you've eaten today against your targets.
4. **Goal coaching.** Use the weight trend and intake data to say whether you're on pace, and recommend calorie changes based on evidence.
5. **Cheap to run.** Target under $10/month in total, hosting included.
6. **Runs locally first**, then deploys to Railway with no code changes beyond environment variables.

### Non-goals (v1)
- Multiple users, public sign-up, billing.
- A web or mobile UI beyond Telegram.
- Inline buttons and slash commands (other than `/start`, which Telegram sends on first open). Every action is a voice or text message.
- Fiber and other micronutrients (vitamins, minerals, sodium).
- Pausing the goal for refeeds or diet breaks (see §14, Future).
- Logging food from photos or barcodes (see §14, Future).
- Looking foods up in a nutrition database before M7 (USDA FoodData Central, §9.4). Open Food Facts comes later (see §14, Future).
- Workout tracking.
- Medical or clinical nutrition advice.

## 3. User stories

| # | As a user, I want to… | So that… |
|---|---|---|
| U1 | send a voice note describing what I ate | I can log while eating without typing |
| U2 | log several foods and meals in one message (*"breakfast was X, and for a snack I had Y"*) | I don't have to send one message per item |
| U3 | get an immediate reply with the breakdown and today's running totals | I know what I've used and what's left |
| U4 | undo or correct an entry (*"actually it was 3 slices"*, *"delete the shrimp"*) | mistakes are easy to fix |
| U5 | log my weight each morning by voice (*"182.4 this morning"*) | the app can track my trend |
| U6 | ask *"how much protein do I have left?"* or *"what did I eat yesterday?"* | I can plan the rest of the day |
| U7 | get an end-of-day summary each evening | I can see how the day went without asking |
| U8 | get a weekly check-in saying whether I'm on pace for my goal, with a calorie recommendation | I can change course early |
| U9 | set up my profile and goal once (stats, goal, target rate) | targets are calculated for me |
| U10 | log food for an earlier time (*"yesterday I forgot to log a protein bar"*) | my history stays complete |
| U11 | have the bot remember my usual foods (*"my usual shake"*) | repeat entries are quick and consistent |

## 4. Functional requirements

Priority: **P0** = MVP, **P1** = shortly after MVP, **P2** = nice to have.

### 4.1 Input and transcription
- **FR-1 (P0):** Accept Telegram **voice notes**, **audio files** and **text messages**.
- **FR-2 (P0):** Download voice notes using the Telegram Bot API `getFile` method (they arrive as OGG/Opus files) and send them to a speech-to-text (STT) service.
- **FR-3 (P0):** Start every reply to a voice note with the transcript (`🎤 "…"`), so transcription mistakes are visible.
- **FR-4 (P0):** Ignore messages from any Telegram user ID except the configured owner. Give no reply, and log the attempt.
- **FR-5 (P0):** Never process the same message twice. Deduplicate on Telegram's `message_id` (unique per user), because Telegram resends webhook updates that aren't acknowledged. Not on `update_id`: after a week with no updates, Telegram picks the next `update_id` at random, so an old one can repeat.

### 4.2 Food logging
- **FR-6 (P0):** The agent extracts every food item along with its **quantity**, **unit**, **meal type** (breakfast, lunch, dinner, snack) and **date**. Meal type comes from what you say, or from the time of day if you don't say. Date defaults to today, and phrases like "yesterday" are understood.
- **FR-7 (P0):** **Nutrition values come from the AI model's own knowledge**; v1 has no nutrition database (§9.4). All items go in **one `log_food_entries` call**, which takes per item `{food_name, quantity, unit, grams, grams_stated, meal_type, log_date, assumption, per-100 g calories, protein, carbs, fat, alcohol}`. The AI never passes per-portion macros. Grams the user states are used as-is (`grams_source = stated`). Otherwise the AI estimates grams from the portion (for example *1 slice = 28 g*), and the entry is stored with `grams_source = llm_estimate`.
- **FR-8 (P0):** **Code** calculates the portion's calories, protein, carbs, fat and alcohol by scaling the per-100 g values by grams. The per-100 g calories include alcohol at 7 kcal/g. The AI never does the arithmetic.
- **FR-9:** *Removed in v3.* Every v1 entry is an AI estimate (`source = llm`), so replies don't mark entries with `≈`. The marker comes back with the USDA lookup in M7.
- **FR-10 (P0):** **Log immediately; don't ask for confirmation.** Each entry is saved as soon as it's parsed. The reply shows each item, its macros, any assumption made (for example *"assumed whole-wheat toast"*), and today's running totals against targets.
- **FR-11 (P0):** **Undo/edit, by voice or text only (no buttons).**
  - *"Undo that"* / *"scratch the last one"* calls an `undo_message` tool, which soft-deletes every entry one earlier message logged (by `incoming_message_id`). It targets the most recent message that logged entries unless the agent identifies an earlier one from context (*"undo breakfast"*).
  - Corrections like *"make that 3 slices"* **edit the row in place**; *"remove the shrimp"* soft-deletes it (marked deleted rather than removed). Corrections themselves can't be undone; you fix a bad correction with another correction.
  - Undoing a message removes its entries in their current (corrected) state.
- **FR-12 (P0):** Ask a follow-up question **only** when an estimate is impossible (for example *"I had some of that"*). Vague but estimable inputs such as *"a bowl of pasta"* are logged with the assumption stated.
- **FR-12a (P0):** A weight given for meat or grains without saying cooked or raw is assumed **cooked**, and the reply says so.
- **FR-13 (P1):** **Personal foods.** Remember foods you've defined (*"my shake is 2 scoops whey and 300 ml whole milk"*), and use their stored values instead of the AI's estimate.
- **FR-14:** *Moved to §14 (Future) in v3:* Open Food Facts lookup. USDA lookup is M7.

### 4.3 Weight logging
- **FR-15 (P0):** Recognize weigh-ins (*"182.4 this morning"*, *"weighed in at 180"*) and save them in **lbs**, one per day. Logging again on the same day replaces the earlier value.
- **FR-16 (P0):** Reply with the weigh-in, the **trend weight** (see §7) and the change since last week's trend. A wrong weigh-in is fixed by sending the right weight (it replaces the day's value); there is no undo for weigh-ins.

### 4.4 Queries
- **FR-17 (P0):** Answer natural-language questions about logged data: today's totals and what's left, a past day, the last 7 days, the weight trend.
- **FR-18:** *Removed.* No slash commands other than `/start`; everything is asked by voice or text.

### 4.5 Profile, goals and targets
- **FR-19 (P0):** **Onboarding** through `/start`, by voice or text: sex, age, height, current weight, activity level, goal (`bulk` | `cut` | `maintain`), target rate (§7.3 gives defaults), timezone, end-of-day summary time, and weekly check-in day.
- **FR-20 (P0):** Calculate initial targets (§7.1). Store every target change as a new dated row, so the history is kept.
- **FR-21 (P0):** You can change the goal or target rate at any time (*"switch me to a cut at 1 lb a week"*). Targets are then recalculated.

### 4.6 Proactive messages
- **FR-22 (P0):** **End-of-day summary**, sent at your configured local time (default 21:00). It shows totals against targets, a short per-meal breakdown, and protein hit or missed. It isn't sent if nothing was logged that day; instead you get a one-line nudge.
- **FR-23 (P0):** **Weekly check-in**, sent on your configured day (default Sunday) after the morning weigh-in, or at 12:00 local time if there's no weigh-in by then. It includes the actual vs. expected rate of change, estimated TDEE (total daily energy expenditure), how many days were logged, an on-track/off-track verdict, and a recommended new calorie target (§7.4), ending with a question such as *"Want me to move you to 3,250?"*
- **FR-23a (P0):** **Applying a recommendation, by voice or text.** Replying *"yes"* / *"apply it"* calls an `apply_recommendation` tool, which applies the latest check-in's recommendation if it hasn't been applied yet and writes a new `targets` row (`source = adaptive`). An unanswered recommendation stays pending until the next check-in replaces it. Recommendations are **never applied automatically**.
- **FR-24 (P0):** Scheduled jobs are **idempotent**: each one records that it ran for a given date or week, so restarts and redeploys never cause duplicate messages.

## 5. Decision: store each entry as it's logged, not at the end of the day

You asked whether to store data at the end of the day. **Recommendation: save every food entry as soon as it's logged, and calculate daily totals by querying.**

| Concern | End-of-day storage | Store as you go |
|---|---|---|
| Server restart or Railway redeploy mid-day | **The day's data is lost** (it was held in memory) | Nothing lost |
| Running totals and *"what's left today?"* | Needs a separate in-memory store anyway | One simple SQL query |
| Undo or correct an earlier entry | Harder; nothing has been saved yet | Update or soft-delete a row |
| Late-night snacks and timezone edge cases | Need to decide when the batch closes | Each entry has its own timestamp and `log_date` |
| Auditing a past estimate | Lost once rolled into totals | Every item is kept with its per-100 g values and assumptions |

There is no real advantage to batching at the end of the day. Daily totals can be calculated from the rows whenever they're needed. With a single user that's effectively free, and a materialized view (a stored query result) can be added later if ever needed.

## 6. Architecture

```
 ┌──────────────┐  voice / text  ┌───────────────────────────────────────────────┐
 │   Telegram   │ ─────────────▶ │  Bot service (Node + TypeScript, grammY)      │
 │    client    │ ◀───────────── │                                               │
 └──────────────┘    replies     │  1. Auth guard (owner ID) + update dedupe     │
                                 │  2. Voice? → download → STT → transcript      │
                                 │  3. Agent loop (Claude + tools)               │
                                 │       ├─ log_food_entries → Postgres          │
                                 │       ├─ edit/delete_entry→ Postgres          │
                                 │       ├─ undo_message     → Postgres          │
                                 │       ├─ log_weight       → Postgres          │
                                 │       ├─ get_summary      → Postgres          │
                                 │       ├─ update_profile   → Postgres          │
                                 │       └─ apply_recommendation → Postgres      │
                                 │  4. Format reply (text only, no buttons)      │
                                 │                                               │
                                 │  Scheduler (node-cron, in-process)            │
                                 │       ├─ end-of-day summary                   │
                                 │       └─ weekly check-in (code math + Claude) │
                                 └───────────────┬───────────────────────────────┘
                                                 │
                                         ┌───────▼───────┐
                                         │  PostgreSQL   │
                                         └───────────────┘
```

**Key design principles**
1. **The AI understands the request; code does the arithmetic.** The AI parses language, supplies per-100 g nutrition values and gram estimates, and writes free text: follow-up questions, answers to questions, the check-in message. Macro calculations, totals, TDEE and trend weight are all deterministic TypeScript functions with unit tests. Replies to food logs and undo are rendered by code from what was saved (§12.1), so they take one AI call.
2. **One agent with tools, not a hand-written intent router.** Food logs, weigh-ins, corrections and questions all go through one agent, which picks the right tool. Mixed messages like *"182 this morning, and I had oatmeal"* then just work.
3. **Short conversation memory.** The agent receives the current message, today's entries with their IDs (so it can resolve *"remove the shrimp"*), the profile and targets, and the **last 6 exchanges from at most the past 2 hours** (bot replies are stored in `incoming_messages.reply_text`). It never receives the full chat history. This keeps every request small and cheap, and stops *"remove that"* from reaching back to yesterday.
4. **Swappable providers.** STT and the AI model sit behind interfaces (`Transcriber`, `LlmClient`) and are chosen by environment variables, so providers can change without code changes. A `FoodDb` interface arrives with the USDA lookup in M7.

### 6.1 Local vs. Railway

| | Local | Railway |
|---|---|---|
| Telegram updates | **Long polling** (no public URL needed) | **Webhook** at `POST /telegram/<secret-path>`, checked with Telegram's `secret_token` header |
| Database | Postgres 17 in Docker Compose | Railway Postgres plugin (managed database add-on) |
| Migrations | `npm run db:migrate` | Run on deploy (pre-deploy command) |
| Config | `.env` file | Railway environment variables |
| Bot token | **A separate dev bot** from @BotFather | The production bot |

Use a separate dev bot, because Telegram allows only one way of receiving updates per bot: long polling and a webhook on the same bot token conflict.

## 7. Nutrition and coaching logic

All of this runs as pure TypeScript functions, unit-tested with known inputs.

### 7.1 Initial targets
- **BMR** (calories burned at rest), using the **Mifflin–St Jeor** formula:
  - male: `10·kg + 6.25·cm − 5·age + 5`
  - female: `10·kg + 6.25·cm − 5·age − 161`
- **TDEE** = BMR × activity factor (sedentary 1.2, light 1.375, moderate 1.55, very active 1.725).
- **Calorie target** = TDEE + goal adjustment, where the adjustment = target weekly change (lb) × 3500 ÷ 7.
- **Macros** (defaults, configurable):
  - protein **1.0 g per lb** of body weight on a cut, **0.8 g per lb** on a bulk or maintain
  - fat **0.35 g per lb** (never below 20% of calories)
  - carbs = the remaining calories

### 7.2 Trend weight
Day-to-day scale weight swings by 1–3 lb from water and food in the gut, so coaching uses a **smoothed trend** and never reacts to a single weigh-in:
- the **trend weight** shown in replies, and the weight change used for TDEE, is an exponential moving average (EMA, a weighted average that favors recent days) with α = 0.1, carried across missed days
- the **weekly rate** is the slope of a linear regression over the last 14 days of **raw weigh-ins**, not EMA values. The regression already averages out noise; fitting it to the EMA would smooth twice and add ~9 days of lag, so the rate would trail a calorie change by 2–3 weeks
- rates are expressed as **% of body weight per week** internally; replies may show lb/wk

### 7.3 Default target rates (configurable)
| Goal | Default rate | Typical range |
|---|---|---|
| Bulk | +0.25% of body weight per week (~0.5 lb/wk at 180 lb) | 0.25–0.5%/wk |
| Cut | −0.75% of body weight per week (~1.35 lb/wk at 180 lb) | 0.5–1.0%/wk |
| Maintain | 0 | — |

The on-track band is the same for every goal: **±0.1% of body weight per week** around the target rate (≈ ±0.18 lb/wk at 180 lb). See §7.4.

### 7.4 Weekly check-in and adaptive TDEE
1. **Incomplete days.** A day whose logged intake is **below 50% of its calorie target** is treated as incomplete (probably not fully logged). It is left out of the intake average and doesn't count as a logged day.
2. **Data-quality checks.** A check-in needs at least **5 of 7 complete days** and at least **4 weigh-ins** in the past week. Otherwise you get a report but no calorie change, plus a note about the gaps.
3. **Calibration period.** No recommendation is made until there are **14 days of data** that pass the quality checks. Until then the check-in reports the numbers with *"calibrating: recommendations start next week"*.
4. **Estimated TDEE**, over a rolling 14-day window: `average daily intake (complete days only) − (EMA trend change in lb per day × 3500)`. This is blended with the previous estimate (70% old, 30% new) so it doesn't jump around. The first blend uses the formula TDEE from §7.1 as the "old" value.
5. **Verdict:** compare the actual weekly rate (§7.2) with the target rate, both in %bw/wk.
   - **On track:** within **±0.1%/wk** of target, for every goal.
   - **Too fast / too slow:** outside that band.
6. **Recommendation:** new target = estimated TDEE + goal adjustment. **Changes are capped at ±250 kcal per week** and rounded to the nearest 50 kcal. Small changes are better than overcorrecting on noisy data.
7. **Applying:** only by voice or text, through `apply_recommendation` (FR-23a). Never automatic. An unanswered recommendation stays pending until the next check-in replaces it.
8. Code calculates all the numbers. The AI only turns them into a short, friendly message, for example: *"You're gaining 0.2 lb/wk against a 0.5 target. Your TDEE looks closer to 2,950 than 2,800. Want me to bump calories from 3,100 to 3,250 (+150)?"*

## 8. Data model (Postgres)

**Tables are created per milestone:** each milestone's migration adds only the tables it uses. M0/M1 create `users`, `incoming_messages` and `food_entries`; the rest arrive with the milestone that needs them, so open design questions aren't frozen into the schema early.

```
users
  id (pk) · telegram_user_id (unique) · timezone · sex · birth_date
  height_cm · activity_level · goal (bulk|cut|maintain)
  target_rate_pct_per_week · eod_summary_time · checkin_weekday
  created_at · updated_at

targets                        -- append-only; the latest effective_from wins
  id · user_id · effective_from (date) · calories · protein_g · carbs_g · fat_g
  source (initial|adaptive|manual) · reason · created_at

incoming_messages              -- one row per Telegram message processed
  id · user_id · telegram_update_id · telegram_message_id (unique per user)
  input_type (voice|text) · transcript · reply_text · created_at
                               -- reply_text feeds the agent's 6-exchange / 2-hour context

food_entries
  id · user_id · incoming_message_id (fk; used by undo_message) · log_date (local date)
  eaten_at (timestamptz) · meal_type · description (as spoken)
  food_name (as the AI named it) · quantity · unit · grams
  grams_source (stated|llm_estimate)
  calories_per_100g · protein_per_100g · carbs_per_100g · fat_per_100g · alcohol_per_100g
                               -- as supplied by the AI; edits rescale from these without asking it again
  calories · protein_g · carbs_g · fat_g · alcohol_g   -- calories include alcohol at 7 kcal/g
  source (llm|personal)
                               -- M7 adds grams_source usda_portion, source usda, and source_ref (FDC id)
  assumptions (text) · deleted_at · updated_at · created_at
                               -- corrections update the row in place; deletes are soft

weigh_ins
  id · user_id · log_date (unique per user) · weight_lb · measured_at · created_at

check_ins                      -- also makes the weekly job idempotent
  id · user_id · week_start (unique per user) · avg_intake · trend_rate_pct_wk
  target_rate_pct_wk · est_tdee · days_complete · weigh_in_count · verdict
  recommended_calories (null while calibrating or data-quality fails)
  applied_at (null = pending) · created_at

scheduled_runs                 -- idempotency for end-of-day summaries and other jobs
  job_name · run_key (e.g. 2026-12-19) · ran_at   (pk: job_name + run_key)

personal_foods (P1)
  id · user_id · name · aliases[] · grams_per_serving · per-serving macros

food_cache (M7)                -- caches USDA lookups to cut latency and stay within API limits
  query_normalized · fdc_id · payload (jsonb) · fetched_at

llm_usage (P1)                 -- tracks cost
  id · created_at · model · input_tokens · output_tokens · cache_read_tokens · purpose
```

**Day boundary:** `log_date` is set in your timezone, with a **3:00 am rollover**, so food eaten at 1:00 am counts toward the previous day. The agent overrides this whenever you name a day (*"yesterday"*).

## 9. Technology choices

### 9.1 Stack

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

### 9.2 AI model: Claude (Anthropic API)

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
- Strict tool use guarantees tool inputs match the JSON schema, so parsed entries never come back malformed.

**The trade-off:** two vendors (Anthropic for the AI, plus an STT provider) instead of one. That's acceptable, because STT sits behind an interface anyway.

**Fallback plan:** if the evaluation set (§11) shows Haiku misjudging nutrition values or portions, first raise the effort (`LLM_EFFORT_LOGGING=medium`), then switch model (`LLM_MODEL_LOGGING=claude-sonnet-5-5`). Both are environment-variable changes, not code. The cost is still well within budget. If neither passes, move the USDA lookup (M7) forward.

**Prompt caching:** mark the system prompt and tool definitions as cacheable. These are identical on every request, so cache hits make that part almost free. Haiku 5.5's minimum cacheable prompt is 512 tokens, which the system prompt plus tool definitions easily exceed. (Pricing verified against the Haiku 5.5 docs on 2026-12-19.)

### 9.3 Speech-to-text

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

### 9.4 Nutrition data
- **v1: the AI model's own knowledge.** The agent supplies per-100 g calories, protein, carbs, fat and alcohol for each food, from what the model learned in training. No external API, key or cache. This gets the app running with one less integration. The cost: no traceable source per entry, and values can drift for unusual foods or preparations. The evaluation set (§11) measures that drift.
- **M7: USDA FoodData Central** behind a `FoodDb` interface. Free API key, 1,000 requests per hour by default ([API guide](https://fdc.nal.usda.gov/api-guide)); search *Foundation* and *SR Legacy* before *Branded*. Once it's in:
  - A batched `search_food` tool lets the AI pick a match per item, and `log_food_entries` takes an `fdc_id` instead of AI-supplied values.
  - Code converts portions to grams using USDA portion data (`grams_source = usda_portion`).
  - Entries store `source = usda` with the FDC ID. The AI's own values become the fallback when no reasonable match exists, and those entries are marked `≈`.
  - A `food_cache` table caches lookups.
- **Later (§14):** Open Food Facts for packaged goods, as a second `FoodDb`.

### 9.5 Hosting: Railway
- **Hobby plan: $5/month, which includes $5 of usage** ([Railway docs](https://docs.railway.com/reference/pricing)). A small always-on Node service plus a small Postgres instance should come to about **$5–8/month**.
- **Keep the service always-on (don't enable sleeping):** in-process cron jobs don't fire while the service is asleep.
- **Alternatives considered:**
  - **Fly.io + Neon:** similar cost; more setup.
  - **Cloudflare Workers + D1:** cheapest, but cron and long-running agent calls fit Workers less well.
  - **Verdict:** Railway is the simplest fit.

### 9.6 Estimated monthly cost

| Item | $/month |
|---|---|
| Railway (service + Postgres) | 5–8 |
| Claude Haiku 5.5 | ~1 |
| Groq STT | < 0.25 |
| USDA FDC (from M7) | 0 |
| **Total** | **≈ $6–10** |

## 10. Non-functional requirements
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

## 11. Testing and quality
- **Unit tests, written test-first (red → green):** BMR/TDEE, trend EMA, the raw-weigh-in regression, the incomplete-day filter, the calibration and data-quality gates, the adaptive TDEE update, the on-track band, the calorie-change cap, per-100 g → per-portion scaling (including alcohol calories), the day-boundary rollover. Agent and Telegram code is tested afterwards, through the evaluation set and smoke test.
- **Agent evaluation set:** 40–60 example messages with expected items, grams and macros, run with `npm run eval`. Claude drafts the cases with expected values calculated from USDA data, looked up by hand on the FoodData Central website. This makes the eval a measure of how far the model's memory drifts from USDA. The owner reviews them and adds 10+ real messages in their own phrasing (*"2 scoops"*, *"a handful"*). Pass criteria:
  - every food item found in **≥95%** of messages
  - per-message calories within **±15%** of a hand-calculated reference
  - **0** malformed tool calls

  Run it before switching models or changing prompts.
- **Integration tests:** tool handlers against a test Postgres database (Docker).
- **Manual smoke test:** voice note → reply → *"undo that"* → *"what have I eaten today?"*.

## 12. Example interactions

### 12.1 Food-log and undo replies (settled in the M1 design review, 2026-12-21)

**How a reply is built: one AI call.** The agent's single response holds its tool call (`log_food_entries` or `undo_message`) and, optionally, a short text. Code runs the tool, renders the reply from the rows it just saved, adds the agent's text, and sends it. The tool result is not sent back to Claude for a second turn. A response that calls only these tools ends the agent loop. Tools whose result the agent must read (`get_summary`, M3) still take a second turn.

**Rules**
- **Parse mode:** Telegram HTML (`<b>`, `<i>`). Food names and agent text are HTML-escaped.
- **Groups:** one group per meal and day, in the order the items appear in the tool call. The header is the meal's emoji and name in bold: 🍳 Breakfast, 🥪 Lunch, 🍽️ Dinner, 🍎 Snack. For an entry not logged for today, the day is appended: `· yesterday`, or for older days `· Sat 19 Dec`.
- **Items:** two lines each, so nothing wraps on a phone.
  - Line 1: `• <food_name> · <quantity> <unit> (<grams> g)`. The grams in parentheses are left out when the unit is already `g`.
  - Line 2, indented: `<kcal> kcal · P <protein> · C <carbs> · F <fat>`, followed by `· A <alcohol>` only when the item has alcohol. If Telegram strips plain leading spaces, indent with non-breaking spaces.
- **Food names:** natural and short, in sentence case, as the agent names them (`Whole-wheat toast`, `Cottage cheese 2%`), not in USDA style.
- **Numbers:** calories and grams are whole numbers; calories of 1,000 or more get a thousands separator. Quantities are shown as given, with trailing zeros dropped (`1.5 cups`, `2 slices`). The unit is stored in the form that reads right with its quantity (`slices`, not `slice`).
- **Totals:** one line per day the message touched, oldest first, labelled in bold `Today:`, `Yesterday:` or `Sat 19 Dec:`. They have the same layout as line 2, without targets until M3 (`Today: 328 kcal · P 32 · C 37 · F 6`). M3 adds `/ target` to each number. Alcohol appears in a totals line only when that day has some.
- **Assumptions:** after the totals, one italic line per entry that has one, as the agent wrote it (`Assumed whole-wheat bread.`, `Assumed cooked weight.`).
- **Agent text:** last, after a blank line, as the agent wrote it.
- **Voice:** from M2, a reply to a voice note starts with `🎤 "<transcript>"` and a blank line (FR-3).

**Food log**
> *"This morning I had 2 slices of toast and 200 grams of cottage cheese"*
```
🍳 Breakfast
• Whole-wheat toast · 2 slices (64 g)
   166 kcal · P 8 · C 28 · F 2
• Cottage cheese 2% · 200 g
   162 kcal · P 24 · C 9 · F 4

Today: 328 kcal · P 32 · C 37 · F 6

Assumed whole-wheat bread.
```

**Several meals, one for an earlier day, with alcohol**
> *"Yesterday I forgot a protein bar, and for lunch today I had a chicken wrap and a beer"*
```
🍎 Snack · yesterday
• Protein bar · 1 bar (60 g)
   210 kcal · P 20 · C 22 · F 7

🥪 Lunch
• Chicken wrap · 1 wrap (250 g)
   520 kcal · P 35 · C 48 · F 20
• Beer · 355 ml (356 g)
   154 kcal · P 2 · C 13 · F 0 · A 14

Yesterday: 2,640 kcal · P 172 · C 301 · F 88
Today: 1,002 kcal · P 69 · C 98 · F 26 · A 14

Assumed a regular 5% lager.
```

**Follow-up question** (an estimate is impossible, so nothing is logged and the reply is the agent's text alone)
> *"I had some of that"*
```
How much did you have? A rough guess like "half a cup" is fine.
```

**Undo**
- The header names what was removed. If every removed entry was in one meal group: `↩️ Removed <meal>: <food names>`, with the day before the meal when it isn't today (`↩️ Removed yesterday's snack: protein bar`). Otherwise: `↩️ Removed <n> items: <food name> (<meal>), …`.
- It's followed by the totals line for each day affected, so an undo that reached further back than intended is visible.
- With nothing to undo: `Nothing to undo: no food logged yet.`

> *"Scratch that"*
```
↩️ Removed breakfast: whole-wheat toast, cottage cheese 2%

Today: 0 kcal · P 0 · C 0 · F 0
```

**Failure** (Claude still failing after the retries in NFR-2; the transaction rolled back)
```
⚠️ I couldn't process that, and nothing was logged. Please send it again.
```

### 12.2 Later milestones (wording settled in their design reviews)

**Weigh-in**
> 🎤 *"182.4 this morning"*
>
> ⚖️ 182.4 lb · trend 181.6 (+0.4 vs. last week) · target +0.5/wk ✅ on pace

**Correction**
> 🎤 *"Actually make the toast 3 slices"*
>
> ✏️ Toast updated to 3 slices (96 g): 249 kcal. Today: 411 / 3,100 kcal

## 13. Milestones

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

## 14. Future (post-v1)
- **Open Food Facts:** a second `FoodDb` after USDA (M7), for branded and packaged goods.
- **Photo logging:** send a picture of a plate; Claude vision identifies the foods and estimates portions.
- **Barcode scanning** via Open Food Facts.
- **Weekly charts:** weight trend and intake sent as images in Telegram.
- **Multiple users:** an allowlist, then open sign-up. The schema is already keyed by `user_id`.
- **Micronutrients:** fiber, sodium, sugar, saturated fat.
- **Refeeds and diet breaks:** temporarily pause the goal so check-ins don't count those days against the trend. Until then, a refeed week shows up as one ineligible or off-track check-in, and the ±250 kcal cap limits the effect.
- **Raw-weight preference:** a profile setting for people who weigh meat and grains raw (v1 assumes cooked).
- **Telegram Mini App** dashboard.

## 15. Resolved questions and deferred decisions

### Resolved (design review, 2026-12-19)
1. **Fiber:** dropped from v1 entirely; not stored or shown.
2. **Applying a check-in recommendation:** always by voice or text confirmation, never automatic. Pending until the next check-in replaces it.
3. **Alcohol:** stored as `alcohol_g` and counted at 7 kcal/g in calories.
4. **Cooked vs. raw weights:** assume cooked and say so (FR-12a).
5. **Refeeds and diet breaks:** post-v1 (§14).
6. **Buttons and slash commands:** none, except `/start`. Undo and Apply are voice/text tools (FR-11, FR-23a). Text input stays.
7. **Corrections:** edit rows in place; undo is message-scoped and applies only to messages that logged entries.
8. **Portion → grams:** stated grams are used as-is; otherwise the AI estimates them, flagged `grams_source = llm_estimate` (FR-7). *(Revised 2026-12-21; USDA portion data was the original plan.)*
9. **Agent context:** last 6 exchanges within 2 hours, via `incoming_messages.reply_text`.
10. **Model:** Haiku 5.5 at `low` effort; escalate effort, then model, if the evaluation fails.
11. **Coaching math:** rates and bands in %bw/wk (±0.1%/wk band); regression on raw weigh-ins; days under 50% of target are incomplete; 14-day calibration before any recommendation.
12. **Schema:** created per milestone.

### Resolved (2026-12-21)
13. **Nutrition source for v1:** the AI model's own knowledge, not USDA, to get v1 running sooner. The AI supplies per-100 g values; code still does all the arithmetic. The evaluation set measures accuracy against USDA reference values, USDA arrives in M7, and moves forward if the evaluation fails (§9.2 fallback).

### Resolved (M1 design review, 2026-12-21)
14. **Who writes food-log and undo replies:** code, from the rows the tool saved. One Claude call per log or undo: the agent's response carries the tool call and any short text, and the tool result isn't sent back for a second turn. Claude writing the reply would need a second request (slower, against NFR-1), and could copy numbers wrong. Letting the agent write SQL through a Postgres MCP server was also considered and rejected: it means several round trips, the AI writing the arithmetic, no input validation, and no single transaction for exactly-once processing (§12.1).
15. **Reply layout:** Telegram HTML; groups per meal and day; two lines per item; natural food names; totals per day touched; assumptions in italics; agent text last (§12.1).
16. **M1 timezone:** a `DEFAULT_TIMEZONE` env var (IANA name, such as `America/Toronto`) defaulting to `UTC`, and validated at startup. Until it's set, the 3:00 am rollover happens at 03:00 UTC. From M3, the profile timezone wins and `DEFAULT_TIMEZONE` remains the fallback until onboarding is complete.

### Deferred to the design review before the relevant milestone
- **M3:** the onboarding conversation (order, wording, how by-voice answers are confirmed).
- **M3–M4:** exact reply wording and formatting for weigh-ins, corrections, answers, summaries and check-ins (M1's is in §12.1).
- **M5:** Railway setup and cron timing details.
- **M6:** personal foods, data export.
- **M7:** how the AI picks among USDA matches, which USDA portions map to which spoken units, and how long cached lookups are kept.
